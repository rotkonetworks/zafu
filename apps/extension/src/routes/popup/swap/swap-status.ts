import type { StepListItem } from '@repo/ui/components/ui/step-list';
import { isCashOutToken } from '../../../config/ramps';
import type { PrivacySettings } from '../../../state/privacy';
import { safeHttpsUrl } from '../../../state/swap/near';
import type { SwapStatusView, SwapToken, SwapTxLink } from '../../../state/swap/provider';
import type { SwapPair } from '../../../state/swap/routes';

export interface SwapMonitorRow {
  label: string;
  value: string;
  /** populated only when explorerLinks is 'copy' or 'open' and the URL is https */
  url?: string;
  openable: boolean;
}

/** peer cash-out note shows only when the user entered via the "cash" row */
export const isCashOutActive = (
  direction: SwapPair['direction'],
  token: SwapToken | undefined,
  viaCashOut: boolean,
): boolean => viaCashOut && direction === 'from_zec' && isCashOutToken(token);

/** ordered step list derived from a route's structured status stage */
export const swapProgressSteps = (
  status: SwapStatusView | undefined,
  depositSent: boolean,
): StepListItem[] => {
  const first = depositSent ? 'deposit sent' : 'deposit seen';
  const stage = status?.stage ?? 'deposit';
  const line = status?.line ?? 'waiting for the deposit';
  switch (stage) {
    case 'deposit':
      return [depositSent ? { step: 'deposit sent', detail: line } : { step: line }];
    case 'confirming':
      return [{ step: first }, { step: line }];
    case 'processing':
      return [{ step: first }, { step: 'deposit confirmed' }, { step: line }];
    case 'sent':
      return [
        { step: first },
        { step: 'deposit confirmed' },
        { step: 'swap processed' },
        { step: 'sent by near intents', detail: 'check destination wallet', done: true },
      ];
    case 'refunded':
      return [
        { step: first },
        { step: 'refunded to your address', detail: 'it is safe', done: true },
      ];
    case 'failed':
      return [{ step: first }, { step: line, done: true }];
  }
};

/** copyable deposit address and tx monitor rows, honouring the explorerLinks privacy setting */
export const swapMonitorRows = ({
  depositAddress,
  showDepositAddress,
  depositTxid,
  links,
  explorerLinks,
}: {
  depositAddress?: string;
  showDepositAddress: boolean;
  depositTxid?: string;
  links?: readonly SwapTxLink[];
  explorerLinks: PrivacySettings['explorerLinks'];
}): SwapMonitorRow[] => {
  const rows: SwapMonitorRow[] = [];
  if (showDepositAddress && depositAddress) {
    rows.push({ label: 'deposit address', value: depositAddress, openable: false });
  }
  const merged: SwapTxLink[] = [];
  const seen = new Set<string>();
  const raw: SwapTxLink[] = [
    ...(links ?? []),
    ...(depositTxid ? [{ label: 'deposit tx', hash: depositTxid }] : []),
  ];
  // keep route-reported links first so an explorerUrl from 1click wins over a bare depositTxid
  for (const item of raw) {
    if (!item.hash || seen.has(item.hash)) {
      continue;
    }
    seen.add(item.hash);
    merged.push(item);
  }
  for (const item of merged) {
    const valid = explorerLinks === 'off' ? undefined : safeHttpsUrl(item.explorerUrl);
    rows.push({
      label: item.label,
      value: item.hash,
      url: valid,
      openable: explorerLinks === 'open' && !!valid,
    });
  }
  return rows;
};
