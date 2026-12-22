/**
 * Opt-in destination-chain settlement verification for crosschain swaps.
 *
 * Strictly off by default for every route - even chains covered by zafu's nym
 * egress routing. When opted in, each chain uses zafu's existing egress-guarded
 * client so no request ever bypasses the egress guard.
 */

import { COSMOS_CHAINS } from '@repo/wallet/networks/cosmos/chains';
import { baseReader } from '../../buy/base-chain';
import { requestEgressOptIn } from '../../net/egress-opt-in';
import { ZidecarClient } from '../keyring/zidecar-client';
import type { PrivacySettings } from '../privacy';
import type { SwapStatusView } from './provider';

export type DestinationRouteClass = 'nym-covered' | 'non-nym';

export interface DestinationVerificationPolicy {
  /** opt-in verification for chains covered by zafu's nym routing */
  verifyNymCovered: boolean;
  /** separate opt-in verification for chains not covered by nym mixnet */
  verifyNonNym: boolean;
}

export type VerificationState =
  | 'disabled'
  | 'pending-hash'
  | 'checking'
  | 'verified'
  | 'unsupported'
  | 'failed';

export interface VerificationResult {
  state: VerificationState;
  line: string;
}

export interface DestinationCheckRequest {
  /** destination chain id (lowercase, e.g. 'zec', 'base', 'noble', 'btc') */
  chain: string;
  /** destination transaction hash reported by the swap provider */
  txHash?: string;
  policy: DestinationVerificationPolicy;
}

export type ChainVerifier = (txHash: string) => Promise<VerificationResult>;

export interface DestinationCheckContext {
  zcashEndpoint?: string;
  penumbraEndpoint?: string;
  /** optional override/extension for non-nym chains (must still use egress-guarded fetch) */
  nonNymVerifier?: (chain: string, txHash: string) => Promise<VerificationResult>;
  /** injectable per-chain overrides for unit tests */
  verifiers?: Partial<Record<string, ChainVerifier>>;
}

export const LINE_UNVERIFIED = 'near intents reports sent · destination not checked';
export const LINE_WAITING_HASH = 'near intents reports sent · waiting for destination tx';
export const LINE_CHECKING = 'near intents reports sent · checking destination';
export const LINE_VERIFIED = 'arrived on destination';
export const LINE_UNSUPPORTED = "near intents reports sent · couldn't check destination from here";
export const LINE_FAILED = 'destination transaction failed';

const NYM_COVERED_STATIC = new Set(['zec', 'zcash', 'base', 'penumbra', 'cosmos']);

const normalizeChain = (chain: string): string => chain.trim().toLowerCase();

/** Classify whether a destination chain is covered by zafu's nym egress routing. */
export const classifyDestinationChain = (chain: string): DestinationRouteClass => {
  const c = normalizeChain(chain);
  return NYM_COVERED_STATIC.has(c) || c in COSMOS_CHAINS ? 'nym-covered' : 'non-nym';
};

/** Read destination verification policy from privacy settings (strictly default false). */
export const policyFromPrivacy = (
  settings?: Partial<PrivacySettings>,
): DestinationVerificationPolicy => ({
  verifyNymCovered: settings?.verifySwapDestination === true,
  verifyNonNym: settings?.verifySwapDestinationDirect === true,
});

const hexToBytes = (hex: string): Uint8Array => {
  const clean = hex.replace(/^0x/i, '').trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) {
    return new Uint8Array();
  }
  return Uint8Array.from(clean.match(/../g) ?? [], b => parseInt(b, 16));
};

const verifyZcash = async (txHash: string, endpoint?: string): Promise<VerificationResult> => {
  if (!endpoint) {
    return { state: 'unsupported', line: LINE_UNSUPPORTED };
  }
  const bytes = hexToBytes(txHash);
  if (bytes.length !== 32) {
    return { state: 'checking', line: LINE_CHECKING };
  }
  try {
    const raw = await new ZidecarClient(endpoint).getTransaction(bytes);
    return raw.height > 0
      ? { state: 'verified', line: LINE_VERIFIED }
      : { state: 'checking', line: LINE_CHECKING };
  } catch {
    return { state: 'checking', line: LINE_CHECKING };
  }
};

const verifyBase = async (txHash: string): Promise<VerificationResult> => {
  const hash = txHash.startsWith('0x') ? txHash : '0x' + txHash;
  if (!/^0x[0-9a-f]{64}$/i.test(hash)) {
    return { state: 'checking', line: LINE_CHECKING };
  }
  const allowed = await requestEgressOptIn('base');
  if (!allowed) {
    return { state: 'unsupported', line: LINE_UNSUPPORTED };
  }
  try {
    const receipt = await baseReader().getTransactionReceipt({ hash: hash as `0x${string}` });
    if (receipt.status === 'success') {
      return { state: 'verified', line: LINE_VERIFIED };
    }
    return { state: 'failed', line: LINE_FAILED };
  } catch {
    return { state: 'checking', line: LINE_CHECKING };
  }
};

