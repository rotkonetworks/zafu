/**
 * MIKE, the post-quantum non-interactive key exchange (ePrint 2026/2377,
 * RigorousMIKE level I), for the `pqContacts` experiment. The wasm (1.1 MB)
 * is fetched on the first call, so nothing loads until a card with a MIKE
 * key is made or met. Callers check the experiment first.
 *
 * New and unaudited: zafu only ever hashes its secret together with X25519.
 */

import init, { mikePublicKey, mikeSharedSecret } from '@repo/mike-wasm';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { localExtStorage } from '@repo/storage-chrome/local';
import { experimentIn } from '../config/experiments';

/** pqContacts, read from storage now: for the worker, which has no live setting */
export const pqContactsOn = async (): Promise<boolean> =>
  experimentIn(
    {
      experiments: await localExtStorage.get('experiments'),
      betaFeatures: await localExtStorage.get('betaFeatures'),
    },
    'pqContacts',
  );

let loading: Promise<unknown> | undefined;

/** load once; a failed load is retried on the next call, not cached */
const ready = (): Promise<unknown> =>
  (loading ??= init().catch((e: unknown) => {
    loading = undefined;
    throw e;
  }));

/** the MIKE public key for a 32-byte seed, hex */
export const mikeKey = async (seed: Uint8Array): Promise<string> => {
  await ready();
  return bytesToHex(mikePublicKey(seed));
};

/** the 32-byte MIKE secret between `seed` and their key; throws on an invalid key */
export const mikeShared = async (seed: Uint8Array, theirs: string): Promise<Uint8Array> => {
  await ready();
  return mikeSharedSecret(seed, hexToBytes(theirs));
};
