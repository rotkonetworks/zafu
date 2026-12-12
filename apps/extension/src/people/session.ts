/**
 * Sessions in pair rooms (ZID spec section 6): your lines sealed by the
 * triple ratchet (@zafu/pq ratchet) inside the room's records, so a line
 * read today cannot be read from what is taken later, and a device that was
 * taken stops being able to read once you both speak again.
 *
 * A room seals once its secret is post-quantum (moved to X-Wing, or keyed
 * with MIKE: the handshake builds on it) and their card says `Cap.session`
 * while yours does (the pqSessions experiment). From then on it always
 * seals (`pair.ratcheted`, backed up), and a plain line of theirs is not
 * shown: no one can talk the room back down.
 *
 * The ratchet state (`pair.ratchet`) stays on this device, never in a backup:
 * an old copy restored would use a key again. A restored device starts a
 * new session, and says hello when it meets a line it cannot open, so the
 * other side moves too.
 *
 * Wire: `zs1:` + base64url(line). The line's text is one kind byte
 * (m: line, a: action, h: hello, never shown) and the words.
 */

import { sha256 } from '@noble/hashes/sha2';
import { concatBytes, hexToBytes } from '@noble/hashes/utils';
import { emptyRatchet, openLine, sealLine, SEAL_OVERHEAD, type RatchetStatics } from '@zafu/pq';
import { Cap, cardB64, fromB64url, readCardV2 } from '@repo/wallet/networks/zcash/card-v2';
import type { RoomMessage } from '@zafu/zirc/room';
import { xidOf, type RelationshipKeys } from '../state/identity';
import type { PeopleApi } from './service';
import type { PeopleRoom, ThreadItem } from './vault';

export const SEALED = 'zs1:';

type LineKind = 'msg' | 'action' | 'hello';
const KIND_BYTE: Record<LineKind, number> = { msg: 0x6d, action: 0x61, hello: 0x68 };
const enc = new TextEncoder();
const dec = new TextDecoder();

/** the most text a sealed line holds in a room whose records hold `bodyChars` */
export const sealedTextLimit = (bodyChars: number): number =>
  Math.floor(((bodyChars - SEALED.length) * 3) / 4) - SEAL_OVERHEAD - 1;

const theirCard = (room: PeopleRoom) => {
  try {
    return readCardV2(fromB64url(room.pair?.v2?.latest ?? ''));
  } catch {
    return undefined;
  }
};

/** seconds between hellos to lines this device cannot open */
const HELLO_EVERY = 600;

/**
 * The room's ratchet; a room that sealed before but has none came back from a
 * backup, so its new state refuses handshakes from before now.
 */
const stateOf = (r: PeopleRoom, now: number) =>
  r.pair?.ratchet ?? emptyRatchet(r.pair?.ratcheted ? now : 0);

/** the room's secret is post-quantum: what a session's handshake builds on */
const pqRoot = (room: PeopleRoom) => !!room.pair?.pq?.box || !!room.pair?.mike;

/** this room seals your lines: it did before, or both of you speak sessions now */
export const sealsIn = (room: PeopleRoom, on: boolean): boolean =>
  room.kind === 'pair' &&
  !!room.pair?.peer &&
  pqRoot(room) &&
  (!!room.pair.ratcheted || (on && ((theirCard(room)?.caps ?? 0) & Cap.session) !== 0));

type Keys = Pick<RelationshipKeys, 'kaSeed' | 'kaPublicKey' | 'xid'>;

/** what both sides hold for this room: its secret, both pair keys, both identities in order */
export const staticsOf = (room: PeopleRoom, keys: Keys): RatchetStatics | undefined => {
  const peerKa = theirCard(room)?.pairKa;
  const peer = room.pair?.peer;
  if (!peerKa || !peer) {
    return undefined;
  }
  const sides = [
    [keys.xid, keys.kaPublicKey],
    [xidOf(peer), peerKa],
  ].sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
  return {
    root: hexToBytes(room.secret),
    myKa: keys.kaSeed,
    peerKa: hexToBytes(peerKa),
    bind: sha256(
      concatBytes(enc.encode('zafu-pair-session-v1'), ...sides.flat().map(h => hexToBytes(h))),
    ),
  };
};

