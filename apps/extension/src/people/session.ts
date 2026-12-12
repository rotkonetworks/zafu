/**
 * Sessions in pair rooms (ZID spec section 6): your lines sealed by the
 * triple ratchet (@zafu/pq ratchet) inside the room's records, so a line
 * read today cannot be read from what is taken later, and a device that was
 * taken stops being able to read once you both speak again.
 *
 * A room seals once its secret is post-quantum (moved to X-Wing, or keyed
 * with MIKE: the handshake builds on it) and their card says `Cap.session`
 * while yours does (the pqSessions experiment). From then on it always
 * seals (`pair.ratcheted`, backed up), and a plain line of theirs written
 * after that is not shown: no one can talk the room back down.
 *
 * Devices. Each install has a secret of its own (never in a backup), and
 * from it a key per relationship, so two people cannot tell they talk to
 * the same device. A device says its key in the pair room (`zp2:dev:`, again
 * every {@link ANNOUNCE_EVERY}); one not heard from in {@link DEVICE_TTL} is
 * left out. There is a session per pair of devices, theirs and your own
 * others, and a line goes once to each: `zs2:` + base64url(to ‖ from ‖ line),
 * so your other devices read what you said. A line waits until their devices
 * are known.
 *
 * The ratchets (`pair.ratchets`) stay on this device, never in a backup: an
 * old copy restored would use a key again. A restored device is a new device
 * with a fresh state; lines of a session it cannot open start a new one.
 *
 * The line's text is one kind byte (m: line, a: action, h: hello, never
 * shown) and the words.
 */

import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, concatBytes, hexToBytes } from '@noble/hashes/utils';
import {
  emptyRatchet,
  openLine,
  sealLine,
  SEAL_OVERHEAD,
  type RatchetState,
  type RatchetStatics,
} from '@zafu/pq';
import { Cap, cardB64, fromB64url, readCardV2 } from '@repo/wallet/networks/zcash/card-v2';
import type { RoomMessage } from '@zafu/zirc/room';
import { xidOf, type RelationshipKeys } from '../state/identity';
import { securing } from './pair-pq';
import type { PeopleApi } from './service';
import type { PeopleRoom, ThreadItem } from './vault';

export const SEALED = 'zs2:';
export const DEVICE = 'zp2:dev:';

/** a device says its key again before the relay lets the last one go */
const ANNOUNCE_EVERY = 20 * 3600;
/** a device not heard from in this long is not sent to */
const DEVICE_TTL = 14 * 24 * 3600;
/** seconds between new sessions offered to a device whose lines do not open here */
const HELLO_EVERY = 600;
/** devices kept per side, the most recently heard: a line is sealed once for each */
const MAX_DEVICES = 4;
const ID = 8;

type LineKind = 'msg' | 'action' | 'hello';
const KIND_BYTE: Record<LineKind, number> = { msg: 0x6d, action: 0x61, hello: 0x68 };
const enc = new TextEncoder();
const dec = new TextDecoder();

/** the most text a sealed line holds in a room whose records hold `bodyChars` */
export const sealedTextLimit = (bodyChars: number): number =>
  Math.floor(((bodyChars - SEALED.length) * 3) / 4) - 2 * ID - SEAL_OVERHEAD - 1;

/** text in parts of at most `max` UTF-8 bytes, never splitting a character */
export const splitUtf8 = (text: string, max: number): string[] => {
  const parts: string[] = [];
  let part = '';
  let size = 0;
  for (const ch of text) {
    const n = enc.encode(ch).length;
    if (size + n > max && part) {
      parts.push(part);
      part = '';
      size = 0;
    }
    part += ch;
    size += n;
  }
  return part || !parts.length ? [...parts, part] : parts;
};

const theirCard = (room: PeopleRoom) => {
  try {
    return readCardV2(fromB64url(room.pair?.v2?.latest ?? ''));
  } catch {
    return undefined;
  }
};

/** the room seals from now on; when it began, so a plain line of theirs from before still shows */
const sealedSince = (r: PeopleRoom, now: number) => ({
  ratcheted: true as const,
  ratchetedAt: r.pair?.ratchetedAt ?? now,
});

