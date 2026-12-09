import { beforeEach, describe, expect, it, vi } from 'vitest';

const tip = { height: 3_628_437 };
vi.mock('../state/keyring/zcash-backend', async importOriginal => ({
  ...(await importOriginal<object>()),
  zcashClient: () => ({ getTip: async () => tip }),
}));

const { resolveBirthday, BIRTHDAY_MARGIN } = await import('./zcash-auto-sync');
const localMock = (chrome.storage.local as unknown as { mock: Map<string, unknown> }).mock;

describe('a wallet with no birthday', () => {
  beforeEach(() => localMock.clear());

  it('starts at the tip, not thousands of blocks back', async () => {
    const from = await resolveBirthday('w1', 'https://node', 'zidecar');
    expect(from).toBe(tip.height - BIRTHDAY_MARGIN);
    expect(tip.height - from).toBeLessThanOrEqual(100);
    // and keeps it, so the next sync starts from the same place
    expect(localMock.get('zcashBirthday_w1')).toBe(from);
  });

  it('a stored birthday still wins', async () => {
    localMock.set('zcashBirthday_w2', 3_000_000);
    expect(await resolveBirthday('w2', 'https://node', 'zidecar')).toBe(3_000_000);
  });
});
