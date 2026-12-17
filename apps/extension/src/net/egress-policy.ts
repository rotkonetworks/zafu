/**
 * Everything zafu may talk to, and when.
 *
 * Default deny. A destination is contacted only when
 *  - it serves a network the user enabled (the endpoint they have configured
 *    for it, never a hardcoded host - change the endpoint and the allowance
 *    moves with it), or
 *  - it is an optional service the user turned on, through its own setting or
 *    by saying yes to {@link requestEgressOptIn}.
 * A per-destination and per-host allow/block from the user wins over both.
 *
 * This file compiles settings into an {@link EgressTable}; `./egress-table`
 * decides a request against it. Both are pure: storage, the channel to other
 * realms and the patched globals live in `./egress`.
 */

import {
  COSMOS_CHAINS,
  getCosmosChain,
  onCosmosChainsAdded,
  type CosmosChainConfig,
  type CosmosChainId,
} from '@repo/wallet/networks/cosmos/chains';
import { LIVE_REGISTRY_DIR, REGISTRY_EGRESS } from '../transparent/registry-endpoint';
import { ZCASHME_BASE_URL } from '../services/zcashme/api';
import { THORNODE_URLS } from '../services/thornode';
import { MIDGARD_URL } from '../services/midgard';
import { DEFAULT_CONTACT_DISCOVERY_RELAY, discoveryOn } from '../config/contact-discovery-relay';
import {
  PEOPLE_RELAY,
  PEOPLE_RELAY_KEY,
  peopleRelays,
  type PeopleRelaySetting,
} from '../config/people-relay';
import { PENUMBRA_MAINNET_ENDPOINTS, defaultPenumbraEndpoint } from '../config/penumbra-endpoints';
import {
  ZCASH_MAINNET_ENDPOINTS,
  ZCASH_TESTNET_ENDPOINT,
  defaultZcashEndpoint,
} from '../config/zcash-endpoints';
import { experimentIn, type Experiment, type ExperimentInputs } from '../config/experiments';
import { BUNDLED_SERVICE_CONFIG } from '../services/voting/bundled-config';
import { BASE_RPC, PEER_HOSTS } from '../config/ramps';
import { HYPERLIQUID_API, UNIT_API } from '@repo/wallet/networks/hyperliquid/api';
import { PAY_APPS } from '../buy/apps';
import { hostOf, isPrivateNetworkHost } from './destination';
import { backendKey, backendOfEndpoint, isZcashBackend } from '../state/keyring/zcash-backend';
import {
  matchRules,
  type EgressRealm,
  type EgressRule,
  type EgressTable,
  type RequestClass,
} from './egress-table';
import type { NetPurpose } from './purpose';
import { isLaunched } from '../config/networks';
import { NYM } from './nym-bridge';
import { PROXY_APPLIED_KEY, PROXY_KEY, proxyInUse } from './proxy';
import { transportFor } from './nym-plan';

export type { EgressDecision, EgressRealm, EgressReason, EgressTable } from './egress-table';

/** where a chain's user-edited rpc pool is stored; noble + injective keep the keys they shipped with */
export const rpcPoolKey = (chainId: CosmosChainId): string =>
  chainId === 'injective'
    ? 'injectiveRpcPool'
    : chainId === 'noble'
      ? 'nobleRpcEndpoints'
      : `${chainId}RpcEndpoints`;

/** The storage keys the policy reads. A change to any of them recompiles the table. */
export const EGRESS_INPUT_KEYS: string[] = [
  'enabledNetworks',
  'networkEndpoints',
  'grpcEndpoint',
  'customNetworks',
  'netEgress',
  'zidDiscovery',
  'zcashMeConfig',
  'keplrCompat',
  'zcashWallets',
  'vaults',
  'zcashBackends',
  PROXY_KEY,
  PROXY_APPLIED_KEY,
  PEOPLE_RELAY_KEY,
  ...Object.keys(COSMOS_CHAINS).map(rpcPoolKey),
  'experiments',
  'betaFeatures',
];

