import { getFullViewingKey, generateSpendKey } from '@penumbrafi/wasm/keys';
import { localExtStorage } from '@repo/storage-chrome/local';
import { sessionExtStorage } from '@repo/storage-chrome/session';
import { createEncryptedLocal } from '../encrypted-storage';
import { getWalletFromStorage } from '@repo/storage-chrome/onboard';
import { beforeEach, describe, expect, test } from 'vitest';
import { create } from 'zustand';
import { AllSlices, initializeStore, TestStore } from '..';

const localMock = (chrome.storage.local as unknown as { mock: Map<string, unknown> }).mock;
const encryptedLocal = createEncryptedLocal(localExtStorage, sessionExtStorage);
const sessionMock = (chrome.storage.session as unknown as { mock: Map<string, unknown> }).mock;

const seedA =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const seedC = 'advance twist canal impact field normal depend pink sick horn world broccoli';
const seedB =
  'benefit cherry cannon tooth exhibit law avocado spare tooth that amount pumpkin scene foil tape mobile shine apology add crouch situate sun business explain';
const seedD = 'cancel tilt shallow way roast utility profit satoshi mushroom seek shift helmet';
const zidB = 'b1'.repeat(32);
const zidD = 'd2'.repeat(32);

// a penumbra zigner code carries the fvk's inner bytes, base64
const penumbraCode = async (seed: string, zidPublicKey: string) => {
  const fvk = await getFullViewingKey(await generateSpendKey(seed));
  return {
    fullViewingKey: btoa(String.fromCharCode(...fvk.inner)),
    accountIndex: 0,
    deviceId: 'zigner-' + zidPublicKey.slice(0, 4),
    zidPublicKey,
  };
};
const zcashCode = (zidPublicKey: string) => ({
  viewingKey: 'em9yY2hhcmQtZnZr',
  accountIndex: 0,
  deviceId: 'zigner-' + zidPublicKey.slice(0, 4),
  zidPublicKey,
});

// importing a penumbra viewing key into another wallet must leave the worker
// serving the wallet on screen
describe('penumbra active index after a zigner import', () => {
  let useStore: TestStore;
  const kr = () => useStore.getState().keyRing;

  const penumbraWallets = async (): Promise<{ vaultId?: string }[]> =>
    JSON.parse(JSON.stringify((await encryptedLocal.get('penumbraWallets')) ?? []));
  const activeVault = async () => {
    const list = await penumbraWallets();
    return list[(await localExtStorage.get('activeWalletIndex')) ?? 0]?.vaultId;
  };
  const selected = () => localExtStorage.get('selectedVaultId');

  beforeEach(() => {
    localMock.clear();
    sessionMock.clear();
    useStore = create<AllSlices>()(initializeStore(sessionExtStorage, localExtStorage));
  });

  test('a penumbra code that joins another zigner wallet keeps the selected wallet active', async () => {
    await kr().setPassword('s0meUs3rP@ssword');
    const a = await kr().newMnemonicKey(seedA, 'a', true);
    const b = await kr().addZignerUnencrypted(zcashCode(zidB), 'b');
    await kr().selectKeyRing(a);
    const startsBefore = await localExtStorage.get('penumbraStarts');
    expect((await penumbraWallets()).findIndex(w => w.vaultId === a)).toBe(0);

    expect(await kr().addZignerUnencrypted(await penumbraCode(seedB, zidB), 'b penumbra')).toBe(b);

    expect(await selected()).toBe(a);
    expect(await activeVault()).toBe(a);
    expect(await localExtStorage.get('penumbraStarts')).toEqual(startsBefore);
    expect((await getWalletFromStorage())?.vaultId).toBe(a);
  });

  test('same merge, with the selected wallet not at index 0', async () => {
    await kr().setPassword('s0meUs3rP@ssword');
    const a = await kr().newMnemonicKey(seedA, 'a', true);
    await kr().newMnemonicKey(seedC, 'c', true);
    const b = await kr().addZignerUnencrypted(zcashCode(zidB), 'b');
    await kr().selectKeyRing(a);
    const startsBefore = await localExtStorage.get('penumbraStarts');
    expect((await penumbraWallets()).findIndex(w => w.vaultId === a)).toBeGreaterThan(0);

    expect(await kr().addZignerUnencrypted(await penumbraCode(seedB, zidB), 'b penumbra')).toBe(b);

    expect(await selected()).toBe(a);
    expect(await activeVault()).toBe(a);
    expect(await localExtStorage.get('penumbraStarts')).toEqual(startsBefore);
    expect((await getWalletFromStorage())?.vaultId).toBe(a);
  });

  test('a new penumbra zigner wallet that is auto-selected becomes active', async () => {
    await kr().setPassword('s0meUs3rP@ssword');
    await kr().newMnemonicKey(seedA, 'a', true);
    await localExtStorage.set('activeNetwork', 'penumbra');

    const d = await kr().addZignerUnencrypted(await penumbraCode(seedD, zidD), 'd');

    expect(await selected()).toBe(d);
    expect(await activeVault()).toBe(d);
    expect((await getWalletFromStorage())?.vaultId).toBe(d);
  });

  test('a new penumbra zigner wallet that is not auto-selected leaves the selected wallet active', async () => {
    await kr().setPassword('s0meUs3rP@ssword');
    const a = await kr().newMnemonicKey(seedA, 'a', true);
    await localExtStorage.set('activeNetwork', 'zcash');

    const d = await kr().addZignerUnencrypted(await penumbraCode(seedD, zidD), 'd');

    expect(d).not.toBe(a);
    expect(await selected()).toBe(a);
    expect((await penumbraWallets()).some(w => w.vaultId === d)).toBe(true);
    expect(await activeVault()).toBe(a);
    expect((await getWalletFromStorage())?.vaultId).toBe(a);
  });

  test('onboarding a penumbra zigner wallet makes it active', async () => {
    await kr().setPassword('s0meUs3rP@ssword');
    const d = await kr().newZignerZafuKey(await penumbraCode(seedD, zidD), 'd');
    expect(await selected()).toBe(d);
    expect(await activeVault()).toBe(d);
  });
});
