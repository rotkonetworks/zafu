/**
 * Guests with MIKE: two app-made identities reach one hybrid root secret when
 * both cards carry MIKE, and one X25519 secret when only one does.
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { bytesToHex } from '@noble/hashes/utils';
import { CONTACT_MIKE_SUITE, createGuestIdentity, type GuestMike } from './guest';

const APP = 'https://zk.poker';
let mike: GuestMike;

beforeAll(async () => {
  // zafu's MIKE build, as an app would ship it
  const glue = '../../mike-wasm/mike_wasm.js';
  const m = (await import(/* @vite-ignore */ glue)) as GuestMike & {
    initSync: (o: { module: Uint8Array }) => unknown;
  };
  m.initSync({
    module: readFileSync(
      fileURLToPath(new URL('../../mike-wasm/mike_wasm_bg.wasm', import.meta.url)),
    ),
  });
  mike = m;
});

const guest = (fill: number, withMike: boolean) => {
  const g = createGuestIdentity({
    origin: APP,
    seed: new Uint8Array(32).fill(fill),
    ...(withMike ? { mike } : {}),
  });
  return { card: g.contactCard!(), root: g.deriveRootSecret! };
};

describe('guest identity - MIKE', () => {
  it('both cards with MIKE: one hybrid root secret, not the X25519 one', () => {
    const [a, b] = [guest(1, true), guest(2, true)];
    expect(a.card.suite).toBe(CONTACT_MIKE_SUITE);
    expect(a.card.publicKey).toHaveLength((32 + 96) * 2);
    const ab = bytesToHex(a.root(b.card));
    expect(ab).toBe(bytesToHex(b.root(a.card)));
    const plainA = guest(1, false);
    const plainB = guest(2, false);
    expect(ab).not.toBe(bytesToHex(plainA.root(plainB.card)));
  });

  it('one card without MIKE: both stay on one X25519 secret', () => {
    const [a, b] = [guest(1, true), guest(2, false)];
    expect(bytesToHex(a.root(b.card))).toBe(bytesToHex(b.root(a.card)));
  });

  it('a hybrid card with a bad MIKE key or a wrong length fails closed', () => {
    const [a, b] = [guest(1, true), guest(2, true)];
    const broken = { ...b.card, publicKey: b.card.publicKey.slice(0, 64) + '00'.repeat(96) };
    expect(() => a.root(broken)).toThrow();
    expect(() => a.root({ ...b.card, publicKey: b.card.publicKey.slice(0, 100) })).toThrow();
  });
});
