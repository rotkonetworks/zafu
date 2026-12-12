/** a derived XID key as the room identity zirc signs with */

import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import type { RoomIdentity } from '@zafu/zirc/room';
import type { XidKeys } from '../state/identity';
import { falconedSign, falconedVerify, FALCONED_SIGNATURE_BYTES } from '../state/falconed';
import { wordName } from './word-name';

const ED_SIG = 64;

/**
 * Post-quantum signing in one room: `long` writes falconed-signed (0x05)
 * records, offered only where every reader is new enough; `pinOf` gives an
 * author's falconed key once their card carried one, after which their
 * records must carry a falconed signature that holds under it.
 */
export interface RoomPq {
  falconedSeed: Uint8Array;
  long: boolean;
  pinOf: (author: string) => Uint8Array | undefined;
}

export const identityOf = (k: Pick<XidKeys, 'pubkey' | 'seed'>, pq?: RoomPq): RoomIdentity => ({
  pubkey: k.pubkey,
  name: wordName(k.pubkey),
  sign: data => Promise.resolve(bytesToHex(ed25519.sign(data, k.seed))),
  ...(pq?.long
    ? {
        // the inception key's signature, then falconed's (ed25519 + Falcon-512)
        signLong: async (data: Uint8Array) =>
          bytesToHex(ed25519.sign(data, k.seed)) +
          bytesToHex(await falconedSign(pq.falconedSeed, data)),
      }
    : {}),
  verify: pq ? verifyWith(pq.pinOf) : verify,
  ...(pq ? { requiresLong: (author: string) => !!pq.pinOf(author) } : {}),
});

export const verify = (data: Uint8Array, sig: string, pubkey: string): Promise<boolean> => {
  try {
    return Promise.resolve(ed25519.verify(sig, data, pubkey));
  } catch {
    return Promise.resolve(false);
  }
};

/**
 * A short signature on the inception key; a long one is that and a falconed
 * signature, which must hold under the author's pinned key when there is one
 * (zirc refuses their short records first, through `requiresLong`).
 */
const verifyWith =
  (pinOf: RoomPq['pinOf']) =>
  async (data: Uint8Array, sig: string, pubkey: string): Promise<boolean> => {
    const bytes = sig.length / 2;
    if (bytes === ED_SIG) {
      return verify(data, sig, pubkey);
    }
    if (bytes !== ED_SIG + FALCONED_SIGNATURE_BYTES) {
      return false;
    }
    if (!(await verify(data, sig.slice(0, ED_SIG * 2), pubkey))) {
      return false;
    }
    const pin = pinOf(pubkey);
    return pin ? falconedVerify(pin, data, hexToBytes(sig.slice(ED_SIG * 2))) : true;
  };

/** a key that signs once and is forgotten: reading a door before you have a room key */
export const ephemeralIdentity = (): RoomIdentity => {
  const seed = ed25519.utils.randomPrivateKey();
  const pubkey = bytesToHex(ed25519.getPublicKey(seed));
  return {
    pubkey,
    name: wordName(pubkey),
    sign: data => Promise.resolve(bytesToHex(ed25519.sign(data, seed))),
    verify,
  };
};