/** the room's secret is post-quantum: what a session's handshake builds on */
const pqRoot = (room: PeopleRoom) => !!room.pair?.pq?.box || !!room.pair?.mike;

/**
 * This room seals your lines: it did before, their devices are already here
 * (so a device of yours with the switch off joins in rather than writing
 * lines they would not show), or both of you speak sessions now. Never while
 * a move to X-Wing is due: the secret a handshake builds on would change
 * under it.
 */
export const sealsIn = (room: PeopleRoom, on: boolean): boolean =>
  room.kind === 'pair' &&
  !!room.pair?.peer &&
  pqRoot(room) &&
  !securing(room) &&
  (!!room.pair.ratcheted ||
    Object.values(room.pair.devices ?? {}).some(d => !d.mine) ||
    (on && ((theirCard(room)?.caps ?? 0) & Cap.session) !== 0));

const idOf = (key: Uint8Array) => bytesToHex(sha256(key).slice(0, ID));

/** this device in one relationship: its key, from the install's secret, never the same twice */
export const deviceKeyOf = (
  installSecret: Uint8Array,
  walletId: string,
  gen: number,
  j: number,
): { id: string; priv: Uint8Array; pub: string } => {
  const priv = hkdf(
    sha256,
    installSecret,
    enc.encode('zafu-device-v1'),
    enc.encode(`${walletId}\0${gen}\0${j}`),
    32,
  );
  const pub = x25519.getPublicKey(priv);
  return { id: idOf(pub), priv, pub: bytesToHex(pub) };
};

type Keys = Pick<RelationshipKeys, 'kaSeed' | 'kaPublicKey' | 'xid'>;
interface Device {
  id: string;
  priv: Uint8Array;
  pub: string;
}
type Known = NonNullable<NonNullable<PeopleRoom['pair']>['devices']>;

/**
 * What two devices hold for their session: the room's secret with both
 * relationships' long-lived X25519 (computed from a private key, never only
 * what is stored), their device keys, and both identities and devices in order.
 */
const staticsOf = (
  room: PeopleRoom,
  keys: Keys,
  me: Device,
  other: { id: string; key: string; mine: boolean },
): RatchetStatics | undefined => {
  const peerKa = other.mine ? keys.kaPublicKey : theirCard(room)?.pairKa;
  const peer = room.pair?.peer;
  if (!peerKa || !peer) {
    return undefined;
  }
  const sides = [
    [me.id, me.pub],
    [other.id, other.key],
  ].sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
  const people = [keys.xid, other.mine ? keys.xid : xidOf(peer)].sort();
  return {
    root: hkdf(
      sha256,
      concatBytes(hexToBytes(room.secret), x25519.getSharedSecret(keys.kaSeed, hexToBytes(peerKa))),
      enc.encode('zafu-pair-session-root-v2'),
      undefined,
      32,
    ),
    myKa: me.priv,
    peerKa: hexToBytes(other.key),
    bind: sha256(
      concatBytes(
        enc.encode('zafu-pair-session-v2'),
        ...people.map(h => hexToBytes(h)),
        ...sides.flat().map(h => hexToBytes(h)),
      ),
    ),
  };
};

export interface SessionDeps {
  relKeys: (walletId: string, gen: number, j: number) => Promise<RelationshipKeys>;
  /** this install's own secret: the root of its device keys, never backed up */
  installSecret: () => Promise<Uint8Array>;
  /** the pqSessions experiment, now */
  on: () => Promise<boolean>;
  rand?: (n: number) => Uint8Array;
  /** ms */
  now?: () => number;
}

/** what the people service asks of a room's lines */
export interface LineCodec {
  seals: (room: PeopleRoom) => Promise<boolean>;
  /**
   * Seal one line for every device that should read it; the ratchets move and
   * are stored before this returns. None: their devices are not known yet, so
   * the line waits.
   */
  seal: (
    room: PeopleRoom,
    kind: LineKind,
    text: string,
    update: PeopleApi['updateRoom'],
  ) => Promise<string[]>;
  /**
   * Devices said, and sealed lines for this device, opened. `out`: what to say
   * back (this device's key when due, answers to sessions started here, new
   * sessions for devices whose lines do not open here).
   */
  open: (
    room: PeopleRoom,
    records: RoomMessage[],
    me: string,
    update: PeopleApi['updateRoom'],
  ) => Promise<{ items: ThreadItem[]; out: string[] }>;
}

