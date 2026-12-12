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
import { CONNECT_KA_MIKE_SUITE, CONNECT_MIKE_SUITE } from '@zafu/protocol';
import { pqKeyAuthMessage } from '@zafu/pq';
import { verifiedPeer } from './connect';

test('C1 an app that drops mike + mike_sig gets a verified, X25519-only peer', () => {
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
    // as zafu publishes it with a MIKE key: ka_sig covers ka ‖ mike
    ka_sig: sign(CONNECT_KA_MIKE_SUITE, ka + mike),
    mike,
    mike_sig: sign(CONNECT_MIKE_SUITE, mike),
  };
  expect(verifiedPeer(origin, full)?.mike).toBe(mike);
  const { mike: _m, mike_sig: _s, ...stripped } = full;
  // SOUND: a person who published a MIKE key is never accepted without it
  expect(verifiedPeer(origin, stripped)).toBeUndefined();
});