/** What those keys hold, read loosely: storage is written by older builds too. */
export interface EgressInputs {
  enabledNetworks?: string[];
  networkEndpoints?: Record<string, string | undefined>;
  grpcEndpoint?: string;
  customNetworks?: unknown[];
  netEgress?: {
    /** `trusted` only on v1 records: zafu auto-allowed them, the user never chose */
    destinations?: Record<string, { state?: string; trusted?: boolean }>;
    optIns?: Record<string, 'allowed' | 'blocked'>;
  };
  zidDiscovery?: { enabled?: boolean; relayEndpoint?: string };
  zcashMeConfig?: { mode?: string; mirrorUrl?: string };
  keplrCompat?: boolean;
  /** a pre-seal plaintext list; only `multisig.relayUrl` is read */
  zcashWallets?: { multisig?: { relayUrl?: unknown } }[];
  /** only a frost-multisig vault's plaintext `insensitive.relayUrl` is read */
  vaults?: { type?: unknown; insensitive?: { relayUrl?: unknown; zcashTestnet?: unknown } }[];
  /** the people relay's default and the other relays the person allowed */
  peopleRelay?: PeopleRelaySetting;
  /** what each zcash node said it is, by `backendKey` */
  zcashBackends?: Record<string, unknown>;
  /** the person's own proxy (./proxy): with it on, nym carries nothing */
  netProxy?: unknown;
  /** what the service worker found applying it: 'ok' or why not */
  netProxyApplied?: unknown;
  /** each experiment's switch (config/experiments) */
  experiments?: ExperimentInputs['experiments'];
  betaFeatures?: boolean;
}

/** nym's master switch as it acts: chosen, and no proxy of the person's carrying zafu instead */
const nymActive = (i: EgressInputs): boolean =>
  stateOf(destinationSpec(NYM)!, i).on && !proxyInUse(i.netProxy);

/**
 * How a destination earns its allowance:
 *  - `network`: required while any of these networks is enabled;
 *  - `optional`: off until the user opts in (its own setting, when it has
 *    one, counts as the opt-in);
 *  - `configured`: the user added it themselves, so it is on until blocked.
 */
export type DestinationKind =
  | {
      kind: 'network';
      networks: readonly string[];
      /** on without the network too: a wallet that needs it on its own */
      alsoFor?: (i: EgressInputs) => boolean;
    }
  | { kind: 'optional'; setting?: (i: EgressInputs) => boolean }
  | { kind: 'configured' };

export interface DestinationSpec {
  id: string;
  /** what the settings list calls it, lowercase */
  label: string;
  purpose: NetPurpose;
  gate: DestinationKind;
  /** the urls (host plus optional path prefix) it owns under these settings */
  urls: (i: EgressInputs) => (string | undefined)[];
  /** shelved service: not listed in settings, never on by default */
  hidden?: boolean;
  /** the only realm that may reach it */
  realm?: EgressRealm;
  /** shares the nym rows of its family (every cosmos chain's nodes) */
  family?: string;
  /** whether the node at `url` speaks what nym carries; every one does unless said */
  overNym?: (i: EgressInputs, url: string) => boolean;
  /** only this experiment reaches it: while it is off, nothing does, and nothing asks */
  experiment?: Experiment;
}

/** every cosmos chain's nodes share these rows */
const COSMOS = 'cosmos-chain';

const tx = 'cosmos/tx/v1beta1/txs';

/**
 * Requests that tie you to a transaction or an address, by destination. They
 * go over nym while it is on; everything else to the same host stays direct.
 * A path is a prefix under the destination's url; `''` is the whole
 * destination. `body` classifies by the request body (a JSON-RPC method on
 * a cometbft node's `/`) instead of the path.
 *
 * Stay direct, on purpose: sync (every wallet downloads the same blocks, and
 * nym cannot stream). A swap operator gets everything over nym, its public
 * reads too: a read direct beside a quote over nym, at the same moment,
 * would tie the two together by timing.
 *
 * zcash: only zidecar's grpc-web paths. nym's http client speaks http/1.1 and
 * a lightwalletd answers native grpc only over http/2 (measured: 404 through
 * nym), so a lightwalletd node stays direct rather than unreachable.
 *
 * A `direct` row pins a path direct even if a broader row would take it over nym.
 */
