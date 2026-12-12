/**
 * Post-quantum signing in a group (pqContacts). Each member with it on says
 * its falconed key once per room (`pqid`), bound to its room key by a
 * falconed signature over the room; readers keep the first one per member.
 * A member who said one signs every record with falconed too (zirc 0x05),
 * and its records without a falconed signature that holds are refused. A
 * zafu with it off still reads them, by their ed25519 half.
 */

import { concat, lpText } from '@zafu/zid';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import type { RoomMessage } from '@zafu/zirc/room';
import type { XidKeys } from '../state/identity';
import { ed25519 } from '@noble/curves/ed25519';
import {
  falconedPublicKey,
  falconedSign,
  falconedVerify,
  falconedVerifyNow,
  falconedReady,
  FalconedNotReady,
} from '../state/falconed';
import { pqContactsOn } from '../state/mike';
import { decodeWire, encodeWire } from './door';
import { roomId } from '@zafu/zirc/leaderless';
import type { PeopleRoom } from './vault';

const bindMsg = (room: Pick<PeopleRoom, 'appScope' | 'secret'>, key: string): Uint8Array =>
  concat([
    lpText('zafu-group-pq-v1'),
    hexToBytes(roomId(room.appScope, room.secret)),
    hexToBytes(key),
  ]);

/** this member's `pqid` record body for the room */
export const pqidBody = async (room: PeopleRoom, k: XidKeys): Promise<string> =>
  encodeWire({
    kind: 'pqid',
    key: k.pubkey,
    falconed: bytesToHex(await falconedPublicKey(k.falconedSeed)),
    bind: bytesToHex(await falconedSign(k.falconedSeed, bindMsg(room, k.pubkey))),
  });

/**
 * The falconed keys members said in these records and whose binding holds,
 * by member key, with the earliest time each was said. A member seen with
 * two different keys is left out and named in `conflicts`: a forger of their
 * ed25519 key can say one too, and a reader cannot tell which is theirs.
 */
export const pqidsIn = async (
  room: PeopleRoom,
  records: RoomMessage[],
): Promise<{ pins: Record<string, { key: string; at: number }>; conflicts: string[] }> => {
  const seen: Record<string, { key: string; at: number }> = {};
  const conflicts = new Set<string>();
  for (const m of [...records].sort((a, b) => a.ts - b.ts)) {
    const w = decodeWire(m.body);
    if (w?.kind !== 'pqid' || w.key !== m.author || conflicts.has(w.key)) {
      continue;
    }
    if (seen[w.key]?.key === w.falconed) {
      continue;
    }
    const bound = await falconedVerify(
      hexToBytes(w.falconed),
      bindMsg(room, w.key),
      hexToBytes(w.bind),
    );
    if (!bound) {
      continue;
    }
    if (seen[w.key]) {
      conflicts.add(w.key);
      delete seen[w.key];
    } else {
      seen[w.key] = { key: w.falconed, at: m.ts };
    }
  }
  return { pins: seen, conflicts: [...conflicts] };
};

const ED_SIG_HEX = 128;
/** two relay windows (seconds): how far a record's own time may be set back */
const GRACE_S = 600;
const LONG_SIG_HEX = (64 + 730) * 2;

/**
 * The signature rule inside a group's records (rosters, joins, rotations):
 * a member pinned since `at` signs what it posts from then on with ed25519
 * and falconed (`ed ‖ falconed`, 794 bytes), checked under its pinned key; a
 * short signature of theirs counts only on what was posted before `at`, so
 * the group they were already in still reads. A long signature from someone
 * not pinned is checked by its ed25519 half.
 */
/** when a signature's record was posted (author clock, s) and first kept here (ms) */
export type PostedAt = (sig: string) => { at: number; seen?: number } | undefined;

export const groupVerify = (
  room: PeopleRoom,
  postedAt: PostedAt,
): ((msg: Uint8Array, sig: string, key: string) => boolean) => {
  const pins = room.group?.pq ?? {};
  const since = room.group?.pqAt ?? {};
  const learned = room.group?.pqSeen ?? {};
  /**
   * A pinned member's short signature counts on what was posted before its
   * pin. Within two windows of the pin a record's own time can be set back,
   * so there it counts only if this device kept it before it learned the pin.
   */
  const grandfathered = (sig: string, key: string): boolean => {
    const p = postedAt(sig);
    const pinAt = since[key] ?? 0;
    if (!p || p.at >= pinAt) {
      return false;
    }
    if (p.at < pinAt - GRACE_S) {
      return true;
    }
    const pinSeen = learned[key];
    return p.seen !== undefined && pinSeen !== undefined && p.seen < pinSeen;
  };
  return (msg, sig, key) => {
    const pin = pins[key];
    try {
      if (sig.length === ED_SIG_HEX) {
        // grandfathered only well before the pin: zirc lets a record's time sit a
        // window either side of when it is served, so the last two windows count as after
        if (pin && !grandfathered(sig, key)) {
          return false;
        }
        return ed25519.verify(sig, msg, key);
      }
      if (sig.length !== LONG_SIG_HEX || !ed25519.verify(sig.slice(0, ED_SIG_HEX), msg, key)) {
        return false;
      }
      return pin
        ? falconedVerifyNow(hexToBytes(pin), msg, hexToBytes(sig.slice(ED_SIG_HEX)))
        : true;
    } catch (e) {
      // not ready is not invalid: the fold stops and runs again once the wasm is in
      if (e instanceof FalconedNotReady) {
        throw e;
      }
      return false;
    }
  };
};

/**
 * This member's signature on a group object: long once it is pinned here, or
 * while post-quantum contacts are on (so a join signed in the same pass as its
 * own announcement already counts under the pin it is about to get).
 */
export const groupSign = async (room: PeopleRoom, k: XidKeys, msg: Uint8Array): Promise<string> => {
  const ed = bytesToHex(ed25519.sign(msg, k.seed));
  const long = !!room.group?.pq?.[k.pubkey] || (await pqContactsOn());
  return long ? ed + bytesToHex(await falconedSign(k.falconedSeed, msg)) : ed;
};

/** a pass over a room with pins checks falconed synchronously: load it first */
export const readyFor = async (room: PeopleRoom): Promise<void> => {
  if (room.group?.pq && Object.keys(room.group.pq).length) {
    await falconedReady();
  }
};
