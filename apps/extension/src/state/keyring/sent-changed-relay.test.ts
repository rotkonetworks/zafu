/**
 * A change to a wallet's sent records (written at broadcast, confirmed, pruned)
 * reaches every window as `zcash-sent-changed`, so the home banner re-reads
 * even when sync is quiet.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (
  msg: { type?: string; network?: string; msg?: unknown },
  sender: chrome.runtime.MessageSender,
) => unknown;

const HOST: chrome.runtime.MessageSender = {
  id: 'ext',
  origin: 'chrome-extension://ext',
  url: 'chrome-extension://ext/offscreen.html',
};

let listeners: Listener[];
const emit = (msg: unknown) =>
  listeners.forEach(l => l({ type: 'NW_EVENT', network: 'zcash', msg }, HOST));

beforeEach(() => {
  vi.resetModules();
  listeners = [];
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'ext',
      sendMessage: vi.fn(async (m: { type: string }) => {
        if (m.type === 'ZCASH_ENSURE_OFFSCREEN') {
          return { ok: true };
        }
        if (m.type === 'NW_SPAWN') {
          queueMicrotask(() => emit({ type: 'ready' }));
          return { ok: true };
        }
        return { ok: true };
      }),
      onMessage: { addListener: (l: Listener) => listeners.push(l) },
    },
  });
});

describe('sent-changed from the zcash worker', () => {
  it('becomes a zcash-sent-changed window event for that wallet', async () => {
    const nw = await import('./network-worker');
    await nw.spawnNetworkWorker('zcash');
    const heard: unknown[] = [];
    const onChanged = (e: Event) => heard.push((e as CustomEvent).detail);
    window.addEventListener('zcash-sent-changed', onChanged);
    emit({ type: 'sent-changed', id: '', network: 'zcash', walletId: 'w1' });
    window.removeEventListener('zcash-sent-changed', onChanged);
    expect(heard).toEqual([{ network: 'zcash', walletId: 'w1' }]);
  });
});
