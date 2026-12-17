/**
 * keyring types - keplr-style multi-account model
 *
 * each keyinfo represents a "vault" (seed phrase, zigner zafu, or ledger)
 * that can derive keys for multiple networks
 *
 * networks fall into two categories:
 * - privacy: need local sync (zcash, penumbra) - run in isolated workers
 * - transparent: rpc only (ethereum) - no local state needed
 */

// re-export from network-types for convenience
import type { NetworkType as NetworkTypeImport } from './network-types';
import type { SealedVault, WorkerKey } from '../../shared/vault-seal';

export type KeyType =
  | 'mnemonic'
  | 'zigner-zafu'
  | 'frost-multisig'
  | 'ledger'
  | 'trezor'
  | 'keystone';
export type {
  NetworkType,
  PrivacyNetwork,
  IbcNetwork,
  TransparentNetwork,
  EncryptionType,
} from './network-types';
export {
  isPrivacyNetwork,
  isIbcNetwork,
  isTransparentNetwork,
  getNetworkEncryption,
  getSupportedEncryptions,
  NETWORK_CONFIGS,
  NETWORK_DEFAULT_ENCRYPTION,
} from './network-types';

// local alias for use in this file
type NetworkType = NetworkTypeImport;

export interface KeyInfo {
  /** unique vault id */
  id: string;
  /** user-defined name */
  name: string;
  /** key type */
  type: KeyType;
  /** is this the currently selected account */
  isSelected: boolean;
  /** creation timestamp */
  createdAt: number;
  /** per-network metadata (non-sensitive) */
  insensitive: Record<string, unknown>;
}

/** derived key for a specific network */
export interface DerivedKey {
  keyInfoId: string;
  network: NetworkType;
  /** bech32 or hex address depending on network */
  address: string;
  /** bip44 derivation path used */
  derivationPath: string;
  /** account index (for multiple accounts per network) */
  accountIndex: number;
}

/** network derivation config */
export interface NetworkDerivation {
  network: NetworkType;
  /** bip44 coin type */
  coinType: number;
  /** default derivation path template */
  pathTemplate: string;
  /** address prefix if applicable */
  prefix?: string;
}

/** standard derivation paths per network */
export const NETWORK_DERIVATIONS: Partial<Record<NetworkType, NetworkDerivation>> = {
  // privacy networks
  penumbra: {
    network: 'penumbra',
    coinType: 6532, // penumbra coin type
    pathTemplate: "m/44'/6532'/0'",
    prefix: 'penumbra',
  },
  zcash: {
    network: 'zcash',
    coinType: 133,
    pathTemplate: "m/44'/133'/0'/0/0",
    prefix: 'u', // unified address
  },
  // ibc/cosmos chains - all use cosmos coin type 118
  noble: {
    network: 'noble',
    coinType: 118,
    pathTemplate: "m/44'/118'/0'/0/0",
    prefix: 'noble',
  },
  cosmoshub: {
    network: 'cosmoshub',
    coinType: 118,
    pathTemplate: "m/44'/118'/0'/0/0",
    prefix: 'cosmos',
  },
  // transparent networks
  ethereum: {
    network: 'ethereum',
    coinType: 60,
    pathTemplate: "m/44'/60'/0'/0/0",
    prefix: '0x',
  },
};

/** keyring status */
export type KeyRingStatus = 'not-loaded' | 'empty' | 'locked' | 'unlocked';

/** encrypted vault data stored in local storage */
export interface EncryptedVault {
  id: string;
  type: KeyType;
  name: string;
  createdAt: number;
  /** encrypted mnemonic or zigner metadata */
  encryptedData: string;
  /** key derivation salt */
  salt: string;
  /** per-network insensitive data */
  insensitive: Record<string, unknown>;
}

/** zigner zafu import data (watch-only) */
export interface ZignerZafuImport {
  /** full viewing key for penumbra */
  fullViewingKey?: string;
  /** viewing key for zcash */
  viewingKey?: string;
  /** public key for other networks */
  publicKey?: string;
  /** cosmos chain addresses (watch-only) */
  cosmosAddresses?: { chainId: string; address: string; prefix: string }[];
  /**
   * cosmos change-level xpub (m/44'/118'/account'/0), base58. Present from
   * rotation-capable zigner firmware. Lets zafu derive burner addresses
   * .../0/i locally, watch-only; the device signs each at the same index.
   */
  cosmosXpub?: string;
  /** account index on zafu device */
  accountIndex: number;
  /** device identifier */
  deviceId: string;
  /** ZID cross-site ed25519 public key (hex), exported from zigner */
  zidPublicKey?: string;
  /** Bonsai PQ transparent pubkey (40-byte hex), exported from zigner (NU8) */
  bonsaiPubkey?: string;
  /**
   * Cold signer kind. Defaults to `'zigner'` when omitted (covers all
   * pre-Keystone watch-only imports). Set to `'keystone'` for FVKs imported
   * from a Keystone hardware wallet - gates Zigner-only features (Penumbra,
   * FROST, ZID) in the UI even though the underlying Zcash signing path is
   * shared via PCZT/UR. `'viewing-key'` is a pasted viewing key with no signer
   * at all: it can see, never spend (see settings-add-viewing-key).
   */
  coldSignerType?: 'zigner' | 'keystone' | 'viewing-key';
}

