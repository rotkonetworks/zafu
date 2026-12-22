/** a worker error's structured code reaches the caller, so screens need not read the message */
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
let reply: Record<string, unknown>;

const emit = (msg: unknown) =>
  listeners.forEach(l => l({ type: 'NW_EVENT', network: 'zcash', msg }, HOST));

beforeEach(() => {
  vi.resetModules();
  listeners = [];
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'ext',
      onMessage: { addListener: (l: Listener) => listeners.push(l) },
      sendMessage: vi.fn(async (m: { type: string; message?: { id: string } }) => {
        if (m.type === 'ZCASH_ENSURE_OFFSCREEN') {
          return { ok: true };
        }
        if (m.type === 'NW_SPAWN') {
          queueMicrotask(() => emit({ type: 'ready' }));
          return { ok: true };
        }
        if (m.type === 'NW_CALL') {
          const id = m.message!.id;
          queueMicrotask(() => emit({ type: 'error', id, network: 'zcash', ...reply }));
        }
        return { ok: true };
      }),
    },
  });
});

describe('worker error codes', () => {
  it('a not-caught-up refusal keeps its code on the rejected error', async () => {
    reply = { error: 'zafu is still catching up with the chain', code: 'not-caught-up' };
    const nw = await import('./network-worker');
    const err = await nw.getBalanceInWorker('zcash', 'w1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe('zafu is still catching up with the chain');
    expect((err as { code?: string }).code).toBe('not-caught-up');
  });

  it('an error without a code stays a plain error', async () => {
    reply = { error: 'insufficient funds' };
    const nw = await import('./network-worker');
    const err = await nw.getBalanceInWorker('zcash', 'w1').catch((e: unknown) => e);
    expect((err as Error).message).toBe('insufficient funds');
    expect((err as { code?: string }).code).toBeUndefined();
  });
});
