/**
 * A pair room keyed with MIKE from its first message. When both cards that
 * make the room carry a MIKE key (card-v2 `pairMikeOf`), the first secret is
 * X25519 and MIKE together, so even the confirmation posted before the room
 * moves to X-Wing (people/pair-pq) is closed to a later quantum computer.
 * The move keeps it: the moved secret is built on this one.
 *
 * Decided once, when the room is made, and kept on the room (`pair.mike`) and
 * the contact (`pairMike`); a later card never changes a room's key.
 */

import { bytesToHex } from '@noble/hashes/utils';
import { pairSecret, xidOf, type MikeHalf, type RelationshipKeys } from '../state/identity';
import { mikeKey, mikeShared } from '../state/mike';

/** the first secret of a pair room, hex: X25519, and MIKE when `theirMike` is given */
export const firstPairSecret = async (
  keys: Pick<RelationshipKeys, 'kaSeed' | 'xid' | 'mikeSeed'>,
  peerKa: string,
  peerKey: string,
  theirMike?: string,
): Promise<string> => {
  let mike: MikeHalf | undefined;
  if (theirMike) {
    mike = {
      shared: await mikeShared(keys.mikeSeed, theirMike),
      mine: await mikeKey(keys.mikeSeed),
      theirs: theirMike,
    };
  }
  try {
    return bytesToHex(pairSecret(keys.kaSeed, peerKa, keys.xid, xidOf(peerKey), mike));
  } finally {
    mike?.shared.fill(0);
  }
};
