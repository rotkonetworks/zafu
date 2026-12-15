/**
 * Signing a relationship's card: by its inception key alone, or - once that
 * relationship is post-quantum - by falconed too (card-v2 `signCardV2Pq`).
 * A card that already carries a falconed key is always signed by both, so an
 * answer or a close never drops what the card it follows had.
 */

import {
  falconedKeyOf,
  signCardV2,
  signCardV2Pq,
  type CardV2,
} from '@repo/wallet/networks/zcash/card-v2';
import type { RelationshipKeys } from '../state/identity';
import { falconedPublicKey, falconedSign } from '../state/falconed';

export const signCard = async (
  card: CardV2,
  keys: Pick<RelationshipKeys, 'seed' | 'falconedSeed'>,
  pq = !!falconedKeyOf(card),
): Promise<Uint8Array> =>
  pq
    ? signCardV2Pq(card, keys.seed, await falconedPublicKey(keys.falconedSeed), m =>
        falconedSign(keys.falconedSeed, m),
      )
    : signCardV2(card, keys.seed);
