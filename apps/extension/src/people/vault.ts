/**
 * What the people relay keeps on this device: the rooms you are in (their
 * secrets, where they live, your chain head and how far you have read) and a
 * cache of their messages. Both are sealed at rest with the session key, like
 * contacts and memos, and both go into the encrypted personal-data backup,
 * the messages capped at {@link THREAD_CAP} per thread (founder answer 3).
 *
 * Nothing secret about a room KEY is ever stored: it is derived from the seed
 * and `(gen, genesis id)` (or `(gen, j)` for a pair room) each time.
 */

import type { RatchetState } from '@zafu/pq';
import { localExtStorage } from '@repo/storage-chrome/local';
import { sessionExtStorage } from '@repo/storage-chrome/session';
import type { LocalStorageState } from '@repo/storage-chrome/local';
import type { ChannelGenesis, ChannelRecord } from '@zafu/zirc';
import type { AuthorHead } from '@zafu/zirc/room';
import type { MemoDoorRead } from './memo-door';
import type { Deal, FrostRoom } from './frost-room';
import type { DoorWire } from './door';
import type { Genesis } from '@zafu/zirc/leaderless';
import { readEncrypted, writeEncrypted } from '../state/encrypted-storage';

export type PeopleRoomKind = 'group' | 'door' | 'pair' | 'card' | 'connect';

/** a group's roster as the founder wrote it: who is in, by room pubkey */
export interface GroupMember {
  /** room pubkey, hex */
  key: string;
  name: string;
  /** X-Wing public key (hex), what an invite to them is sealed to */
  sealKey?: string;
  at: number;
}

/** one record a door's mailbox held (people/door), as this device read it */
export interface DoorHeard {
  from: string;
  /** author clock, seconds */
  at: number;
  wire: DoorWire;
}

/**
 * A door (people/door): an inviter's, answering whoever types its words, or
 * a joiner's, waiting for an answer. Its mailbox is public; what is secret
 * here is the code and the joiner's seed, sealed with the rest of the vault.
 */
export interface DoorState {
  code: string;
  role: 'host' | 'join';
  /** the inviter's salt for this code */
  salt?: string;
  /** a joiner: its run id */
  jid?: string;
  /** the seed its SPAKE2 runs are rebuilt from (the founder's: one per run, see door runSeed) */
  seed?: string;
  /** a joiner: the salts it has spoken to, and those it confirmed its words to */
  sent?: string[];
  confirmed?: string[];
  heard: DoorHeard[];
  /** the inviter: its room key, the invite's owner */
  owner?: string;
  /** the inviter: whom it answered, with the run's verify words and its own SPAKE2 message */
  answered?: { jid: string; words: string; at: number; x?: string }[];
  /** the inviter: the one run this code let in; the code is spent */
  admitted?: string;
  /** a joiner: the answer said the words differ */
  wrong?: boolean;
  /** a joiner: the code had already let someone else in */
  used?: boolean;
  /** a joiner: the group it opened, and the verify words */
  G?: string;
  words?: string;
  /** the inviter: the run it let in, as a transcript hash, and that run's key (for the joiner's proof) */
  th?: string;
  mk?: string;
  /** the inviter: the one join it co-signed with this code, kept before the signature left */
  cosigned?: string;
}