const wireOf = (to: string, from: string, line: Uint8Array) =>
  SEALED + cardB64(concatBytes(hexToBytes(to), hexToBytes(from), line));

export const createSessions = (deps: SessionDeps): LineCodec => {
  const rand = deps.rand ?? ((n: number) => crypto.getRandomValues(new Uint8Array(n)));
  const now = () => Math.floor((deps.now ?? Date.now)() / 1000);
  const ready = async (room: PeopleRoom) => {
    if (room.signer.j === undefined) {
      throw new Error('a pair room without a relationship');
    }
    const keys = await deps.relKeys(room.walletId, room.signer.gen, room.signer.j);
    const me = deviceKeyOf(
      await deps.installSecret(),
      room.walletId,
      room.signer.gen,
      room.signer.j,
    );
    return { keys, me };
  };

  /**
   * The devices a line goes to: theirs and my other ones, heard from lately,
   * and on each side always the latest heard, so a person away a while still
   * gets the line on their next return
   */
  const targets = (devices: Known, me: Device, t: number) => {
    const all = Object.entries(devices)
      .filter(([id]) => id !== me.id)
      .map(([id, d]) => ({ id, ...d }))
      .sort((a, b) => b.at - a.at);
    return [true, false].flatMap(mine => {
      const side = all.filter(d => d.mine === mine);
      const fresh = side.filter(d => t - d.at <= DEVICE_TTL);
      return (fresh.length ? fresh : side.slice(0, mine ? 0 : 1)).slice(0, MAX_DEVICES);
    });
  };

  /** the devices kept: on each side the most recently heard, at most MAX_DEVICES */
  const capped = (devices: Known): Known =>
    Object.fromEntries(
      [true, false].flatMap(mine =>
        Object.entries(devices)
          .filter(([, d]) => d.mine === mine)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, MAX_DEVICES),
      ),
    );

  /** a restored room (sealed before, no ratchet here) starts at a floor: old handshakes stay dead */
  const stateFor = (r: PeopleRoom, id: string, t: number): RatchetState =>
    r.pair?.ratchets?.[id] ?? emptyRatchet(r.pair?.ratcheted ? t : 0);

  const sealTo = (
    r: PeopleRoom,
    ratchets: Record<string, RatchetState>,
    keys: Keys,
    me: Device,
    to: { id: string; key: string; mine: boolean },
    text: Uint8Array,
    fresh = false,
  ): string | undefined => {
    const st = staticsOf(r, keys, me, to);
    if (!st) {
      return undefined;
    }
    const out = sealLine(
      ratchets[to.id] ?? stateFor(r, to.id, now()),
      st,
      text,
      { rand, now },
      {
        fresh,
      },
    );
    ratchets[to.id] = out.state;
    return wireOf(to.id, me.id, out.wire);
  };

  const line = (kind: LineKind, text: string) =>
    concatBytes(new Uint8Array([KIND_BYTE[kind]]), enc.encode(text));

  return {
    seals: async room => sealsIn(room, await deps.on()),

    seal: async (room, kind, text, update) => {
      const { keys, me } = await ready(room);
      let wires: string[] = [];
      // inside the room's one writer: two lines at once never take the same key
      await update(room.id, r => {
        if (r.secret !== room.secret) {
          return r;
        }
        const devices = r.pair?.devices ?? {};
        const to = targets(devices, me, now());
        // nothing to send to until they have said a device
        if (!to.some(d => !d.mine)) {
          return r;
        }
        const ratchets = { ...(r.pair?.ratchets ?? {}) };
        wires = to.flatMap(d => sealTo(r, ratchets, keys, me, d, line(kind, text)) ?? []);
        return { ...r, pair: { ...r.pair!, ratchets, ...sealedSince(r, now()) } };
      });
      return wires;
    },

    open: async (room, records, me, update) => {
      const peer = room.pair?.peer;
      const voices = records.filter(m => m.author === peer || m.author === me);
      const said = voices.filter(m => m.body.startsWith(DEVICE));
      const sealed = voices.filter(m => m.body.startsWith(SEALED));
      const on = sealsIn(room, await deps.on());
      if (!said.length && !sealed.length && !on) {
        return { items: [], out: [] };
      }
      const { keys, me: device } = await ready(room);
      const items: ThreadItem[] = [];
      const out: string[] = [];
      await update(room.id, r => {
        if (r.secret !== room.secret) {
          return r;
        }
        const t = now();
        // the devices said here, each at the latest time it was said
        const before = r.pair?.devices ?? {};
        let devices: Known = { ...before };
        for (const m of said) {
          try {
            const key = fromB64url(m.body.slice(DEVICE.length));
            if (key.length !== 32) {
              continue;
            }
            const id = idOf(key);
            if ((devices[id]?.at ?? -1) < m.ts) {
              devices[id] = { key: bytesToHex(key), at: m.ts, mine: m.author === me };
            }
          } catch {
            // not a key
          }
        }
        // this device is not a target of its own lines
        delete devices[device.id];
        devices = capped(devices);
        const ratchets = { ...(r.pair?.ratchets ?? {}) };
        const opened = new Set<string>();
        const failed = new Set<string>();
        const started = new Set<string>();
        for (const m of sealed) {
          let bytes: Uint8Array;
          try {
            bytes = fromB64url(m.body.slice(SEALED.length));
          } catch {
            continue;
          }
          const to = bytesToHex(bytes.slice(0, ID));
          const from = bytesToHex(bytes.slice(ID, 2 * ID));
          const sender = devices[from];
          // another device's line, or one from a device not said yet (read again next pass)
          if (to !== device.id || !sender || sender.mine !== (m.author === me)) {
            continue;
          }
          const st = staticsOf(r, keys, device, { id: from, ...sender });
          if (!st) {
            continue;
          }
          const res = openLine(ratchets[from] ?? stateFor(r, from, t), st, bytes.slice(2 * ID), t);
          if (!res.ok) {
            // seen and lost are lines this device dealt with; the rest it cannot open
            if (res.why !== 'seen' && res.why !== 'lost') {
              failed.add(from);
            }
            continue;
          }
          ratchets[from] = res.state;
          opened.add(from);
          if (res.started) {
            started.add(from);
          }
          const kind = res.plaintext[0];
          if (kind === KIND_BYTE.msg || kind === KIND_BYTE.action) {
            items.push({
              hash: m.hash,
              author: m.author,
              name: m.name,
              body: dec.decode(res.plaintext.slice(1)),
              ts: m.ts,
              seq: m.seq,
              epoch: m.epoch,
              kind: kind === KIND_BYTE.action ? 'action' : 'msg',
              mine: m.author === me,
            });
          }
        }
        // this device's key, said when the room seals and again before the relay lets it go
        const announce = on && t - (r.pair?.devAt ?? 0) >= ANNOUNCE_EVERY;
        if (announce) {
          out.push(DEVICE + cardB64(hexToBytes(device.pub)));
        }
        // answer a session started here, so its first chain turns; offer a new one to a
        // device whose lines do not open here, at most every HELLO_EVERY
        const hellos = { ...(r.pair?.hellos ?? {}) };
        for (const id of new Set([...started, ...failed])) {
          const restart = !opened.has(id);
          if (restart && t - (hellos[id] ?? 0) < HELLO_EVERY) {
            continue;
          }
          const to = devices[id];
          const w =
            to && sealTo(r, ratchets, keys, device, { id, ...to }, line('hello', ''), restart);
          if (w) {
            out.push(w);
            if (restart) {
              hellos[id] = t;
            }
          }
        }
        // nothing new: the room is left as it was, so a quiet pass writes nothing
        const same =
          !opened.size &&
          !out.length &&
          JSON.stringify(devices) === JSON.stringify(before) &&
          !r.pair?.ratchets === !Object.keys(ratchets).length;
        if (same) {
          return r;
        }
        return {
          ...r,
          pair: {
            ...r.pair!,
            devices,
            ratchets,
            hellos,
            ...(announce ? { devAt: t } : {}),
            ...(opened.size ? sealedSince(r, t) : {}),
          },
        };
      });
      return { items, out };
    },
  };
};