const NYM_CLASSES: {
  cls: RequestClass | 'direct';
  destination: string;
  paths: string[];
  body?: string;
}[] = [
  // the chain proof comes from your own node and names nothing about you
  { cls: 'direct', destination: 'zcash', paths: ['/zidecar.v1.Zidecar/GetFlyClientProof'] },
  { cls: 'broadcast', destination: 'zcash', paths: ['/zidecar.v1.Zidecar/SendTransaction'] },
  { cls: 'own-tx', destination: 'zcash', paths: ['/zidecar.v1.Zidecar/GetTransaction'] },
  {
    cls: 'names-you',
    destination: 'zcash',
    paths: ['/zidecar.v1.Zidecar/GetAddressUtxos', '/zidecar.v1.Zidecar/GetTaddressTxids'],
  },
  {
    cls: 'broadcast',
    destination: 'penumbra',
    paths: ['/penumbra.util.tendermint_proxy.v1.TendermintProxyService/BroadcastTxSync'],
  },
  {
    cls: 'own-tx',
    destination: 'penumbra',
    paths: ['/penumbra.util.tendermint_proxy.v1.TendermintProxyService/GetTx'],
  },
  { cls: 'broadcast', destination: COSMOS, paths: [`/${tx}`] },
  { cls: 'own-tx', destination: COSMOS, paths: [`/${tx}/`] },
  {
    cls: 'names-you',
    destination: COSMOS,
    paths: [
      '/cosmos/bank/v1beta1/balances',
      '/cosmos/auth/v1beta1/accounts',
      '/cosmos/tx/v1beta1/simulate',
    ],
  },
  { cls: 'broadcast', destination: COSMOS, paths: [''], body: '"method"\\s*:\\s*"broadcast_tx_' },
  {
    cls: 'names-you',
    destination: COSMOS,
    paths: [''],
    body: '"method"\\s*:\\s*"(abci_query|tx|tx_search)"',
  },
  { cls: 'broadcast', destination: 'thorchain', paths: [`/${tx}`] },
  { cls: 'own-tx', destination: 'thorchain', paths: [`/${tx}/`, '/thorchain/tx/'] },
  // the vote servers see your vote arrive. pir hides what it is asked by design and
  // its answers can be large (nym moves about 11 KB/s), so it stays direct
  { cls: 'names-you', destination: 'voting', paths: ['/shielded-vote'] },
  // every request to these names you or what you look up
  ...[
    'zcash-me',
    'peer',
    'base',
    'sponsor',
    'thorchain',
    'midgard',
    'near-swap',
    'hyperliquid',
    'unit',
    'rotko-cloud',
    PEOPLE_RELAY,
    'contact-discovery',
    'multisig-relay',
  ].map(destination => ({
    cls: 'names-you' as const,
    destination,
    paths: [''],
  })),
];

/**
 * The person's per-network choice of nym, stored as `optIns['nym:<id>']`
 * beside the master switch (`optIns.nym`, off unless chosen). Unset means `on` here. penumbra is
 * off by default: its transactions are already shielded, and ~10 s through
 * nym is two blocks. `direct` says what going direct reveals.
 */
export const NYM_GROUPS: {
  id: string;
  label: string;
  on: boolean;
  /** what goes over nym when on; everything else stays direct */
  nym: string;
  direct: string;
  members: string[];
}[] = [
  {
    id: 'zcash',
    label: 'zcash',
    on: true,
    nym: 'sends and your own lookups · sync direct',
    direct: 'the node sees your ip with the send',
    members: ['zcash'],
  },
  {
    id: 'penumbra',
    label: 'penumbra',
    on: true,
    nym: 'sends · sync direct',
    direct: 'the node sees your ip with the send',
    members: ['penumbra'],
  },
  {
    id: 'cosmos',
    label: 'cosmos chains',
    on: true,
    nym: 'sends and balance checks',
    direct: 'the node sees your ip and address',
    members: [COSMOS, 'sponsor'],
  },
  {
    id: 'hyperliquid',
    label: 'hyperliquid',
    on: true,
    nym: 'sends, withdrawals and balance checks',
    direct: 'hyperliquid sees your ip and address',
    members: ['hyperliquid', 'unit'],
  },
  {
    id: 'swaps',
    label: 'swaps',
    on: true,
    nym: 'everything a swap asks',
    direct: 'the swap sees your ip and address',
    members: ['thorchain', 'midgard', 'near-swap'],
  },
  {
    id: 'voting',
    label: 'zcash voting',
    on: true,
    nym: 'votes',
    direct: 'vote servers see your ip and vote',
    members: ['voting'],
  },
  {
    id: 'zcash-me',
    label: 'zcash.me',
    on: true,
    nym: 'lookups',
    direct: 'zcash.me sees your ip and lookup',
    members: ['zcash-me'],
  },
  {
    id: 'buy',
    label: 'buying zec',
    on: true,
    nym: 'everything it sends',
    direct: 'the apps see your ip and address',
    members: ['peer', 'base'],
  },
  {
    id: 'messages',
    label: 'messages',
    on: true,
    nym: 'every relay poll',
    direct: 'the relay sees your ip and when you are online',
    members: [PEOPLE_RELAY, 'contact-discovery', 'multisig-relay'],
  },
];

