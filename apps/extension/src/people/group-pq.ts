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
} from '../state/falconed';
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

/** the falconed keys members said in these records and whose binding holds, by member key */
export const pqidsIn = async (
  room: PeopleRoom,
  records: RoomMessage[],
): Promise<Record<string, { key: string; at: number }>> => {
  const out: Record<string, { key: string; at: number }> = {};
  for (const m of [...records].sort((a, b) => a.ts - b.ts)) {
    const w = decodeWire(m.body);
    if (w?.kind !== 'pqid' || w.key !== m.author || out[w.key]) {
      continue;
    }
    if (await falconedVerify(hexToBytes(w.falconed), bindMsg(room, w.key), hexToBytes(w.bind))) {
      out[w.key] = { key: w.falconed, at: m.ts };
    }
  }
  return out;
};

const ED_SIG_HEX = 128;
const LONG_SIG_HEX = (64 + 730) * 2;

/**
 * The signature rule inside a group's records (rosters, joins, rotations):
 * a member pinned since `at` signs what it posts from then on with ed25519
 * and falconed (`ed ‖ falconed`, 794 bytes), checked under its pinned key; a
 * short signature of theirs counts only on what was posted before `at`, so
 * the group they were already in still reads. A long signature from someone
 * not pinned is checked by its ed25519 half.
 */
export const groupVerify = (
  room: PeopleRoom,
  postedAt: (sig: string) => number | undefined,
): ((msg: Uint8Array, sig: string, key: string) => boolean) => {
  const pins = room.group?.pq ?? {};
  const since = room.group?.pqAt ?? {};
  return (msg, sig, key) => {
    const pin = pins[key];
    try {
      if (sig.length === ED_SIG_HEX) {
        if (pin && (postedAt(sig) ?? Infinity) >= (since[key] ?? 0)) {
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
    } catch {
      return false;
    }
  };
};

/** this member's signature on a group object: long once it is pinned here */
export const groupSign = async (room: PeopleRoom, k: XidKeys, msg: Uint8Array): Promise<string> => {
  const ed = bytesToHex(ed25519.sign(msg, k.seed));
  return room.group?.pq?.[k.pubkey] ? ed + bytesToHex(await falconedSign(k.falconedSeed, msg)) : ed;
};
