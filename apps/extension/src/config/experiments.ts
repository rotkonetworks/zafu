/**
 * Experiments: what is built but not yet proven on real devices, with real
 * counterparties or with real funds. Each has its own switch (settings >
 * about > experimental features). Off is off in the code too: its routes,
 * links, doors, page and preloads refuse, so an experiment nobody turned on
 * adds nothing a page or a link could reach. Plain local storage, so every
 * page and the worker read it while locked; it rides the settings backup.
 * The table and the rule live here, pure, for the service worker too; the
 * live setting and its hooks are hooks/experiments.
 */

import { IS_BETA_BUILD } from './feature-flags';

export const EXPERIMENTS = {
  pay: { label: 'pay another chain', note: 'send to a btc, eth, sol or near address' },
  buy: { label: 'in-wallet buy', note: 'off: buy opens peer in a tab' },
  ledgerShielded: { label: 'ledger shielded signing', note: 'off: ledger signs transparent only' },
  liquidity: { label: 'zec liquidity', note: "thorchain's zec pool" },
  vote: { label: 'vote', note: 'zcash governance' },
  stake: { label: 'stake', note: 'penumbra' },
  trade: { label: 'trade', note: 'penumbra.fi' },
  hyperliquid: { label: 'hyperliquid', note: 'usdc ramp', build: IS_BETA_BUILD },
  pqContacts: {
    label: 'post-quantum contacts',
    note: 'new cards carry a mike key · new and unaudited',
    build: IS_BETA_BUILD,
    // what it sets can't be taken back quietly: turned off later, its contacts
    // drop out of discovery. So only a person's own choice turns it on.
    off: true,
  },
  pqSessions: {
    label: 'forward-secret chats',
    note: '1:1 lines sealed by a ratchet · new and unaudited',
    build: IS_BETA_BUILD,
    // once a chat seals, it always seals, and the ratchet is never in a backup
    off: true,
  },
} as const satisfies Record<
  string,
  { label: string; note: string; build?: boolean; off?: boolean }
>;

export type Experiment = keyof typeof EXPERIMENTS;

/** the experiments this build has at all */
export const EXPERIMENT_IDS = (Object.keys(EXPERIMENTS) as Experiment[]).filter(
  id => (EXPERIMENTS[id] as { build?: boolean }).build !== false,
);

export interface ExperimentInputs {
  experiments?: Partial<Record<string, boolean>>;
  /** the single switch before each experiment had its own */
  betaFeatures?: boolean;
}

/**
 * The person's choice for this one, else their old single switch, else the
 * build's; an experiment marked `off` waits for its own choice.
 */
export const experimentIn = (stored: ExperimentInputs, id: Experiment): boolean =>
  EXPERIMENT_IDS.includes(id) &&
  (stored.experiments?.[id] ??
    ((EXPERIMENTS[id] as { off?: boolean }).off ? false : (stored.betaFeatures ?? IS_BETA_BUILD)));
