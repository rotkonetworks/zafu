/**
 * falconed - ed25519 and Falcon-512 together, both must verify - the
 * post-quantum signature ZID moves to (rotkonetworks/falconed, pinned in
 * zcli crates/falconed-wasm). A key is a pure function of a 32-byte seed.
 * The wasm (~290 KB) is fetched on the first call.
 */

import init, { FalconedKey, falconedVerify as verifyIn } from '@repo/falconed-wasm';
import { CARD_PQ_CLOSED, setCardPqVerifier } from '@repo/wallet/networks/zcash/card-v2';
import { pqContactsOn } from './mike';

export const FALCONED_PUBLIC_KEY_BYTES = 929;
export const FALCONED_SIGNATURE_BYTES = 730;

let loading: Promise<unknown> | undefined;
let loaded = false;

/** load once; a failed load is retried on the next call, not cached */
const ready = (): Promise<unknown> =>
  (loading ??= init().then(
    () => {
      loaded = true;
    },
    (e: unknown) => {
      loading = undefined;
      throw e;
    },
  ));

/** run `fn` with the key `seed` makes, freed (zeroized inside the wasm) after */
const withKey = async <T>(seed: Uint8Array, fn: (k: FalconedKey) => T): Promise<T> => {
  await ready();
  const k = new FalconedKey(seed);
  try {
    return fn(k);
  } finally {
    k.free();
  }
};

/** the public key for a 32-byte seed */
export const falconedPublicKey = (seed: Uint8Array): Promise<Uint8Array> =>
  withKey(seed, k => k.publicKey());

/** a signature by the key `seed` makes, with fresh randomness for its Falcon half */
export const falconedSign = (seed: Uint8Array, message: Uint8Array): Promise<Uint8Array> =>
  withKey(seed, k => k.sign(message, crypto.getRandomValues(new Uint8Array(48))));

/** both halves verify; anything malformed is false */
export const falconedVerify = async (
  publicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): Promise<boolean> => {
  await ready();
  return verifyIn(publicKey, message, signature);
};

/**
 * Cards check their falconed signature while post-quantum contacts are on
 * (card-v2 `setCardPqVerifier`); off, they read as an older zafu reads them,
 * so nobody with it on goes unheard. Each realm runs this at start and again
 * whenever the experiments change.
 */
export const syncCardPq = async (): Promise<void> => {
  if (await pqContactsOn()) {
    // closed until falconed is in, and for as long as it fails to load: a card
    // that claims a falconed signature is never read on its inception key alone
    setCardPqVerifier(CARD_PQ_CLOSED);
    await ready();
    setCardPqVerifier(verifyIn);
  } else {
    setCardPqVerifier(undefined);
  }
};

/** run syncCardPq now and on every experiments change; never throws */
export const followCardPq = (): void => {
  const run = () => void syncCardPq().catch(() => undefined);
  run();
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && ('experiments' in changes || 'betaFeatures' in changes)) {
        run();
      }
    });
  } catch {
    // no extension storage (tests)
  }
};

/** load the wasm now, so `falconedVerifyNow` can answer */
export const falconedReady = async (): Promise<void> => {
  await ready();
};

export class FalconedNotReady extends Error {
  constructor() {
    super('falconed is not ready yet');
    this.name = 'FalconedNotReady';
  }
}

/**
 * A synchronous verify for folds that cannot wait. Before `falconedReady`
 * resolved it throws rather than answer false: a valid signature must never
 * be judged invalid, so the fold stops and runs again once the wasm is in.
 */
export const falconedVerifyNow = (
  publicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): boolean => {
  if (!loaded) {
    throw new FalconedNotReady();
  }
  return verifyIn(publicKey, message, signature);
};
