import { afterEach, describe, expect, it, vi } from 'vitest';

type Change = Record<string, { newValue?: unknown }>;

/** the live setting as one build loads it, with `stored` in local storage */
const load = async (build: 'beta' | 'prod', stored: Record<string, unknown> = {}) => {
  vi.resetModules();
  vi.doMock('../config/feature-flags', () => ({ IS_BETA_BUILD: build === 'beta' }));
  const set = vi.fn(async (k: string, v: unknown) => void (stored[k] = v));
  vi.doMock('@repo/storage-chrome/local', () => ({
    localExtStorage: { get: async (k: string) => stored[k], set },
  }));
  const listeners: ((c: Change, area: string) => void)[] = [];
  vi.stubGlobal('chrome', {
    storage: { onChanged: { addListener: (l: never) => listeners.push(l) } },
  });
  const live = await import('./experiments');
  await new Promise(r => setTimeout(r));
  return {
    ...live,
    set,
    change: (c: Change) => listeners.forEach(l => l(c, 'local')),
  };
};

describe('experiments, live', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('default to the build: on in beta, off in prod', async () => {
    expect((await load('beta')).experimentOn('vote')).toBe(true);
    expect((await load('prod')).experimentOn('vote')).toBe(false);
  });

  it('the old single switch still counts until one is chosen on its own', async () => {
    const x = await load('prod', { betaFeatures: true, experiments: { stake: false } });
    expect(x.experimentOn('vote')).toBe(true);
    expect(x.experimentOn('stake')).toBe(false);
  });

  it('follow a change made elsewhere (settings in another window)', async () => {
    const x = await load('prod');
    x.change({ experiments: { newValue: { vote: true } } });
    expect(x.experimentOn('vote')).toBe(true);
    expect(x.experimentOn('stake')).toBe(false);
  });

  it('a pool position keeps liquidity on once, but never against a choice', async () => {
    const fresh = await load('prod');
    await fresh.keepExperimentOn('liquidity');
    expect(fresh.set).toHaveBeenCalledWith('experiments', { liquidity: true });

    const chose = await load('prod', { experiments: { liquidity: false } });
    await chose.keepExperimentOn('liquidity');
    expect(chose.set).not.toHaveBeenCalled();
  });
});
