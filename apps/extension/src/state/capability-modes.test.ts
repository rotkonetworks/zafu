import { beforeEach, describe, expect, it } from 'vitest';
import { localExtStorage } from '@repo/storage-chrome/local';
import { getCapabilityMode, keepPasskeysForHolders, setCapabilityMode } from './capability-modes';

const holder = { origin: 'https://a.example', granted: ['passkey'], denied: [], grantedAt: 0 };

describe('passkeys stay on for someone who already uses them', () => {
  beforeEach(async () => {
    await localExtStorage.set('capabilityModes', {});
    await localExtStorage.set('knownSites', []);
  });

  it('turns them on once for a site holding a zafu passkey', async () => {
    await localExtStorage.set('knownSites', [holder] as never);
    await keepPasskeysForHolders();
    expect(await getCapabilityMode('passkey')).toBe('enabled');
  });

  it('leaves them off for everyone else, and never overrides a decision', async () => {
    await keepPasskeysForHolders();
    expect(await getCapabilityMode('passkey')).toBe('unset');

    await setCapabilityMode('passkey', 'disabled');
    await localExtStorage.set('knownSites', [holder] as never);
    await keepPasskeysForHolders();
    expect(await getCapabilityMode('passkey')).toBe('disabled');
  });
});