export interface PeopleRoom {
  /** `g:<G>` a group, `d:<G>:<salt>` one of its codes, `d:<jid>` a door you typed, `p:<personId>` a pair room, `c:<key>` a card's room, `i:<h>` an introduction */
  id: string;
  walletId: string;
  kind: PeopleRoomKind;
  /** the group's name, or the person's */
  name: string;
  appScope: string;
  /** 32-byte room secret, hex */
  secret: string;
  /** fixed plaintext size of every entry in this room */
  size: number;
  /** relay base url */
  relay: string;
  /** which derived key speaks here: a room key `(gen, G)` or a relationship `(gen, j)` */
  signer: { gen: number; G?: string; j?: number };
  /** your name in this room (`/nick`), a user setting, so it is backed up */
  nick?: string;
  head?: { seq: number; hash: string };
  /** everyone else's chain heads as this device read them (zirc followHeads) */
  heads?: Record<string, AuthorHead>;
  /** the next window to read (`Room.syncSince`); the current one is read again */
  since?: number;
  /** false while you only asked to join */
  joined: boolean;
  createdAt: number;
  /** a door closes at this time (ms) */
  until?: number;
  /** a door's code and what its mailbox said */
  door?: DoorState;
  /** groups */
  group?: {
    G: string;
    /** the room pubkey of whoever made it */
    founder: string;
    /** true when this wallet made it */
    mine: boolean;
    members: GroupMember[];
    /** a shared wallet: its seals and seats, from its genesis */
    want?: { k: number; n: number };
    /** a leaderless group (#110): its genesis. A group an older zafu made has none. */
    g?: Genesis;
    /** X-Wing keys members said (`ask`): what a new room secret is sealed to */
    seals?: Record<string, string>;
    /** a rotation this device proposed: the new secret, until it binds */
    next?: { rot: string; secret: string };
    /** seats this device last said hello for */
    told?: number;
    /** a rotation bound without you: you are no longer in it */
    gone?: boolean;
    /** a group an older zafu made: its roster log as far as it verifies from genesis */
    log?: { genesis: ChannelGenesis; records: ChannelRecord[] };
    /** what members call themselves, as the founder last posted it */
    names?: Record<string, string>;
    /** a deal group's terms, founder side: what its shared wallet is for */
    deal?: Deal;
    /**
     * members' falconed keys, the first each announced (people/group-pq): from
     * then on their records must be falconed-signed
     */
    pq?: Record<string, string>;
    /** when (author seconds) each pinned key was said: their short signatures count only before */
    pqAt?: Record<string, number>;
    /** when (this device, ms) each pin was learned: grandfathering near the pin needs to have seen it first */
    pqSeen?: Record<string, number>;
    /** the room (by id) this device last said its own falconed key in, and when (ms) */
    pqSaid?: { room: string; at: number };
    /** when we last said the heads we hold, and which (group-heads) */
    hdSaid?: { room: string; at: number; digest: string };
    /**
     * Members whose chain another member holds a different record for at a
     * seq we saw: they signed two versions and the relay showed each of us
     * one (or the one who said so is lying). The first per member stays,
     * and it is said under their name in the group.
     */
    split?: Record<string, { seq: number; by: string; at: number }>;
    /** members seen with two different falconed keys: pinned to neither */
    pqConflict?: string[];
  };
  /**
   * a card's room (people/cards): where the answer to a card you showed lands,
   * or (answerer side) where you posted yours. Readable by whoever holds the card.
   */
  card?: CardRoom;
  /** an introduction an app made (people/connect): where the two cards meet */
  connect?: ConnectState;
  /** shared wallets made in this room: the FROST messages read so far (people/frost-room) */
  frost?: FrostRoom;
  /**
   * what this device signed in this room (by room id), kept before it left:
   * the roster per genesis, the rotation, and the upgrade (people/lx)
   */
  signed?: { room: string; r?: Record<string, string>; rot?: string; up?: string };
  /** removals this member said "not now" to, by rotation id */
  notNow?: string[];
  /** pair rooms */
  pair?: {
    personId: string;
    /** the peer's inception key, hex, once known */
    peer?: string;
    /** waiting for them to answer a memo invite */
    waiting?: boolean;
    /** the card their answer carried, until the screen saves it on the contact */
    card?: PairCard;
    /**
     * answers to your memo invite you have not confirmed: anyone who can read
     * that memo can answer, so none of them becomes the person until you say
     * which one is them (or it carries the key you already hold for them)
     */
    answers?: PairCard[];
    /** v2: their latest verified card, base64url, and when they confirmed holding yours */
    v2?: {
      latest?: string;
      confirmed?: number;
      confirmDue?: boolean;
      closed?: number;
      /** a newer card that changes their name or network: kept until you say yes */
      pending?: string;
      /** the revision you said no to; an older or equal one is never asked again */
      declined?: number;
    };
    /** they asked you into a deal group (people/deal): its code and name */
    deal?: { code: string; group: string; at: number };
    /** the move to a post-quantum secret (people/pair-pq): the box, when a key or box last went, they moved too, the window it moved in */
    pq?: { box?: string; at?: number; ok?: boolean; from?: number };
    /** their MIKE key, when the room was first keyed with X25519 and MIKE (people/pair-mike) */
    mike?: string;
    /** read receipts in this chat, off by default (people/delivery) */
    receipts?: boolean;
    /** what they said they read: everything up to `upTo`, said at `at` (seconds) */
    seen?: { upTo: number; at: number };
    /** the session ratchets with each other device (people/session): this device only, never backed up */
    ratchets?: Record<string, RatchetState>;
    /** the devices said in this room, theirs and yours, by id: key and when last said (seconds) */
    devices?: Record<string, { key: string; at: number; mine: boolean }>;
    /** seconds: when this device last said its key here */
    devAt?: number;
    /** seconds, by device: when a new session was last offered to it */
    hellos?: Record<string, number>;
    /** this room seals its lines, for good: a plain line of theirs is not shown */
    ratcheted?: boolean;
    /** seconds: when it began to, so their plain lines from before still show */
    ratchetedAt?: number;
  };
}

