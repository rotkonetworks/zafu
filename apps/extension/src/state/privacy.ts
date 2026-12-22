/**
 * privacy settings state slice
 *
 * controls opt-in features that may leak metadata through network queries.
 * by default, zafu operates in minimal-footprint mode as a qr bridge for zigner.
 *
 * privacy tiers:
 * 1. shielded (penumbra, zcash) - trial decryption, rpc never learns addresses
 * 2. transparent (cosmos) - queries specific addresses to centralized rpc
 */

import type { AllSlices, SliceCreator } from '.';
import type { ExtensionStorage } from '@repo/storage-chrome/base';
import type { LocalStorageState } from '@repo/storage-chrome/local';
import type { NetworkType } from '@repo/wallet/networks';
import { DEFAULT_TX_SIGNING_SECURITY, type TxSigningSecurity } from '../shared/tx-signing-security';

// ============================================================================
// types
// ============================================================================

/**
 * networks where queries are privacy-safe (shielded/encrypted)
 *
 * these use trial decryption - client downloads ALL blocks and
 * decrypts locally with viewing key. RPC never learns which
 * notes/addresses belong to the user.
 *
 * - penumbra: downloads all blocks, decrypts with FVK locally
 * - zcash: zidecar downloads all compact blocks, trial decrypts with IVK
 *          (~3μs per action, privacy-preserving like penumbra)
 */
export const SHIELDED_NETWORKS: NetworkType[] = ['penumbra', 'zcash'];

/**
 * networks using light client (p2p, no centralized rpc)
 *
 * connects to p2p network directly, verifies headers cryptographically.
 * queries are distributed across peers - harder to correlate than single rpc.
 *
 * none currently - zafu ships no light-client network today.
 */
export const LIGHT_CLIENT_NETWORKS: NetworkType[] = [];

/**
 * networks where queries leak address activity to centralized rpc
 *
 * these query specific addresses - RPC learns which addresses
 * are being watched, can correlate with IP and timing.
 *
 * - cosmos: transparent, queries specific bech32 addresses
 */
export const TRANSPARENT_NETWORKS: NetworkType[] = ['cosmos'];

export const EXPLORER_LINKS = ['off', 'copy', 'open'] as const;
export type ExplorerLinks = (typeof EXPLORER_LINKS)[number];

export interface PrivacySettings {
  /**
   * enable balance fetching for transparent networks
   * when false (default): no balance queries for cosmos
   * when true: fetches balances (leaks address activity to rpc nodes)
   *
   * note: penumbra and zcash always safe (trial decryption, no leak)
   */
  enableTransparentBalances: boolean;

  /**
   * enable transaction history for transparent networks
   * when false (default): no history stored or fetched
   * when true: queries and stores tx history locally
   */
  enableTransactionHistory: boolean;

  /**
   * the one-time "keep a history on this computer?" sheet, shown on the first
   * payment, has been answered. read as `=== true` so legacy stored state
   * (no field) still gets asked.
   */
  historyAsked: boolean;

  /**
   * keep penumbra syncing after the last zafu window closes. false (default)
   * pauses penumbra with the last window, as zcash always does.
   */
  keepPenumbraSyncing: boolean;

  /**
   * check the transparent deposit addresses on their own each time the
   * penumbra balance opens, once the user agreed to the first check.
   * false (default): only a tap on a transparent line asks.
   */
  autoCheckTransparent: boolean;

  /**
   * check every zcash transparent address of the pocket on each new block,
   * while zafu is open. false (default): only on intent (check now, the
   * transparent view, the shield step). The node sees the addresses checked
   * together, one request each.
   */
  zcashTransparentEachBlock: boolean;

  /**
   * what a transaction shows of its public block explorer page.
   * off (default): nothing; the transaction id can still be copied.
   * copy: the explorer link to copy, opened nowhere by zafu.
   * open: a link that opens the explorer, which sees your ip and that you
   * looked up that transaction.
   */
  explorerLinks: ExplorerLinks;

  /**
   * `zcash:` payment links (ZIP 321) clicked on websites.
   * when true (default): zafu opens them - send, prefilled for review.
   * when false: zafu leaves them alone and the browser hands them to your
   * system's default Zcash app.
   * Links pasted or scanned inside zafu are always understood.
   */
  openZcashLinks: boolean;

