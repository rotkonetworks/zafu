/**
 * Pair rooms sign and check falconed once the peer's card carries a falconed
 * key: long signatures out, their key pinned in.
 *
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { bytesToHex } from '@noble/hashes/utils';
import { CARD_DEFAULT_RELAY, Cap, cardB64, type CardV2 } from '@repo/wallet/networks/zcash/card-v2';

vi.mock('@repo/falconed-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/falconed-wasm')>();
  const wasm = readFileSync(
    fileURLToPath(
      new URL('../../../../packages/falconed-wasm/falconed_wasm_bg.wasm', import.meta.url),
    ),
  );
  return { ...m, default: () => Promise.resolve(m.initSync({ module: wasm })) };
});

const { deriveRelationshipKeys } = await import('../state/identity');
const { identityOf } = await import('./keys');
const { roomPqOf } = await import('./room-pq');
const { signCard } = await import('./sign-card');

const ALICE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BOB = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const a = deriveRelationshipKeys(ALICE, 0, 0);
const b = deriveRelationshipKeys(BOB, 0, 3);

const bobCard = async (pq: boolean) => {
  const c: CardV2 = {
    kind: 'answer',
    revision: 0,
    key: b.pubkey,
    pairKa: b.kaPublicKey,
    relay: CARD_DEFAULT_RELAY,
    caps: Cap.chat,
    created: 29_000_000,
  };
  return cardB64(await signCard(c, b, pq));
};
const pairRoom = (latest: string) =>
  ({
    id: 'p',
    walletId: 'w',
    kind: 'pair',
    name: '',
    appScope: 'zafu-pair-v1',
    secret: '00',
    size: 4096,
    relay: CARD_DEFAULT_RELAY,
    signer: { gen: 0, j: 0 },
    joined: true,
    createdAt: 0,
    pair: { personId: 'bob', peer: b.pubkey, v2: { latest } },
  }) as never;

describe('falconed in pair rooms', () => {
  test('a peer card without falconed: classical, as before', async () => {
    expect(roomPqOf(pairRoom(await bobCard(false)), a)).toBeUndefined();
  });

  test('a peer card with falconed: long signatures out, the peer pinned', async () => {
    const pq = roomPqOf(pairRoom(await bobCard(true)), a)!;
    expect(pq.long).toBe(true);
    expect(pq.pinOf(b.pubkey)).toBeDefined();
    expect(pq.pinOf(a.pubkey)).toBeUndefined();

    const mine = identityOf(a, pq);
    expect(mine.requiresLong?.(b.pubkey)).toBe(true);
    const data = new TextEncoder().encode('a record');
    const long = await mine.signLong!(data);
    expect(long.length).toBe((64 + 730) * 2);

    // bob's side reads alice's long record: alice is not pinned there, so the ed25519 half decides
    const bobSide = identityOf(b, {
      falconedSeed: b.falconedSeed,
      long: true,
      pinOf: () => undefined,
    });
    expect(await bobSide.verify(data, long, a.pubkey)).toBe(true);

    // what alice's side checks of bob's records: his falconed half must hold under his pin
    const bobSigns = identityOf(b, {
      falconedSeed: b.falconedSeed,
      long: true,
      pinOf: () => undefined,
    });
    const fromBob = await bobSigns.signLong!(data);
    expect(await mine.verify(data, fromBob, b.pubkey)).toBe(true);
    const forged = fromBob.slice(0, 128) + '00'.repeat(730);
    expect(await mine.verify(data, forged, b.pubkey)).toBe(false);
    // signed by another falconed key (a forger who has only bob's classical key)
    const other = deriveRelationshipKeys(ALICE, 0, 9);
    const otherFalconed = identityOf(b, {
      falconedSeed: other.falconedSeed,
      long: true,
      pinOf: () => undefined,
    });
    expect(await mine.verify(data, await otherFalconed.signLong!(data), b.pubkey)).toBe(false);
    expect(bytesToHex(data)).toBeTruthy();
  });
});
