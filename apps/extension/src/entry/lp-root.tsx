// egress guard first: nothing may capture fetch or open a socket before it
import '../net/egress-install';
import '../install-console-quieting';
import { lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { useExperiment, useExperimentsRead } from '../hooks/experiments';
import { createRoot } from 'react-dom/client';
import { localExtStorage } from '@repo/storage-chrome/local';
import { AppErrorBoundary, reportRenderError } from '../components/error-boundary';
import { trackActivity } from '../state/idle-activity';

import '@repo/ui/styles/globals.css';
import '@repo/ui/styles/icons.css';
import { followAutoLock } from '../auto-lock';

// an idle lock starts this page over, at its unlock
followAutoLock();

/**
 * lp.html: the zec liquidity page loads in its own chunk, so this entry is the
 * seal and a stylesheet.
 */
const LpPage = lazy(() =>
  import(/* webpackChunkName: "lp-page" */ '../routes/lp').then(m => ({ default: m.LpPage })),
);

/** off, this page is only a pointer to the switch; LpPage is never loaded */
const LiquidityGate = ({ children }: { children: ReactNode }) => {
  const on = useExperiment('liquidity');
  if (!useExperimentsRead()) {
    return null;
  }
  return on ? (
    children
  ) : (
    <p className='min-h-screen bg-canvas p-8 text-body text-fg-muted'>
      zec liquidity is off · an experiment, in zafu&apos;s settings › about
    </p>
  );
};

// the person using this page is what keeps the wallet unlocked (auto-lock)
trackActivity();

void localExtStorage.get('zafuTheme').then(v => {
  if (v === 'washi') {
    document.documentElement.dataset['theme'] = v;
  }
});

createRoot(document.getElementById('root') as HTMLDivElement, {
  onCaughtError: (error, info) => reportRenderError(error, info),
  onUncaughtError: (error, info) => reportRenderError(error, info),
}).render(
  <StrictMode>
    <AppErrorBoundary>
      <Suspense fallback={<div className='min-h-screen bg-canvas' />}>
        <LiquidityGate>
          <LpPage />
        </LiquidityGate>
      </Suspense>
    </AppErrorBoundary>
  </StrictMode>,
);
