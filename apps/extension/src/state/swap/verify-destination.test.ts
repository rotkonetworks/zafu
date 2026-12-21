import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requestEgressOptIn: vi.fn(),
  getTransactionReceipt: vi.fn(),
  zidecarGetTransaction: vi.fn(),
  checkSwapStatus: vi.fn(),
}));

vi.mock('../../net/egress-opt-in', () => ({
  requestEgressOptIn: mocks.requestEgressOptIn,
}));

vi.mock('../../buy/base-chain', () => ({
  baseReader: () => ({
    getTransactionReceipt: mocks.getTransactionReceipt,
  }),
}));

vi.mock('../keyring/zidecar-client', () => ({
  ZidecarClient: vi.fn().mockImplementation(() => ({
    getTransaction: mocks.zidecarGetTransaction,
  })),
}));

vi.mock('../near-swap', async orig => ({
  ...(await orig<object>()),
  checkSwapStatus: mocks.checkSwapStatus,
}));

import { DEFAULT_PRIVACY_SETTINGS } from '../privacy';
import { nearProvider } from './near';
import type { Quote, SwapStatusView } from './provider';
import {
  classifyDestinationChain,
  LINE_CHECKING,
  LINE_FAILED,
  LINE_UNSUPPORTED,
  LINE_UNVERIFIED,
  LINE_VERIFIED,
  LINE_WAITING_HASH,
  policyFromPrivacy,
  resolveNearStatusWithVerification,
  verifySwapDestination,
} from './verify-destination';

const HASH_32 = 'aa'.repeat(32);
const HASH_0X = '0x' + 'bb'.repeat(32);
const SUCCESS_BASE: SwapStatusView = {
  phase: 'done',
  line: LINE_UNVERIFIED,
  destinationTxHash: HASH_32,
};

