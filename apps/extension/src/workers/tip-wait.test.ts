import { afterEach, describe, expect, it, vi } from 'vitest';
import { sleepUnlessWoken } from './tip-wait';

describe('the caught-up wait between tip checks', () => {
  afterEach(() => vi.useRealTimers());

  it('runs its full length when no send is broadcast', async () => {
    vi.useFakeTimers();
    let done = false;
    const p = sleepUnlessWoken(new AbortController().signal, 10000, () => false).then(
      () => (done = true),
    );
    await vi.advanceTimersByTimeAsync(9750);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(250);
    await p;
    expect(done).toBe(true);
  });

  it('ends within a slice once a send is broadcast', async () => {
    vi.useFakeTimers();
    let sent = false;
    let done = false;
    const p = sleepUnlessWoken(new AbortController().signal, 10000, () => sent).then(
      () => (done = true),
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(false);
    sent = true;
    await vi.advanceTimersByTimeAsync(250);
    await p;
    expect(done).toBe(true);
  });

  it('ends at once when the send was broadcast before the wait began', async () => {
    vi.useFakeTimers();
    let done = false;
    await sleepUnlessWoken(new AbortController().signal, 10000, () => true).then(
      () => (done = true),
    );
    expect(done).toBe(true);
  });

  it('ends when the run is stopped', async () => {
    vi.useFakeTimers();
    const c = new AbortController();
    let done = false;
    const p = sleepUnlessWoken(c.signal, 10000, () => false).then(() => (done = true));
    c.abort();
    await vi.advanceTimersByTimeAsync(250);
    await p;
    expect(done).toBe(true);
  });
});
