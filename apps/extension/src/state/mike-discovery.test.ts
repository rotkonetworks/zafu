/**
 * Discovery with `pqContacts` on (a beta build): two people exchange real
 * signed cards with real MIKE keys, each saves the other as the app does
 * (`withMike`), and each side's discovery derivation must reach one secret.
 *
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import {
  CARD_DEFAULT_RELAY,
  Cap,
  CardExt,
  cardB64,
  mikeKeyOf,
  readCardV2,
  signCardV2,
  type CardV2,
} from '@repo/wallet/networks/zcash/card-v2';

vi.mock('../config/feature-flags', async importOriginal => ({
  ...(await importOriginal<typeof import('../config/feature-flags')>()),
  IS_BETA_BUILD: true,
}));
vi.mock('@repo/mike-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/mike-wasm')>();
  const wasm = readFileSync(
    fileURLToPath(new URL('../../../../packages/mike-wasm/mike_wasm_bg.wasm', import.meta.url)),
  );
  return { ...m, default: () => Promise.resolve(m.initSync({ module: wasm })) };
});

const { localExtStorage } = await import('@repo/storage-chrome/local');
const { sessionExtStorage } = await import('@repo/storage-chrome/session');
const { mikeKey } = await import('./mike');
const { deriveRelationshipKeys, discoverySecret } = await import('./identity');
const { deriveContactRootSecrets } = await import('./contact-discovery');

const PHRASE_A =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const PHRASE_B = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

const cardOf = async (
  phrase: string,
  j: number,
  kind: 'card' | 'answer',
  mike: boolean,
): Promise<{ card: CardV2; b64: string }> => {
  const k = deriveRelationshipKeys(phrase, 0, j);
  const card: CardV2 = {
    kind,
    revision: 0,
    key: k.pubkey,
    pairKa: k.kaPublicKey,
    relay: CARD_DEFAULT_RELAY,
    caps: Cap.chat | Cap.discovery,
    created: 29_000_000,
    ...(mike ? { ext: [{ tag: CardExt.mike, value: hexToBytes(await mikeKey(k.mikeSeed)) }] } : {}),
  };
  const signed = signCardV2(card, k.seed);
  return { card: readCardV2(signed)!, b64: cardB64(signed) };
};

/** a contact as the app keeps one: their latest card, and what yours said */
const contactFrom = (
  id: string,
  walletId: string,
  j: number,
  mine: { card: CardV2 },
  theirs: { card: CardV2; b64: string },
) => ({
  id,
  name: id,
  createdAt: 0,
  addresses: [],
  rel: { walletId, gen: 0, j },
  pairKa: theirs.card.pairKa,
  zid: theirs.card.key,
  cardV2: theirs.b64,
  given: {
    rev: 0,
    relay: CARD_DEFAULT_RELAY,
    caps: 0,
    ...(mikeKeyOf(mine.card) ? { mike: true as const } : {}),
  },
});

const secretOf = async (contact: ReturnType<typeof contactFrom>, phrase: string) =>
  bytesToHex(
    (await deriveContactRootSecrets([contact], phrase, contact.rel.walletId)).get(contact.id)!
      .secret,
  );

describe('pqContacts waits for its own switch', () => {
  test('the old all-experiments switch does not turn it on: a MIKE contact stays out', async () => {
    await localExtStorage.set('betaFeatures', true);
    await localExtStorage.set('experiments', {});
    const shown = await cardOf(PHRASE_A, 0, 'card', true);
    const answer = await cardOf(PHRASE_B, 3, 'answer', true);
    const onA = contactFrom('b-off', 'wa', 0, shown, answer);
    expect((await deriveContactRootSecrets([onA], PHRASE_A, 'wa')).has('b-off')).toBe(false);
  });
});

describe('discovery with pqContacts on', () => {
  beforeAll(() => localExtStorage.set('experiments', { pqContacts: true }));
  test('both people reach one hybrid secret from the cards they exchanged', async () => {
    const shown = await cardOf(PHRASE_A, 0, 'card', true);
    const answer = await cardOf(PHRASE_B, 3, 'answer', true);
    const onA = contactFrom('b-on-a', 'wa', 0, shown, answer);
    const onB = contactFrom('a-on-b', 'wb', 3, answer, shown);

    const [ab, ba] = [await secretOf(onA, PHRASE_A), await secretOf(onB, PHRASE_B)];
    expect(ab).toBe(ba);
    // a woken worker finds the MIKE work in session storage, not redone
    const held = (await sessionExtStorage.get('mikeShared')) ?? {};
    expect(Object.keys(held).length).toBeGreaterThanOrEqual(2);
    const a = deriveRelationshipKeys(PHRASE_A, 0, 0);
    expect(ab).not.toBe(bytesToHex(discoverySecret(a.kaSeed, answer.card.pairKa, a.xid, onA.zid)));
  });

  test('an update without the key moves both back to the same X25519 secret', async () => {
    const shown = await cardOf(PHRASE_A, 0, 'card', true);
    const answer = await cardOf(PHRASE_B, 3, 'answer', true);
    const update = await cardOf(PHRASE_A, 0, 'card', false);
    // B has A's update; A's own record says the card it gave had no key
    const onA = contactFrom('b-back', 'wa', 0, update, answer);
    const onB = contactFrom('a-back', 'wb', 3, answer, update);
    expect(await secretOf(onA, PHRASE_A)).toBe(await secretOf(onB, PHRASE_B));
  });

  test('one card without a MIKE key: both stay on the same X25519 secret', async () => {
    const shown = await cardOf(PHRASE_A, 0, 'card', true);
    const answer = await cardOf(PHRASE_B, 3, 'answer', false);
    const onA = contactFrom('b-on-a-2', 'wa', 0, shown, answer);
    const onB = contactFrom('a-on-b-2', 'wb', 3, answer, shown);
    expect(await secretOf(onA, PHRASE_A)).toBe(await secretOf(onB, PHRASE_B));
  });

  test('a card whose MIKE key is not a key fails closed for that contact only', async () => {
    const shown = await cardOf(PHRASE_A, 0, 'card', true);
    const b = deriveRelationshipKeys(PHRASE_B, 0, 3);
    const junk = signCardV2(
      {
        ...(await cardOf(PHRASE_B, 3, 'answer', false)).card,
        ext: [{ tag: CardExt.mike, value: new Uint8Array(96) }],
      },
      b.seed,
    );
    const bad = contactFrom('bad', 'wa', 0, shown, { card: readCardV2(junk)!, b64: cardB64(junk) });
    const plain = await cardOf(PHRASE_B, 4, 'answer', false);
    const ok = contactFrom('ok', 'wa', 1, await cardOf(PHRASE_A, 1, 'card', false), plain);
    const got = await deriveContactRootSecrets([bad, ok], PHRASE_A, 'wa');
    expect(got.has('bad')).toBe(false);
    expect(got.has('ok')).toBe(true);
  });
});
