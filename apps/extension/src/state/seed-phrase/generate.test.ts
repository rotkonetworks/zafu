import { create } from 'zustand';
import { AllSlices, initializeStore, TestStore } from '..';
import { beforeEach, describe, expect, test } from 'vitest';
import { SeedPhraseLength } from './mnemonic';
import { localExtStorage } from '@repo/storage-chrome/local';
import { sessionExtStorage } from '@repo/storage-chrome/session';

const localMock = (chrome.storage.local as unknown as { mock: Map<string, unknown> }).mock;
const sessionMock = (chrome.storage.session as unknown as { mock: Map<string, unknown> }).mock;

describe('Generate Slice', () => {
  let useStore: TestStore;

  beforeEach(() => {
    localMock.clear();
    sessionMock.clear();
    useStore = create<AllSlices>()(initializeStore(sessionExtStorage, localExtStorage));
  });

  test('the default is empty', () => {
    expect(useStore.getState().seedPhrase.generate.phrase).toEqual([]);
  });

  test.each([
    [SeedPhraseLength.TWELVE_WORDS, 12],
    [SeedPhraseLength.TWENTY_FOUR_WORDS, 24],
  ])('generateRandomSeedPhrase makes %s words', (length, n) => {
    useStore.getState().seedPhrase.generate.generateRandomSeedPhrase(length);
    expect(useStore.getState().seedPhrase.generate.phrase.length).toBe(n);
  });
});