export interface SessionDeps {
  relKeys: (walletId: string, gen: number, j: number) => Promise<RelationshipKeys>;
  /** the pqSessions experiment, now */
  on: () => Promise<boolean>;
  rand?: (n: number) => Uint8Array;
  /** ms */
  now?: () => number;
}

/** what the people service asks of a room's lines */
export interface LineCodec {
  seals: (room: PeopleRoom) => Promise<boolean>;
  /** seal one line; the room's ratchet moves and is stored before this returns */
  seal: (
    room: PeopleRoom,
    kind: LineKind,
    text: string,
    update: PeopleApi['updateRoom'],
  ) => Promise<string>;
  /** their sealed lines among these records, opened; `hello` when one could not be */
  open: (
    room: PeopleRoom,
    records: RoomMessage[],
    me: string,
    update: PeopleApi['updateRoom'],
  ) => Promise<{ items: ThreadItem[]; hello: boolean }>;
}

export const createSessions = (deps: SessionDeps): LineCodec => {
  const rand = deps.rand ?? ((n: number) => crypto.getRandomValues(new Uint8Array(n)));
  const now = () => Math.floor((deps.now ?? Date.now)() / 1000);
  const keysOf = (room: PeopleRoom) =>
    room.signer.j === undefined
      ? Promise.reject(new Error('a pair room without a relationship'))
      : deps.relKeys(room.walletId, room.signer.gen, room.signer.j);

  return {
    seals: async room => sealsIn(room, await deps.on()),

    seal: async (room, kind, text, update) => {
      const keys = await keysOf(room);
      let wire: Uint8Array | undefined;
      // inside the room's one writer: two lines at once never take the same key
      await update(room.id, r => {
        const st = staticsOf(r, keys);
        if (!st || r.secret !== room.secret) {
          return r;
        }
        const out = sealLine(
          stateOf(r, now()),
          st,
          concatBytes(new Uint8Array([KIND_BYTE[kind]]), enc.encode(text)),
          { rand, now },
        );
        wire = out.wire;
        return { ...r, pair: { ...r.pair!, ratchet: out.state, ratcheted: true } };
      });
      if (!wire) {
        throw new Error('this room cannot seal a line right now');
      }
      return SEALED + cardB64(wire);
    },

    open: async (room, records, me, update) => {
      const peer = room.pair?.peer;
      const sealed = records.filter(m => m.author === peer && m.body.startsWith(SEALED));
      if (!sealed.length) {
        return { items: [], hello: false };
      }
      const keys = await keysOf(room);
      const items: ThreadItem[] = [];
      let lost = false;
      let started = false;
      let hello = false;
      await update(room.id, r => {
        const st = staticsOf(r, keys);
        if (!st || r.secret !== room.secret) {
          return r;
        }
        let state = stateOf(r, now());
        let opened = false;
        for (const m of sealed) {
          let wire: Uint8Array;
          try {
            wire = fromB64url(m.body.slice(SEALED.length));
          } catch {
            continue;
          }
          const out = openLine(state, st, wire, now());
          if (!out.ok) {
            lost ||= out.why === 'unknown' || out.why === 'stale';
            continue;
          }
          state = out.state;
          opened = true;
          started ||= out.started;
          const kind = out.plaintext[0];
          if (kind === KIND_BYTE.msg || kind === KIND_BYTE.action) {
            items.push({
              hash: m.hash,
              author: m.author,
              name: m.name,
              body: dec.decode(out.plaintext.slice(1)),
              ts: m.ts,
              epoch: m.epoch,
              kind: kind === KIND_BYTE.action ? 'action' : 'msg',
              mine: m.author === me,
            });
          }
        }
        // their session started here: answer, so its first chain turns. Lines from a session
        // this device never had (restored): start one of ours, at most every HELLO_EVERY
        const due = now() - (r.pair?.helloAt ?? 0) >= HELLO_EVERY;
        hello = started || (lost && !opened && due);
        if (!opened && !hello) {
          return r;
        }
        return {
          ...r,
          pair: {
            ...r.pair!,
            ...(opened ? { ratchet: state, ratcheted: true } : {}),
            ...(hello ? { helloAt: now() } : {}),
          },
        };
      });
      return { items, hello };
    },
  };
};
