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
import { falconedPublicKey, falconedSign, falconedVerify } from '../state/falconed';
import { decodeWire, encodeWire } from './door';
import { roomIdOf } from './lx';
import type { PeopleRoom } from './vault';

const bindMsg = (room: Pick<PeopleRoom, 'appScope' | 'secret'>, key: string): Uint8Array =>
  concat([lpText('zafu-group-pq-v1'), hexToBytes(roomIdOf(room)), hexToBytes(key)]);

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
): Promise<Record<string, string>> => {
  const out: Record<string, string> = {};
  for (const m of [...records].sort((a, b) => a.ts - b.ts)) {
    const w = decodeWire(m.body);
    if (w?.kind !== 'pqid' || w.key !== m.author || out[w.key]) {
      continue;
    }
    if (await falconedVerify(hexToBytes(w.falconed), bindMsg(room, w.key), hexToBytes(w.bind))) {
      out[w.key] = w.falconed;
    }
  }
  return out;
};
