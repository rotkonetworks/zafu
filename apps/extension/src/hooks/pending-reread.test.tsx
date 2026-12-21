import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const reads = vi.hoisted(() => ({ pending: vi.fn(async () => []) }));
vi.mock('../state/keyring/network-worker', () => ({
  getBalanceInWorker: vi.fn(),
  getPoolBalancesInWorker: vi.fn(),
  getPoolNotesInWorker: vi.fn(),
  getPendingSendsInWorker: reads.pending,
}));
vi.mock('../state/sent-seal', () => ({ openSentRows: async (rows: unknown) => rows }));

const { useWorkerValue, zcashWorkerQuery } = await import('./zcash-pool-balances');

const Pending = ({ walletId }: { walletId: string }) => {
  useWorkerValue(zcashWorkerQuery.pending(walletId), 100, 'zcash-sent-changed');
  return null;
};

const changed = (walletId: string) =>
  window.dispatchEvent(
    new CustomEvent('zcash-sent-changed', { detail: { network: 'zcash', walletId } }),
  );

const settle = () => act(async () => void (await new Promise(r => setTimeout(r, 20))));

describe('the pending sends the home banner shows', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    reads.pending.mockClear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('re-reads at once when this wallet announces a change to its sends', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        createElement(QueryClientProvider, { client }, createElement(Pending, { walletId: 'w1' })),
      ),
    );
    await settle();
    const before = reads.pending.mock.calls.length;
    expect(before).toBeGreaterThan(0);

    await act(async () => changed('w2'));
    await settle();
    expect(reads.pending.mock.calls.length).toBe(before);

    await act(async () => changed('w1'));
    await settle();
    expect(reads.pending.mock.calls.length).toBe(before + 1);
  });

  it('stops listening once the banner is gone', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        createElement(QueryClientProvider, { client }, createElement(Pending, { walletId: 'w1' })),
      ),
    );
    await settle();
    act(() => root.render(createElement(QueryClientProvider, { client }, null)));
    const before = reads.pending.mock.calls.length;
    await act(async () => changed('w1'));
    await settle();
    expect(reads.pending.mock.calls.length).toBe(before);
  });
});
