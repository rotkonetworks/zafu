/**
 * Guests with falconed: a guest advertises a falconed key bound both ways and
 * signs post-quantum; a recipient's falconed key is checked before sealing to
 * them and pinned, so dropping or swapping it later is refused.
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { bytesToHex } from '@noble/hashes/utils';
import { createGuestIdentity } from './guest';
import { verifyPqSignIn } from './pq-sign-in';
import { checkFalconedKeys, type ZidFalconed } from './pq-keys';
import type { AdvertisedKeys } from './types';

const APP = 'https://zk.poker';
let falconed: ZidFalconed;

beforeAll(async () => {
  const glue = '../../falconed-wasm/falconed_wasm.js';
  const m = (await import(/* @vite-ignore */ glue)) as ZidFalconed & {
    initSync: (o: { module: Uint8Array }) => unknown;
  };
  m.initSync({
    module: readFileSync(
      fileURLToPath(new URL('../../falconed-wasm/falconed_wasm_bg.wasm', import.meta.url)),
    ),
  });
  falconed = m;
});

const guest = (fill: number, withFalconed = true) =>
  createGuestIdentity({
    origin: APP,
    seed: new Uint8Array(32).fill(fill),
    ...(withFalconed ? { falconed } : {}),
  });
const keysOf = (g: ReturnType<typeof guest>): AdvertisedKeys =>
  (g as unknown as { keys: () => AdvertisedKeys }).keys();
const seal = (from: ReturnType<typeof guest>, to: AdvertisedKeys) =>
  from.sealFor!(to, new TextEncoder().encode('hi'));

describe('guest identity - falconed', () => {
  it('advertises a falconed key, seals to a checked one, and signs post-quantum', async () => {
    const a = guest(1);
    const b = guest(2);
    const bKeys = keysOf(b);
    expect(bKeys.falconed).toHaveLength(929 * 2);
    expect((await seal(a, bKeys)).postQuantum).toBe(true);

    const challengeHex = bytesToHex(new Uint8Array([9, 8, 7]));
    const pq = await a.signPq!(new Uint8Array([9, 8, 7]));
    expect(verifyPqSignIn({ origin: APP, challengeHex, pq }, falconed.falconedVerify)).toBe(true);
    expect(
      verifyPqSignIn(
        { origin: 'https://other.example', challengeHex, pq },
        falconed.falconedVerify,
      ),
    ).toBe(false);
  });

  it('refuses an advertisement whose falconed key does not vouch for its keys', async () => {
    const a = guest(3);
    const bKeys = keysOf(guest(4));
    const broken = { ...bKeys, falconed_sig: '00'.repeat(730) };
    await expect(seal(a, broken)).rejects.toThrow(/does not vouch/);
    // another guest's falconed key under this guest's ed25519 key: the bind fails
    const swapped = { ...bKeys, falconed: keysOf(guest(5)).falconed };
    await expect(seal(a, swapped)).rejects.toThrow();
  });

  it('once pinned, a recipient who drops or swaps the falconed key is refused', async () => {
    const a = guest(6);
    const bKeys = keysOf(guest(7));
    await seal(a, bKeys); // pins it
    const { falconed: _f, falconed_sig: _s, falconed_bind: _b, ...dropped } = bKeys;
    await expect(seal(a, dropped)).rejects.toThrow(/not now/);
    await expect(seal(a, { ...bKeys, falconed: keysOf(guest(8)).falconed })).rejects.toThrow(
      /not the one seen before/,
    );
  });

  it('without a falconed verifier: unchecked, unless the recipient was pinned', async () => {
    const plain = guest(9, false);
    const bKeys = keysOf(guest(10));
    expect((await seal(plain, bKeys)).postQuantum).toBe(true);
  });

  it('the shared check: a pinned recipient with no verifier here is refused, an unpinned one passes', () => {
    const bKeys = keysOf(guest(11));
    const pins = new Map<string, string>();
    const store = {
      get: (k: string) => pins.get(k),
      set: (k: string, v: string) => void pins.set(k, v),
    };
    checkFalconedKeys(bKeys, undefined, store); // nothing to check with, nothing pinned: passes
    expect(pins.size).toBe(0);
    checkFalconedKeys(bKeys, falconed, store); // checked, and pinned
    expect(pins.get(bKeys.pubkey)).toBe(bKeys.falconed);
    expect(() => checkFalconedKeys(bKeys, undefined, store)).toThrow(/no falconed verifier/);
  });
});
