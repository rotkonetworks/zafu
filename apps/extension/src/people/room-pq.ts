/** which rooms sign and check falconed (people/keys `RoomPq`) */

import { hexToBytes } from '@noble/hashes/utils';
import { falconedKeyOf } from '@repo/wallet/networks/zcash/card-v2';
import type { RelationshipKeys, XidKeys } from '../state/identity';
import { readB64Card } from './cards';
import type { RoomPq } from './keys';
import type { PeopleRoom } from './vault';

/**
 * A pair room whose peer's card carries a falconed key: their key is pinned
 * (their records must be falconed-signed) and ours go out falconed-signed too,
 * since a peer who signs with falconed reads 0x05 records.
 */
export const roomPqOf = (room: PeopleRoom, keys: XidKeys): RoomPq | undefined => {
  const falconedSeed = (keys as Partial<RelationshipKeys>).falconedSeed;
  const peer = room.kind === 'pair' ? room.pair?.peer : undefined;
  const theirs = peer && readB64Card(room.pair?.v2?.latest);
  const pin = theirs && falconedKeyOf(theirs);
  if (!falconedSeed || !peer || !pin) {
    return undefined;
  }
  const pinned = hexToBytes(pin);
  return { falconedSeed, long: true, pinOf: author => (author === peer ? pinned : undefined) };
};