/**
 * cold-signer discriminator for the zcash wallet record.
 *
 * NOTE: the persisted storage schema (`storage-chrome` v2) currently narrows
 * this to `'zigner' | 'keystone'`; `'ledger'` is written through a boundary
 * cast in `createLedgerWalletEntries` until the schema is widened. This union
 * is the source of truth the rest of the app should read against.
 */
export type ColdSignerType = 'zigner' | 'keystone' | 'ledger';

/**
 * ledger cold-signer import data (watch-only, zcash-only)
 *
 * unlike a zigner/keystone import (which is a multi-network watch-only FVK
 * bundle), a Ledger account is a single-signer zcash-only cold wallet. it
 * carries no penumbra FVK, no cosmos addresses, no ZID key, and no
 * FROST share - just enough to watch a single orchard account and hand PCZTs
 * to the device for signing.
 *
 * flag-gated hardware-wallet scaffolding: reuses the `zigner-zafu` vault
 * machinery with `coldSignerType: 'ledger'` on the zcash wallet record, the
 * same way Keystone reuses it with `coldSignerType: 'keystone'`.
 */
export interface LedgerImport {
  /** unified/orchard receiving address exported from the device. For a
   *  transparent-only Ledger account (Bitcoin-app / hw-app-btc path) there is no
   *  unified address, so this holds the transparent t-address - the receive
   *  screen shows it and the send flow spends from it. */
  address: string;
  /** the account's transparent (t1.../tm...) address, read from the device via
   *  the hw-app-btc path. Present marks this as a transparent-capable Ledger
   *  account; the transparent send flow keys off it. */
  transparentAddress?: string;
  /**
   * unified full viewing key (`uview1…`), if the device exported one. present
   * enables free watch-only address/balance derivation + shielded scanning.
   * absent → address-only (no shielded scanning until a ufvk is provided).
   */
  ufvk?: string;
  /** account index on the ledger device */
  accountIndex: number;
  /** `ledger-zcash-<seedFingerprintHex>` for a Zcash-app account,
   *  `ledger-btc-<t-address>` for a Bitcoin-app one */
  deviceId: string;
  /** mainnet (true) vs testnet (false) */
  mainnet: boolean;
  /** set for a shielded account exported by the Ledger Zcash app (UFVK);
   *  absent for a transparent-only Bitcoin-app account */
  custody?: 'ledger-zcash';
  /** the Zcash app's account fingerprint (hex, 32 bytes): with accountIndex
   *  the dedupe key, and stamped into PCZT derivations. Not key material. */
  seedFingerprint?: string;
  /** Zcash app version at connect time */
  appVersion?: string;
  /** presentation only ("Ledger Nano S Plus") */
  deviceLabel?: string;
}

/**
 * network activation state
 *
 * a network is only "active" (APIs injected, features loaded) if:
 * 1. user has at least one derived key for that network
 * 2. network is in enabledNetworks list
 *
 * this prevents leaking wallet presence to dapps for unused networks
 */
export interface NetworkActivation {
  network: NetworkType;
  /** has at least one key derived */
  hasKeys: boolean;
  /** user has enabled this network */
  isEnabled: boolean;
  /** should inject provider API to pages */
  shouldInjectProvider: boolean;
  /** should load WASM/features */
  shouldLoadFeatures: boolean;
}

/** derive network activation from vault data */
export const getNetworkActivation = (
  network: NetworkType,
  enabledNetworks: NetworkType[],
  derivedKeys: DerivedKey[],
): NetworkActivation => {
  const hasKeys = derivedKeys.some(k => k.network === network);
  const isEnabled = enabledNetworks.includes(network);

  return {
    network,
    hasKeys,
    isEnabled,
    // only inject if user has keys AND enabled
    shouldInjectProvider: hasKeys && isEnabled,
    // only load features if enabled (may lazy create keys later)
    shouldLoadFeatures: isEnabled,
  };
};

/**
 * A mnemonic vault, ready for the zcash worker to open itself: the sealed box
 * as stored, and a way to wrap the session key to a single-use key the worker
 * issues (shared/vault-seal.ts). The page passes this instead of the phrase,
 * so it never holds the plaintext. Page-side only; what crosses to the worker
 * is a SealedVault.
 */
export interface VaultUnlock {
  /** the box and the session key wrapped to `to`, read together */
  sealTo: (to: WorkerKey) => Promise<SealedVault>;
}