/** an introduction (people/connect), as this side keeps it */
export interface ConnectState {
  /** the site that introduced you */
  origin: string;
  /** their site key there: what the app calls them by */
  peer: string;
  /** card: you show the card; answer: you answer theirs */
  role: 'card' | 'answer';
  /** the person is saved under this id */
  contactId: string;
  /** waiting: nothing yet; card: a card is in the room; done: the pair room is made */
  state: 'waiting' | 'card' | 'done';
  /** answer side: their card, until the page answers it */
  card?: string;
  /** ms */
  at: number;
}

export interface CardRoom {
  /** the signed card, base64url */
  bytes: string;
  /** true: you made this card; false: it is theirs and you answered it */
  mine: boolean;
  /** the person who answers it is saved under this id (your address for them is derived from it) */
  contactId: string;
  /** ms */
  shown: number;
  copied?: number;
  shared?: number;
  /**
   * waiting: watched for answers; answered: you chose one; cancelling: the
   * signed close has not left yet (retried); cancelled: it did
   */
  state: 'waiting' | 'answered' | 'cancelling' | 'cancelled';
  /** answers that verified, until you choose one: none becomes the person by itself */
  answers?: CardAnswer[];
  /** answer keys you said were not the person; never offered again */
  dismissed?: string[];
  /** the answer you chose, base64url */
  answer?: string;
  /** ms: you compared the seal before saving them */
  checked?: number;
  /** a card shown for an introduction: its answer is the person the app named, taken by itself */
  introduced?: { origin: string; peer: string; name?: string };
  /** how the answer came */
  via?: 'relay' | 'memo';
  /** answered by memo: the block it was mined in */
  height?: number;
  /** ms */
  at?: number;
}

/** one verified answer to a card you showed */
export interface CardAnswer {
  /** the answer card, base64url */
  b64: string;
  via: 'relay' | 'memo';
  /** came in a box only you open (or a shielded memo); false: an older zafu sent it plain */
  sealed: boolean;
  /** ms */
  at: number;
  height?: number;
}

/** what an answering card says about the person on the other side */
export interface PairCard {
  zid: string;
  pairKa: string;
  address: string;
  name: string;
}

export interface ThreadItem {
  /** record hash, the dedupe key ('' while sending) */
  hash: string;
  author: string;
  name: string;
  body: string;
  /** author clock, seconds */
  ts: number;
  /** the author's record number in this room: orders their lines within a second */
  seq?: number;
  epoch: number;
  /** 'note': a line zafu writes about the relationship (people/cards `Note`) */
  kind: 'msg' | 'action' | 'note';
  mine: boolean;
  /** a line of yours not on the relay yet: in flight, waiting for the next try, or given up */
  status?: 'sending' | 'waiting' | 'failed';
  /** local id of an item not yet on the relay; it keeps it across every try */
  local?: string;
  /** tries so far, and when the next may run (ms) */
  tries?: number;
  next?: number;
  /** ms a line of yours last went to the relay, when it went again (people/delivery) */
  posted?: number;
  /** a line of yours sealed for each device (people/session): the same bytes on every try */
  wires?: string[];
}

export interface Thread {
  items: ThreadItem[];
  /** seconds: items at or before this are read */
  read: number;
}

/** a thread is one room seen from one wallet */
export const threadKey = (room: Pick<PeopleRoom, 'walletId' | 'id'>): string =>
  `${room.walletId}/${room.id}`;

