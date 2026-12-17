/**
 * Rotko Cloud & Confidential Zcash TEE control client.
 *
 * Pure typed service functions over `fetch` (guarded by zafu's egress wrapper
 * under the optional `'rotko-cloud'` destination). Zero background requests:
 * nothing here runs until the user opens the cloud / agent screen and opts in.
 */

import { ed25519 } from '@noble/curves/ed25519';
import { resolveZidKeypair, type ZidSitePreference } from '../../state/identity';

export const ROTKO_CLOUD_API = 'https://api.rotko.net';
export const ROTKO_CLOUD_ORIGIN = 'https://rotko.net';
export const ROTKO_CLOUD_EGRESS = 'rotko-cloud';
export const ROTKO_CLOUD_NODES_KEY = 'rotkoCloudNodes';
export const ROTKO_CLOUD_SESSION_KEY = 'rotkoCloudSession';

export type CloudDeployKind = 'tee-zcash' | 'zcash-node' | 'zcash-testnet-node' | 'zcash';

export interface CloudDeployTemplate {
  readonly kind: CloudDeployKind;
  readonly label: string;
  readonly desc: string;
  readonly os: string;
  readonly app?: string;
  readonly accessMode?: 'confidential';
  readonly vcpu: number;
  readonly ramGb: number;
  readonly diskGb: number;
  readonly cls: 'zen2' | 'zen3';
  readonly testnet?: boolean;
}

export const CLOUD_DEPLOY_TEMPLATES: readonly CloudDeployTemplate[] = [
  {
    kind: 'tee-zcash',
    label: 'tee agent',
    desc: 'amd sev-snp · sealed wallet · own zidecar · mcp',
    os: 'tee-zcash',
    accessMode: 'confidential',
    vcpu: 1,
    ramGb: 2,
    diskGb: 25,
    cls: 'zen3',
  },
  {
    kind: 'zcash-node',
    label: 'zcash full node',
    desc: 'mainnet zakurad + zidecar · private light client',
    os: 'debian',
    app: 'zcash-node',
    vcpu: 1,
    ramGb: 2,
    diskGb: 40,
    cls: 'zen2',
  },
  {
    kind: 'zcash-testnet-node',
    label: 'zcash testnet node',
    desc: 'nu8 testnet zakurad + zidecar',
    os: 'debian',
    app: 'zcash-testnet-node',
    vcpu: 1,
    ramGb: 4,
    diskGb: 40,
    cls: 'zen2',
    testnet: true,
  },
  {
    kind: 'zcash',
    label: 'zcash wallet server',
    desc: 'always-on zclid + web panel',
    os: 'debian',
    app: 'zcash',
    vcpu: 0.5,
    ramGb: 1,
    diskGb: 25,
    cls: 'zen2',
  },
];

export interface CloudSession {
  token: string;
  identity: string;
}

export interface CloudAccount {
  identity: string;
  available_usd: number;
  balance_usd?: number;
}

export interface CloudVm {
  id?: string;
  short_id?: string;
  vmid: number;
  name?: string;
  status: string;
  os?: string | null;
  access_mode?: string | null;
  enclave_url?: string | null;
  enclave_domain?: string | null;
  app?: { kind?: string; title?: string; state?: string; error?: string | null } | null;
  vcpu?: number;
  ram_gb?: number;
  disk_gb?: number;
}

export interface TeeStatus {
  ok: boolean;
  reachable: boolean;
  enclave_url: string;
  network?: string | null;
  zcash_address?: string | null;
  zcash_address_mainnet?: string | null;
  zcash_address_testnet?: string | null;
  claimed?: boolean | null;
  effective_endpoint?: string | null;
}

export interface CloudOrder {
  id: string;
  status: string;
  price_usd_month: number;
  payment: {
    method: string;
    amount: string;
    destination: string;
    confirmations?: number;
    status?: string;
  };
  access_token?: string;
}

export interface CloudFaucetStatus {
  ok: boolean;
  faucet_url: string;
  drip_configured: boolean;
  eligible: boolean;
  mode: 'drip' | 'public';
  ready: boolean;
  reason?: string | null;
  balance?: string | null;
  remaining_today?: string | null;
  daily_allowance?: string | null;
  default_amount?: string | null;
}

