/**
 * MIKE in discovery: the real wasm, two real relationships. Both people must
 * reach one secret, it must differ from the X25519-only one, and the wasm must
 * reproduce the vectors the Rust crate freezes (zcli crates/mike-wasm).
 *
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { bytesToHex } from '@noble/hashes/utils';

vi.mock('@repo/mike-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/mike-wasm')>();
  const wasm = readFileSync(
    fileURLToPath(new URL('../../../../packages/mike-wasm/mike_wasm_bg.wasm', import.meta.url)),
  );
  return { ...m, default: () => Promise.resolve(m.initSync({ module: wasm })) };
});

const { mikeKey, mikeShared } = await import('./mike');
const {
  connectSecret,
  deriveRelationshipKeys,
  deriveZidKaForSite,
  deriveZidMikeSeedForSite,
  discoverySecret,
} = await import('./identity');

const PHRASE_A =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const PHRASE_B = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

describe('mike', () => {
  test('the wasm reproduces the frozen Rust vectors', async () => {
    const one = new Uint8Array(32).fill(1);
    const two = new Uint8Array(32).fill(2);
    expect(await mikeKey(one)).toBe(
      '10e4c6609ca67f17f2878808cac965849d6561edd25cb487bdc8e9d7f1a702cc10dc88a91965cd83eaea277d41c7091b0a2d9367227dc7a8f8179dd010a358b6380dee6f3bc777562616845463311e3640506e33fb2491a5040809a56434321c',
    );
    expect(bytesToHex(await mikeShared(one, await mikeKey(two)))).toBe(
      'df32c698dcccc23b4503c90305548421f8170166ae9f31b0403e6a26f32dd59d',
    );
  });

  test('an invalid key is refused, not agreed with', async () => {
    const one = new Uint8Array(32).fill(1);
    await expect(mikeShared(one, '00'.repeat(96))).rejects.toThrow();
    await expect(mikeShared(one, 'ab'.repeat(80))).rejects.toThrow();
  });

  test('both people reach one discovery secret, and it is not the X25519 one', async () => {
    const a = deriveRelationshipKeys(PHRASE_A, 0, 0);
    const b = deriveRelationshipKeys(PHRASE_B, 0, 3);
    const [ma, mb] = [await mikeKey(a.mikeSeed), await mikeKey(b.mikeSeed)];
    const ab = discoverySecret(a.kaSeed, b.kaPublicKey, a.xid, b.xid, {
      shared: await mikeShared(a.mikeSeed, mb),
      mine: ma,
      theirs: mb,
    });
    const ba = discoverySecret(b.kaSeed, a.kaPublicKey, b.xid, a.xid, {
      shared: await mikeShared(b.mikeSeed, ma),
      mine: mb,
      theirs: ma,
    });
    expect(bytesToHex(ab)).toBe(bytesToHex(ba));
    expect(bytesToHex(ab)).not.toBe(
      bytesToHex(discoverySecret(a.kaSeed, b.kaPublicKey, a.xid, b.xid)),
    );
    // the MIKE seed is its own key: not the X25519 or X-Wing seed
    expect(bytesToHex(a.mikeSeed)).not.toBe(bytesToHex(a.kaSeed));
    expect(bytesToHex(a.mikeSeed)).not.toBe(bytesToHex(a.xwingSeed));
  });

  test('two people an app introduces reach one hybrid connect secret', async () => {
    const site = 'https://zk.poker';
    const side = async (phrase: string) => {
      const ka = deriveZidKaForSite(phrase, 'default', site);
      const mikeSeed = deriveZidMikeSeedForSite(phrase, 'default', site);
      return { ka, mikeSeed, mike: await mikeKey(mikeSeed), zid: ka.publicKey };
    };
    const [a, b] = [await side(PHRASE_A), await side(PHRASE_B)];
    const ab = connectSecret(a.ka.seed, b.ka.publicKey, a.zid, b.zid, site, {
      shared: await mikeShared(a.mikeSeed, b.mike),
      mine: a.mike,
      theirs: b.mike,
    });
    const ba = connectSecret(b.ka.seed, a.ka.publicKey, b.zid, a.zid, site, {
      shared: await mikeShared(b.mikeSeed, a.mike),
      mine: b.mike,
      theirs: a.mike,
    });
    expect(bytesToHex(ab)).toBe(bytesToHex(ba));
    expect(bytesToHex(ab)).not.toBe(
      bytesToHex(connectSecret(a.ka.seed, b.ka.publicKey, a.zid, b.zid, site)),
    );
    // the site MIKE seed is not the site X25519 seed
    expect(bytesToHex(a.mikeSeed)).not.toBe(bytesToHex(a.ka.seed));
  });

  test('a swapped MIKE key gives a different secret', async () => {
    const a = deriveRelationshipKeys(PHRASE_A, 0, 0);
    const b = deriveRelationshipKeys(PHRASE_B, 0, 3);
    const c = deriveRelationshipKeys(PHRASE_B, 0, 4);
    const [ma, mb, mc] = await Promise.all([a, b, c].map(k => mikeKey(k.mikeSeed)));
    const real = discoverySecret(a.kaSeed, b.kaPublicKey, a.xid, b.xid, {
      shared: await mikeShared(a.mikeSeed, mb!),
      mine: ma!,
      theirs: mb!,
    });
    const swapped = discoverySecret(a.kaSeed, b.kaPublicKey, a.xid, b.xid, {
      shared: await mikeShared(a.mikeSeed, mc!),
      mine: ma!,
      theirs: mc!,
    });
    expect(bytesToHex(real)).not.toBe(bytesToHex(swapped));
  });
});

describe('discovery with the experiment off', () => {
  test('a MIKE contact is left out, never found under X25519 alone', async () => {
    const { deriveContactRootSecrets } = await import('./contact-discovery');
    const b = deriveRelationshipKeys(PHRASE_B, 0, 3);
    const contact = {
      id: 'c1',
      name: 'b',
      createdAt: 0,
      addresses: [],
      rel: { walletId: 'w', gen: 0, j: 0 },
      pairKa: b.kaPublicKey,
      zid: b.pubkey,
    };
    const plain = await deriveContactRootSecrets([contact], PHRASE_A, 'w');
    expect(plain.has('c1')).toBe(true);
    const { CardExt, cardB64, signCardV2 } = await import('@repo/wallet/networks/zcash/card-v2');
    const theirs = signCardV2(
      {
        kind: 'answer',
        revision: 0,
        key: b.pubkey,
        pairKa: b.kaPublicKey,
        relay: 'https://relay.zafu.pro',
        caps: 0,
        created: 29_000_000,
        ext: [{ tag: CardExt.mike, value: new Uint8Array(96).fill(1) }],
      },
      b.seed,
    );
    const hybrid = await deriveContactRootSecrets(
      [
        {
          ...contact,
          id: 'c2',
          cardV2: cardB64(theirs),
          given: { rev: 0, relay: 'https://relay.zafu.pro', caps: 0, mike: true as const },
        },
      ],
      PHRASE_A,
      'w',
    );
    expect(hybrid.size).toBe(0);
  });
});
