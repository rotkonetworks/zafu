import { useStore } from '../state';
import { generateSelector } from '../state/seed-phrase/generate';
import { importSelector } from '../state/seed-phrase/import';
import { keyRingSelector } from '../state/keyring';
import { SEED_PHRASE_ORIGIN } from '../routes/page/onboarding/password/types';

/** next unused default label: "Wallet 1", "Wallet 2", ... */
export const nextWalletName = (existing: readonly { name: string }[]): string => {
  const taken = new Set(existing.map(w => w.name.trim().toLowerCase()));
  let n = 1;
  while (taken.has(`wallet ${n}`)) {
    n++;
  }
  return `Wallet ${n}`;
};

/**
 * creates a new wallet using the keyring system
 * stores mnemonic encrypted, networks are derived lazily
 */
export const useAddWallet = () => {
  const { phrase: generatedPhrase } = useStore(generateSelector);
  const { phrase: importedPhrase } = useStore(importSelector);
  const { setPassword, newMnemonicKey } = useStore(keyRingSelector);

  return async (plaintextPassword: string, origin: SEED_PHRASE_ORIGIN, checked = false) => {
    // by origin, never by which phrase is non-empty: a create abandoned for an
    // import leaves its generated phrase behind, and must not become the wallet.
    const seedPhrase =
      origin === SEED_PHRASE_ORIGIN.NEWLY_GENERATED ? generatedPhrase : importedPhrase;
    const mnemonic = seedPhrase.join(' ');

    // set master password (creates encryption key)
    await setPassword(plaintextPassword);

    // a typed import came from outside this browser; a new phrase counts as
    // backed up only once its word check passed
    const generated = origin === SEED_PHRASE_ORIGIN.NEWLY_GENERATED;
    const name = nextWalletName(useStore.getState().keyRing.keyInfos);
    await newMnemonicKey(mnemonic, name, generated, !generated || checked);
  };
};
