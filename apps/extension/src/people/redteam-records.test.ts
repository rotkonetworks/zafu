/**
 * REDTEAM: record layer. Attacker capability: holds the room secret (any group
 * member, or anyone who broke a classical pair secret) and can forge the
 * victim author's ed25519 (simulated here by holding the ed25519 seed but NOT
 * the falconed seed). Expectation in the design: a pinned author's records
 * need a falconed signature. These tests FAIL if the code is sound.
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import type { RelayTransport } from '@zafu/zid';

vi.mock('@repo/falconed-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/falconed-wasm')>();
  const wasm = readFileSync(
    fileURLToPath(
      new URL('../../../../packages/falconed-wasm/falconed_wasm_bg.wasm', import.meta.url),
    ),
  );
  return { ...m, default: () => Promise.resolve(m.initSync({ module: wasm })) };
});

const { Room, GROUP_ROOM_PLAINTEXT_BYTES, createRoomSecret } = await import('@zafu/zirc/room');
const { deriveRelationshipKeys } = await import('../state/identity');
const { identityOf } = await import('./keys');
const { falconedPublicKey } = await import('../state/falconed');

const ALICE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BOB = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

const relay = (): RelayTransport => {
  const coords = new Map<string, Map<string, Uint8Array>>();
  return {
    putBucket: async r => {
      const k = `${r.appScope}|${r.epoch}|${r.shard}`;
      const c = coords.get(k) ?? new Map();
      r.entries.forEach(e => c.set(bytesToHex(e.tag), e.blob));
      coords.set(k, c);
    },
    getBucket: async r =>
      [...(coords.get(`${r.appScope}|${r.epoch}|${r.shard}`)?.entries() ?? [])].map(([t, b]) => ({
        tag: hexToBytes(t),
        blob: b,
      })),
  } as RelayTransport;
};

describe('redteam: 0x05 record with a 64-byte signature', () => {
  test('a pinned author is impersonated with ed25519 alone (requiresLong checks the version byte, not the signature)', async () => {
    const victim = deriveRelationshipKeys(BOB, 0, 3); // the pinned author
    const reader = deriveRelationshipKeys(ALICE, 0, 0);
    const pin = await falconedPublicKey(victim.falconedSeed);
    const transport = relay();
    const secret = createRoomSecret();
    const T0 = Math.floor(Date.now() / 1000 / 300) * 300;
    const cfg = {
      appScope: 'zafu-pair-v1',
      now: () => T0,
      relay: transport,
      roomSecret: secret,
      plaintextBytes: GROUP_ROOM_PLAINTEXT_BYTES,
    };

    // the forger: victim's ed25519 only. signLong hands back a bare 64-byte
    // ed25519 signature, so zirc writes version 0x05 with length prefix 64.
    const forger = {
      pubkey: victim.pubkey,
      name: 'bob',
      sign: async (d: Uint8Array) => bytesToHex(ed25519.sign(d, victim.seed)),
      signLong: async (d: Uint8Array) => bytesToHex(ed25519.sign(d, victim.seed)),
      verify: async () => true,
    };
    await new Room(forger, cfg).send('zp2:card:forged-by-ed25519-only');

    // the reader pins the victim's falconed key, exactly as people/sw.ts wires it
    const strict = identityOf(reader, {
      falconedSeed: reader.falconedSeed,
      long: true,
      pinOf: a => (a === victim.pubkey ? pin : undefined),
    });
    expect(strict.requiresLong?.(victim.pubkey)).toBe(true);
    const got = await new Room(strict, cfg).sync();

    // SOUND behaviour: refused. Observed: accepted.
    expect(got.messages.map(m => m.body)).toEqual([]);
  });

  test('control: the same forger writing 0x04 is refused', async () => {
    const victim = deriveRelationshipKeys(BOB, 0, 3);
    const reader = deriveRelationshipKeys(ALICE, 0, 0);
    const pin = await falconedPublicKey(victim.falconedSeed);
    const transport = relay();
    const T0 = Math.floor(Date.now() / 1000 / 300) * 300;
    const cfg = {
      appScope: 'zafu-pair-v1',
      now: () => T0,
      relay: transport,
      roomSecret: createRoomSecret(),
      plaintextBytes: GROUP_ROOM_PLAINTEXT_BYTES,
    };
    await new Room(identityOf(victim), cfg).send('short');
    const strict = identityOf(reader, {
      falconedSeed: reader.falconedSeed,
      long: true,
      pinOf: a => (a === victim.pubkey ? pin : undefined),
    });
    const got = await new Room(strict, cfg).sync();
    expect(got.messages).toEqual([]);
  });

  test("an unpinned reader: any member re-seals an author's long record with a junk falconed half, a second hash for the same (author, seq)", async () => {
    const author = deriveRelationshipKeys(BOB, 0, 3);
    const reader = deriveRelationshipKeys(ALICE, 0, 0);
    const transport = relay();
    const T0 = Math.floor(Date.now() / 1000 / 300) * 300;
    const cfg = {
      appScope: 'zafu-pair-v1',
      now: () => T0,
      relay: transport,
      roomSecret: createRoomSecret(),
      plaintextBytes: GROUP_ROOM_PLAINTEXT_BYTES,
    };
    const honest = identityOf(author, {
      falconedSeed: author.falconedSeed,
      long: true,
      pinOf: () => undefined,
    });
    let edHalf = '';
    const spy = {
      ...honest,
      signLong: async (d: Uint8Array) => {
        const s = await honest.signLong!(d);
        edHalf = s.slice(0, 128);
        return s;
      },
    };
    await new Room(spy, cfg).send('hello');
    // a member (no keys of the author): same record bytes, ed half copied, falconed half junk
    const mauler = {
      ...honest,
      signLong: async () => edHalf + 'ab'.repeat(730),
    };
    await new Room(mauler, cfg).send('hello');
    const lax = identityOf(reader); // pqContacts off, or the author not pinned yet
    const got = await new Room(lax, cfg).sync();
    const hashes = new Set(got.messages.map(m => m.hash));
    // SOUND behaviour: one record, one hash. Observed: two hashes for seq 1.
    expect(hashes.size).toBe(1);
  });
});
