/**
 * Cards signed by falconed (ed25519 + Falcon-512) beside the inception key,
 * with zafu's real falconed wasm.
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import {
  CARD_DEFAULT_RELAY,
  Cap,
  CardExt,
  FALCONED_KEY_BYTES,
  cardV2Memos,
  cardFromMemos,
  exactCardV2,
  falconedKeyOf,
  readCardV2,
  setCardPqVerifier,
  signCardV2,
  signCardV2Pq,
  type CardV2,
} from './card-v2';

interface Falconed {
  initSync: (o: { module: Uint8Array }) => unknown;
  FalconedKey: new (seed: Uint8Array) => {
    publicKey: () => Uint8Array;
    sign: (m: Uint8Array, e: Uint8Array) => Uint8Array;
    free: () => void;
  };
  falconedVerify: (k: Uint8Array, m: Uint8Array, s: Uint8Array) => boolean;
}
let f: Falconed;
beforeAll(async () => {
  const glue = '../../../../falconed-wasm/falconed_wasm.js';
  f = (await import(/* @vite-ignore */ glue)) as Falconed;
  f.initSync({
    module: readFileSync(
      fileURLToPath(new URL('../../../../falconed-wasm/falconed_wasm_bg.wasm', import.meta.url)),
    ),
  });
});
afterEach(() => setCardPqVerifier(undefined));

const seed = new Uint8Array(32).fill(7);
const card: CardV2 = {
  kind: 'card',
  revision: 0,
  key: bytesToHex(ed25519.getPublicKey(seed)),
  pairKa: 'ab'.repeat(32),
  zcash: '11'.repeat(43),
  relay: CARD_DEFAULT_RELAY,
  caps: Cap.chat | Cap.discovery,
  created: 29_000_000,
  ext: [{ tag: CardExt.mike, value: new Uint8Array(96).fill(5) }],
};
const pq = async (c: CardV2, fSeed = new Uint8Array(32).fill(9)) => {
  const k = new f.FalconedKey(fSeed);
  try {
    return await signCardV2Pq(c, seed, k.publicKey(), async m =>
      k.sign(m, crypto.getRandomValues(new Uint8Array(48))),
    );
  } finally {
    k.free();
  }
};

describe('card v2 signed by falconed', () => {
  test('reads with both signatures, keeps the other fields, and travels as memos', async () => {
    setCardPqVerifier(f.falconedVerify);
    const signed = await pq(card);
    const read = readCardV2(signed)!;
    expect(read).not.toBeNull();
    expect(falconedKeyOf(read)).toHaveLength(FALCONED_KEY_BYTES * 2);
    expect(read.ext?.[0]).toEqual(card.ext?.[0]);
    expect(read.ext?.at(-1)?.tag).toBe(CardExt.falconedSig);
    const memos = cardV2Memos(signed);
    expect(memos.length).toBeGreaterThan(1);
    // reassembled with the memos' zero padding, which a card ignores
    expect(exactCardV2(cardFromMemos(memos)!)).toEqual(signed);
  });

  test('a falconed signature that does not hold refuses the card once the verifier is set', async () => {
    const signed = await pq(card);
    // re-sign with ed25519 over a broken falconed signature: the inception key alone still holds
    const read = readCardV2(signed)!;
    const sig = read.ext!.at(-1)!.value;
    sig[100]! ^= 1;
    const forged = signCardV2(read, seed);
    expect(readCardV2(forged)).not.toBeNull(); // an older zafu, or this one with it off
    setCardPqVerifier(f.falconedVerify);
    expect(readCardV2(forged)).toBeNull();
    expect(readCardV2(signed)).not.toBeNull();
  });

  test('a swapped falconed key refuses the card', async () => {
    setCardPqVerifier(f.falconedVerify);
    const read = readCardV2(await pq(card))!;
    const other = new f.FalconedKey(new Uint8Array(32).fill(3));
    const swapped = read.ext!.map(e =>
      e.tag === CardExt.falconedKey ? { ...e, value: other.publicKey() } : e,
    );
    other.free();
    expect(readCardV2(signCardV2({ ...read, ext: swapped }, seed))).toBeNull();
  });

  test('a misplaced or half falconed part is refused even without a verifier', () => {
    const key = { tag: CardExt.falconedKey, value: new Uint8Array(FALCONED_KEY_BYTES) };
    const sig = { tag: CardExt.falconedSig, value: new Uint8Array(730) };
    for (const ext of [[key], [sig], [sig, key], [key, sig, sig]]) {
      expect(readCardV2(signCardV2({ ...card, ext }, seed))).toBeNull();
    }
  });
});
