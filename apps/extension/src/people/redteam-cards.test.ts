/**
 * REDTEAM: card layer + downgrade rules. The forger holds a person's ed25519
 * inception seed (what a quantum computer recovers) but never the falconed
 * seed. Every `expect` states the SOUND behaviour, so a failure is a finding.
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import type { RelayTransport } from '@zafu/zid';
import {
  CARD_PQ_CLOSED,
  CARD_DEFAULT_RELAY,
  Cap,
  CardExt,
  falconedKeyOf,
  setCardPqVerifier,
  answersOf,
  cardB64,
  signCardV2,
  type CardV2,
} from '@repo/wallet/networks/zcash/card-v2';
import * as falconedWasm from '@repo/falconed-wasm';

vi.mock('@repo/falconed-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/falconed-wasm')>();
  const wasm = readFileSync(
    fileURLToPath(
      new URL('../../../../packages/falconed-wasm/falconed_wasm_bg.wasm', import.meta.url),
    ),
  );
  return { ...m, default: () => Promise.resolve(m.initSync({ module: wasm })) };
});

import { Room, GROUP_ROOM_PLAINTEXT_BYTES } from '@zafu/zirc/room';
import { deriveRelationshipKeys } from '../state/identity';
import { signCard } from './sign-card';
import { falconedPublicKey } from '../state/falconed';
import { createPeopleService } from './service';
import {
  CARD_BODY,
  updateKind,
  createCards,
  cardRoomId,
  cardRoomSecret,
  readB64Card,
} from './cards';
import { PAIR_SCOPE } from './pairs';
import { pairShard } from './shard';
import { identityOf } from './keys';
import { roomPqOf } from './room-pq';
import { pairId } from './protocol';
import type { PeopleRoom, Thread } from './vault';

const ALICE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BOB = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

const board = () => {
  const coords = new Map<string, Map<string, Uint8Array>>();
  return (): RelayTransport =>
    ({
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
    }) as RelayTransport;
};

const base = (phrase: string, j: number, o: Partial<CardV2> = {}): CardV2 => {
  const k = deriveRelationshipKeys(phrase, 0, j);
  return {
    kind: 'card',
    revision: 0,
    key: k.pubkey,
    pairKa: k.kaPublicKey,
    zcash: '11'.repeat(43),
    relay: CARD_DEFAULT_RELAY,
    caps: Cap.chat | Cap.mailbox | Cap.sealed,
    created: 29_000_000,
    ...o,
  };
};
/** signed by the inception key alone: all an ed25519 forger can make */
const plain = (phrase: string, j: number, o: Partial<CardV2> = {}) =>
  cardB64(signCardV2(base(phrase, j, o), deriveRelationshipKeys(phrase, 0, j).seed));
/** signed by both, as an honest pqContacts zafu does */
const pq = async (phrase: string, j: number, o: Partial<CardV2> = {}) =>
  cardB64(await signCard(base(phrase, j, o), deriveRelationshipKeys(phrase, 0, j), true));

const person = (
  walletId: string,
  phrase: string,
  transport: () => RelayTransport,
  clock: { t: number },
) => {
  let rooms: PeopleRoom[] = [];
  let threads: Record<string, Thread> = {};
  const cache = new Map<string, ReturnType<typeof deriveRelationshipKeys>>();
  const relKeys = async (_w: string, gen: number, j: number) => {
    const k = cache.get(`${gen}/${j}`) ?? deriveRelationshipKeys(phrase, gen, j);
    cache.set(`${gen}/${j}`, k);
    return k;
  };
  const cards = createCards({
    walletId: async () => walletId,
    relKeys,
    gate: async () => 'on',
    now: () => clock.t,
  });
  const service = createPeopleService(
    {
      readRooms: async () => structuredClone(rooms),
      writeRooms: async r => ((rooms = structuredClone(r)), true),
      readThreads: async () => structuredClone(threads),
      writeThreads: async t => ((threads = structuredClone(t)), true),
      walletId: async () => walletId,
      identity: async room => {
        const k = await relKeys(walletId, room.signer.gen, room.signer.j!);
        return identityOf(k, roomPqOf(room, k));
      },
      gate: async () => 'on',
      transport,
      status: () => undefined,
      now: () => clock.t,
    },
    cards.handlers,
  );
  return {
    service,
    op: (name: keyof typeof cards.ops, r: Record<string, unknown>) => cards.ops[name](r, service),
    room: (id: string) => rooms.find(r => r.id === id),
  };
};

/** alice shows `aCard`, bob answers with `bAnswer`, alice chooses, bob reads the confirmation */
const meet = async (aCard: string, bAnswer: string) => {
  const transport = board();
  const clock = { t: Date.UTC(2026, 9, 4, 12) };
  const alice = person('wa', ALICE, transport, clock);
  const bob = person('wb', BOB, transport, clock);
  const aKey = readB64Card(aCard)!.key;
  await alice.op('card-open', { card: aCard, contactId: 'ken-id', gen: 0, j: 0 });
  await bob.op('card-answer', { theirs: aCard, answer: bAnswer, contactId: 'a-id', gen: 0, j: 3 });
  clock.t += 60_000;
  await alice.service.open();
  await alice.op('card-choose', { roomId: cardRoomId(aKey), key: readB64Card(bAnswer)!.key });
  clock.t += 60_000;
  await bob.service.check();
  return { alice, bob, clock, transport, aKey, pairB: () => bob.room(pairId('a-id'))?.pair };
};