export const nymGroupKey = (id: string): string => `${NYM}:${id}`;

/** "keep nym ready while unlocked", per device: on unless set off */
export const NYM_KEEP_READY = 'nym-ready';

type NymGroup = (typeof NYM_GROUPS)[number];

const groupOf = (spec: DestinationSpec): NymGroup | undefined =>
  NYM_GROUPS.find(
    g => g.members.includes(spec.id) || (!!spec.family && g.members.includes(spec.family)),
  );

/** nym's exits only open these ports: a node on any other stays direct rather than unreachable */
const NYM_EXIT_PORTS = new Set(['443', '80', '81', '9001']);

const portOf = (url: string): string => {
  const u = new URL(url);
  return u.port || (u.protocol === 'http:' || u.protocol === 'ws:' ? '80' : '443');
};

/** nym can carry a request to this node: open at the exits, on the internet, and it speaks it */
const nymReaches = (spec: DestinationSpec, i: EgressInputs, url: string): boolean =>
  NYM_EXIT_PORTS.has(portOf(url)) &&
  !isPrivateNetworkHost(hostOf(url) ?? '') &&
  (spec.overNym?.(i, url) ?? true);

/** what a network's sheet row shows: the person's choice, and whether nym can carry it */
export type NymGroupView = 'nym' | 'direct' | 'unreachable';

export const nymGroupView = (i: EgressInputs, group: NymGroup): NymGroupView => {
  const chosen =
    transportFor({
      groupDefault: group.on,
      choice: i.netEgress?.optIns?.[nymGroupKey(group.id)],
      names: true,
      reachable: true,
      master: true,
      destinationOn: true,
    }) === 'nym';
  const reached = DESTINATIONS.filter(s => groupOf(s) === group && stateOf(s, i).on).every(s =>
    (urlsOf(s, i) ?? []).every(u => !u || !hostOf(u) || nymReaches(s, i, u)),
  );
  return !chosen ? 'direct' : reached ? 'nym' : 'unreachable';
};

/**
 * zidecar answers grpc-web over http/1.1; a lightwalletd answers native grpc
 * only over http/2, which nym's client does not speak (measured: 404).
 */
const zcashOverNym = (i: EgressInputs, url: string): boolean => {
  const told = i.zcashBackends?.[backendKey(url)];
  return (isZcashBackend(told) ? told : backendOfEndpoint(url)) === 'zidecar';
};

/** the user's own rpc pool for a chain: what its balance checks rotate across */
const rpcPool = (i: EgressInputs, chainId: CosmosChainId): string[] => {
  const pool = (i as Record<string, unknown>)[rpcPoolKey(chainId)];
  return Array.isArray(pool) ? pool.filter((u): u is string => typeof u === 'string') : [];
};

const endpoint = (i: EgressInputs, network: string): string | undefined =>
  i.networkEndpoints?.[network]?.trim() || undefined;

/** The user's zcash light client: the configured endpoint, else the shipped default. */
export const zcashEndpoint = (i: EgressInputs): string =>
  endpoint(i, 'zcash') ?? defaultZcashEndpoint().url;

/** Same resolution as `resolvePenumbraEndpoint`, over the loaded inputs. */
export const penumbraEndpoint = (i: EgressInputs): string =>
  endpoint(i, 'penumbra') ?? (i.grpcEndpoint?.trim() || defaultPenumbraEndpoint().url);

const customNetworkUrls = (i: EgressInputs): string[] =>
  (i.customNetworks ?? []).flatMap(n => {
    const r = n as { rpc?: unknown; rest?: unknown };
    return [r.rpc, r.rest].filter((u): u is string => typeof u === 'string');
  });

/** Networks zafu has no endpoint preset for: the configured endpoint only, plus what their client fetches. */
const OTHER_NETWORKS: Record<string, string[]> = {
  ethereum: [],
  bitcoin: [],
};

const list = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);

// zcashWallets is sealed at rest ({ encrypted }) and unreadable here; each
// multisig wallet's frost vault keeps its relay in plaintext `insensitive`,
// so the vaults are what tell the policy which relays a wallet uses
const multisigs = (i: EgressInputs): unknown[] => [
  ...list(i.vaults)
    .filter(v => v?.type === 'frost-multisig')
    .map(v => v.insensitive?.relayUrl),
  ...list(i.zcashWallets)
    .filter(w => w?.multisig)
    .map(w => w.multisig!.relayUrl),
];

