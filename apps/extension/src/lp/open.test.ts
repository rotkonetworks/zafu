import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async (on: boolean) => {
  vi.resetModules();
  vi.doMock('../hooks/experiments', () => ({ experimentOn: () => on }));
  return import('./open');
};

describe('the way into lp.html', () => {
  const create = vi.fn();
  vi.stubGlobal('chrome', { tabs: { create }, runtime: { getURL: (p: string) => p } });
  afterEach(() => {
    create.mockReset();
    document.head.innerHTML = '';
  });

  it('with zec liquidity off, opens nothing and prefetches nothing', async () => {
    const { openLpPage, preloadLpPage } = await load(false);
    openLpPage();
    preloadLpPage();
    expect(create).not.toHaveBeenCalled();
    expect(document.head.querySelector('link[data-lp]')).toBeNull();
  });

  it('with it on, opens the page in its own tab', async () => {
    const { openLpPage } = await load(true);
    openLpPage();
    expect(create).toHaveBeenCalledOnce();
  });
});
