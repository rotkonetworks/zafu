/**
 * The people relay service: the one place zafu reads and writes zirc rooms.
 * It runs in the service worker; screens only ask it things.
 *
 * The no-autoconnect contract (design-social 2.10), as code:
 *  - T1 `open()` (the person opened people): one catch-up pass over the rooms
 *    this wallet joined, each from where it last read (`Room.syncSince`).
 *  - T2 `watch(id)` (a thread is on screen, or someone waits on that room:
 *    people/keeper): that room every ROOM_POLL_MS, or every FAST_MS while
 *    someone waits on it (people/hurry).
 *  - T3 after T1, while a zafu window is open: the T1 pass every 5 minutes.
 *  - T4 `check()` ("check again"): the T1 pass, now.
 *  - sending: the write, now. A line that did not leave waits in its thread
 *    (sealed, in the vault) and is tried again, a fresh seal each time, on
 *    the next pass, the next tick of its thread, or when the device is back
 *    online, never while people is closed. It gives up after {@link RETENTION_MS}.
 * Catch-up reads oldest first, each room its share of {@link PASS_BUDGET},
 * the rooms on screen first, the rest in turn, so one busy room never starves
 * a quiet one. A relay sees one read per room per window: how long you were
 * away, and how many rooms you read, never which rooms belong together.
 * `close()` runs when the last zafu window closes: every timer stops and every
 * request in flight is aborted. There is no alarm, nothing runs at install,
 * unlock or worker start; at popup open only the rooms someone waits on are
 * read (an open code, a shared wallet filling or making keys), and a pass
 * with no rooms makes no request at all.
 *
 * Every relay is gated before the first byte: unless the `people-relay`
 * destination allows it, no transport is even built. Asking happens in the
 * screen that wanted the relay (the ask sheet lives in the UI realm), never
 * here.
 */

import { SEALED, sealedTextLimit, splitUtf8, type LineCodec } from './session';
import {
  ROOM_POLL_MS,
  Room,
  maxBodyBytes,
  type RoomIdentity,
  type RoomMessage,
} from '@zafu/zirc/room';
import {
  JAM_SLOT_DURATION,
  PRESENCE_EPOCH_SLOTS,
  presenceEpoch,
  type RelayTransport,
} from '@zafu/zid';
import { againBody, dueAgain, fromAgain, SEEN } from './delivery';
import { needsPq, securing } from './pair-pq';
import { pairShard } from './shard';
import { FAST_MS, hurried } from './hurry';
import { RELAY_NOT_ON, RELAY_OFF } from './protocol';
import {
  landed,
  mergeItems,
  threadKey,
  type PeopleRoom,
  type Thread,
  type ThreadItem,
} from './vault';

/** what the slot under a title says (design-social 5.0) */
export type PeopleSlot =
  | 'idle'
  | 'checking'
  | 'checked'
  | 'offline'
  | 'unreachable'
  | 'oversize'
  | 'needs-opt-in'
  | 'blocked'
  | 'locked';

export interface PeopleStatus {
  slot: PeopleSlot;
  /** ms */
  at: number;
}

/** whether a relay may be contacted: on, off until the person says yes, or blocked */
export type Gate = 'on' | 'ask' | 'blocked';

export interface PeopleDeps {
  readRooms: () => Promise<PeopleRoom[] | null>;
  writeRooms: (rooms: PeopleRoom[]) => Promise<boolean>;
  readThreads: () => Promise<Record<string, Thread> | null>;
  writeThreads: (threads: Record<string, Thread>) => Promise<boolean>;
  /** the wallet whose rooms are shown */
  walletId: () => Promise<string | undefined>;
  /** the derived key that speaks in this room */
  identity: (room: PeopleRoom) => Promise<RoomIdentity>;
  gate: (relay: string) => Promise<Gate>;
  /** a transport for one relay; its requests die with `signal` */
  transport: (relay: string, size: number, signal: AbortSignal) => RelayTransport;
  status: (s: PeopleStatus) => void | Promise<void>;
  online?: () => boolean;
  /** ms */
  now?: () => number;
  /** pair-room lines sealed by a session (people/session); without it lines go plain */
  lines?: LineCodec;
}

