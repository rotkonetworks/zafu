import { describe, expect, it } from 'vitest';
import { nearStatusView, safeHttpsUrl } from '../../../state/swap/near';
import { swapCardLines, type OpenSwap } from '../../../state/swap/open-swaps';
import { isCashOutActive, swapMonitorRows, swapProgressSteps } from './swap-status';

describe('nearStatusView', () => {
  it('maps every 1click status to a stage with calm lowercase copy and no premature complete', () => {
    const cases = [
      ['PENDING_DEPOSIT', 'waiting', 'deposit'],
      ['INCOMPLETE_DEPOSIT', 'waiting', 'deposit'],
      ['KNOWN_DEPOSIT_TX', 'waiting', 'confirming'],
      ['PROCESSING', 'processing', 'processing'],
      ['SUCCESS', 'done', 'sent'],
      ['REFUNDED', 'refunded', 'refunded'],
      ['FAILED', 'failed', 'failed'],
    ] as const;

    for (const [status, phase, stage] of cases) {
      const view = nearStatusView({ status });
      expect(view.phase).toBe(phase);
      expect(view.stage).toBe(stage);
      expect(view.line).toBe(view.line.toLowerCase());
      expect(view.line).not.toContain('swap complete');
      expect(view.line).not.toContain('\u2014');
    }
  });

  it('preserves origin, destination, and near tx hashes and filters non-https explorer URLs', () => {
    const view = nearStatusView({
      status: 'SUCCESS',
      swapDetails: {
        originChainTxHashes: [{ hash: '0xorig', explorerUrl: 'https://zecblock.com/tx/0xorig' }],
        destinationChainTxHashes: [
          { hash: '0xdest', explorerUrl: 'https://basescan.org/tx/0xdest' },
          { hash: '0xbad', explorerUrl: 'javascript:alert(1)' },
          { hash: '0xhttp', explorerUrl: 'http://basescan.org/tx/0xhttp' },
        ],
        nearTxHashes: ['nearhash1'],
      },
    });
    expect(view.links).toEqual([
      { label: 'deposit tx', hash: '0xorig', explorerUrl: 'https://zecblock.com/tx/0xorig' },
      { label: 'destination tx', hash: '0xdest', explorerUrl: 'https://basescan.org/tx/0xdest' },
      { label: 'destination tx', hash: '0xbad', explorerUrl: undefined },
      { label: 'destination tx', hash: '0xhttp', explorerUrl: undefined },
      { label: 'near tx', hash: 'nearhash1' },
    ]);
  });

  it('validates https URLs', () => {
    expect(safeHttpsUrl('https://basescan.org/tx/1')).toBe('https://basescan.org/tx/1');
    expect(safeHttpsUrl('http://basescan.org/tx/1')).toBeUndefined();
    expect(safeHttpsUrl('not a url')).toBeUndefined();
    expect(safeHttpsUrl(undefined)).toBeUndefined();
  });
});

describe('swapProgressSteps', () => {
  it('keeps earlier steps visible as the swap advances through stages', () => {
    const deposit = swapProgressSteps(nearStatusView({ status: 'PENDING_DEPOSIT' }), true);
    expect(deposit.map(s => s.step)).toEqual(['deposit sent']);

    const confirming = swapProgressSteps(nearStatusView({ status: 'KNOWN_DEPOSIT_TX' }), true);
    expect(confirming.map(s => s.step)).toEqual(['deposit sent', 'deposit seen, confirming']);

    const processing = swapProgressSteps(nearStatusView({ status: 'PROCESSING' }), true);
    expect(processing.map(s => s.step)).toEqual([
      'deposit sent',
      'deposit confirmed',
      'processing the swap',
    ]);

    const sent = swapProgressSteps(nearStatusView({ status: 'SUCCESS' }), true);
    expect(sent.map(s => s.step)).toEqual([
      'deposit sent',
      'deposit confirmed',
      'swap processed',
      'sent by near intents',
    ]);
    expect(sent.at(-1)?.done).toBe(true);
  });

  it('shows refunded and failed terminal stages cleanly', () => {
    const refunded = swapProgressSteps(nearStatusView({ status: 'REFUNDED' }), false);
    expect(refunded.map(s => s.step)).toEqual(['deposit seen', 'refunded to your address']);
    expect(refunded.at(-1)?.done).toBe(true);

    const failed = swapProgressSteps(nearStatusView({ status: 'FAILED' }), true);
    expect(failed.map(s => s.step)).toEqual(['deposit sent', "the swap didn't go through"]);
    expect(failed.at(-1)?.done).toBe(true);
  });
});

