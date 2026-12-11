import { UserChoice } from '@repo/storage-chrome/records';
import type { AllSlices } from '../../../state';
import type { KeyInfo } from '../../../state/keyring';
import type { ZcashWalletJson } from '../../../state/wallets';
import { NETWORKS } from '../../../config/networks';
import { selectChosenZcashBackend } from '../../../state/networks';
import { ZCASH_BACKENDS } from '../../../state/keyring/zcash-backend';

/** live one-line status for each settings group, from local state only - nothing here asks a server */

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** self-custody group seats that were never exported. poker tables (hidden) settle and need none;
 *  an airgap seat lives on its signer. */
export const unbackedSeats = (wallets: readonly ZcashWalletJson[]) =>
  wallets.filter(
    w =>
      w.multisig &&
      w.multisig.custody !== 'airgapSigner' &&
      !w.multisig.hidden &&
      !w.multisig.backedUpAt,
  );

/** self-custody group seats at all (backed up or not): the only thing the
 *  seat-backup screen is for. */
export const selectSeatCount = (s: AllSlices) =>
  (Array.isArray(s.wallets.zcashWallets) ? s.wallets.zcashWallets : []).filter(
    w => w.multisig && w.multisig.custody !== 'airgapSigner' && !w.multisig.hidden,
  ).length;

export const selectUnbackedSeatCount = (s: AllSlices) =>
  unbackedSeats(Array.isArray(s.wallets.zcashWallets) ? s.wallets.zcashWallets : []).length;

/** a card's line: plain text, and an optional part in the warning tone */
export interface Status {
  text: string;
  warn?: string;
}

export const securityStatus = (unbacked: number, autoLock: string): Status => ({
  text: autoLock === 'off' ? 'auto-lock off' : `auto-lock ${autoLock}`,
  warn: unbacked > 0 ? `${plural(unbacked, 'group seat')} not backed up` : undefined,
});

export const selectConnectedSiteCount = (s: AllSlices) =>
  (Array.isArray(s.connectedSites.knownSites) ? s.connectedSites.knownSites : []).filter(
    r => r.choice === UserChoice.Approved,
  ).length;

/**
 * the zcash settings switched to let a node or an explorer see more. local
 * history is not counted: nobody else sees it.
 */
export const selectZcashOpenings = (s: AllSlices): number => {
  const p = s.privacy.settings;
  const zcash = s.networks.networks.zcash;
  // memo decoys and instant pending exist only on a zidecar node
  const wire = !!ZCASH_BACKENDS[selectChosenZcashBackend(s)].extras;
  return [
    p.explorerLinks === 'open',
    p.zcashTransparentEachBlock,
    wire && zcash.memoSyncStrategy === 'fast',
    wire && zcash.mempoolWatch === 'on',
  ].filter(Boolean).length;
};

/** the host of the zcash node: the one who sees you sync */
/**
 * networks: which are on, then how much goes out. `destinations` is undefined
 * until the policy view is read; a zcash setting that tells the node more is
 * the one warning.
 */
export const networkStatus = (
  names: readonly string[],
  destinations: number | undefined,
  lessPrivate: number,
): Status => {
  const text = [
    names.length ? `${names.join(', ')} on` : 'no networks on',
    destinations !== undefined && plural(destinations, 'destination') + ' on',
  ]
    .filter(Boolean)
    .join(' · ');
  return lessPrivate
    ? { text: `${text} · `, warn: `${plural(lessPrivate, 'setting')} less private` }
    : { text };
};

export const sitesStatus = (connected: number): Status => ({
  text: connected ? `${plural(connected, 'site')} connected` : 'no sites connected',
});

export const featuresStatus = (on: number): Status => ({ text: on ? `${on} on` : 'all off' });

export const peopleStatus = (
  identity: boolean,
  discovery: boolean,
  zcashMe: string | undefined,
): Status => ({
  text: identity
    ? [`discovery ${discovery ? 'on' : 'off'}`, zcashMe && `zcash.me ${zcashMe}`]
        .filter(Boolean)
        .join(' · ')
    : 'zid off',
});

export const displayStatus = (theme: string, hidden: boolean): Status => ({
  text: `${theme} · balances ${hidden ? 'hidden' : 'shown'}`,
});

/** the enabled networks by name; a parent's ibc chains live on its own screen */
export const networkNames = (enabled: readonly string[]) =>
  enabled.filter(n => !NETWORKS[n]?.parent).map(n => NETWORKS[n]?.name.toLowerCase() ?? n);

export const isZigner = (k: KeyInfo) =>
  k.type === 'zigner-zafu' && (k.insensitive['coldSignerType'] ?? 'zigner') === 'zigner';

export const selectZignerPaired = (s: AllSlices) => s.keyRing.keyInfos.some(isZigner);

export const devicesStatus = (wallets: number, zigner: boolean): Status => ({
  text: [plural(wallets, 'wallet'), zigner && 'zigner paired'].filter(Boolean).join(' · '),
});