/** bodies starting with these are protocol records, never shown as chat */
export const PROTOCOL_PREFIX = /^z[gp]\d:/;

/**
 * What a room kind does with the protocol records a pass found. It returns a
 * patch, applied to the room as it is in the vault at that moment, so a pass
 * never writes back a stale copy over what another step changed meanwhile.
 */
export type RecordHandler = (
  room: PeopleRoom,
  records: RoomMessage[],
  api: PeopleApi,
) => Promise<((r: PeopleRoom) => PeopleRoom) | undefined>;

/** several handlers for one room kind, their patches applied in order */
export const chain =
  (...hs: (RecordHandler | undefined)[]): RecordHandler =>
  async (room, records, api) => {
    const ps: ((r: PeopleRoom) => PeopleRoom)[] = [];
    for (const h of hs) {
      const p = await h?.(room, records, api);
      if (p) {
        ps.push(p);
      }
    }
    return ps.length ? r => ps.reduce((x, p) => p(x), r) : undefined;
  };

export interface PeopleApi {
  send(roomId: string, body: string, kind?: 'msg' | 'action'): Promise<RoomMessage>;
  /** a protocol line into a room as this record would be, not as the vault keeps it */
  post(room: PeopleRoom, body: string): Promise<RoomMessage>;
  addRoom(room: PeopleRoom): Promise<void>;
  updateRoom(
    roomId: string,
    fn: (r: PeopleRoom) => PeopleRoom | undefined,
  ): Promise<PeopleRoom | undefined>;
  sync(roomId: string): Promise<PeopleSlot>;
  room(roomId: string): Promise<PeopleRoom | undefined>;
  /** this member's pubkey in a room */
  me(room: PeopleRoom): Promise<string>;
  /** this wallet's rooms */
  rooms(): Promise<PeopleRoom[]>;
  /** a line zafu writes into a room's thread (a `note`, never sent) */
  note(roomId: string, item: Pick<ThreadItem, 'hash' | 'body' | 'ts'>): Promise<void>;
  now(): number;
}

export { threadKey } from './vault';

/** a pass that threw: said in the worker's console, shown as "the relay did not answer" */
const unreadable = (e: unknown): 'unreachable' => {
  console.warn(
    '[people] a room could not be read:',
    e instanceof Error ? (e.stack ?? e.message) : String(e),
  );
  return 'unreachable';
};

/** catch-up, every 5 minutes after the person opened people (T3) */
export const T3_MS = 5 * 60_000;
/**
 * How long the relay keeps a room's records (pair, card and group scopes).
 * Catch-up reads back this far and an unsent line is tried this long; change
 * it here when the relay's retention changes.
 */
export const RETENTION_MS = 48 * 3600_000;
/** a line waiting on the post-quantum move looks again this soon */
const SECURING_MS = 5_000;
const WINDOW_MS = PRESENCE_EPOCH_SLOTS * JAM_SLOT_DURATION * 1000;
/** the windows the relay still holds */
export const RETENTION_WINDOWS = Math.floor(RETENTION_MS / WINDOW_MS);
/** one pass reads at most this many windows across all rooms */
export const PASS_BUDGET = 600;
/** a thread on screen reads at most this many windows a tick (6 h) */
export const TICK_WINDOWS = 72;

/** the first window a room still has to read: where it left off, within what the relay keeps */
export const startOf = (rec: Pick<PeopleRoom, 'since'>, current: number): number =>
  Math.max(rec.since ?? 0, current - RETENTION_WINDOWS + 1, 0);

/**
 * A budget shared out between rooms, in the order given: each takes what it
 * needs up to an equal share, and what a small one leaves goes round again.
 */
export const shares = (need: number[], budget: number): number[] => {
  const give = need.map(() => 0);
  let left = budget;
  let open = need.flatMap((n, i) => (n > 0 ? [i] : []));
  while (left > 0 && open.length) {
    const each = Math.max(1, Math.floor(left / open.length));
    for (const i of open) {
      const g = Math.min(each, need[i]! - give[i]!, left);
      give[i]! += g;
      left -= g;
    }
    open = open.filter(i => give[i]! < need[i]!);
  }
  return give;
};