/** the person has a multisig wallet, read without unsealing anything */
export const hasMultisig = (i: EgressInputs): boolean => multisigs(i).length > 0;

const multisigRelays = (i: EgressInputs): string[] =>
  multisigs(i).filter((u): u is string => typeof u === 'string' && !!u);

/**
 * The table. Order matters only on an exact tie (same host, same path
 * prefix), where the earlier row wins: the configured endpoint before the
 * preset pool it came from.
 */
/** a cosmos chain's nodes: on while a flow uses the chain (useChainInUse) */
const chainNodes = (chain: CosmosChainConfig): DestinationSpec => ({
  id: chain.id,
  family: COSMOS,
  label: `${chain.name.toLowerCase()} nodes`,
  purpose: 'chain-rpc',
  gate: { kind: 'network', networks: [chain.id] },
  urls: i => [
    endpoint(i, chain.id),
    chain.rpcEndpoint,
    chain.restEndpoint,
    ...(chain.rpcEndpoints ?? []),
    ...rpcPool(i, chain.id),
  ],
});

/** a nym group's requests go over nym: the global switch is on and the group is not set to direct */
export const groupOverNym = (i: EgressInputs, id: NymGroup['id']): boolean => {
  const group = NYM_GROUPS.find(g => g.id === id);
  return (
    transportFor({
      groupDefault: group?.on,
      choice: i.netEgress?.optIns?.[nymGroupKey(id)],
      names: true,
      reachable: true,
      master: nymActive(i),
      destinationOn: true,
    }) === 'nym'
  );
};