describe('swap destination verification', () => {
  const origFetch = globalThis.fetch;
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requestEgressOptIn.mockResolvedValue(true);
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('defaults both privacy toggles to false and fires zero queries by default', async () => {
    expect(DEFAULT_PRIVACY_SETTINGS.verifySwapDestination).toBe(false);
    expect(DEFAULT_PRIVACY_SETTINGS.verifySwapDestinationDirect).toBe(false);
    const defaultPolicy = policyFromPrivacy(DEFAULT_PRIVACY_SETTINGS);
    expect(defaultPolicy).toEqual({ verifyNymCovered: false, verifyNonNym: false });
    expect(policyFromPrivacy({})).toEqual({ verifyNymCovered: false, verifyNonNym: false });

    for (const chain of ['zec', 'base', 'penumbra', 'noble', 'btc', 'eth', 'sol']) {
      const view = await resolveNearStatusWithVerification(
        { ...SUCCESS_BASE, destinationTxHash: chain === 'base' ? HASH_0X : HASH_32 },
        { chain, txHash: chain === 'base' ? HASH_0X : HASH_32, policy: defaultPolicy },
        { zcashEndpoint: 'https://zcash.rotko.net', penumbraEndpoint: 'https://penumbra.example' },
      );
      expect(view.phase).toBe('done');
      expect(view.destinationVerified).toBe(false);
      expect(view.line).toBe(LINE_UNVERIFIED);
    }

    expect(mocks.zidecarGetTransaction).not.toHaveBeenCalled();
    expect(mocks.getTransactionReceipt).not.toHaveBeenCalled();
    expect(mocks.requestEgressOptIn).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('classifies nym-covered vs non-nym chains accurately', () => {
    expect(classifyDestinationChain('zec')).toBe('nym-covered');
    expect(classifyDestinationChain('base')).toBe('nym-covered');
    expect(classifyDestinationChain('penumbra')).toBe('nym-covered');
    expect(classifyDestinationChain('noble')).toBe('nym-covered');
    expect(classifyDestinationChain('btc')).toBe('non-nym');
    expect(classifyDestinationChain('eth')).toBe('non-nym');
    expect(classifyDestinationChain('sol')).toBe('non-nym');
  });

  it('verifies zcash arrival via zidecar GetTransaction only after on-chain confirmation', async () => {
    const policy = { verifyNymCovered: true, verifyNonNym: false };
    const ctx = { zcashEndpoint: 'https://zcash.rotko.net' };

    // no destination hash yet -> stays processing, zero queries
    const noHash = await resolveNearStatusWithVerification(
      { phase: 'done', line: LINE_UNVERIFIED },
      { chain: 'zec', txHash: undefined, policy },
      ctx,
    );
    expect(noHash).toMatchObject({
      phase: 'processing',
      line: LINE_WAITING_HASH,
      destinationVerified: false,
    });
    expect(mocks.zidecarGetTransaction).not.toHaveBeenCalled();

    // unconfirmed (height 0) -> stays processing
    mocks.zidecarGetTransaction.mockResolvedValueOnce({ data: new Uint8Array([1]), height: 0 });
    const unconfirmed = await resolveNearStatusWithVerification(
      SUCCESS_BASE,
      { chain: 'zec', txHash: HASH_32, policy },
      ctx,
    );
    expect(unconfirmed).toMatchObject({
      phase: 'processing',
      line: LINE_CHECKING,
      destinationVerified: false,
    });
    expect(mocks.zidecarGetTransaction).toHaveBeenCalledTimes(1);

    // confirmed (height > 0) -> marks arrived
    mocks.zidecarGetTransaction.mockResolvedValueOnce({
      data: new Uint8Array([1]),
      height: 2_800_000,
    });
    const confirmed = await resolveNearStatusWithVerification(
      SUCCESS_BASE,
      { chain: 'zec', txHash: HASH_32, policy },
      ctx,
    );
    expect(confirmed).toMatchObject({
      phase: 'done',
      line: LINE_VERIFIED,
      destinationVerified: true,
    });
  });

  it('verifies base arrival via egress opt-in and receipt confirmation', async () => {
    const policy = { verifyNymCovered: true, verifyNonNym: false };

    // pending receipt -> stays processing
    mocks.getTransactionReceipt.mockRejectedValueOnce(new Error('not found'));
    const pending = await resolveNearStatusWithVerification(
      { ...SUCCESS_BASE, destinationTxHash: HASH_0X },
      { chain: 'base', txHash: HASH_0X, policy },
    );
    expect(mocks.requestEgressOptIn).toHaveBeenCalledWith('base');
    expect(pending).toMatchObject({
      phase: 'processing',
      line: LINE_CHECKING,
      destinationVerified: false,
    });

    // reverted receipt -> failed
    mocks.getTransactionReceipt.mockResolvedValueOnce({ status: 'reverted' });
    const reverted = await resolveNearStatusWithVerification(
      { ...SUCCESS_BASE, destinationTxHash: HASH_0X },
      { chain: 'base', txHash: HASH_0X, policy },
    );
    expect(reverted).toMatchObject({
      phase: 'failed',
      line: LINE_FAILED,
      destinationVerified: false,
    });

    // successful receipt -> arrived
    mocks.getTransactionReceipt.mockResolvedValueOnce({ status: 'success' });
    const ok = await resolveNearStatusWithVerification(
      { ...SUCCESS_BASE, destinationTxHash: HASH_0X },
      { chain: 'base', txHash: HASH_0X, policy },
    );
    expect(ok).toMatchObject({
      phase: 'done',
      line: LINE_VERIFIED,
      destinationVerified: true,
    });
  });

  it('verifies cosmos destination tx through REST endpoint when nym-covered is opted in', async () => {
    const policy = { verifyNymCovered: true, verifyNonNym: false };
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ tx_response: { code: 0, height: '12345' } }),
    });
    const res = await verifySwapDestination({ chain: 'noble', txHash: HASH_32, policy });
    expect(res).toEqual({ state: 'verified', line: LINE_VERIFIED });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/cosmos/tx/v1beta1/txs/');
  });

  it('never fires non-nym routes unless the separate non-nym opt-in is explicitly enabled', async () => {
    const nonNymSpy = vi.fn().mockResolvedValue({ state: 'verified', line: LINE_VERIFIED });

    // nym-covered ON, non-nym OFF -> zero calls for btc/eth/sol
    const offRes = await verifySwapDestination(
      { chain: 'btc', txHash: HASH_32, policy: { verifyNymCovered: true, verifyNonNym: false } },
      { nonNymVerifier: nonNymSpy },
    );
    expect(offRes).toEqual({ state: 'disabled', line: LINE_UNVERIFIED });
    expect(nonNymSpy).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    // non-nym ON -> calls nonNymVerifier if configured
    const onRes = await verifySwapDestination(
      { chain: 'btc', txHash: HASH_32, policy: { verifyNymCovered: false, verifyNonNym: true } },
      { nonNymVerifier: nonNymSpy },
    );
    expect(onRes).toEqual({ state: 'verified', line: LINE_VERIFIED });
    expect(nonNymSpy).toHaveBeenCalledWith('btc', HASH_32);

    // non-nym ON with no configured rpc/verifier -> honest unsupported, no direct bypass
    const unsupported = await verifySwapDestination({
      chain: 'sol',
      txHash: HASH_32,
      policy: { verifyNymCovered: false, verifyNonNym: true },
    });
    expect(unsupported).toEqual({ state: 'unsupported', line: LINE_UNSUPPORTED });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('nearProvider.status carries destinationChainTxHashes and avoids claiming arrival', async () => {
    mocks.checkSwapStatus.mockResolvedValueOnce({
      status: 'SUCCESS',
      updatedAt: '2026-12-21T00:00:00Z',
      swapDetails: {
        destinationChainTxHashes: [
          { hash: HASH_0X, explorerUrl: 'https://basescan.org/tx/' + HASH_0X },
        ],
      },
    });
    const view = await nearProvider.status!({ depositAddress: 'dep-1' } as Quote);
    expect(view).toEqual({
      phase: 'done',
      line: LINE_UNVERIFIED,
      destinationTxHash: HASH_0X,
    });
  });
});
