/**
 * zafu_get_active_account: read-only one-time hint of the wallet's active
 * Penumbra account index for already-connected origins (#49).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { externalMessageListener } from './external-easteregg';
import { grantCapability } from '@repo/storage-chrome/origin';
import { sessionExtStorage } from '@repo/storage-chrome/session';

const sender = (origin: string, frameId = 0): chrome.runtime.MessageSender => ({
  tab: { id: 1 } as chrome.tabs.Tab,
  frameId,
  origin,
  url: `${origin}/index.html`,
  documentLifecycle: 'active',
  documentId: 'doc-1',
});

const call = (req: unknown, s: chrome.runtime.MessageSender): Promise<unknown> =>
  new Promise(resolve => {
    externalMessageListener(req, s, resolve);
  });

beforeEach(async () => {
  await sessionExtStorage.remove('penumbraAccount');
});

describe('zafu_get_active_account', () => {
  it('returns account 0 by default for a connected site', async () => {
    const origin = 'https://veil-default.example';
    await grantCapability(origin, 'connect');
    const res = await call({ type: 'zafu_get_active_account' }, sender(origin));
    expect(res).toEqual({ account: 0 });
  });

  it('returns the active Penumbra account index when switched', async () => {
    const origin = 'https://veil-switched.example';
    await grantCapability(origin, 'connect');
    await sessionExtStorage.set('penumbraAccount', 3);
    const res = await call({ type: 'zafu_get_active_account' }, sender(origin));
    expect(res).toEqual({ account: 3 });
  });

  it('normalizes invalid stored account values to 0', async () => {
    const origin = 'https://veil-invalid.example';
    await grantCapability(origin, 'connect');
    await sessionExtStorage.set('penumbraAccount', -2);
    const res = await call({ type: 'zafu_get_active_account' }, sender(origin));
    expect(res).toEqual({ account: 0 });
  });

  it('refuses a site without the connect capability (never prompts)', async () => {
    const res = await call(
      { type: 'zafu_get_active_account' },
      sender('https://unconnected.example'),
    );
    expect(res).toMatchObject({ code: 'denied' });
  });

  it('refuses an iframe sender', async () => {
    const origin = 'https://framed-account.example';
    await grantCapability(origin, 'connect');
    const res = await call({ type: 'zafu_get_active_account' }, sender(origin, 2));
    expect(res).toMatchObject({ code: 'denied' });
  });
});
