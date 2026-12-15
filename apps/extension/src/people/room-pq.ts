/** which rooms sign and check falconed (people/keys `RoomPq`) */

import { hexToBytes } from '@noble/hashes/utils';
import { falconedKeyOf } from '@repo/wallet/networks/zcash/card-v2';
import type { XidKeys } from '../state/identity';
import { readStoredB64Card } from './cards';
import type { RoomPq } from './keys';
import type { PeopleRoom } from './vault';

/**
 * A pair room whose peer's card carries a falconed key: their key is pinned
 * (their records must be falconed-signed) and ours go out falconed-signed too,
 * since a peer who signs with falconed reads 0x05 records.
 */
export const roomPqOf = (room: PeopleRoom, keys: XidKeys): RoomPq | undefined => {
  if (room.kind === 'group') {
    return groupPqOf(room, keys);
  }
  const falconedSeed = keys.falconedSeed;
  const peer = room.kind === 'pair' ? room.pair?.peer : undefined;
  // stored: the pin must not vanish while falconed loads
  const theirs = peer && readStoredB64Card(room.pair?.v2?.latest);
  const pin = theirs && falconedKeyOf(theirs);
  if (!falconedSeed || !peer || !pin) {
    return undefined;
  }
  const pinned = hexToBytes(pin);
  return { falconedSeed, long: true, pinOf: author => (author === peer ? pinned : undefined) };
};

/**
 * A group (people/group-pq): members who said a falconed key are pinned, and
 * this member signs long once it said its own in this room.
 */
const groupPqOf = (room: PeopleRoom, keys: XidKeys): RoomPq | undefined => {
  const pins = room.group?.pq;
  if (!pins || !Object.keys(pins).length) {
    return undefined;
  }
  return {
    falconedSeed: keys.falconedSeed,
    long: !!pins[keys.pubkey],
    pinOf: author => (pins[author] ? hexToBytes(pins[author]) : undefined),
  };
};