export const DESTINATIONS: DestinationSpec[] = [
  {
    id: 'zcash',
    label: 'zcash light client',
    purpose: 'chain-rpc',
    gate: { kind: 'network', networks: ['zcash'] },
    urls: i => [zcashEndpoint(i)],
    overNym: zcashOverNym,
  },
  {
    id: 'zcash-testnet',
    label: 'zcash testnet light client',
    purpose: 'chain-rpc',
    gate: {
      kind: 'network',
      networks: ['zcash-testnet'],
      // a cold wallet holding a testnet key syncs there whatever the seed wallet does
      alsoFor: i => list(i.vaults).some(v => v?.insensitive?.zcashTestnet === true),
    },
    urls: () => [ZCASH_TESTNET_ENDPOINT],
    // the same sends and lookups as zcash, so the same nym rows
    family: 'zcash',
    overNym: zcashOverNym,
  },
  {
    id: 'penumbra',
    label: 'penumbra node',
    purpose: 'chain-rpc',
    gate: { kind: 'network', networks: ['penumbra'] },
    urls: i => [penumbraEndpoint(i)],
  },
  // the penumbra asset registry (json + icons) is bundled at build time
  // (@penumbrafi/registry, see packages/context/src/registry-client.ts and
  // shared/components/registry-icons.ts). The one runtime copy is the signed
  // newer registry below, asked for when a chain zafu doesn't know goes live.
  {
    id: REGISTRY_EGRESS,
    label: 'penumbra registry updates',
    purpose: 'registry',
    gate: { kind: 'optional' },
    urls: () => [LIVE_REGISTRY_DIR],
  },
  ...Object.values(COSMOS_CHAINS).map(chainNodes),
  // one fixed host for balances and for signed actions: every request names
  // the person's address, and none is made until the network is on
  {
    id: 'hyperliquid',
    label: 'hyperliquid api',
    purpose: 'chain-rpc',
    gate: { kind: 'network', networks: ['hyperliquid'] },
    urls: () => [HYPERLIQUID_API],
  },
  // zec in and out of hyperliquid: asked for an address or an operation,
  // each request naming the person's hyperliquid or zcash address
  {
    id: 'unit',
    label: 'unit · zec on hyperliquid',
    purpose: 'chain-rpc',
    gate: { kind: 'network', networks: ['hyperliquid'] },
    urls: () => [UNIT_API],
  },
  ...Object.entries(OTHER_NETWORKS).map(
    ([id, urls]): DestinationSpec => ({
      id,
      label: `${id} node`,
      purpose: 'chain-rpc',
      gate: { kind: 'network', networks: [id] },
      urls: i => [endpoint(i, id), ...urls],
    }),
  ),
  {
    id: 'custom-networks',
    label: 'your own networks',
    purpose: 'chain-rpc',
    gate: { kind: 'configured' },
    urls: customNetworkUrls,
  },
  {
    id: 'zcash-servers',
    // the node sheet's speed test
    label: 'other zcash servers',
    purpose: 'indexer',
    gate: { kind: 'optional' },
    urls: () => ZCASH_MAINNET_ENDPOINTS.map(p => p.url),
  },
  {
    id: 'penumbra-servers',
    label: 'other penumbra nodes',
    purpose: 'indexer',
    gate: { kind: 'optional' },
    urls: () => PENUMBRA_MAINNET_ENDPOINTS.map(p => p.url),
  },
  {
    id: 'zcash-me',
    label: 'zcash.me directory',
    purpose: 'registry',
    gate: { kind: 'optional', setting: i => (i.zcashMeConfig?.mode ?? 'off') !== 'off' },
    urls: i => [ZCASHME_BASE_URL, i.zcashMeConfig?.mirrorUrl?.trim() || undefined],
  },
  {
    id: 'contact-discovery',
    label: 'contact discovery relay',
    purpose: 'relay',
    gate: { kind: 'optional', setting: i => discoveryOn(i.zidDiscovery) },
    urls: i => [
      `${(i.zidDiscovery?.relayEndpoint?.trim() || DEFAULT_CONTACT_DISCOVERY_RELAY).replace(/\/$/, '')}/bucket`,
    ],
  },
  {
    id: PEOPLE_RELAY,
    // group rooms, their 1-hour doors and pair rooms: asked once, at first use
    label: 'people relay',
    purpose: 'relay',
    gate: { kind: 'optional' },
    urls: i => peopleRelays(i.peopleRelay).map(base => `${base}/bucket`),
  },
  {
    id: 'chat-relay',
    label: 'chat relay',
    purpose: 'relay',
    gate: { kind: 'optional' },
    // the websocket relay lives on relay.zafu.pro with every other relay
    urls: () => ['wss://relay.zafu.pro/ws'],
  },
  {
    id: 'multisig-relay',
    label: 'multisig relay',
    purpose: 'relay',
    gate: { kind: 'optional' },
    urls: i => ['https://relay.zafu.pro', ...multisigRelays(i)],
  },
  {
    id: 'voting',
    // the config (which servers to ask) is bundled with the release, not
    // fetched - these are the vote and pir hosts it names.
    label: 'zcash voting',
    purpose: 'vote',
    gate: { kind: 'optional' },
    experiment: 'vote',
    urls: () =>
      [...BUNDLED_SERVICE_CONFIG.vote_servers, ...BUNDLED_SERVICE_CONFIG.pir_endpoints].map(
        s => s.url,
      ),
  },
  // buying zec with cash: asked once, together, on the buy page's first screen
  {
    id: 'peer',
    label: 'peer',
    purpose: 'buy',
    gate: { kind: 'optional' },
    experiment: 'buy',
    urls: () => PEER_HOSTS,
  },
  {
    id: 'base',
    label: 'base network',
    purpose: 'buy',
    gate: { kind: 'optional' },
    urls: () => [BASE_RPC],
  },
  // the app a buy reads once, to find the payment: allowed at that tap
  ...PAY_APPS.filter(a => a.hosts.length).map(
    (a): DestinationSpec => ({
      id: `pay-${a.id}`,
      label: a.name,
      purpose: 'buy',
      gate: { kind: 'optional' },
      urls: () => a.hosts.map(h => `https://${h}`),
    }),
  ),
  {
    id: 'sponsor',
    label: 'zafu gas sponsor',
    purpose: 'chain-rpc',
    // over nym it learns only that some address wants gas, so no ask; sent direct it would see your ip, so it asks first
    gate: {
      kind: 'optional',
      setting: i => !!i.enabledNetworks?.includes('injective') && groupOverNym(i, 'cosmos'),
    },
    urls: () => ['https://sponsor.zafu.pro'],
  },
  {
    id: 'near-swap',
    label: 'near intents swap',
    purpose: 'swap',
    gate: { kind: 'optional' },
    urls: () => ['https://1click.chaindefuser.com'],
  },
  // thornode: swaps over thorchain and the zec liquidity page both read it
  {
    id: 'thorchain',
    label: 'thornode',
    purpose: 'swap',
    gate: { kind: 'optional' },
    urls: () => THORNODE_URLS,
  },
  // thorchain's indexer: the liquidity page's activity and an address's history
  {
    id: 'midgard',
    label: 'midgard',
    purpose: 'swap',
    gate: { kind: 'optional' },
    urls: () => [MIDGARD_URL],
  },
  {
    id: 'skip',
    label: 'skip ibc routing',
    purpose: 'swap',
    gate: { kind: 'optional' },
    urls: () => ['https://api.skip.build'],
  },
  {
    id: NYM,
    // asked at every tunnel start: the directory sees that you use nym, not
    // what you send. The entry gateway is whichever the directory offers, on
    // its websocket port.
    label: 'nym',
    purpose: 'relay',
    // on only when the person chose it (onboarding, settings): slower, fails more
    gate: { kind: 'optional' },
    urls: () => ['https://validator.nymtech.net/api', 'wss://*:9001'],
    realm: 'nym',
  },
  {
    id: 'rotko-cloud',
    label: 'rotko cloud',
    purpose: 'indexer',
    gate: { kind: 'optional' },
    urls: () => ['https://api.rotko.net'],
  },
  {
    id: 'license',
    label: 'license server',
    purpose: 'license',
    gate: { kind: 'optional' },
    urls: () => ['https://license.zafu.pro', 'https://zpro.rotko.net'],
    hidden: true,
  },
];

