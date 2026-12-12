/**
 * REDTEAM: groupVerify is synchronous and answers false until the falconed
 * wasm has loaded in this realm; nothing in src/ calls falconedReady().
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { sigMessage } from '@zafu/zirc/leaderless';
// the raw build, NOT through state/falconed: that module's `loaded` stays false, as in a fresh realm
import { FalconedKey, initSync } from '../../../../packages/falconed-wasm/falconed_wasm.js';
import { deriveRoomKeys } from '../state/identity';
import { groupVerify } from './group-pq';

const ALICE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

test("G3 a pinned member's valid long signature is refused before the wasm is in", () => {
  initSync({
    module: readFileSync(
      fileURLToPath(
        new URL('../../../../packages/falconed-wasm/falconed_wasm_bg.wasm', import.meta.url),
      ),
    ),
  });
  const k = deriveRoomKeys(ALICE, 0, 'aa'.repeat(16));
  const fk = new FalconedKey(k.falconedSeed);
  const msg = sigMessage('ab'.repeat(32));
  const long =
    bytesToHex(ed25519.sign(msg, k.seed)) +
    bytesToHex(fk.sign(msg, crypto.getRandomValues(new Uint8Array(48))));
  const room = {
    kind: 'group',
    group: { pq: { [k.pubkey]: bytesToHex(fk.publicKey()) }, pqAt: { [k.pubkey]: 1000 } },
  } as never;
  // SOUND: a valid signature is never reported invalid: before the wasm is in,
  // the check stops loudly ("not ready") and the fold runs again later
  expect(() => groupVerify(room, () => ({ at: 2000 }))(msg, long, k.pubkey)).toThrow(/not ready/);
});
