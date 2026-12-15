/**
 * Verifying a post-quantum sign-in (`zafu_sign`'s `pq`, a delegation's
 * `delegationPq`): the exact bytes the site's falconed key signed, and the
 * check a relying party runs with its falconed verifier.
 *
 * The SDK ships no falconed code: a server verifies with the falconed crate
 * (`VerifyingKey::verify_with_context(ZAFU_FALCONED_CONTEXT, msg, sig)`), a
 * browser with zafu's falconed wasm (`falconedVerify`, which uses that context).
 */

import { pqKeyAuthMessage } from '@zafu/pq';
import { ZAFU_SIGN_PQ_SUITE } from '@zafu/protocol';

const unhex = (h: string): Uint8Array =>
  Uint8Array.from(h.match(/../g) ?? [], b => Number.parseInt(b, 16));

/** the bytes a sign-in's falconed signature covers: the suite, the origin, the challenge */
export const pqSignInMessage = (origin: string, challengeHex: string): Uint8Array =>
  pqKeyAuthMessage(ZAFU_SIGN_PQ_SUITE, origin, 0, unhex(challengeHex));

/**
 * The sign-in holds post-quantum: its falconed key is the one pinned for this
 * person (pass the key you kept at their first sign-in; `undefined` on that
 * first one) and its signature verifies over this origin and challenge.
 */
export const verifyPqSignIn = (
  args: {
    origin: string;
    challengeHex: string;
    pq: { falconedKey: string; falconedSignature: string };
    pinned?: string;
  },
  falconedVerify: (key: Uint8Array, message: Uint8Array, signature: Uint8Array) => boolean,
): boolean => {
  const { origin, challengeHex, pq, pinned } = args;
  if (pinned !== undefined && pinned.toLowerCase() !== pq.falconedKey.toLowerCase()) {
    return false;
  }
  try {
    return falconedVerify(
      unhex(pq.falconedKey),
      pqSignInMessage(origin, challengeHex),
      unhex(pq.falconedSignature),
    );
  } catch {
    return false;
  }
};