// a verified live registry can add chains after this module loaded: give each
// its gated row and its rpc-pool key, like the bundled ones
onCosmosChainsAdded(ids => {
  for (const id of ids) {
    if (!DESTINATIONS.some(d => d.id === id)) {
      DESTINATIONS.push(chainNodes(getCosmosChain(id)));
      EGRESS_INPUT_KEYS.push(rpcPoolKey(id));
    }
  }
});

/** a destination's urls; one malformed input must not cost every other destination its row */
const urlsOf = (spec: DestinationSpec, i: EgressInputs): (string | undefined)[] | undefined => {
  try {
    return spec.urls(i);
  } catch (e) {
    console.warn(`[egress] could not resolve ${spec.id}:`, e);
    return undefined;
  }
};

export const destinationSpec = (id: string): DestinationSpec | undefined =>
  DESTINATIONS.find(d => d.id === id);

/** Why a destination is on or off right now - what the settings row says. */
export type DestinationWhy =
  | 'network'
  | 'network-off'
  | 'experiment-off'
  | 'setting'
  | 'configured'
  | 'you-allowed'
  | 'you-blocked'
  | 'default-off';

export interface DestinationView {
  id: string;
  label: string;
  purpose: NetPurpose;
  kind: DestinationKind['kind'];
  /** an enabled network needs it (or the user added it): blocking it breaks that network */
  needed: boolean;
  /** the enabled networks it serves, for "zcash cannot sync while this is blocked" */
  networks: string[];
  on: boolean;
  why: DestinationWhy;
  /** the hosts it would contact, `host` or `host/path` */
  hosts: string[];
}

const stateOf = (spec: DestinationSpec, i: EgressInputs): { on: boolean; why: DestinationWhy } => {
  const choice = i.netEgress?.optIns?.[spec.id];
  if (choice === 'blocked') {
    return { on: false, why: 'you-blocked' };
  }
  // a network this build does not offer is never contacted, whatever was allowed
  if (spec.gate.kind === 'network' && !spec.gate.networks.some(isLaunched)) {
    return { on: false, why: 'network-off' };
  }
  // nor is what only an experiment that is off would reach
  if (spec.experiment && !experimentIn(i, spec.experiment)) {
    return { on: false, why: 'experiment-off' };
  }
  if (choice === 'allowed' && !spec.hidden) {
    return { on: true, why: 'you-allowed' };
  }
  const gate = spec.gate;
  if (gate.kind === 'configured') {
    return { on: true, why: 'configured' };
  }
  if (gate.kind === 'network') {
    const enabled = gate.networks.some(n => i.enabledNetworks?.includes(n)) || !!gate.alsoFor?.(i);
    return enabled ? { on: true, why: 'network' } : { on: false, why: 'network-off' };
  }
  return gate.setting?.(i) ? { on: true, why: 'setting' } : { on: false, why: 'default-off' };
};

const targetOf = (url: string): { host: string; path: string } | undefined => {
  // any host on a port: kept literal, a browser's url parser escapes the `*`
  const anyHost = /^wss?:\/\/\*(:\d+)\/?$/.exec(url);
  if (anyHost) {
    return { host: `*${anyHost[1]}`, path: '' };
  }
  const host = hostOf(url);
  if (!host) {
    return undefined;
  }
  const path = new URL(url).pathname;
  return { host, path: path === '/' ? '' : path };
};

