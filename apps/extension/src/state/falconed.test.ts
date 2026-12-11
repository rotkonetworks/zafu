/**
 * The falconed wasm as zafu loads it: the frozen derivation vector from zcli
 * crates/falconed-wasm, signatures that verify, and either half failing the
 * whole.
 *
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { shake256 } from '@noble/hashes/sha3';
import { bytesToHex } from '@noble/hashes/utils';

vi.mock('@repo/falconed-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/falconed-wasm')>();
  const wasm = readFileSync(
    fileURLToPath(
      new URL('../../../../packages/falconed-wasm/falconed_wasm_bg.wasm', import.meta.url),
    ),
  );
  return { ...m, default: () => Promise.resolve(m.initSync({ module: wasm })) };
});

const { falconedPublicKey, falconedSign, falconedVerify, FALCONED_PUBLIC_KEY_BYTES } =
  await import('./falconed');

const seed = (b: number) => new Uint8Array(32).fill(b);
const msg = new TextEncoder().encode('zid card');

describe('falconed', () => {
  test('the wasm derives the frozen key', async () => {
    const pk = await falconedPublicKey(seed(1));
    expect(pk).toHaveLength(FALCONED_PUBLIC_KEY_BYTES);
    expect(bytesToHex(shake256(pk, { dkLen: 32 }))).toBe(
      'c5de0622b451f3d5549ecf7d02bd5f948655dd4207cd5caa05d64448bae0612c',
    );
  });

  test('a signature verifies for its key and message only', async () => {
    const pk = await falconedPublicKey(seed(7));
    const sig = await falconedSign(seed(7), msg);
    expect(await falconedVerify(pk, msg, sig)).toBe(true);
    expect(await falconedVerify(pk, new TextEncoder().encode('zid card!'), sig)).toBe(false);
    expect(await falconedVerify(await falconedPublicKey(seed(8)), msg, sig)).toBe(false);
  });

  test('a broken ed25519 or Falcon half fails the whole', async () => {
    const pk = await falconedPublicKey(seed(7));
    const sig = await falconedSign(seed(7), msg);
    for (const at of [3, 200]) {
      const bad = Uint8Array.from(sig);
      bad[at]! ^= 1;
      expect(await falconedVerify(pk, msg, bad)).toBe(false);
    }
    expect(await falconedVerify(pk, msg, sig.slice(0, 700))).toBe(false);
  });
});