  /**
   * `zafu:` links clicked on websites (a swap, a screen, a group code).
   * when true (default): zafu opens them on the screen they fill, for review.
   * when false: zafu leaves the click alone. Pasted or scanned links are
   * always understood.
   */
  openZafuLinks: boolean;

  /**
   * enable the zid identity feature.
   *
   * when true (default): zid display in menu, sign approvals work, sites
   * can derive per-site identities, e2ee messaging works.
   * when false: identity surface hidden in UI, external API requests
   * involving zid return "identity disabled" errors.
   *
   * for users who don't want the identity layer (wallet-only use). does
   * NOT affect the underlying mnemonic/seed - only the zid layer derived
   * from it. user can re-enable at any time and the same zids re-derive.
   *
   * read as `settings.enableIdentity !== false` so legacy stored state
   * (no field) defaults to enabled, matching the default-true intent.
   */
  enableIdentity: boolean;

  /**
   * hide on-screen balance amounts (shoulder-surfing / screen-share
   * protection). when true, balance figures across the wallet are blurred
   * and non-selectable until toggled off. purely a display privacy control -
   * does not affect syncing, queries, or what is stored.
   *
   * read as `settings.hideBalances === true` so legacy stored state (no
   * field) defaults to visible.
   */
  hideBalances: boolean;

  /**
   * when the per-transaction password gate (and its 3s approve delay) is
   * required. this NEVER changes the cryptography - while unlocked the session
   * key already authorizes signing; this only decides when the confirmation
   * gate appears. see shared/tx-signing-security.ts.
   *
   *  - foilhat:     gate + 3s delay on every transaction (strictest).
   *  - grace:       gate once, then skipped for 15 minutes (default).
   *  - unlock-only: no per-tx gate; relies on unlock + auto-lock.
   *
   * legacy stored state (no field) is read via `?? DEFAULT_TX_SIGNING_SECURITY`
   * so it defaults to 'grace'. persist.ts replaces the whole settings object on
   * hydration, so do not rely on the slice default surviving - always default
   * at the read site.
   */
  txSigningSecurity: TxSigningSecurity;

  /** a small bell when someone writes, while zafu is open. false (default): anyone nearby would hear it */
  soundMessages: boolean;

  /** two wooden taps when money arrives, while zafu is open. false (default): it tells the room you were paid */
  soundMoney: boolean;

  /**
   * verify swap arrival on destination chains covered by nym routing (zcash,
   * base, penumbra, cosmos). false (default): never queries destination chains
   * after a swap and reports only what the swap provider says.
   */
  verifySwapDestination: boolean;

  /**
   * verify swap arrival on destination chains not covered by nym mixnet.
   * false (default): never makes direct destination queries without nym
   * protection. when true, lookups go direct (exposing ip and txid to the
   * destination rpc) while still passing through zafu's egress guard.
   */
  verifySwapDestinationDirect: boolean;
}

export interface PrivacySlice {
  /** current privacy settings */
  settings: PrivacySettings;

  /** update a single setting */
  setSetting: <K extends keyof PrivacySettings>(key: K, value: PrivacySettings[K]) => Promise<void>;
}

// ============================================================================
// defaults - maximum privacy for transparent networks
// ============================================================================

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  enableTransparentBalances: false,
  enableTransactionHistory: false,
  historyAsked: false,
  keepPenumbraSyncing: false,
  autoCheckTransparent: false,
  zcashTransparentEachBlock: false,
  explorerLinks: 'off',
  openZcashLinks: true,
  openZafuLinks: true,
  enableIdentity: true,
  hideBalances: false,
  txSigningSecurity: DEFAULT_TX_SIGNING_SECURITY,
  soundMessages: false,
  soundMoney: false,
  verifySwapDestination: false,
  verifySwapDestinationDirect: false,
};

/**
 * privacy settings as stored or backed up, ready to lay over defaults.
 * before the three-way choice, explorer links were the boolean
 * `enableExplorerLinks`: true becomes 'open', false 'off', and the old key is dropped.
 * a sealed box or anything not a plain object reads as nothing stored.
 */