describe('redteam: cards', () => {
  test('F2 verifier unset: a card with the right falconed key and 730 junk bytes reads, and replaces the pay-to address', async () => {
    const real = await pq(ALICE, 0);
    const key = hexToBytes(falconedKeyOf(readB64Card(real)!)!);
    const forged = plain(ALICE, 0, {
      kind: 'update',
      revision: 1,
      zcash: '66'.repeat(43), // the forger's address
      ext: [
        { tag: CardExt.falconedKey, value: key },
        { tag: CardExt.falconedSig, value: new Uint8Array(730).fill(0x41) },
      ],
    });
    // pqContacts on, falconed still loading or failed to: the verifier is closed (state/falconed `syncCardPq`)
    setCardPqVerifier(CARD_PQ_CLOSED);
    const got = readB64Card(forged);
    // observed: it reads, and the downgrade rule calls it an ordinary update
    expect(got && updateKind(readB64Card(real)!, got)).not.toBe('kept');
    // SOUND: a card that claims a falconed signature nobody could check is not read
    expect(got).toBeNull();
  });

  test("CHAIN (0x05/64-byte record + F2 + F3): ed25519 forger with the pair-room secret replaces a pinned peer's card, then un-pins them", async () => {
    await falconedPublicKey(new Uint8Array(32));
    setCardPqVerifier(falconedWasm.falconedVerify);
    const aCard = await pq(ALICE, 0);
    const aKey = readB64Card(aCard)!.key;
    const { bob, clock, transport, pairB } = await meet(
      aCard,
      await pq(BOB, 3, { kind: 'answer', answers: answersOf(aKey) }),
    );
    const bobKeys = deriveRelationshipKeys(BOB, 0, 3);
    expect(roomPqOf(bob.room(pairId('a-id'))!, bobKeys)).toBeDefined(); // alice is pinned
    const fKey = hexToBytes(falconedKeyOf(readB64Card(aCard)!)!);

    // the forger: alice's ed25519 seed (never her falconed seed) and the room secret
    const aliceEd = deriveRelationshipKeys(ALICE, 0, 0);
    const secret = bob.room(pairId('a-id'))!.secret;
    const { ed25519 } = await import('@noble/curves/ed25519');
    const edOnly = async (d: Uint8Array) => bytesToHex(ed25519.sign(d, aliceEd.seed));
    const forgerRoom = (long: boolean) =>
      new Room(
        {
          pubkey: aliceEd.pubkey,
          name: 'x',
          sign: edOnly,
          ...(long ? { signLong: edOnly } : {}),
          verify: async () => true,
        },
        {
          appScope: PAIR_SCOPE,
          channel: '#zafu',
          roomSecret: hexToBytes(secret),
          relay: transport(),
          plaintextBytes: GROUP_ROOM_PLAINTEXT_BYTES,
          shardFor: pairShard(secret),
          now: () => Math.floor(clock.t / 1000),
        },
      );
    try {
      // step 1: bob's realm has no verifier yet (worker start, or the wasm did not load)
      setCardPqVerifier(undefined);
      const junk = plain(ALICE, 0, {
        kind: 'update',
        revision: 7,
        zcash: '66'.repeat(43),
        ext: [
          { tag: CardExt.falconedKey, value: fKey },
          { tag: CardExt.falconedSig, value: new Uint8Array(730).fill(0x41) },
        ],
      });
      // an hour on: the honest cards are behind bob's read cursor
      clock.t += 3600_000;
      await bob.service.check();
      clock.t += 600_000;
      await forgerRoom(true).send(CARD_BODY + junk, 'action'); // 0x05 record, 64-byte signature
      clock.t += 60_000;
      await bob.service.check();
      const step1 = pairB()?.v2?.latest === junk;

      // step 2: the verifier arrives. `latest` no longer reads: no pin, and no downgrade rule
      setCardPqVerifier(falconedWasm.falconedVerify);
      const unpinned = roomPqOf(bob.room(pairId('a-id'))!, bobKeys) === undefined;
      const bare = plain(ALICE, 0, { kind: 'update', revision: 8, zcash: '77'.repeat(43) });
      clock.t += 1200_000;
      await bob.service.check();
      clock.t += 600_000;
      // (the worker's cached Room still refuses 0x04 from alice until it restarts, so 0x05/64 again)
      await forgerRoom(true).send(CARD_BODY + bare, 'action'); // a card with no falconed key at all
      clock.t += 60_000;
      await bob.service.check();
      const step2 = pairB()?.v2?.latest === bare;
      // SOUND: none of the three
      expect({ step1, unpinned, step2 }).toEqual({ step1: false, unpinned: false, step2: false });
    } finally {
      setCardPqVerifier(undefined);
    }
  });

  test('F3 a junk-signed card kept while the verifier was unset un-pins the peer once it is set', async () => {
    await falconedPublicKey(new Uint8Array(32));
    const real = await pq(ALICE, 0);
    const key = hexToBytes(falconedKeyOf(readB64Card(real)!)!);
    const forged = plain(ALICE, 0, {
      kind: 'update',
      revision: 1,
      zcash: '66'.repeat(43),
      ext: [
        { tag: CardExt.falconedKey, value: key },
        { tag: CardExt.falconedSig, value: new Uint8Array(730).fill(0x41) },
      ],
    });
    const room = (latest: string) =>
      ({
        id: 'p',
        walletId: 'w',
        kind: 'pair',
        name: '',
        appScope: PAIR_SCOPE,
        secret: '00',
        size: 4096,
        relay: CARD_DEFAULT_RELAY,
        signer: { gen: 0, j: 3 },
        joined: true,
        createdAt: 0,
        pair: { personId: 'a', peer: readB64Card(real)!.key, v2: { latest } },
      }) as never;
    const me = deriveRelationshipKeys(BOB, 0, 3);
    setCardPqVerifier(falconedWasm.falconedVerify);
    try {
      expect(roomPqOf(room(real), me)).toBeDefined();
      // SOUND: the pin survives whatever `latest` holds. Observed: gone, the room is classical again
      expect(roomPqOf(room(forged), me)).toBeDefined();
    } finally {
      setCardPqVerifier(undefined);
    }
  });

  test('F4 a held (pending) card from before the pin is adopted after it: falconed dropped, real updates shadowed', async () => {
    await falconedPublicKey(new Uint8Array(32));
    const { alice, bob, clock, pairB } = await meet(
      plain(ALICE, 0),
      plain(BOB, 3, { kind: 'answer', answers: answersOf(readB64Card(plain(ALICE, 0))!.key) }),
    );
    // forger, before alice ever had a falconed key: a high-revision rename, ed25519 only
    const planted = plain(ALICE, 0, { kind: 'update', revision: 60000, name: 'alice' });
    await alice.op('card-send', { contactId: 'ken-id', card: planted });
    clock.t += 60_000;
    await bob.service.check();
    expect(pairB()?.v2?.pending).toBe(planted);

    setCardPqVerifier(falconedWasm.falconedVerify);
    try {
      // alice turns pqContacts on: her next card carries and is signed by falconed
      const upgraded = await pq(ALICE, 0, { kind: 'update', revision: 1 });
      await alice.op('card-send', { contactId: 'ken-id', card: upgraded });
      clock.t += 60_000;
      await bob.service.check();
      expect(pairB()?.v2?.latest).toBe(upgraded);
      expect(roomPqOf(bob.room(pairId('a-id'))!, deriveRelationshipKeys(BOB, 0, 3))).toBeDefined();

      // bob taps yes on the name change that has been waiting
      await bob.op('card-adopt', { contactId: 'a-id', yes: true });
      const latest = readB64Card(pairB()?.v2?.latest)!;
      // SOUND: once pinned, nothing without that falconed key becomes `latest`
      expect(falconedKeyOf(latest)).toBe(falconedKeyOf(readB64Card(upgraded)!));
      expect(roomPqOf(bob.room(pairId('a-id'))!, deriveRelationshipKeys(BOB, 0, 3))).toBeDefined();
    } finally {
      setCardPqVerifier(undefined);
    }
  });

  test('F5 a falconed card is cancelled for everyone by an ed25519-only close (card room, verifier on)', async () => {
    await falconedPublicKey(new Uint8Array(32));
    setCardPqVerifier(falconedWasm.falconedVerify);
    try {
      const transport = board();
      const clock = { t: Date.UTC(2026, 9, 4, 12) };
      const alice = person('wa', ALICE, transport, clock);
      const bob = person('wb', BOB, transport, clock);
      const aCard = await pq(ALICE, 0);
      const a = readB64Card(aCard)!;
      await alice.op('card-open', { card: aCard, contactId: 'ken-id', gen: 0, j: 0 });
      // forger: holds the link (so the room secret) and alice's ed25519 seed only
      const secret = cardRoomSecret(a.key, a.pairKa);
      const forger = new Room(identityOf(deriveRelationshipKeys(ALICE, 0, 0)), {
        appScope: PAIR_SCOPE,
        channel: '#zafu',
        roomSecret: hexToBytes(secret),
        relay: transport(),
        plaintextBytes: GROUP_ROOM_PLAINTEXT_BYTES,
        shardFor: pairShard(secret),
        now: () => Math.floor(clock.t / 1000),
      });
      const close = plain(ALICE, 0, { kind: 'close', revision: 1, caps: 0, zcash: undefined });
      await forger.send(CARD_BODY + close, 'action');
      const bAnswer = await pq(BOB, 3, { kind: 'answer', answers: answersOf(a.key) });
      // SOUND: a close for a falconed card needs the falconed key; the answer goes through
      await expect(
        bob.op('card-answer', { theirs: aCard, answer: bAnswer, contactId: 'a-id', gen: 0, j: 3 }),
      ).resolves.toBeDefined();
    } finally {
      setCardPqVerifier(undefined);
    }
  });
});
