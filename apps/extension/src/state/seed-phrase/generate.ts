import { SeedPhraseSlice } from '.';
import { AllSlices, SliceCreator } from '..';
import { generateSeedPhrase, type SeedPhraseLength } from './mnemonic';

export interface GenerateFields {
  phrase: string[];
  generateRandomSeedPhrase: (length: SeedPhraseLength) => void;
  cleanup: () => void;
}

export const createGenerate: SliceCreator<SeedPhraseSlice['generate']> = set => ({
  phrase: [],
  generateRandomSeedPhrase: length => {
    set(({ seedPhrase: { generate } }) => {
      generate.phrase = generateSeedPhrase(length);
    });
  },
  cleanup: () => {
    set(({ seedPhrase: { generate } }) => {
      generate.phrase = [];
    });
  },
});

export const generateSelector = (state: AllSlices) => state.seedPhrase.generate;