export const fromStoredPrivacy = (raw: unknown): Partial<PrivacySettings> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || 'encrypted' in raw) {
    return {};
  }
  const { enableExplorerLinks, ...rest } = raw as Record<string, unknown>;
  if (rest['explorerLinks'] === undefined && typeof enableExplorerLinks === 'boolean') {
    rest['explorerLinks'] = enableExplorerLinks ? 'open' : 'off';
  }
  if (!(EXPLORER_LINKS as readonly unknown[]).includes(rest['explorerLinks'])) {
    delete rest['explorerLinks'];
  }
  return rest as Partial<PrivacySettings>;
};

// ============================================================================
// slice creator
// ============================================================================

export const createPrivacySlice =
  (local: ExtensionStorage<LocalStorageState>): SliceCreator<PrivacySlice> =>
  (set, get) => ({
    settings: { ...DEFAULT_PRIVACY_SETTINGS },

    setSetting: async (key, value) => {
      set(state => {
        state.privacy.settings[key] = value;
      });

      const settings = get().privacy.settings;
      await local.set('privacySettings' as keyof LocalStorageState, settings as never);
    },
  });

// ============================================================================
// selectors
// ============================================================================

export const privacySelector = (state: AllSlices) => state.privacy;

export const privacySettingsSelector = (state: AllSlices) => state.privacy.settings;

/**
 * check if we can fetch balances for a given network
 * - shielded (penumbra, zcash): always allowed (trial decryption)
 * - transparent (cosmos): only if enableTransparentBalances is true
 */
export const canFetchBalancesForNetwork = (state: AllSlices, network: NetworkType) => {
  if (SHIELDED_NETWORKS.includes(network)) {
    return true; // trial decryption, rpc never learns addresses
  }
  if (LIGHT_CLIENT_NETWORKS.includes(network)) {
    return true; // p2p network, no central rpc to leak to
  }
  return state.privacy.settings.enableTransparentBalances;
};

/**
 * The per-network background-sync rule, for the service worker (it has only
 * chrome.storage, not the store). Shielded and light-client networks sync;
 * transparent ones never do, since each sync names their addresses.
 */
export const networkAllowsBackgroundSync = (network: string): boolean => {
  if ((SHIELDED_NETWORKS as readonly string[]).includes(network)) {
    return true; // trial decryption, rpc never learns addresses
  }
  if ((LIGHT_CLIENT_NETWORKS as readonly string[]).includes(network)) {
    return true; // p2p network, no central rpc to leak to
  }
  return false;
};

/**
 * zid identity surface enabled? legacy stored state (no field) treats
 * undefined as enabled, matching the default-true intent.
 */
export const isIdentityEnabled = (state: AllSlices) => state.privacy.settings.enableIdentity;

/** on-screen balances hidden (blurred)? display privacy only. default false. */
export const selectHideBalances = (state: AllSlices) => state.privacy.settings.hideBalances;

/** opt-in swap destination verification for nym-covered routes. default false. */
export const selectVerifySwapDestination = (state: AllSlices) =>
  Boolean(state.privacy.settings.verifySwapDestination);

/** opt-in swap destination verification for non-nym routes (direct). default false. */
export const selectVerifySwapDestinationDirect = (state: AllSlices) =>
  Boolean(state.privacy.settings.verifySwapDestinationDirect);

/**
 * current transaction signing-security level. legacy stored state (no field)
 * defaults to 'grace'. persist.ts replaces the whole settings object on
 * hydration, so we default here at the read site rather than trusting the
 * slice default to survive.
 */
export const selectTxSigningSecurity = (state: AllSlices): TxSigningSecurity =>
  state.privacy.settings.txSigningSecurity ?? DEFAULT_TX_SIGNING_SECURITY;

/**
 * Read identity-enabled state from chrome.storage.local directly.
 * For service-worker / non-React code that can't use the Zustand
 * selector. Same default-true semantics: legacy stored state without
 * the field reads as enabled.
 */
export async function isIdentityEnabledFromStorage(): Promise<boolean> {
  try {
    const r = await chrome.storage.local.get('privacySettings');
    const s = r['privacySettings'] as PrivacySettings | undefined;
    return s?.enableIdentity !== false;
  } catch {
    // storage unavailable - fail open (default enabled)
    return true;
  }
}