const REASON: Partial<Record<DestinationWhy, EgressRule['reason']>> = {
  'you-blocked': 'blocked',
  'network-off': 'network-off',
  'experiment-off': 'network-off',
  'default-off': 'opt-in',
};

/** Every destination with its current state: the "everything zafu talks to" list. */
export const describeEgress = (i: EgressInputs): DestinationView[] => {
  const table = compileEgress(i);
  // a network this build does not offer is not listed either
  return DESTINATIONS.filter(
    d => !d.hidden && (d.gate.kind !== 'network' || d.gate.networks.some(isLaunched)),
  ).map(spec => {
    const { on, why } = stateOf(spec, i);
    // only the hosts this destination owns: the configured zcash endpoint is
    // the light client's, not also one of the "other zcash servers"
    const hosts = spec.urls(i).flatMap(u => {
      const t = u ? targetOf(u) : undefined;
      const owned =
        t && matchRules(table, `https://${t.host}${t.path}`).some(r => r.destination === spec.id);
      return owned ? [`${t.host}${t.path}`] : [];
    });
    const networks =
      spec.gate.kind === 'network'
        ? spec.gate.networks.filter(n => i.enabledNetworks?.includes(n))
        : [];
    return {
      id: spec.id,
      label: spec.label,
      purpose: spec.purpose,
      kind: spec.gate.kind,
      needed: networks.length > 0 || (spec.gate.kind === 'configured' && hosts.length > 0),
      networks,
      on,
      why,
      hosts: [...new Set(hosts)],
    };
  });
};

/** Compile settings into the table every realm decides against. */
export const compileEgress = (i: EgressInputs): EgressTable => {
  const rules: EgressRule[] = [];
  const nym = nymActive(i);
  const carrying = new Set<string>();
  for (const spec of DESTINATIONS) {
    const { on, why } = stateOf(spec, i);
    const group = groupOf(spec);
    const urls = urlsOf(spec, i);
    if (!urls) {
      continue;
    }
    for (const url of urls) {
      const target = url ? targetOf(url) : undefined;
      if (target) {
        const rule: EgressRule = {
          ...target,
          destination: spec.id,
          allow: on,
          reason: on ? undefined : REASON[why],
          ...(spec.gate.kind === 'optional' ? { shared: true } : {}),
          // asset metadata names no one, and nym's own directory is only nym
          ...(spec.purpose !== 'registry' && !spec.realm ? { noRedirect: true as const } : {}),
          ...(spec.realm ? { realm: spec.realm } : {}),
        };
        rules.push(rule);
        const transport = transportFor({
          groupDefault: group?.on,
          choice: group && i.netEgress?.optIns?.[nymGroupKey(group.id)],
          names: true,
          reachable: nymReaches(spec, i, url!),
          master: nym,
          destinationOn: on,
        });
        if (transport !== 'nym') {
          continue;
        }
        carrying.add(spec.id);
        const ours = NYM_CLASSES.filter(
          c => c.destination === spec.id || c.destination === spec.family,
        );
        for (const { cls, paths, body } of ours) {
          for (const p of paths) {
            if (cls === 'direct') {
              rules.push({
                ...rule,
                path: `${target.path}${p}`,
                nym: undefined,
                nymBody: undefined,
              });
            } else if (body) {
              (rule.nymBody ??= []).push([body, cls]);
            } else if (p === '') {
              rule.nym = cls;
            } else {
              rules.push({ ...rule, path: `${target.path}${p}`, nym: cls, nymBody: undefined });
            }
          }
        }
      }
    }
  }
  const hosts: EgressTable['hosts'] = {};
  for (const [host, record] of Object.entries(i.netEgress?.destinations ?? {})) {
    if (record?.state === 'blocked' || (record?.state === 'allowed' && !record.trusted)) {
      hosts[host] = record.state;
    }
  }
  return {
    rules,
    hosts,
    adhoc: i.keplrCompat === true,
    nym,
    nymVia: [...carrying],
    nymKeepReady: i.netEgress?.optIns?.[NYM_KEEP_READY] !== 'blocked',
    ...(proxyInUse(i.netProxy) && i.netProxyApplied !== 'ok' ? { proxyDown: true } : {}),
  };
};