/** relay history kept per thread, here and in the backup */
export const THREAD_CAP = 500;

const ROOMS_KEY = 'peopleRooms' as keyof LocalStorageState;
const THREADS_KEY = 'peopleThreads' as keyof LocalStorageState;

/** null when locked */
export const readRooms = async (): Promise<PeopleRoom[] | null> => {
  if (!(await sessionExtStorage.get('passwordKey'))) {
    return null;
  }
  const v = await readEncrypted<unknown>(localExtStorage, sessionExtStorage, ROOMS_KEY);
  return Array.isArray(v) ? (v as PeopleRoom[]) : [];
};

export const writeRooms = (rooms: PeopleRoom[]): Promise<boolean> =>
  writeEncrypted(localExtStorage, sessionExtStorage, ROOMS_KEY, rooms);

/** null when locked */
export const readThreads = async (): Promise<Record<string, Thread> | null> => {
  if (!(await sessionExtStorage.get('passwordKey'))) {
    return null;
  }
  const v = await readEncrypted<unknown>(localExtStorage, sessionExtStorage, THREADS_KEY);
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Thread>) : {};
};

export const writeThreads = (threads: Record<string, Thread>): Promise<boolean> =>
  writeEncrypted(localExtStorage, sessionExtStorage, THREADS_KEY, threads);

export interface StoredInvite {
  /** the memo's txid: one invite per memo */
  id: string;
  walletId: string;
  network: 'zcash' | 'penumbra';
  /** ms */
  at: number;
  /** the memo's own return address, when it had one */
  from?: string;
  read: MemoDoorRead;
  state: 'open' | 'declined' | 'accepted';
}

const INVITES_KEY = 'peopleInvites' as keyof LocalStorageState;

export const readInvites = async (): Promise<StoredInvite[]> => {
  const v = await readEncrypted<unknown>(localExtStorage, sessionExtStorage, INVITES_KEY);
  return Array.isArray(v) ? (v as StoredInvite[]) : [];
};

export const writeInvites = (all: StoredInvite[]) =>
  writeEncrypted(localExtStorage, sessionExtStorage, INVITES_KEY, all);

export const PEOPLE_STORAGE_KEYS = [ROOMS_KEY, THREADS_KEY] as const;

const cmp = (a = '', b = '') => (a < b ? -1 : a > b ? 1 : 0);

/** by time; lines of one author in the same second in the order they wrote them */
const order = (a: ThreadItem, b: ThreadItem) =>
  a.ts - b.ts || cmp(a.author, b.author) || (a.seq ?? 0) - (b.seq ?? 0) || cmp(a.hash, b.hash);

/** fold arrived records into a thread: dedupe by hash, oldest first, capped */
export const mergeItems = (thread: Thread | undefined, items: ThreadItem[]): Thread => {
  const byHash = new Map<string, ThreadItem>();
  const pending: ThreadItem[] = [];
  for (const it of [...(thread?.items ?? []), ...items]) {
    if (it.hash) {
      byHash.set(it.hash, it);
    } else {
      pending.push(it);
    }
  }
  return {
    read: thread?.read ?? 0,
    items: [...byHash.values(), ...pending].sort(order).slice(-THREAD_CAP),
  };
};

/**
 * Lines of yours that arrived from the relay take the place of the drafts
 * they were: a send whose answer was lost did land, so it is not sent again.
 * One arrived line settles one draft with the same words, drafted no later.
 */
export const landed = (thread: Thread, arrived: ThreadItem[]): Thread => {
  const left = arrived.filter(a => a.mine);
  if (!left.length) {
    return thread;
  }
  const items = thread.items.filter(i => {
    if (!i.local) {
      return true;
    }
    const k = left.findIndex(a => a.body === i.body && a.kind === i.kind && a.ts >= i.ts);
    return k < 0 || (left.splice(k, 1), false);
  });
  return items.length === thread.items.length ? thread : { ...thread, items };
};

/**
 * A group's lines from the people on its roster, and yours. Holding the room
 * secret is what lets someone write, and every holder can; the roster is who
 * the founder put on it. Filtered when shown, not when stored, so a member's
 * early lines appear as soon as their `+v` arrives instead of being lost. A
 * pair room, or anything that is not a group, is returned as it is.
 */