const verifyPenumbra = async (txHash: string, endpoint?: string): Promise<VerificationResult> => {
  if (!endpoint) {
    return { state: 'unsupported', line: LINE_UNSUPPORTED };
  }
  const hashBytes = hexToBytes(txHash);
  if (hashBytes.length === 0) {
    return { state: 'checking', line: LINE_CHECKING };
  }
  // GetTxRequest { bytes hash = 1; } framed for gRPC-Web
  const body = new Uint8Array(2 + hashBytes.length);
  body[0] = 0x0a;
  body[1] = hashBytes.length;
  body.set(hashBytes, 2);
  const frame = new Uint8Array(5 + body.length);
  new DataView(frame.buffer).setUint32(1, body.length, false);
  frame.set(body, 5);
  try {
    const resp = await fetch(
      endpoint.replace(/\/$/, '') +
        '/penumbra.util.tendermint_proxy.v1.TendermintProxyService/GetTx',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/grpc-web+proto',
          Accept: 'application/grpc-web+proto',
        },
        body: frame,
      },
    );
    const grpcStatus = resp.headers.get('grpc-status');
    if (!resp.ok || (grpcStatus && grpcStatus !== '0')) {
      return { state: 'checking', line: LINE_CHECKING };
    }
    const buf = new Uint8Array(await resp.arrayBuffer());
    return buf.length > 5
      ? { state: 'verified', line: LINE_VERIFIED }
      : { state: 'checking', line: LINE_CHECKING };
  } catch {
    return { state: 'checking', line: LINE_CHECKING };
  }
};

const verifyCosmos = async (chain: string, txHash: string): Promise<VerificationResult> => {
  const rest = COSMOS_CHAINS[chain]?.restEndpoint;
  if (!rest) {
    return { state: 'unsupported', line: LINE_UNSUPPORTED };
  }
  try {
    const resp = await fetch(
      rest.replace(/\/$/, '') +
        '/cosmos/tx/v1beta1/txs/' +
        encodeURIComponent(txHash.replace(/^0x/i, '').toUpperCase()),
    );
    if (!resp.ok) {
      return { state: 'checking', line: LINE_CHECKING };
    }
    const data = (await resp.json()) as {
      tx_response?: { code?: number; height?: string | number };
    };
    const tx = data.tx_response;
    if (!tx) {
      return { state: 'checking', line: LINE_CHECKING };
    }
    if ((tx.code ?? 0) !== 0) {
      return { state: 'failed', line: LINE_FAILED };
    }
    return Number(tx.height) > 0
      ? { state: 'verified', line: LINE_VERIFIED }
      : { state: 'checking', line: LINE_CHECKING };
  } catch {
    return { state: 'checking', line: LINE_CHECKING };
  }
};

/**
 * Verify swap arrival on the destination chain when the matching privacy opt-in
 * is enabled. Makes zero network calls when disabled or when no tx hash exists yet.
 */
export const verifySwapDestination = async (
  req: DestinationCheckRequest,
  ctx: DestinationCheckContext = {},
): Promise<VerificationResult> => {
  const chain = normalizeChain(req.chain);
  const routeClass = classifyDestinationChain(chain);

  if (routeClass === 'nym-covered' && !req.policy.verifyNymCovered) {
    return { state: 'disabled', line: LINE_UNVERIFIED };
  }
  if (routeClass === 'non-nym' && !req.policy.verifyNonNym) {
    return { state: 'disabled', line: LINE_UNVERIFIED };
  }

  const txHash = req.txHash?.trim();
  if (!txHash) {
    return { state: 'pending-hash', line: LINE_WAITING_HASH };
  }

  const custom = ctx.verifiers?.[chain];
  if (custom) {
    return custom(txHash);
  }

  if (routeClass === 'non-nym') {
    return ctx.nonNymVerifier
      ? ctx.nonNymVerifier(chain, txHash)
      : { state: 'unsupported', line: LINE_UNSUPPORTED };
  }

  const nymVerifiers: Record<string, ChainVerifier> = {
    zec: h => verifyZcash(h, ctx.zcashEndpoint),
    zcash: h => verifyZcash(h, ctx.zcashEndpoint),
    base: verifyBase,
    penumbra: h => verifyPenumbra(h, ctx.penumbraEndpoint),
  };
  const run = nymVerifiers[chain];
  if (run) {
    return run(txHash);
  }
  if (chain in COSMOS_CHAINS) {
    return verifyCosmos(chain, txHash);
  }
  return { state: 'unsupported', line: LINE_UNSUPPORTED };
};

/**
 * Layer destination verification onto a NEAR swap status view.
 * Leaves non-terminal statuses untouched; on provider SUCCESS, checks the
 * destination chain only if the user explicitly opted in for that route class.
 */
export const resolveNearStatusWithVerification = async (
  base: SwapStatusView,
  req: DestinationCheckRequest,
  ctx: DestinationCheckContext = {},
): Promise<SwapStatusView> => {
  if (base.phase !== 'done') {
    return base;
  }
  const result = await verifySwapDestination(req, ctx);
  switch (result.state) {
    case 'verified':
      return { ...base, phase: 'done', line: result.line, destinationVerified: true };
    case 'pending-hash':
    case 'checking':
      return { ...base, phase: 'processing', line: result.line, destinationVerified: false };
    case 'failed':
      return { ...base, phase: 'failed', line: result.line, destinationVerified: false };
    case 'disabled':
    case 'unsupported':
      return { ...base, phase: 'done', line: result.line, destinationVerified: false };
  }
};
