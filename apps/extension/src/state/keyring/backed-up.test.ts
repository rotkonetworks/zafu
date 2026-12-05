import { localExtStorage } from '@repo/storage-chrome/local';
import { sessionExtStorage } from '@repo/storage-chrome/session';
import { beforeEach, describe, expect, test } from 'vitest';
import { create } from 'zustand';
import { AllSlices, initializeStore, TestStore } from '..';

const localMock = (chrome.storage.local as unknown as { mock: Map<string, unknown> }).mock;
const sessionMock = (chrome.storage.session as unknown as { mock: Map<string, unknown> }).mock;

const A = 'advance twist canal impact field normal depend pink sick horn world broccoli';
const B =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

// "backed up" lives on each phrase wallet and is set only by evidence that
// the phrase exists outside this browser: a typed import or a passed check
describe('backed up, per wallet', () => {
  let useStore: TestStore;
  const kr = () => useStore.getState().keyRing;
  const backedUp = (id: string) => kr().keyInfos.find(k => k.id === id)?.insensitive['backedUp'];

  beforeEach(async () => {
    localMock.clear();
    sessionMock.clear();
    useStore = create<AllSlices>()(initializeStore(sessionExtStorage, localExtStorage));
    await kr().setPassword('a password');
  });

  test('a new phrase starts unchecked; an imported one starts backed up', async () => {
    const fresh = await kr().newMnemonicKey(A, 'fresh', true);
    const typed = await kr().newMnemonicKey(B, 'typed', false, true);
    expect(backedUp(fresh)).toBeUndefined();
    expect(backedUp(typed)).toBe(true);
  });

  test('typing in a phrase already here marks that wallet, and keeps one wallet', async () => {
    const id = await kr().newMnemonicKey(A, 'fresh', true);
    expect(await kr().newMnemonicKey(A, 'again', false, true)).toBe(id);
    expect(backedUp(id)).toBe(true);
    expect(kr().keyInfos.filter(k => k.type === 'mnemonic')).toHaveLength(1);
  });

  test('a passed check marks only its own wallet, and survives a lock', async () => {
    const a = await kr().newMnemonicKey(A, 'a', true);
    const b = await kr().newMnemonicKey(B, 'b', true);
    await kr().markBackedUp(a);
    expect(backedUp(a)).toBe(true);
    expect(backedUp(b)).toBeUndefined();

    kr().lock();
    expect(await kr().unlock('a password')).toBe(true);
    expect(backedUp(a)).toBe(true);
  });

  test('ignores unknown or non-mnemonic vaults and survives a concurrent password change', async () => {
    const id = await kr().newMnemonicKey(A, 'a', true);
    const zigner = await kr().addZignerUnencrypted(
      { viewingKey: 'em9yY2hhcmQtZnZr', accountIndex: 0, deviceId: 'dev' },
      'zigner',
    );
    await kr().markBackedUp('no-such-id');
    await kr().markBackedUp(zigner);
    expect(backedUp(zigner)).toBeUndefined();

    // markBackedUp runs inside KEY_USERS, so a concurrent password change never races it
    const [changed] = await Promise.all([
      kr().changePassword('a password', 'new password'),
      kr().markBackedUp(id),
    ]);
    expect(changed).toBe(true);
    kr().lock();
    expect(await kr().unlock('new password')).toBe(true);
    expect(await kr().getMnemonic(id)).toBe(A);
    expect(backedUp(id)).toBe(true);
  });
});