export const onRoster = (room: PeopleRoom | undefined, t?: Thread): Thread | undefined => {
  const g = room?.kind === 'group' ? room.group : undefined;
  if (!t || !g) {
    return t;
  }
  const voiced = new Set([g.founder, ...g.members.map(m => m.key)]);
  const items = t.items.filter(i => i.mine || voiced.has(i.author));
  return items.length === t.items.length ? t : { ...t, items };
};

/** unread: other people's lines after `read` */
export const unreadOf = (t?: Thread): number =>
  t ? t.items.filter(i => !i.mine && i.ts > t.read).length : 0;

// -- backup ----------------------------------------------------------------

/**
 * A room as a backup keeps it: never the session state of this device (an
 * old copy restored would use a key again), nor what this device said or
 * learned of devices, so a restored install is a new device that says itself.
 */
export const withoutRatchet = (r: PeopleRoom): PeopleRoom =>
  r.pair
    ? {
        ...r,
        pair: {
          ...r.pair,
          ratchets: undefined,
          devices: undefined,
          devAt: undefined,
          hellos: undefined,
        },
      }
    : r;

export interface PeopleBackup {
  rooms: PeopleRoom[];
  threads: Record<string, Thread>;
}

export const readPeopleBackup = async (): Promise<PeopleBackup | undefined> => {
  const [rooms, threads] = [await readRooms(), await readThreads()];
  if (!rooms?.length) {
    return undefined;
  }
  return {
    // a ceremony's round secrets stay on this device; its saved seat has its own backup.
    // A door lives an hour and holds a code: it is never backed up.
    // A session's ratchet stays here too: an old copy restored would use a key again.
    rooms: rooms.flatMap(r =>
      r.kind === 'door'
        ? []
        : [withoutRatchet(r.frost?.mine ? { ...r, frost: { ...r.frost, mine: undefined } } : r)],
    ),
    threads: Object.fromEntries(
      Object.entries(threads ?? {}).map(([id, t]) => [
        id,
        { read: t.read, items: t.items.filter(i => i.hash).slice(-THREAD_CAP) },
      ]),
    ),
  };
};

const isRoom = (r: unknown): r is PeopleRoom => {
  const x = r as PeopleRoom;
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.walletId === 'string' &&
    typeof x.secret === 'string' &&
    typeof x.relay === 'string' &&
    typeof x.appScope === 'string'
  );
};

/** merge a backup's rooms (by id) and messages (by hash) into what is here */
export const restorePeopleBackup = async (
  raw: unknown,
  mode: 'merge' | 'replace',
): Promise<number> => {
  const b = raw as Partial<PeopleBackup> | undefined;
  const rooms = Array.isArray(b?.rooms) ? b.rooms.filter(isRoom) : [];
  if (!rooms.length) {
    return 0;
  }
  const hereRooms = mode === 'replace' ? [] : ((await readRooms()) ?? []);
  const hereThreads = mode === 'replace' ? {} : ((await readThreads()) ?? {});
  const ids = new Set(hereRooms.map(r => r.id + r.walletId));
  const added = rooms.filter(r => !ids.has(r.id + r.walletId));
  const threads = { ...hereThreads };
  for (const [id, t] of Object.entries(b?.threads ?? {})) {
    if (t && Array.isArray(t.items)) {
      const merged = mergeItems(threads[id], t.items);
      threads[id] = { ...merged, read: Math.max(merged.read, Number(t.read) || 0) };
    }
  }
  await writeRooms([...hereRooms, ...added]);
  await writeThreads(threads);
  return added.length;
};

/** a removed wallet's rooms, messages and memo invites go with it */
export const purgePeople = async (walletId: string): Promise<void> => {
  const [rooms, threads] = [await readRooms(), await readThreads()];
  const invites = await readInvites();
  if (invites.some(i => i.walletId === walletId)) {
    await writeInvites(invites.filter(i => i.walletId !== walletId));
  }
  if (rooms) {
    await writeRooms(rooms.filter(r => r.walletId !== walletId));
  }
  if (threads) {
    await writeThreads(
      Object.fromEntries(Object.entries(threads).filter(([k]) => !k.startsWith(`${walletId}/`))),
    );
  }
};
