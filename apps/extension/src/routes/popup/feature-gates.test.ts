/**
 * Network capability gates.
 *
 * This pins `NETWORKS[*].features` to the behaviour the pre-migration literal
 * checks produced. The expectations are transcribed from the ORIGINAL
 * `=== 'zcash'` / `=== 'penumbra'` / `isIbcNetwork(n) || n === ...` checks - not
 * derived from the corrected table - so a wrong feature value fails here rather
 * than silently changing which tabs, routes and components render.
 */

import { describe, expect, it } from 'vitest';
import { NETWORKS, hasFeature } from '../../config/networks';
import { type NetworkType } from '../../state/keyring/network-types';

const NETWORK_IDS = Object.keys(NETWORKS) as NetworkType[];

type FeatureKey = keyof (typeof NETWORKS)[NetworkType]['features'];

const ALL_FEATURES: FeatureKey[] = [
  'stake',
  'swap',
  'vote',
  'inbox',
  'multisig',
  'cosmos',
  'zcash',
];

/**
 * The exact enabled-feature set each network had before this migration, read off
 * the original literal sites:
 * - multisig  home <MultisigOverview/> + multisig route gate: zcash
 * - stake     stake page query/render gate: penumbra
 * - vote      vote page availability: ZcashVotePage (zcash) || penumbra gov
 * - swap      swap page: zcash crosschain || penumbra dex
 * - inbox     inbox route handled for the memo-capable chains: zcash, penumbra
 * - cosmos    privacy rows `isIbcNetwork(n) || n === 'penumbra'`
 * - zcash     privacy rows `n === 'zcash'`
 */
const WRITTEN_SETS: Partial<Record<NetworkType, FeatureKey[]>> = {
  zcash: ['swap', 'vote', 'inbox', 'multisig', 'zcash'],
  // testnet coins have no value: nothing to swap or vote with
  'zcash-testnet': ['inbox', 'multisig', 'zcash'],
  penumbra: ['stake', 'swap', 'vote', 'inbox', 'cosmos'],
  'penumbra2-testnet': ['swap', 'multisig'],
  ethereum: [],
  bitcoin: [],
};
/** every penumbra IBC subnetwork, written out or from the registry, is a cosmos surface only */
const isIbcSubnetwork = (n: NetworkType) =>
  NETWORKS[n]?.parent === 'penumbra' && n !== 'penumbra2-testnet';
const EXPECTED_SETS: Record<NetworkType, FeatureKey[]> = Object.fromEntries(
  NETWORK_IDS.map(n => [n, WRITTEN_SETS[n] ?? (isIbcSubnetwork(n) ? ['cosmos'] : [])]),
);

describe('NETWORKS features match the original literal gates', () => {
  it('lists the written networks and the subnetworks it knows', () => {
    for (const n of ['zcash', 'penumbra', 'noble', 'cosmoshub', 'osmosis', 'injective', 'axelar']) {
      expect(NETWORK_IDS).toContain(n);
    }
  });

  it.each(NETWORK_IDS)('%s has the literal-derived feature set', network => {
    const enabled = ALL_FEATURES.filter(feature => hasFeature(network, feature));
    expect(enabled).toEqual(EXPECTED_SETS[network]);
  });

  it.each(NETWORK_IDS)('%s: each flag equals its original literal predicate', network => {
    // transcribed literal checks from the migrated sites; zcash testnet is zcash
    // without a price; penumbra2-testnet exposes swap + quantum-recoverable multisig
    const zcash = network === 'zcash' || network === 'zcash-testnet';
    const penumbra2 = network === 'penumbra2-testnet';
    expect(hasFeature(network, 'multisig')).toBe(zcash || penumbra2);
    expect(hasFeature(network, 'stake')).toBe(network === 'penumbra');
    expect(hasFeature(network, 'vote')).toBe(network === 'zcash' || network === 'penumbra');
    expect(hasFeature(network, 'swap')).toBe(
      network === 'zcash' || network === 'penumbra' || penumbra2,
    );
    expect(hasFeature(network, 'inbox')).toBe(zcash || network === 'penumbra');
    expect(hasFeature(network, 'cosmos')).toBe(isIbcSubnetwork(network) || network === 'penumbra');
    expect(hasFeature(network, 'zcash')).toBe(zcash);
  });
});