/** the wait before an unsent line is tried again: 30 s, doubling, at most 30 minutes */
export const backoff = (tries: number): number => Math.min(30_000 * 2 ** (tries - 1), 30 * 60_000);

export class PeopleNeedsRelay extends Error {
  constructor(readonly gate: Exclude<Gate, 'on'>) {
    super(gate === 'blocked' ? RELAY_OFF : RELAY_NOT_ON);
  }
}

export const createPeopleService = (
  deps: PeopleDeps,
  handlers: Partial<Record<PeopleRoom['kind'], RecordHandler>> = {},
) => {
  const now = deps.now ?? (() => Date.now());
  interface Session {
    abort: AbortController;
    rooms: Map<string, { room: Room; me: string }>;
    t3?: ReturnType<typeof setInterval>;
    /** whose turn a pass starts with */
    turn: number;
    watches: Map<string, { timer?: ReturnType<typeof setTimeout>; n: number }>;
  }
  let session: Session | undefined;
  const busy = new Map<string, Promise<PeopleSlot>>();
  /** drafts being sent right now, by local id */
  const inFlight = new Set<string>();

  // every read-modify-write of the vault goes through one queue
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => undefined);
    return run;
  };

  const ensure = (): Session =>
    (session ??= { abort: new AbortController(), rooms: new Map(), watches: new Map(), turn: 0 });

  // the slot is written when it changes, or once a minute while it holds
  let said: PeopleStatus | undefined;
  const status = (slot: PeopleSlot) => {
    if (said?.slot === slot && now() - said.at < 60_000) {
      return;
    }
    said = { slot, at: now() };
    return deps.status(said);
  };

  const mine = async (): Promise<PeopleRoom[] | null> => {
    const [rooms, wallet] = await Promise.all([deps.readRooms(), deps.walletId()]);
    return rooms && rooms.filter(r => r.walletId === wallet);
  };

  const findRoom = async (roomId: string): Promise<PeopleRoom | undefined> =>
    (await mine())?.find(r => r.id === roomId);

  const updateRoom: PeopleApi['updateRoom'] = (roomId, fn) =>
    serial(async () => {
      const [rooms, wallet] = await Promise.all([deps.readRooms(), deps.walletId()]);
      if (!rooms) {
        return undefined;
      }
      const i = rooms.findIndex(r => r.id === roomId && r.walletId === wallet);
      const next = i < 0 ? undefined : fn(rooms[i]!);
      if (i < 0) {
        return undefined;
      }
      // the same room back: nothing changed, nothing to write
      if (next === rooms[i]) {
        return next;
      }
      if (next) {
        rooms[i] = next;
      } else {
        rooms.splice(i, 1);
      }
      await deps.writeRooms(rooms);
      return next;
    });

  const addRoom: PeopleApi['addRoom'] = room =>
    serial(async () => {
      const rooms = (await deps.readRooms()) ?? [];
      await deps.writeRooms([
        ...rooms.filter(r => !(r.id === room.id && r.walletId === room.walletId)),
        room,
      ]);
    });

  const writeItems = (room: PeopleRoom, fn: (t: Thread | undefined) => Thread) =>
    serial(async () => {
      const threads = await deps.readThreads();
      if (threads) {
        threads[threadKey(room)] = fn(threads[threadKey(room)]);
        await deps.writeThreads(threads);
      }
    });

  /** the Room for a vault record, built once per session; never before the gate */
  const roomFor = async (rec: PeopleRoom) => {
    const s = ensure();
    // a room that moved to a new secret is a new Room
    const key = `${threadKey(rec)}:${rec.secret}`;
    const cached = s.rooms.get(key);
    if (cached) {
      return cached;
    }
    const gate = await deps.gate(rec.relay);
    if (gate !== 'on') {
      throw new PeopleNeedsRelay(gate);
    }
    const identity = await deps.identity(rec);
    const room = new Room(
      { ...identity, name: rec.nick ?? identity.name },
      {
        appScope: rec.appScope,
        // a sealed room's coordinate comes from its secret; the name is a label
        channel: '#zafu',
        roomSecret: hexBytes(rec.secret),
        relay: deps.transport(rec.relay, rec.size, s.abort.signal),
        plaintextBytes: rec.size,
        // a door's mailbox moves each window too: its secret is only the code's number
        ...(rec.kind !== 'group' ? { shardFor: pairShard(rec.secret) } : {}),
        now: () => Math.floor(now() / 1000),
        ...(rec.head ? { head: rec.head } : {}),
        ...(rec.heads ? { heads: rec.heads } : {}),
      },
    );
    const made = { room, me: identity.pubkey };
    s.rooms.set(key, made);
    return made;
  };

  const toItem = (m: RoomMessage, me: string): ThreadItem => ({
    hash: m.hash,
    author: m.author,
    name: m.name,
    body: m.body,
    ts: m.ts,
    seq: m.seq,
    epoch: m.epoch,
    kind: m.kind === 'action' ? 'action' : 'msg',
    mine: m.author === me,
  });

  const syncOne = async (rec: PeopleRoom, slice: number): Promise<PeopleSlot> => {
    if (deps.online && !deps.online()) {
      return 'offline';
    }
    let made: { room: Room; me: string };
    try {
      made = await roomFor(rec);
    } catch (e) {
      if (e instanceof PeopleNeedsRelay) {
        return e.gate === 'blocked' ? 'blocked' : 'needs-opt-in';
      }
      throw e;
    }
    const { room, me } = made;
    const current = room.currentEpoch();
    const from = startOf(rec, current);
    const until = Math.min(current, from + slice - 1);
    const res = await room.syncSince(from, RETENTION_WINDOWS, until);
    if (session?.abort.signal.aborted) {
      return 'idle';
    }
    const unreachable = res.dropped.some(d => d.kind === 'unreachable');
    const oversize = res.dropped.some(d => d.kind === 'oversize');
    const msgs = res.messages.filter(m => m.kind !== 'dm');
    // a pair room has two voices: a line signed by anyone else is not theirs
    const voices = rec.kind === 'pair' && rec.pair?.peer ? [me, rec.pair.peer] : undefined;
    // a room that seals takes only sealed lines of theirs from then on: no one talks it
    // back down, and a line they wrote before it sealed still shows
    const sealedAt = rec.pair?.ratcheted ? (rec.pair.ratchetedAt ?? 0) : Infinity;
    const plainOk = (m: { ts: number }) => m.ts < sealedAt;
    const opened = deps.lines
      ? await deps.lines.open(rec, msgs, me, updateRoom)
      : { items: [], out: [] };
    for (const body of opened.out) {
      await publish(rec, body, 'action');
    }
    const chat = msgs
      .filter(
        m =>
          rec.kind !== 'card' &&
          !PROTOCOL_PREFIX.test(m.body) &&
          !m.body.startsWith(SEALED) &&
          (!voices || voices.includes(m.author)) &&
          (plainOk(m) || m.author === me),
      )
      .map(m => toItem(m, me))
      // a line of theirs said again, filed under the first one (yours are already here)
      .concat(
        voices
          ? msgs
              .filter(m => m.author !== me && voices.includes(m.author))
              .flatMap(m => fromAgain(m, me) ?? [])
              .filter(plainOk)
          : [],
      )
      .concat(opened.items);
    if (chat.length) {
      // only lines new to this thread settle drafts: the window still filling is read again each tick
      await writeItems(rec, t => {
        const known = new Set(t?.items.map(i => i.hash));
        return landed(
          mergeItems(t, chat),
          chat.filter(c => !known.has(c.hash)),
        );
      });
    }
    const handle = handlers[rec.kind];
    const proto = msgs.filter(m => PROTOCOL_PREFIX.test(m.body));
    // a pair room moving to post-quantum hears every line: any of theirs in the new room says they moved
    const moving = needsPq(rec);
    // a card's room is not a conversation: nothing in it is ever shown as chat
    const patch =
      handle && (proto.length || moving)
        ? await handle(rec, moving ? msgs : proto, api)
        : undefined;
    const head = room.chainHead();
    const heads = room.authorHeads();
    const fork = res.forks.at(-1);
    const forked = fork ? { author: fork.author, seq: fork.seq, at: now() } : undefined;
    // a window that failed is read again next time, and so is the one still filling
    const failed = res.dropped.flatMap(d =>
      d.kind === 'unreachable' ? [Number(d.hash.slice('window:'.length))] : [],
    );
    const since = failed.length ? Math.min(...failed) : until < current ? until + 1 : current;
    // a room that moved to a new secret in this pass reads its new room from the start
    await updateRoom(rec.id, r =>
      r.secret !== rec.secret
        ? r
        : { ...(patch ? patch(r) : r), head, heads, since, ...(forked ? { forked } : {}) },
    );
    return unreachable ? 'unreachable' : oversize ? 'oversize' : 'checked';
  };

  /** one room, never two passes over it at once */
  const sync = (roomId: string, slice = TICK_WINDOWS): Promise<PeopleSlot> => {
    const running = busy.get(roomId);
    if (running) {
      return running;
    }
    const run = (async () => {
      const rec = await findRoom(roomId);
      return rec ? syncOne(rec, slice) : ('idle' as const);
    })().finally(() => busy.delete(roomId));
    busy.set(roomId, run);
    return run;
  };

  /** the rooms a pass reads: joined ones and doors still open, those on screen first, the rest in turn */
  const live = (rooms: PeopleRoom[], s: Session) => {
    const all = rooms.filter(r => r.joined || (r.kind === 'door' && (r.until ?? 0) > now()));
    const shown = all.filter(r => s.watches.has(r.id));
    const rest = all.filter(r => !s.watches.has(r.id));
    const k = rest.length ? s.turn++ % rest.length : 0;
    return [...shown, ...rest.slice(k), ...rest.slice(0, k)];
  };

  const WORST: PeopleSlot[] = [
    'locked',
    'blocked',
    'needs-opt-in',
    'offline',
    'unreachable',
    'oversize',
    'checked',
    'idle',
  ];

  /** T1, T3 and T4: every live room its share of the budget, then the lines waiting to leave */
  const pass = async (): Promise<PeopleSlot> => {
    const rooms = await mine();
    if (!rooms) {
      await status('locked');
      return 'locked';
    }
    const todo = live(rooms, ensure());
    if (!todo.length) {
      return 'idle';
    }
    await status('checking');
    const current = presenceEpoch(Math.floor(now() / 1000));
    const give = shares(
      todo.map(r => current - startOf(r, current) + 1),
      PASS_BUDGET,
    );
    const slots: PeopleSlot[] = [];
    for (const [i, rec] of todo.entries()) {
      if (!session) {
        break;
      }
      if (give[i]) {
        slots.push(await sync(rec.id, give[i]).catch(unreadable));
      }
    }
    await flush().catch(() => undefined);
    const slot = WORST.find(s => slots.includes(s)) ?? 'checked';
    await status(slot);
    return slot;
  };

  /** one write, sealed for this moment's window: a second call is a fresh record */
  const publish = async (rec: PeopleRoom, body: string, kind: 'msg' | 'action') => {
    const { room, me } = await roomFor(rec);
    const sent = await room.send(body, { kind });
    // a write into a room this record moved away from keeps the record's own head
    await updateRoom(rec.id, r => (r.secret === rec.secret ? { ...r, head: room.chainHead() } : r));
    return { sent, item: toItem(sent, me) };
  };

  const send: PeopleApi['send'] = async (roomId, body, kind = 'msg') => {
    const rec = await findRoom(roomId);
    if (!rec) {
      throw new Error('no such room');
    }
    const { sent, item } = await publish(rec, body, kind);
    if (!PROTOCOL_PREFIX.test(body)) {
      await writeItems(rec, t => mergeItems(t, [item]));
    }
    return sent;
  };

  /**
   * One try at a line of yours. It leaves as a fresh record (this window,
   * this clock, a new seal), since the relay and every reader refuse an old
   * one replayed; the draft keeps its local id, so the thread shows it once.
   */
  const attempt = async (rec: PeopleRoom, draft: ThreadItem): Promise<'sent' | PeopleSlot> => {
    const local = draft.local!;
    inFlight.add(local);
    const settle = (fn: (i: ThreadItem) => ThreadItem) =>
      writeItems(rec, t =>
        mergeItems(
          { read: t?.read ?? 0, items: (t?.items ?? []).filter(i => i.local !== local) },
          (t?.items ?? []).filter(i => i.local === local).map(fn),
        ),
      );
    try {
      if (securing(rec)) {
        // nothing leaves on the first secret once both speak post-quantum: it waits for the move
        await settle(i => ({ ...i, status: 'waiting', next: now() + SECURING_MS }));
        return 'checked';
      }
      // sealed when it leaves, not when it was written: a line written before the room
      // sealed is sealed too. Its bytes are kept at once, so every later try sends them again
      let wires = draft.wires;
      if (!wires && deps.lines && (await deps.lines.seals(rec))) {
        const kind = draft.kind === 'action' ? 'action' : 'msg';
        const sealed = await deps.lines.seal(rec, kind, draft.body, updateRoom);
        if (!sealed.length) {
          // their devices are not known yet: it waits, never goes plain
          await settle(i => ({ ...i, status: 'waiting', next: now() + SECURING_MS }));
          return 'checked';
        }
        wires = sealed;
        await settle(i => ({ ...i, wires: sealed }));
      }
      const kind = draft.kind === 'action' ? 'action' : 'msg';
      const { item } = await publish(rec, wires?.[0] ?? draft.body, kind);
      for (const w of wires?.slice(1) ?? []) {
        await publish(rec, w, kind);
      }
      // a sealed line is kept as you wrote it, and its bytes for the next say-again
      await settle(() => (wires ? { ...item, body: draft.body, kind: draft.kind, wires } : item));
      return 'sent';
    } catch (e) {
      const refused = e instanceof PeopleNeedsRelay;
      const tries = (draft.tries ?? 0) + 1;
      const late = now() - draft.ts * 1000 >= RETENTION_MS;
      await settle(i =>
        refused || late
          ? { ...i, status: 'failed', tries: undefined, next: undefined }
          : { ...i, status: 'waiting', tries, next: now() + backoff(tries) },
      );
      if (refused) {
        return e.gate === 'blocked' ? 'blocked' : 'needs-opt-in';
      }
      return 'unreachable';
    } finally {
      inFlight.delete(local);
    }
  };

  /** the lines waiting to leave (one room, or all), each once its wait is over; only while people is open */
  const flush = async (only?: string): Promise<void> => {
    if (!session || (deps.online && !deps.online())) {
      return;
    }
    const [rooms, threads] = await Promise.all([mine(), deps.readThreads()]);
    for (const rec of rooms ?? []) {
      if (only && rec.id !== only) {
        continue;
      }
      for (const it of threads?.[threadKey(rec)]?.items ?? []) {
        if (!session) {
          return;
        }
        if (!it.local || it.status === 'failed' || inFlight.has(it.local)) {
          continue;
        }
        if (now() - it.ts * 1000 >= RETENTION_MS) {
          await writeItems(rec, t => ({
            read: t?.read ?? 0,
            items: (t?.items ?? []).map(i =>
              i.local === it.local
                ? { ...i, status: 'failed' as const, tries: undefined, next: undefined }
                : i,
            ),
          }));
        } else if ((it.next ?? 0) <= now()) {
          await attempt(rec, it);
        }
      }
      // your lines said again before the relay lets them go (people/delivery)
      if (rec.kind === 'pair' && rec.joined && !securing(rec)) {
        const items = threads?.[threadKey(rec)]?.items ?? [];
        for (const it of dueAgain(items, rec.pair?.seen?.upTo ?? 0, now())) {
          if (!session) {
            return;
          }
          // a sealed line goes again as the same bytes; a plain one never into a room that seals
          if (rec.pair?.ratcheted && !it.wires) {
            continue;
          }
          try {
            for (const body of it.wires ?? [againBody(it)]) {
              await publish(rec, body, 'action');
            }
          } catch {
            break;
          }
          const at = now();
          await writeItems(rec, t => ({
            read: t?.read ?? 0,
            items: (t?.items ?? []).map(i => (i.hash === it.hash ? { ...i, posted: at } : i)),
          }));
        }
      }
    }
  };

  /**
   * One line of yours, drafted at once (shown as sending) and sent. "Try again"
   * sends the same line under the same local id, its clock started over, and
   * the same sealed bytes when it was sealed: never the same words under a new key.
   */
  const draftAndSend = async (
    rec: PeopleRoom,
    kind: 'msg' | 'action',
    body: string,
    retry?: string,
  ): Promise<'sent' | PeopleSlot> => {
    const local = retry ?? crypto.randomUUID();
    const before = retry
      ? (await deps.readThreads())?.[threadKey(rec)]?.items.find(i => i.local === retry)
      : undefined;
    const draft: ThreadItem = {
      hash: '',
      local,
      author: '',
      name: rec.nick ?? '',
      body,
      ts: Math.floor(now() / 1000),
      epoch: 0,
      kind,
      mine: true,
      status: 'sending',
      ...(before?.wires && before.body === body ? { wires: before.wires } : {}),
    };
    inFlight.add(local);
    await writeItems(rec, t =>
      mergeItems({ read: t?.read ?? 0, items: (t?.items ?? []).filter(i => i.local !== local) }, [
        draft,
      ]),
    );
    return attempt(rec, draft);
  };

  const api: PeopleApi = {
    send,
    post: async (rec, body) => (await publish(rec, body, 'action')).sent,
    addRoom,
    updateRoom,
    sync: id => sync(id),
    room: id => findRoom(id),
    me: async room => (await deps.identity(room)).pubkey,
    rooms: async () => (await mine()) ?? [],
    note: async (roomId, n) => {
      const rec = await findRoom(roomId);
      if (rec) {
        const item: ThreadItem = { ...n, author: '', name: '', epoch: 0, kind: 'note', mine: true };
        await writeItems(rec, t => mergeItems(t, [item]));
      }
    },
    now,
  };

  /**
   * Read a room that is not kept here, once, with a key of the caller's
   * choosing: a card's room before you answer it. From `since` (an epoch),
   * as far back as the relay keeps; never before the gate.
   */
  const readOnce = async (
    rec: PeopleRoom,
    identity: RoomIdentity,
    since: number,
  ): Promise<RoomMessage[]> => {
    const gate = await deps.gate(rec.relay);
    if (gate !== 'on') {
      throw new PeopleNeedsRelay(gate);
    }
    const room = new Room(identity, {
      appScope: rec.appScope,
      channel: '#zafu',
      roomSecret: hexBytes(rec.secret),
      relay: deps.transport(rec.relay, rec.size, ensure().abort.signal),
      plaintextBytes: rec.size,
      shardFor: pairShard(rec.secret),
      now: () => Math.floor(now() / 1000),
    });
    const res = await room.syncSince(since, RETENTION_WINDOWS);
    if (res.dropped.some(d => d.kind === 'unreachable')) {
      throw new Error('the relay is not answering');
    }
    return res.messages.filter(m => m.kind !== 'dm');
  };

  return {
    api,
    /** T1: the person opened people */
    open: async (): Promise<PeopleSlot> => {
      const s = ensure();
      s.t3 ??= setInterval(() => void pass().catch(() => undefined), T3_MS);
      return pass();
    },
    /** T4: "check again" */
    check: (): Promise<PeopleSlot> => {
      ensure();
      return pass();
    },
    /** T2: a room is on screen or waited on. Returns the stop. */
    watch: (roomId: string): (() => void) => {
      const s = ensure();
      const w = s.watches.get(roomId);
      if (w) {
        w.n++;
      } else {
        const entry: { timer?: ReturnType<typeof setTimeout>; n: number } = { n: 1 };
        s.watches.set(roomId, entry);
        // what the screen shows comes from its own room's reads too
        const tick = async () => {
          await sync(roomId)
            .then(
              slot => slot !== 'idle' && status(slot),
              (e: unknown) => status(unreadable(e)),
            )
            .then(() => flush(roomId))
            .catch(() => undefined);
          if (session?.watches.get(roomId) === entry) {
            const fast = hurried((await mine().catch(() => null)) ?? [], now()).has(roomId);
            entry.timer = setTimeout(() => void tick(), fast ? FAST_MS : ROOM_POLL_MS);
          }
        };
        void tick();
      }
      return () => {
        const cur = session?.watches.get(roomId);
        if (cur && --cur.n <= 0) {
          clearTimeout(cur.timer);
          session?.watches.delete(roomId);
        }
      };
    },
    /** a line typed in a thread: shown at once as "sending", then on the relay */
    say: async (roomId: string, text: string, retry?: string): Promise<'sent' | PeopleSlot> => {
      const rec = await findRoom(roomId);
      if (!rec) {
        return 'idle';
      }
      // not allowed yet: nothing is drafted, the screen asks and says it again
      const gate = await deps.gate(rec.relay);
      if (gate !== 'on') {
        return gate === 'blocked' ? 'blocked' : 'needs-opt-in';
      }
      const nick = /^\/nick\s+(\S{1,24})$/.exec(text.trim());
      if (nick) {
        // your name in this room from the next line on; the room is rebuilt to carry it
        await updateRoom(roomId, r => ({ ...r, nick: nick[1] }));
        session?.rooms.delete(`${threadKey(rec)}:${rec.secret}`);
        return 'sent';
      }
      const action = text.startsWith('/me ');
      const kind = action ? 'action' : 'msg';
      const whole = action ? text.slice(4) : text;
      // a sealed line holds less than a plain one: a longer one goes as several, in order
      const seals = !!deps.lines && (await deps.lines.seals(rec));
      const parts =
        seals && !retry
          ? splitUtf8(whole, sealedTextLimit(maxBodyBytes(rec.nick ?? '', '', 5, rec.size)))
          : [whole];
      let said: 'sent' | PeopleSlot = 'sent';
      for (const body of parts) {
        said = await draftAndSend(rec, kind, body, retry);
      }
      return said;
    },
    /** mark a thread read up to now */
    /**
     * The thread was seen. Written only when something in it was unread: a
     * screen marks read on every change, and a write that changes nothing
     * is still a change, so each one would ask for the next.
     */
    read: (roomId: string) =>
      findRoom(roomId)
        .then(
          rec =>
            rec &&
            serial(async () => {
              const threads = await deps.readThreads();
              const t = threads?.[threadKey(rec)];
              const seen = t?.read ?? 0;
              if (!threads || !t?.items.some(i => !i.mine && i.ts > seen)) {
                return;
              }
              // a peer's clock ahead of ours must not leave its line unread forever
              const read = Math.max(Math.floor(now() / 1000), ...t.items.map(i => i.ts));
              threads[threadKey(rec)] = { ...t, read };
              await deps.writeThreads(threads);
              return read;
            }),
        )
        .then(async read => {
          const rec = await findRoom(roomId);
          // with read receipts on in this chat, they learn you read up to here (people/delivery)
          if (read && rec?.kind === 'pair' && rec.pair?.receipts && session) {
            await publish(rec, `${SEEN}${read}`, 'action').catch(() => undefined);
          }
        }),
    /** the last zafu window closed: stop everything, abort what is in flight */
    close: () => {
      if (!session) {
        return;
      }
      session.abort.abort();
      clearInterval(session.t3);
      for (const w of session.watches.values()) {
        clearTimeout(w.timer);
      }
      session = undefined;
    },
    get active() {
      return !!session;
    },
    readOnce,
    /** the device is back online: the lines waiting to leave, now */
    flush: () => flush(),
    /** the session's abort signal: requests made for this session die with it */
    signal: (): AbortSignal => ensure().abort.signal,
    /** resolves when no room is being read (tests) */
    settled: () => Promise.all([...busy.values()]).then(() => undefined),
  };
};

export type PeopleService = ReturnType<typeof createPeopleService>;

/** the body limit in a room of this size, for a nick */
export const bodyLimit = (size: number, nick = '00000000'): number =>
  maxBodyBytes(nick, '', undefined, size);

const hexBytes = (hex: string): Uint8Array =>
  Uint8Array.from(hex.match(/../g) ?? [], b => parseInt(b, 16));