describe('isCashOutActive', () => {
  const usdcBase = { symbol: 'USDC', chain: 'base', decimals: 6 };
  const ethBase = { symbol: 'ETH', chain: 'base', decimals: 18 };

  it('is false when USDC on Base is picked from the regular token list', () => {
    expect(isCashOutActive('from_zec', usdcBase, false)).toBe(false);
  });

  it('is true only when entered via the cash row for from_zec USDC on Base', () => {
    expect(isCashOutActive('from_zec', usdcBase, true)).toBe(true);
    expect(isCashOutActive('into_zec', usdcBase, true)).toBe(false);
    expect(isCashOutActive('from_zec', ethBase, true)).toBe(false);
  });
});

describe('swapMonitorRows', () => {
  const links = [
    { label: 'deposit tx', hash: 'tx1', explorerUrl: 'https://zecblock.com/tx/tx1' },
    { label: 'destination tx', hash: 'tx2', explorerUrl: 'https://basescan.org/tx/tx2' },
  ];

  it('hides explorer URLs when explorerLinks is off and deduplicates depositTxid', () => {
    const rows = swapMonitorRows({
      depositAddress: 't1dep',
      showDepositAddress: true,
      depositTxid: 'tx1',
      links,
      explorerLinks: 'off',
    });
    expect(rows).toEqual([
      { label: 'deposit address', value: 't1dep', openable: false },
      { label: 'deposit tx', value: 'tx1', url: undefined, openable: false },
      { label: 'destination tx', value: 'tx2', url: undefined, openable: false },
    ]);
  });

  it('includes copyable explorer URLs when explorerLinks is copy and openable when open', () => {
    const copyRows = swapMonitorRows({
      depositAddress: 't1dep',
      showDepositAddress: false,
      depositTxid: 'tx0',
      links,
      explorerLinks: 'copy',
    });
    expect(copyRows).toEqual([
      {
        label: 'deposit tx',
        value: 'tx1',
        url: 'https://zecblock.com/tx/tx1',
        openable: false,
      },
      {
        label: 'destination tx',
        value: 'tx2',
        url: 'https://basescan.org/tx/tx2',
        openable: false,
      },
      { label: 'deposit tx', value: 'tx0', url: undefined, openable: false },
    ]);

    const openRows = swapMonitorRows({
      depositAddress: 't1dep',
      showDepositAddress: false,
      links,
      explorerLinks: 'open',
    });
    expect(openRows[0]?.openable).toBe(true);
    expect(openRows[1]?.openable).toBe(true);
  });
});

describe('swapCardLines for near done state', () => {
  it('does not claim swap complete for near intents', () => {
    const open: OpenSwap = {
      v: 1,
      id: '1',
      wallet: 'w1',
      route: 'near',
      direction: 'from_zec',
      token: { symbol: 'USDC', chain: 'base', decimals: 6 },
      amountIn: '1',
      amountInText: '1',
      amountOut: '50000000',
      amountOutText: '50',
      depositAddress: 't1dep',
      recipient: '0x1',
      otherAddress: '0x1',
      stage: 'done',
      at: 0,
    };
    expect(swapCardLines(open).status).toBe('sent by near intents');
  });
});