export interface CloudFaucetClaim {
  id: string;
  status: string;
  address?: string;
  amount?: string;
  txid?: string | null;
  explorerUrl?: string | null;
  error?: string | null;
}

export interface PersonalZcashNode {
  id: string;
  label: string;
  url: string;
  network: 'mainnet' | 'testnet';
  kind: 'tee-zcash' | 'zcash-node';
}

export const vmSlugOf = (vm: Pick<CloudVm, 'id' | 'short_id' | 'vmid'>): string =>
  vm.short_id || (vm.id ? vm.id.slice(0, 8) : String(vm.vmid));

export const enclaveUrlOf = (vm: CloudVm): string | undefined => {
  if (vm.enclave_url) {
    return vm.enclave_url.replace(/\/$/, '');
  }
  if (vm.os === 'tee-zcash') {
    const dom = vm.enclave_domain || `${vmSlugOf(vm)}.tee.rotko.net`;
    return `https://${dom}`;
  }
  return undefined;
};

export const isZcashCloudVm = (vm: CloudVm): boolean =>
  vm.os === 'tee-zcash' ||
  vm.app?.kind === 'zcash' ||
  vm.app?.kind === 'zcash-node' ||
  vm.app?.kind === 'zcash-testnet-node';

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

async function cloudRequest<T>(
  path: string,
  opts: { token?: string; method?: string; body?: unknown; baseUrl?: string } = {},
): Promise<T> {
  const base = (opts.baseUrl ?? ROTKO_CLOUD_API).replace(/\/$/, '');
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.token) {
    headers['authorization'] = `Bearer ${opts.token}`;
  }
  const res = await fetch(`${base}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      (typeof data['message'] === 'string' && data['message']) ||
      (typeof data['error'] === 'string' && data['error']) ||
      `rotko cloud returned ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

/**
 * Sign into Rotko Cloud using this wallet's ZID ed25519 key for `https://rotko.net`,
 * matching the exact identity `www.rotko.net` sees when clicking "Sign in with Zafu".
 */
export async function signInRotkoCloud(
  mnemonic: string,
  opts: { pref?: ZidSitePreference; zidIndex?: number; baseUrl?: string } = {},
): Promise<CloudSession> {
  const kp = resolveZidKeypair(mnemonic, ROTKO_CLOUD_ORIGIN, opts.pref, opts.zidIndex ?? 0);
  try {
    const address = toHex(kp.publicKey);
    const { message } = await cloudRequest<{ message: string }>('/v1/auth/wallet/challenge', {
      method: 'POST',
      body: { chain: 'zafu', address },
      baseUrl: opts.baseUrl,
    });
    const sig = ed25519.sign(new TextEncoder().encode(message), kp.privateKey);
    const verified = await cloudRequest<{ token: string; identity: string }>(
      '/v1/auth/wallet/verify',
      {
        method: 'POST',
        body: { chain: 'zafu', address, signature: toHex(sig) },
        baseUrl: opts.baseUrl,
      },
    );
    return { token: verified.token, identity: verified.identity };
  } finally {
    kp.privateKey.fill(0);
  }
}

export const fetchCloudAccount = (token: string, baseUrl?: string) =>
  cloudRequest<CloudAccount>('/v1/me/account', { token, baseUrl });

export const fetchCloudVms = (token: string, baseUrl?: string) =>
  cloudRequest<CloudVm[]>('/v1/me/vms', { token, baseUrl });

export const fetchVmTeeStatus = (token: string, vmRef: string, baseUrl?: string) =>
  cloudRequest<TeeStatus>(`/v1/me/vms/${encodeURIComponent(vmRef)}/tee-status`, {
    token,
    baseUrl,
  });

export const vmPowerAction = (
  token: string,
  vmRef: string,
  action: 'start' | 'stop' | 'reboot',
  baseUrl?: string,
) =>
  cloudRequest<{ ok: boolean }>(`/v1/me/vms/${encodeURIComponent(vmRef)}/${action}`, {
    token,
    method: 'POST',
    baseUrl,
  });

/** Build the `/v1/orders` config payload for one of our Zcash cloud templates. */
export function buildCloudDeployConfig(
  template: CloudDeployTemplate,
  opts: { hostname?: string } = {},
): Record<string, unknown> {
  const config: Record<string, unknown> = {
    os: template.os,
    vcpu: template.vcpu,
    ram_gb: template.ramGb,
    disk_gb: template.diskGb,
    node_class: template.cls,
    ipv4: false,
  };
  if (template.app) {
    config['app'] = template.app;
  }
  if (template.accessMode) {
    config['access_mode'] = template.accessMode;
  }
  const host = opts.hostname?.trim();
  if (host) {
    config['hostname'] = host;
  }
  return config;
}

export const createCloudOrder = (
  token: string,
  identity: string,
  template: CloudDeployTemplate,
  opts: { hostname?: string; baseUrl?: string } = {},
) =>
  cloudRequest<CloudOrder>('/v1/orders', {
    token,
    method: 'POST',
    body: {
      product: 'vm',
      config: buildCloudDeployConfig(template, opts),
      email: identity,
      method: 'zcash',
    },
    baseUrl: opts.baseUrl,
  });

export const settleCloudOrderOnCredit = (token: string, orderId: string, baseUrl?: string) =>
  cloudRequest<{ ok: boolean }>(`/v1/me/orders/${encodeURIComponent(orderId)}/settle-credit`, {
    token,
    method: 'POST',
    baseUrl,
  });

export const getCloudOrder = (token: string, orderId: string, baseUrl?: string) =>
  cloudRequest<CloudOrder>(`/v1/orders/${encodeURIComponent(orderId)}`, { token, baseUrl });

export const fetchFaucetStatus = (token: string, baseUrl?: string) =>
  cloudRequest<CloudFaucetStatus>('/v1/me/faucet', { token, baseUrl });

export const dripFaucet = (
  token: string,
  req: { vmid?: string; address?: string; amount?: string },
  baseUrl?: string,
) =>
  cloudRequest<{
    ok: boolean;
    id: string;
    status: string;
    address: string;
    amount?: string;
    remaining_today?: string | null;
  }>('/v1/me/faucet/drip', {
    token,
    method: 'POST',
    body: req,
    baseUrl,
  });

export const getFaucetClaim = (token: string, id: string, baseUrl?: string) =>
  cloudRequest<CloudFaucetClaim>(`/v1/me/faucet/claims/${encodeURIComponent(id)}`, {
    token,
    baseUrl,
  });

/** Persist user's deployed personal zidecar/enclave endpoints locally so NodeSheet offers them offline. */
export async function savePersonalNodes(nodes: PersonalZcashNode[]): Promise<void> {
  await chrome.storage.local.set({ [ROTKO_CLOUD_NODES_KEY]: nodes });
}

export async function loadPersonalNodes(): Promise<PersonalZcashNode[]> {
  try {
    const raw = (await chrome.storage.local.get(ROTKO_CLOUD_NODES_KEY))[ROTKO_CLOUD_NODES_KEY];
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter(
      (n): n is PersonalZcashNode =>
        typeof n === 'object' &&
        n !== null &&
        typeof (n as PersonalZcashNode).url === 'string' &&
        typeof (n as PersonalZcashNode).label === 'string',
    );
  } catch {
    return [];
  }
}

export async function saveCloudSession(session: CloudSession | null): Promise<void> {
  if (session) {
    await chrome.storage.session.set({ [ROTKO_CLOUD_SESSION_KEY]: session });
  } else {
    await chrome.storage.session.remove(ROTKO_CLOUD_SESSION_KEY);
  }
}

export async function loadCloudSession(): Promise<CloudSession | null> {
  try {
    const raw = (await chrome.storage.session.get(ROTKO_CLOUD_SESSION_KEY))[
      ROTKO_CLOUD_SESSION_KEY
    ] as CloudSession | undefined;
    return raw && typeof raw.token === 'string' && typeof raw.identity === 'string' ? raw : null;
  } catch {
    return null;
  }
}
