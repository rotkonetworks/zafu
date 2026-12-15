/**
 * REDTEAM: zafu_connect. The introducing app relays each person's site keys.
 * A MIKE key that fails its signature refuses the peer; one that is simply
 * left out does not, and nothing the X25519 signature covers says one exists.
 *
 * @vitest-environment node
 */
import { expect, test } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { CONNECT_KA_MIKE_SUITE, CONNECT_KA_SUITE, CONNECT_MIKE_SUITE } from '@zafu/protocol';
import { pqKeyAuthMessage } from '@zafu/pq';
import { verifiedPeer } from './connect';

test('C1 (transition) an app may drop the whole MIKE set, never part of it', () => {
  const origin = 'https://app.example';
  const seed = new Uint8Array(32).fill(5);
  const pubkey = bytesToHex(ed25519.getPublicKey(seed));
  const ka = '11'.repeat(32);
  const mike = '22'.repeat(96);
  const sign = (suite: string, key: string) =>
    bytesToHex(ed25519.sign(pqKeyAuthMessage(suite, origin, 0, hexToBytes(key)), seed));
  const full = {
    pubkey,
    ka,
    // as zafu publishes it: ka_sig over ka alone (older zafu reads it), ka_mike_sig binds both
    ka_sig: sign(CONNECT_KA_SUITE, ka),
    mike,
    mike_sig: sign(CONNECT_MIKE_SUITE, mike),
    ka_mike_sig: sign(CONNECT_KA_MIKE_SUITE, ka + mike),
  };
  expect(verifiedPeer(origin, full)?.mike).toBe(mike);
  // part of the set dropped: refused
  const { mike: _m, mike_sig: _s, ...onlyBinding } = full;
  expect(verifiedPeer(origin, onlyBinding)).toBeUndefined();
  const { ka_mike_sig: _k, ...unbound } = full;
  expect(verifiedPeer(origin, unbound)).toBeUndefined();
  // the whole set dropped: an X25519 peer, as an older zafu would be. Accepted for
  // the transition: the pair room moves to X-Wing inside, where the app is not
  const { mike: _m2, mike_sig: _s2, ka_mike_sig: _k2, ...plain } = full;
  expect(verifiedPeer(origin, plain)?.mike).toBeUndefined();
});
