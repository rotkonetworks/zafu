/**
 * Every way into a buy. With the in-wallet buy on (the beta build's default) it
 * opens buy.html in its own tab; otherwise Peer's buy page for zec with zafu's referral, until the in-wallet buy works
 * again (Peer's curator stopped giving out sellers' handles, 2026-11). Entries
 * carry `data-preload={BUY_PRELOAD}`: the popup's intent preloader (pointer
 * down, hover, focus) runs {@link preloadBuyPage}, registered in the router,
 * which prefetches the page's own chunks - a disk read, never a quote, never a
 * request to Peer, Base or NEAR.
 */

import { experimentOn } from '../hooks/experiments';
import { PEER_BUY_ZEC_URL } from '../config/ramps';

export const BUY_PRELOAD = 'page:buy';

const PAGE_CHUNKS = ['buy-root.js', 'buy-page.js'];

export const preloadBuyPage = (): void => {
  if (!experimentOn('buy')) {
    return;
  }
  for (const f of PAGE_CHUNKS) {
    if (!document.head.querySelector(`link[data-buy="${f}"]`)) {
      const l = document.createElement('link');
      l.rel = 'prefetch';
      l.href = `/${f}`;
      l.dataset['buy'] = f;
      document.head.append(l);
    }
  }
};

/** while the popup is open: shows why a buy can't start here, and says whether it did */
let buyGate: (() => boolean) | undefined;

export const setBuyGate = (gate: () => boolean): (() => void) => {
  buyGate = gate;
  return () => {
    if (buyGate === gate) {
      buyGate = undefined;
    }
  };
};

const openTab = (): void => {
  void chrome.tabs.create({
    url: experimentOn('buy') ? chrome.runtime.getURL('buy.html') : PEER_BUY_ZEC_URL,
  });
};

export const openBuyPage = (): void => {
  // buy.html can only say "choose another wallet"; the popup says it in place
  if (experimentOn('buy') && buyGate?.()) {
    return;
  }
  openTab();
};

/**
 * Carry on a buy already started. It belongs to the wallet that started it
 * (its keys sign the rest), so it is never offered another wallet.
 */
export const resumeBuyPage = openTab;
