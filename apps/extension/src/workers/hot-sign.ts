/**
 * Hot (seed) signing for the zcash worker.
 *
 * The page never decrypts the phrase for a zcash spend. It sends the vault's
 * sealed box and the session key wrapped to a single-use key this worker
 * issued (SealedVault, shared/vault-seal.ts). The worker unwraps the key,
 * opens the box, turns the phrase straight into a wasm SpendKeys for one ZIP
 * 32 account and frees it when the send ends; nothing is kept between sends.
 * The offscreen prover only ever receives that account's UFVK: it builds and
 * proves, and SpendKeys signs here, in this Worker thread.
 */
import { Box } from '@repo/encryption/box';
import { Key } from '@repo/encryption/key';
import { openKeySeal, type SealedVault } from '../shared/vault-seal';

export interface BonsaiAddressInfo {
  address: string;
  public_key_hex: string;
  commitment_hex: string;
}

export interface PqTxResult {
  tx_hex: string;
  txid: string;
  fee_zat: number;
  output_zat: number;
  input_count: number;
}

/** the wasm SpendKeys surface the worker uses (zcli crates/zcash-wasm/src/hot_sign.rs) */
export interface SpendKeys {
  ufvk(): string;
  receiving_address(): string;
  sign_pczt(pcztHex: string): string;
  transparent_pubkey(index: number): string;
  sign_shielding(index: number, unsignedTxHex: string, sighashesJson: string): string;
  bonsai_address(): BonsaiAddressInfo;
  build_pq_shielding_tx(
    utxosJson: string,
    recipientAddress: string,
    targetHeight: number,
    expectedBranchId: number,
    memoHex?: string | null,
  ): PqTxResult;
  build_ironwood_to_pq_tx(
    ironwoodNotesJson: string,
    recipientPqAddress: string,
    amount: bigint,
    ironwoodAnchorHex: string,
    ironwoodMerklePathsJson: string,
    targetHeight: number,
    expectedBranchId: number,
  ): PqTxResult;
  free(): void;
}

export type SpendKeysCtor = new (phrase: string, account: number, mainnet: boolean) => SpendKeys;

export const VAULT_LOCKED =
  'this wallet could not be opened just now · please unlock and try again';

/** the phrase, inside this worker only; every failure is the same calm error */
export const unsealVault = async (vault: SealedVault | undefined): Promise<string> => {
  let phrase: string | null = null;
  try {
    const key = vault && (await openKeySeal(vault.seal));
    phrase = key ? await Key.unsealWith(key, Box.fromJson(JSON.parse(vault.box))) : null;
  } catch {
    // a malformed box reads exactly like a wrong key
  }
  if (!phrase) {
    throw new Error(VAULT_LOCKED);
  }
  return phrase;
};

/**
 * Run `run` with this account's spend keys, then wipe them. The phrase exists
 * only between the unseal and the SpendKeys constructor.
 */
export const withSpendKeys = async <T>(
  ctor: SpendKeysCtor,
  vault: SealedVault | undefined,
  account: number,
  mainnet: boolean,
  run: (keys: SpendKeys) => Promise<T>,
): Promise<T> => {
  const keys = new ctor(await unsealVault(vault), account, mainnet);
  try {
    return await run(keys);
  } finally {
    keys.free();
  }
};
