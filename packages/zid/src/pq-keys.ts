/**
 * A recipient's falconed key (`zafu_zid_pubkey`'s `falconed`, a guest's
 * advertisement): checked both ways before anything is sealed to their
 * post-quantum key, and remembered per public key, so a later advertisement
 * that drops it or swaps it is refused rather than trusted on ed25519 alone.
 *
 * The SDK ships no falconed code: pass zafu's falconed wasm exports
 * (`{ FalconedKey, falconedVerify }`, after `await init()`) as `falconed` to
 * `zid.connect`.
 */

import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { pqKeyAuthMessage } from '@zafu/pq';
import { SITE_FALCONED_SUITE, SITE_KEYS_SUITE, siteKeysVouched } from '@zafu/protocol';
import { ZafuError } from './errors';

/** zafu's falconed wasm, as its module exports it (zcli crates/falconed-wasm) */
export interface ZidFalconed {
  FalconedKey: new (seed: Uint8Array) => {
    publicKey(): Uint8Array;
    sign(message: Uint8Array, entropy: Uint8Array): Uint8Array;
    free(): void;
  };
  falconedVerify: (publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) => boolean;
}

/** what a falconed check reads of a recipient's advertisement */
export interface FalconedKeys {
  pubkey: string;
  pq_pubkey?: string;
  ka?: string;
  mike?: string;
  falconed?: string;
  falconed_sig?: string;
  falconed_bind?: string;
  origin?: string;
}

/** where pinned falconed keys live: by the recipient's ed25519 public key */
export interface FalconedPins {
  get(pubkey: string): string | undefined;
  set(pubkey: string, falconed: string): void;
}

const PINS_KEY = 'zid_falconed_pins';

/** pins in localStorage; a page without storage keeps them for its lifetime only */
export const localFalconedPins = (): FalconedPins => {
  const memory = new Map<string, string>();
  const read = (): Record<string, string> => {
    try {
      return JSON.parse(localStorage.getItem(PINS_KEY) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  };
  return {
    get: pubkey => read()[pubkey.toLowerCase()] ?? memory.get(pubkey.toLowerCase()),
    set: (pubkey, falconed) => {
      memory.set(pubkey.toLowerCase(), falconed.toLowerCase());
      try {
        localStorage.setItem(
          PINS_KEY,
          JSON.stringify({ ...read(), [pubkey.toLowerCase()]: falconed.toLowerCase() }),
        );
      } catch {
        // no storage: the in-memory pin still holds for this page
      }
    },
  };
};

/**
 * Check a recipient's falconed key before using their post-quantum key.
 * Throws when it does not hold, when a pinned key was dropped or swapped,
 * or when a pinned recipient cannot be checked (no falconed verifier here).
 * A recipient that never advertised one, with no pin, passes unchanged.
 */
export const checkFalconedKeys = (
  r: FalconedKeys,
  falconed: ZidFalconed | undefined,
  pins: FalconedPins,
): void => {
  const pinned = pins.get(r.pubkey);
  const fail = (why: string): never => {
    throw new ZafuError('invalid_request', `recipient post-quantum identity: ${why}`);
  };
  if (!r.falconed) {
    if (pinned) {
      fail('it was signed by a falconed key before and is not now');
    }
    return;
  }
  const key = r.falconed.toLowerCase();
  if (pinned && pinned !== key) {
    fail('its falconed key is not the one seen before');
  }
  if (!falconed) {
    if (pinned) {
      fail('no falconed verifier to check it with');
    }
    return;
  }
  const holds = (() => {
    try {
      return vouched(r, key, falconed);
    } catch {
      return false;
    }
  })();
  if (!holds) {
    fail('its falconed key does not vouch for its other keys');
  }
  if (!pinned) {
    pins.set(r.pubkey, key);
  }
};

/** both bindings hold: the site key vouches for the falconed key, and it for the site's keys */
const vouched = (r: FalconedKeys, key: string, falconed: ZidFalconed): boolean =>
  !!r.origin &&
  !!r.falconed_sig &&
  !!r.falconed_bind &&
  ed25519.verify(
    hexToBytes(r.falconed_bind),
    pqKeyAuthMessage(SITE_FALCONED_SUITE, r.origin, 0, hexToBytes(key)),
    hexToBytes(r.pubkey),
  ) &&
  falconed.falconedVerify(
    hexToBytes(key),
    pqKeyAuthMessage(SITE_KEYS_SUITE, r.origin, 0, siteKeysVouched(r)),
    hexToBytes(r.falconed_sig),
  );

/** this identity's falconed advertisement for its keys (a guest with `falconed`) */
export const falconedAdvertisement = (
  falconed: ZidFalconed,
  seed: Uint8Array,
  edSeed: Uint8Array,
  keys: FalconedKeys & { origin: string },
): { falconed: string; falconed_sig: string; falconed_bind: string } => {
  const k = new falconed.FalconedKey(seed);
  try {
    const key = k.publicKey();
    const entropy = crypto.getRandomValues(new Uint8Array(48));
    return {
      falconed: bytesToHex(key),
      falconed_sig: bytesToHex(
        k.sign(pqKeyAuthMessage(SITE_KEYS_SUITE, keys.origin, 0, siteKeysVouched(keys)), entropy),
      ),
      falconed_bind: bytesToHex(
        ed25519.sign(pqKeyAuthMessage(SITE_FALCONED_SUITE, keys.origin, 0, key), edSeed),
      ),
    };
  } finally {
    k.free();
  }
};
