/**
 * keyring store - thin zustand adapter
 *
 * follows "your server as a function" (eriksen):
 * each method is a pipeline of read → compute → write → commit.
 * domain logic lives in vault-ops (pure), crypto in crypto-ops,
 * storage effects in wallet-entries.
 */

import type { KeyPrintJson } from '@repo/encryption/key-print';
import { liveNetworks } from '../../config/networks';
import { Box } from '@repo/encryption/box';
import { AllSlices, SliceCreator } from '..';
import type { ExtensionStorage } from '@repo/storage-chrome/base';
import type { LocalStorageState } from '@repo/storage-chrome/local';
import type { SessionStorageState } from '@repo/storage-chrome/session';
import { Key, type KeyJson } from '@repo/encryption/key';
import type {
  KeyInfo,
  KeyRingStatus,
  EncryptedVault,
  NetworkType,
  DerivedKey,
  ZignerZafuImport,
  LedgerImport,
  VaultUnlock,
} from './types';
import type { ZcashWalletJson } from '../wallets';
import { zcashViewKey } from '../zcash-view-key';

// pure domain functions
import {
  generateVaultId,
  vaultsToKeyInfos,
  buildMnemonicVault,
  buildZignerVault,
  buildLedgerVault,
  buildFrostVault,
  buildFrostZcashWallet,
  zignerSupportedNetworks,
  mergeEnabledNetworks,
  selectionAfterDelete,
  keyInfoSupportsNetwork,
  findCompatibleVault,
  shouldAutoSelectZigner,
  findWalletIndex,
  findLedgerDuplicate,
} from './vault-ops';
import type { FrostMultisigParams } from './vault-ops';

// crypto operations
import type { CryptoCtx } from './crypto-ops';
import {
  requireKey,
  encrypt,
  decryptVault,
  sealSessionKeyTo,
  createMasterKey,
  recreateMasterKey,
  decryptMultisigSecrets,
  encryptFrostSecrets,
} from './crypto-ops';

// storage effects
import {
  createPenumbraWalletForMnemonic,
  createZignerWalletEntries,
  createLedgerWalletEntries,
  assertLedgerUfvkValid,
  purgeWalletData,
  nukeAllWalletData,
} from './wallet-entries';

// password change
import { resealSnapshot } from './reseal';
import { keySwap, keyUse } from '../keyring-lock';

// migration
import { migrateOrphanedMultisigs, hasOrphanedMultisigs } from './migration';

// zigner same-device vault merging (one device = one wallet, even across networks)
import { mergeTargetFor, mergeZignerCapabilities } from './zigner-merge';

export * from './types';
export * from './network-loader';

/** a profile with a password was given a different one; nothing changed */
export class PasswordMismatchError extends Error {
  constructor() {
    super('that is not the password this profile already uses');
    this.name = 'PasswordMismatchError';
  }
}

/**
 * A wallet was about to be stored on a profile with no password. zafu never
 * seals anything under an empty one: what it seals (balances, history,
 * contacts) would open for anyone using this computer.
 */
export class NoPasswordError extends Error {
  constructor() {
    super('please set a password first');
    this.name = 'NoPasswordError';
  }
}

/**
 * The key of a profile made before #160, when it still has no password: only
 * cold-wallet profiles were ever made that way (every vault `airgapOnly`), so
 * no other profile pays for the derivation.
 */
const unprotectedKey = (vaults: EncryptedVault[], keyPrint: KeyPrintJson) =>
  vaults.length > 0 && vaults.every(v => v.insensitive?.['airgapOnly'] === true)
    ? recreateMasterKey('', keyPrint)
    : Promise.resolve(null);

export interface KeyRingSlice {
  status: KeyRingStatus;
  /**
   * A profile from before every profile had a password: its cold wallets are
   * sealed under an empty one. Nothing opens until a password is set, which
   * moves every secret to it (setPassword).
   */
  needsPassword: boolean;
  keyInfos: KeyInfo[];
  selectedKeyInfo: KeyInfo | undefined;
  activeNetwork: NetworkType;
  enabledNetworks: NetworkType[];

  init: () => Promise<void>;
  setPassword: (password: string) => Promise<void>;
  /** re-seal every secret under a new password, all or nothing; false when `current` is wrong */
  changePassword: (current: string, next: string) => Promise<boolean>;
  unlock: (password: string) => Promise<boolean>;
  lock: () => void;
  checkPassword: (password: string) => Promise<boolean>;

  /** `generated`: zafu made this phrase just now (its penumbra sync starts at the tip) */
  /** backedUp: the person showed the phrase exists outside this browser (typed it in, or passed the check) */
  newMnemonicKey: (
    mnemonic: string,
    name: string,
    generated?: boolean,
    backedUp?: boolean,
  ) => Promise<string>;
  newZignerZafuKey: (data: ZignerZafuImport, name: string) => Promise<string>;
  addZignerUnencrypted: (data: ZignerZafuImport, name: string) => Promise<string>;
  /** add a Ledger cold-signer account (flag-gated hardware-wallet scaffolding).
   *  zcash-only single-signer; reuses the zigner-zafu vault path with
   *  `coldSignerType: 'ledger'`, mirroring the Keystone precedent. */
  addLedgerUnencrypted: (data: LedgerImport, name: string) => Promise<string>;
  newFrostMultisigKey: (params: FrostMultisigParams) => Promise<string>;
  selectKeyRing: (vaultId: string) => Promise<void>;
  renameKeyRing: (vaultId: string, newName: string) => Promise<void>;
  /** only on evidence: a passed word check, never a reveal or a dismissal */
  markBackedUp: (vaultId: string) => Promise<void>;
  deleteKeyRing: (vaultId: string, opts?: { allowAppManaged?: boolean }) => Promise<void>;
  /** every wallet and its data off this computer (forgot password, last wallet removed) */
  /** `then`: the onboarding page to open once the erase has finished */
  eraseAll: (then?: string) => Promise<void>;
  /** recover/take-control of (or re-hide) an app-managed multisig table by flipping `hidden` on
   *  both the vault and its mirror wallet. Unhiding makes a stuck poker table a normal, selectable,
   *  co-signable multisig. Non-destructive. */
  setMultisigHidden: (vaultId: string, hidden: boolean) => Promise<void>;
  /** Cheap READ-ONLY money view of a multisig table for the manager. `balanceZat` is the worker's
   *  cached balance (a LOWER BOUND when unsynced). `synced` is TRUE only when the caller PROVES this
   *  vault scanned to a freshly-fetched tip - never derived from stale IDB height. Hidden tables
   *  can't pass that proof, so they return synced:false (fail-closed). Never triggers a sync. */
  getMultisigStatus: (
    vaultId: string,
    opts?: { workerSyncHeight?: number; chainTip?: number },
  ) => Promise<{ balanceZat: bigint; synced: boolean }>;

  getMnemonic: (vaultId: string) => Promise<string>;
  /** a mnemonic vault, sealed, for the zcash worker to open itself (see VaultUnlock) */
  getVaultUnlock: (vaultId: string) => Promise<VaultUnlock>;
  /**
   * A secret sealed under the session key exactly as a seed is (an inner box
   * string, re-sealed by a password change like any other). Used for a cold
   * wallet's random rune key on lp.html.
   */
  sealSecret: (plaintext: string) => Promise<string>;
  /** such a box, for the zcash worker to open itself, like getVaultUnlock */
  getBoxUnlock: (box: string) => VaultUnlock;
  /** open such a box here: only for the encrypted personal backup */
  openSealed: (box: string) => Promise<string>;
  getMultisigSecrets: (
    vaultId: string,
  ) => Promise<{ keyPackage: string; ephemeralSeed: string } | null>;
  deriveKey: (vaultId: string, network: NetworkType, accountIndex?: number) => Promise<DerivedKey>;

  toggleNetwork: (network: NetworkType) => Promise<void>;
  setActiveNetwork: (network: NetworkType) => Promise<void>;

  penumbraAccount: number;
  setPenumbraAccount: (account: number) => void;
}

export const createKeyRingSlice =
  (
    session: ExtensionStorage<SessionStorageState>,
    local: ExtensionStorage<LocalStorageState>,
  ): SliceCreator<KeyRingSlice> =>
  (set, get) => {
    const ctx: CryptoCtx = { session };

    const mnemonicVault = async (vaultId: string): Promise<EncryptedVault> => {
      const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
      const vault = vaults.find(v => v.id === vaultId);
      if (!vault) {
        throw new Error('vault not found');
      }
      if (vault.type !== 'mnemonic') {
        throw new Error('not a mnemonic vault');
      }
      return vault;
    };

    /**
     * Move every secret from `from` to a key made from `password`, all or
     * nothing. It runs under the exclusive keyring lock (state/keyring-lock),
     * so every reader and writer of sealed data has finished and the next
     * ones wait: no box is read mid-move, sealed under the old key after the
     * snapshot, or overwritten by it. The single multi-key storage write is
     * the commit point - one write batch, so a crash before it leaves the old
     * password opening everything, and after it the new one does. The session
     * key is swapped, never removed, so nothing sees a lock in between. A last
     * pass moves anything a writer outside the lock left under the old key.
     */
    const rekey = async (from: { key: Key; keyJson: KeyJson }, password: string) => {
      const fresh = await createMasterKey(password);
      await keySwap(async () => {
        const raw = await chrome.storage.local.get(null);
        const patch = await resealSnapshot(raw, from.key, fresh.key);
        const vaults = (patch['vaults'] ?? raw['vaults'] ?? []) as EncryptedVault[];
        // a real password ends the empty-password auto-unlock
        if (password && vaults.some(v => v.insensitive?.['airgapOnly'])) {
          patch['vaults'] = vaults.map(v => {
            const { airgapOnly: _, ...insensitive } = v.insensitive ?? {};
            return { ...v, insensitive };
          });
        }
        await chrome.storage.local.set({ ...patch, passwordKeyPrint: fresh.keyPrint.toJson() });
        // a context still holding wallet records from before the swap writes
        // their old-key inner boxes back; writeEncrypted moves them while this
        // retired key lasts (state/encrypted-storage)
        await session.set('retiredPasswordKey', {
          key: from.keyJson,
          until: Date.now() + RETIRED_KEY_MS,
        });
        await session.set('passwordKey', fresh.keyJson);
        const stragglers = await resealSnapshot(
          await chrome.storage.local.get(null),
          from.key,
          fresh.key,
        );
        if (Object.keys(stragglers).length) {
          await chrome.storage.local.set(stragglers);
        }
      });

      // the in-memory wallet records hold inner boxes the old key sealed
      const [vaultList, all, zcash, selectedId] = await Promise.all([
        local.get('vaults'),
        local.get('penumbraWallets'),
        local.get('zcashWallets'),
        local.get('selectedVaultId'),
      ]);
      const keyInfos = vaultsToKeyInfos((vaultList ?? []) as EncryptedVault[], selectedId);
      set(state => {
        state.keyRing.status = 'unlocked';
        state.keyRing.needsPassword = false;
        state.keyRing.keyInfos = keyInfos;
        state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
        if (all) {
          state.wallets.all = all.map(w => ({ ...w, vaultId: w.vaultId ?? '' }));
        }
        if (zcash) {
          state.wallets.zcashWallets = zcash.map(w => ({ ...w, vaultId: w.vaultId ?? '' }));
        }
      });
    };

    const slice: KeyRingSlice = {
      status: 'not-loaded',
      needsPassword: false,
      keyInfos: [],
      selectedKeyInfo: undefined,
      activeNetwork: '' as NetworkType,
      enabledNetworks: [],
      penumbraAccount: 0,
      setPenumbraAccount: (account: number) => {
        set(state => {
          state.keyRing.penumbraAccount = account;
        });
        void session.set('penumbraAccount', account);
      },

      // ── init ──

      init: async () => {
        const keyPrint = await local.get('passwordKeyPrint');
        const rawVaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const selectedId = await local.get('selectedVaultId');
        const storedEnabled = (await local.get('enabledNetworks')) ?? [];
        // only what this build offers: a network it withdrew is not shown or synced
        const { enabled: enabledNetworks, active: activeNetwork } = liveNetworks(
          storedEnabled,
          (await local.get('activeNetwork')) ?? storedEnabled[0] ?? '',
        );
        // wallets are encrypted - read via encrypted path if session key available
        const initSessionKey = await session.get('passwordKey');

        // migration: check zcashWallets for orphaned multisigs (needs decryption)
        let vaults = rawVaults;
        if (initSessionKey) {
          const { readEncrypted } = await import('../encrypted-storage');
          type LK = keyof import('@repo/storage-chrome/local').LocalStorageState;
          const zcashWallets =
            (await readEncrypted<ZcashWalletJson[]>(
              local as never,
              session as never,
              'zcashWallets' as LK,
            )) ?? [];
          if (hasOrphanedMultisigs(zcashWallets)) {
            const migrated = await migrateOrphanedMultisigs(
              rawVaults,
              zcashWallets,
              initSessionKey,
              local,
            );
            vaults = migrated.vaults;
          }
        }

        // sync penumbra wallet index - only if unlocked (wallets are encrypted)
        const syncedWalletIndex = (await local.get('activeWalletIndex')) ?? 0;

        if (!keyPrint) {
          set(state => {
            state.keyRing.status = 'empty';
            state.keyRing.keyInfos = [];
            state.keyRing.selectedKeyInfo = undefined;
            state.keyRing.activeNetwork = activeNetwork;
            state.keyRing.enabledNetworks = enabledNetworks;
          });
          return;
        }

        const keyInfos = vaultsToKeyInfos(vaults, selectedId);
        // a profile still sealed under the empty password asks for one; it is
        // never opened with it (#160). A session key left from before this
        // build is dropped, so nothing reads the profile until then.
        const needsPassword = !!(await unprotectedKey(vaults, keyPrint));
        if (needsPassword) {
          await session.remove('passwordKey');
        }
        const sessionKey = needsPassword ? undefined : await session.get('passwordKey');
        const rawPenumbraAccount = await session.get('penumbraAccount');
        const storedPenumbraAccount =
          typeof rawPenumbraAccount === 'number' &&
          Number.isInteger(rawPenumbraAccount) &&
          rawPenumbraAccount >= 0
            ? rawPenumbraAccount
            : 0;

        set(state => {
          state.keyRing.needsPassword = needsPassword;
          state.keyRing.status = sessionKey ? 'unlocked' : 'locked';
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          state.keyRing.activeNetwork = activeNetwork;
          state.keyRing.enabledNetworks = enabledNetworks;
          state.keyRing.penumbraAccount = storedPenumbraAccount;
          state.wallets.activeIndex = syncedWalletIndex;
        });

        // pro-license auto-check on auto-unlock disabled for now - it phoned
        // license.zafu.pro on every unlock for an unfinished feature; pro is
        // shelved, so nothing fetches the license today.
      },

      // ── password / unlock / lock ──

      setPassword: async (password: string) => {
        if (!password) {
          throw new NoPasswordError();
        }
        const existingKeyPrint = await local.get('passwordKeyPrint');

        // Fresh profile - no key material yet. Mint a new master key. This is
        // the only case where a brand-new random salt is safe, because there is
        // nothing sealed under an older one.
        if (!existingKeyPrint) {
          const { keyJson, keyPrint } = await createMasterKey(password);
          await session.set('passwordKey', keyJson);
          await local.set('passwordKeyPrint', keyPrint.toJson());
          set(state => {
            state.keyRing.status = 'unlocked';
          });
          return;
        }

        // A profile that has a password keeps it: an onboarding "set a
        // password" step on it (adding a zigner or a phrase later) must be
        // given that password, and only changePassword replaces it.
        const typed = await recreateMasterKey(password, existingKeyPrint);
        if (typed) {
          await session.set('passwordKey', typed.keyJson);
          set(state => {
            state.keyRing.status = 'unlocked';
          });
          return;
        }
        // A profile sealed under the empty password (made before #160) has no
        // password yet, and this is its first: move its secrets to it.
        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const unprotected = await unprotectedKey(vaults, existingKeyPrint);
        if (!unprotected) {
          throw new PasswordMismatchError();
        }
        await rekey(unprotected, password);
      },

      changePassword: async (current: string, next: string) => {
        if (!next) {
          throw new NoPasswordError();
        }
        const keyPrint = await local.get('passwordKeyPrint');
        const old = keyPrint ? await recreateMasterKey(current, keyPrint) : null;
        if (!old) {
          return false;
        }
        await rekey(old, next);
        return true;
      },

      unlock: async (password: string) => {
        const keyPrintJson = await local.get('passwordKeyPrint');
        if (!keyPrintJson || !password) {
          return false;
        }

        const result = await recreateMasterKey(password, keyPrintJson);
        if (!result) {
          return false;
        }

        await session.set('passwordKey', result.keyJson);
        set(state => {
          state.keyRing.status = 'unlocked';
        });

        // pro-license auto-check on unlock disabled for now (see note above and
        // in state/password.ts) - fetched only on the explicit subscribe action.

        return true;
      },

      lock: () => {
        void session.remove('passwordKey');
        void session.remove('identityKeys');
        void session.remove('mikeShared');
        void session.remove('retiredPasswordKey');
        // grace must never outlive the unlock
        void session.remove('signGraceUntil');
        void session.remove('swapUnlock');
        set(state => {
          state.keyRing.status = 'locked';
        });
        // Locking drops what the seed unlocked, not just the session key: the
        // zcash worker holds keys derived from the phrase and its sync loops
        // run with them. Terminating it (in the offscreen document, for every
        // window) ends the syncs and frees that memory; the next unlock spawns
        // a fresh one. The same as auto-lock's reload, without closing the
        // window the person is looking at.
        void import('./network-worker').then(({ stopNetworkWorker }) =>
          Promise.all([stopNetworkWorker('zcash'), stopNetworkWorker('penumbra')]),
        );
      },

      checkPassword: async (password: string) => {
        const keyPrintJson = await local.get('passwordKeyPrint');
        if (!keyPrintJson || !password) {
          return false;
        }
        return (await recreateMasterKey(password, keyPrintJson)) !== null;
      },

      // ── vault creation ──

      newMnemonicKey: async (
        mnemonic: string,
        name: string,
        generated = false,
        backedUp = false,
      ) => {
        // Per-seed identity. deriveZid(mnemonic) is deterministic from the
        // mnemonic (HMAC-SHA512 root -> ed25519), so the same seed always yields
        // the same zid publicKey. It is stored in the vault's insensitive
        // metadata (readable without the password) and reused as the merge key.
        const { deriveZid } = await import('../identity');
        const zid = deriveZid(mnemonic);

        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];

        // Idempotent recover/import - ROOT CAUSE of the duplicate VAULT the user
        // sees multiple times in the wallet list (the settings list is driven by
        // keyInfos = vaults). Recovering the same seed derives the same zid, so if
        // a mnemonic vault with this identity already exists we do NOT mint a new
        // vault: we select the existing one and return its id, exactly as the
        // newZignerZafuKey merge-by-ZID path does below. Money-safety: the
        // existing vault's sealed seed (encryptedData/salt) is left untouched and
        // is never re-sealed - merge means SELECT, not overwrite/create.
        const mergeTarget = vaults.find(
          v => v.type === 'mnemonic' && v.insensitive['zid'] === zid.publicKey,
        );
        if (mergeTarget) {
          // a vault already stored as penumbra-only: importing the same
          // phrase again lifts the limit (only that field; the sealed seed
          // stays as it is) instead of creating a duplicate
          const { supportedNetworks: _, ...rest } = mergeTarget.insensitive;
          mergeTarget.insensitive = backedUp ? { ...rest, backedUp: true } : rest;
          await local.set('vaults', vaults);
          await local.set('selectedVaultId', mergeTarget.id);
          const keyInfos = vaultsToKeyInfos(vaults, mergeTarget.id);
          set(state => {
            state.keyRing.keyInfos = keyInfos;
            state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          });
          return mergeTarget.id;
        }

        const vaultId = generateVaultId();
        const encryptedData = await encrypt(ctx, mnemonic);
        const vault = buildMnemonicVault(vaultId, name, encryptedData);
        vault.insensitive['zid'] = zid.publicKey;
        if (backedUp) {
          vault.insensitive['backedUp'] = true;
        }

        const newVaults = [vault, ...vaults];
        await local.set('vaults', newVaults);
        await local.set('selectedVaultId', vaultId);

        // penumbra wallet entry (non-fatal)
        const key = await requireKey(ctx).catch(() => undefined);
        if (key) {
          await createPenumbraWalletForMnemonic(
            mnemonic,
            name,
            vaultId,
            key,
            local,
            generated,
          ).catch(e => console.warn('[keyring] failed to create prax-compatible wallet:', e));
        }

        const keyInfos = vaultsToKeyInfos(newVaults, vaultId);
        const enabledNetworks = (await local.get('enabledNetworks')) ?? [];
        if (vaults.length === 0 && enabledNetworks.length > 0) {
          await local.set('activeNetwork', enabledNetworks[0]);
        }

        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          if (vaults.length === 0 && enabledNetworks.length > 0) {
            state.keyRing.activeNetwork = enabledNetworks[0]!;
          }
        });

        return vaultId;
      },

      newZignerZafuKey: async (data: ZignerZafuImport, name: string) => {
        // same device+account (by ZID), or a viewing key this signer holds:
        // add to that wallet instead of creating a separate one
        const existingVaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const mergeTarget = mergeTargetFor(
          existingVaults,
          // every code: the join rule keeps testnet and mainnet wallets apart
          (await local.get('zcashWallets')) ?? [],
          data,
        );
        if (mergeTarget) {
          const mergedId = await mergeZignerCapabilities(mergeTarget, data, local, session);
          const updatedVaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
          const selectedId = (await local.get('selectedVaultId'))!;
          const enabledNetworks = mergeEnabledNetworks(
            (await local.get('enabledNetworks')) ?? [],
            zignerSupportedNetworks(data),
          );
          await local.set('enabledNetworks', enabledNetworks);
          const keyInfos = vaultsToKeyInfos(updatedVaults, selectedId);
          const refreshedZcash = (await local.get('zcashWallets')) ?? [];
          set(state => {
            state.keyRing.keyInfos = keyInfos;
            state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
            state.keyRing.enabledNetworks = enabledNetworks;
            state.wallets.zcashWallets = refreshedZcash.map(w => ({
              ...w,
              vaultId: w.vaultId ?? '',
            }));
          });
          return mergedId;
        }

        const vaultId = generateVaultId();
        const encryptedData = await encrypt(ctx, JSON.stringify(data));
        const supportedNetworks = zignerSupportedNetworks(data);
        const vault = buildZignerVault(vaultId, name, encryptedData, data, supportedNetworks);

        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const newVaults = [vault, ...vaults];
        await local.set('vaults', newVaults);
        await local.set('selectedVaultId', vaultId);

        const key = await requireKey(ctx).catch(() => undefined);
        const newEnabledNetworks = key
          ? await createZignerWalletEntries(
              data,
              name,
              key,
              vaultId,
              supportedNetworks,
              vaults.length,
              local,
            )
          : mergeEnabledNetworks(
              (await local.get('enabledNetworks')) ?? ([] as NetworkType[]),
              supportedNetworks,
            );

        const keyInfos = vaultsToKeyInfos(newVaults, vaultId);
        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          state.keyRing.enabledNetworks = newEnabledNetworks;
          if (vaults.length === 0 && supportedNetworks.length > 0) {
            state.keyRing.activeNetwork = supportedNetworks[0]!;
          }
        });

        return vaultId;
      },

      addZignerUnencrypted: async (data: ZignerZafuImport, name: string) => {
        const existingVaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];

        // ── merge: the same zigner device importing a different network (by
        // ZID + accountIndex), or a signer for a viewing key already here,
        // joins that wallet instead of creating a separate vault. keeps "one
        // device = one wallet" across network imports.
        const mergeTarget = mergeTargetFor(
          existingVaults,
          // every code: the join rule keeps testnet and mainnet wallets apart
          (await local.get('zcashWallets')) ?? [],
          data,
        );
        if (mergeTarget) {
          const mergedVaultId = await mergeZignerCapabilities(mergeTarget, data, local, session);
          const updatedVaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
          const selectedId = (await local.get('selectedVaultId'))!;
          const keyInfos = vaultsToKeyInfos(updatedVaults, selectedId);
          const enabledNetworks = mergeEnabledNetworks(
            (await local.get('enabledNetworks')) ?? [],
            zignerSupportedNetworks(data),
          );
          await local.set('enabledNetworks', enabledNetworks);
          const refreshedZcash = (await local.get('zcashWallets')) ?? [];
          set(state => {
            state.keyRing.keyInfos = keyInfos;
            state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
            state.keyRing.status = 'unlocked';
            state.keyRing.enabledNetworks = enabledNetworks;
            state.wallets.zcashWallets = refreshedZcash.map(w => ({
              ...w,
              vaultId: w.vaultId ?? '',
            }));
          });
          return mergedVaultId;
        }

        // the wallet this code's own keys already belong to. Matched on the
        // keys, never deviceId: codes without a ZID share placeholder device
        // ids ("zcash-unknown"), so two different zigners can carry one.
        const holderOf = async (): Promise<{ vaultId?: string; network: string } | undefined> => {
          if (data.viewingKey) {
            const zcash = ((await local.get('zcashWallets')) ?? []) as ZcashWalletJson[];
            // a pre-UR code carries the raw orchard key, stored as it came
            const w = zcash.find(
              w => w.orchardFvk === data.viewingKey || zcashViewKey(w) === data.viewingKey,
            );
            if (w) {
              return { vaultId: w.vaultId, network: 'zcash' };
            }
          }
          if (data.fullViewingKey) {
            const { FullViewingKey } =
              await import('@penumbra-zone/protobuf/penumbra/core/keys/v1/keys_pb');
            for (const w of (await local.get('penumbraWallets')) ?? []) {
              try {
                const inner = FullViewingKey.fromJsonString(w.fullViewingKey).inner;
                if (btoa(String.fromCharCode(...inner)) === data.fullViewingKey) {
                  return { vaultId: w.vaultId, network: 'penumbra' };
                }
              } catch {
                // an unreadable record matches nothing
              }
            }
          }
          return undefined;
        };
        const holder = await holderOf();
        if (holder) {
          // the same code scanned again: select that wallet, as re-importing a
          // phrase does. Nothing is rewritten; the person's goal is met.
          const already = existingVaults.find(
            v => v.id === holder.vaultId && v.type === 'zigner-zafu',
          );
          if (!already) {
            throw new Error(`a wallet with this ${holder.network} viewing key already exists`);
          }
          await local.set('selectedVaultId', already.id);
          const keyInfos = vaultsToKeyInfos(existingVaults, already.id);
          set(state => {
            state.keyRing.keyInfos = keyInfos;
            state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          });
          return already.id;
        }

        const vaultId = generateVaultId();
        const existingKeyPrint = await local.get('passwordKeyPrint');
        const existingSessionKey = await session.get('passwordKey');

        if (!existingKeyPrint) {
          throw new NoPasswordError();
        }
        if (!existingSessionKey) {
          throw new Error('keyring locked - unlock first or use password flow');
        }
        const key = await Key.fromJson(existingSessionKey);

        const encryptedBox = await key.seal(JSON.stringify(data));
        const supportedNetworks = zignerSupportedNetworks(data);
        const vault = buildZignerVault(
          vaultId,
          name,
          JSON.stringify(encryptedBox.toJson()),
          data,
          supportedNetworks,
        );

        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const newVaults = [vault, ...vaults];
        await local.set('vaults', newVaults);

        const currentSelectedId = await local.get('selectedVaultId');
        const activeNetwork = (await local.get('activeNetwork')) ?? '';
        const autoSelect = shouldAutoSelectZigner(
          currentSelectedId,
          vaults.length,
          activeNetwork,
          supportedNetworks,
        );
        if (autoSelect) {
          await local.set('selectedVaultId', vaultId);
        }

        const newEnabledNetworks = await createZignerWalletEntries(
          data,
          name,
          key,
          vaultId,
          supportedNetworks,
          vaults.length,
          local,
        );

        const selectedId = autoSelect ? vaultId : currentSelectedId!;
        const keyInfos = vaultsToKeyInfos(newVaults, selectedId);
        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          state.keyRing.status = 'unlocked';
          state.keyRing.enabledNetworks = newEnabledNetworks;
          if (vaults.length === 0 && supportedNetworks.length > 0) {
            state.keyRing.activeNetwork = supportedNetworks[0]!;
          }
        });

        return vaultId;
      },

      addLedgerUnencrypted: async (data: LedgerImport, name: string) => {
        // Ledger cold-signer account (clone of addZignerUnencrypted, trimmed to
        // zcash-only single-signer). No ZID-merge: a Ledger import carries no
        // ZID key and is not part of the "one device = one wallet" cross-network
        // merge story - each Ledger account is its own zcash-only vault.
        const existingVaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];

        // locked is refused before the dedupe: re-selecting reads encrypted
        // records and must not mark a locked keyring unlocked
        if ((await local.get('passwordKeyPrint')) && !(await session.get('passwordKey'))) {
          throw new Error('keyring locked - unlock first or use password flow');
        }
        // same keys again: a shielded account is selected, never added twice
        const duplicate = findLedgerDuplicate(existingVaults, data);
        if (duplicate) {
          if (data.custody !== 'ledger-zcash') {
            throw new Error('this ledger account is already imported');
          }
          const refreshed = existingVaults.map(v =>
            v.id === duplicate.id
              ? {
                  ...v,
                  insensitive: {
                    ...v.insensitive,
                    appVersion: data.appVersion,
                    deviceLabel: data.deviceLabel,
                  },
                }
              : v,
          );
          await local.set('vaults', refreshed);
          await local.set('activeNetwork', 'zcash' as NetworkType);
          set(state => {
            state.keyRing.keyInfos = vaultsToKeyInfos(refreshed, duplicate.id);
            state.keyRing.status = 'unlocked';
            state.keyRing.activeNetwork = 'zcash' as NetworkType;
          });
          await get().keyRing.selectKeyRing(duplicate.id);
          return duplicate.id;
        }
        // also catch cross-device UFVK duplicates against existing zcash wallets.
        if (data.ufvk) {
          const existingZcash = ((await local.get('zcashWallets')) ?? []) as ZcashWalletJson[];
          if (existingZcash.some(w => w.ufvk === data.ufvk || w.orchardFvk === data.ufvk)) {
            throw new Error('a wallet with this zcash viewing key already exists');
          }
        }

        // Validate the device-exported UFVK BEFORE anything is persisted. If it
        // is rejected after the vault write, the user is left with a selected
        // vault that has no wallet record behind it.
        await assertLedgerUfvkValid(data.ufvk);

        const vaultId = generateVaultId();
        const existingKeyPrint = await local.get('passwordKeyPrint');
        const existingSessionKey = await session.get('passwordKey');

        if (!existingKeyPrint) {
          throw new NoPasswordError();
        }
        if (!existingSessionKey) {
          throw new Error('keyring locked - unlock first or use password flow');
        }
        const key = await Key.fromJson(existingSessionKey);

        const encryptedBox = await key.seal(JSON.stringify(data));
        const supportedNetworks = ['zcash'];
        const vault = buildLedgerVault(vaultId, name, JSON.stringify(encryptedBox.toJson()), data);

        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const newVaults = [vault, ...vaults];
        await local.set('vaults', newVaults);

        const currentSelectedId = await local.get('selectedVaultId');
        const activeNetwork = (await local.get('activeNetwork')) ?? '';
        const autoSelect = shouldAutoSelectZigner(
          currentSelectedId,
          vaults.length,
          activeNetwork,
          supportedNetworks,
        );
        if (autoSelect) {
          await local.set('selectedVaultId', vaultId);
        }

        let newEnabledNetworks: NetworkType[];
        try {
          newEnabledNetworks = await createLedgerWalletEntries(
            data,
            name,
            key,
            vaultId,
            vaults.length,
            local,
          );
        } catch (cause) {
          // Roll the vault (and the selection) back so a failed wallet write
          // cannot leave a selected Ledger vault with nothing behind it.
          await local.set('vaults', vaults);
          if (autoSelect) {
            await local.set('selectedVaultId', currentSelectedId ?? '');
          }
          throw cause;
        }

        const selectedId = autoSelect ? vaultId : (currentSelectedId ?? '');
        const keyInfos = vaultsToKeyInfos(newVaults, selectedId);
        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          state.keyRing.status = 'unlocked';
          state.keyRing.enabledNetworks = newEnabledNetworks;
          if (vaults.length === 0) {
            state.keyRing.activeNetwork = 'zcash' as NetworkType;
          }
        });

        return vaultId;
      },

      newFrostMultisigKey: async params => {
        const vaultId = generateVaultId();

        // airgapSigner: share lives on zigner. nothing secret to persist; we
        // still call encrypt({}) to keep the vault.encryptedData invariant.
        const isAirgap = params.custody === 'airgapSigner';
        const encryptedData = isAirgap
          ? await encrypt(ctx, '{}')
          : await encrypt(
              ctx,
              JSON.stringify({
                keyPackage: params.keyPackage,
                ephemeralSeed: params.ephemeralSeed,
              }),
            );
        const vault = buildFrostVault(vaultId, params, encryptedData);

        // hidden multisigs (poker tables) and seats made in a room must not
        // steal the active-wallet slot
        const hidden = params.hidden === true || !!params.room;

        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const newVaults = [vault, ...vaults];
        await local.set('vaults', newVaults);
        const prevSelectedVaultId = await local.get('selectedVaultId');
        if (!hidden) {
          await local.set('selectedVaultId', vaultId);
        }

        let encKeyPackage:
          | Awaited<ReturnType<typeof encryptFrostSecrets>>['encKeyPackage']
          | undefined;
        let encEphemeralSeed:
          | Awaited<ReturnType<typeof encryptFrostSecrets>>['encEphemeralSeed']
          | undefined;
        if (!isAirgap) {
          const enc = await encryptFrostSecrets(ctx, params.keyPackage!, params.ephemeralSeed!);
          encKeyPackage = enc.encKeyPackage;
          encEphemeralSeed = enc.encEphemeralSeed;
        }
        const zcashWallet = buildFrostZcashWallet(params, vaultId, encKeyPackage, encEphemeralSeed);
        const existingZcash = ((await local.get('zcashWallets')) ?? []) as ZcashWalletJson[];
        const newZcashWallets = [zcashWallet, ...existingZcash];
        await local.set('zcashWallets', newZcashWallets);
        // hidden: hold the previous active wallet's slot (we prepended → bump by 1); visible: take 0
        const prevActiveZcashIndex = (await local.get('activeZcashIndex')) ?? 0;
        const newActiveZcashIndex = hidden ? prevActiveZcashIndex + 1 : 0;
        await local.set('activeZcashIndex', newActiveZcashIndex);

        const newEnabledNetworks = mergeEnabledNetworks(
          (await local.get('enabledNetworks')) ?? ([] as NetworkType[]),
          ['zcash'],
        );
        await local.set('enabledNetworks', newEnabledNetworks);

        const keyInfos = vaultsToKeyInfos(newVaults, hidden ? prevSelectedVaultId : vaultId);
        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          state.keyRing.enabledNetworks = newEnabledNetworks;
          state.wallets.zcashWallets = newZcashWallets;
          state.wallets.activeZcashIndex = newActiveZcashIndex;
          if (vaults.length === 0) {
            state.keyRing.activeNetwork = 'zcash' as NetworkType;
          }
        });

        return vaultId;
      },

      // ── vault management ──

      selectKeyRing: async (vaultId: string) => {
        await local.set('selectedVaultId', vaultId);

        // sync penumbra wallet index
        const wallets = (await local.get('penumbraWallets')) ?? [];
        const walletIdx = findWalletIndex(wallets as { vaultId?: string }[], vaultId);
        if (walletIdx >= 0) {
          await local.set('activeWalletIndex', walletIdx);
        }

        // sync zcash wallet index - -1 means no zcash wallet record (mnemonic derives on-the-fly)
        const zcashWallets = (await local.get('zcashWallets')) ?? [];
        const zcashIdx = findWalletIndex(zcashWallets as { vaultId?: string }[], vaultId);
        // only persist a valid index; -1 means "use vault mnemonic, not a zcash wallet record"
        if (zcashIdx >= 0) {
          await local.set('activeZcashIndex', zcashIdx);
        }

        set(state => {
          state.keyRing.keyInfos = state.keyRing.keyInfos.map(k => ({
            ...k,
            isSelected: k.id === vaultId,
          }));
          state.keyRing.selectedKeyInfo = state.keyRing.keyInfos.find(k => k.isSelected);
          // a penumbra account is the wallet's own, never carried to another one
          state.keyRing.penumbraAccount = 0;
          if (walletIdx >= 0) {
            state.wallets.activeIndex = walletIdx;
          }
          if (zcashIdx >= 0) {
            state.wallets.activeZcashIndex = zcashIdx;
          }
        });
        void session.set('penumbraAccount', 0);
      },

      renameKeyRing: async (vaultId: string, newName: string) => {
        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const updatedVaults = vaults.map(v => (v.id === vaultId ? { ...v, name: newName } : v));
        await local.set('vaults', updatedVaults);

        const selectedId = await local.get('selectedVaultId');
        const keyInfos = vaultsToKeyInfos(updatedVaults, selectedId);
        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
        });
      },

      markBackedUp: async (vaultId: string) => {
        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const target = vaults.find(v => v.id === vaultId);
        if (target?.type !== 'mnemonic' || target.insensitive['backedUp'] === true) {
          return;
        }
        const updatedVaults = vaults.map(v =>
          v.id === vaultId ? { ...v, insensitive: { ...v.insensitive, backedUp: true } } : v,
        );
        await local.set('vaults', updatedVaults);

        const selectedId = await local.get('selectedVaultId');
        const keyInfos = vaultsToKeyInfos(updatedVaults, selectedId);
        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
        });
      },

      eraseAll: async (then?: string) => {
        await nukeAllWalletData(session, local, then);
        set(state => {
          state.keyRing.keyInfos = [];
          state.keyRing.selectedKeyInfo = undefined;
          state.keyRing.status = 'empty';
          state.wallets.all = [];
          state.wallets.activeIndex = 0;
          state.wallets.zcashWallets = [];
          state.wallets.activeZcashIndex = 0;
        });
      },

      deleteKeyRing: async (vaultId: string, opts?: { allowAppManaged?: boolean }) => {
        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        // CRITICAL money-safety guard: app-managed (hidden) FROST multisig tables - e.g. poker
        // tables - are NOT seed-recoverable, have no auto-backup, and their on-chain balance cannot
        // be proven empty from the generic settings UI (only the ACTIVE wallet syncs, and getBalance
        // has no mempool/confirmation-depth margin). So the generic delete surfaces MUST NOT destroy
        // them: that could erase the only copy of a share while a deposit is in flight. Removal is
        // permitted ONLY from the dedicated multisig manager, which passes { allowAppManaged: true }
        // after its own backup + settled (synced && empty) checks. See retain-no-autodelete policy.
        const target = vaults.find(v => v.id === vaultId);
        if (
          target?.type === 'frost-multisig' &&
          target.insensitive?.['hidden'] === true &&
          !opts?.allowAppManaged
        ) {
          throw new Error(
            'app-managed table (e.g. a poker table): remove it from the multisig manager after backing it up - it is not seed-recoverable',
          );
        }
        const updatedVaults = vaults.filter(v => v.id !== vaultId);

        // Purge every other per-wallet key BEFORE removing the vault record
        // itself. purgeWalletData does not touch `vaults` at all, so this
        // ordering is free: if it throws partway (a storage failure, a
        // worker call that rejects unexpectedly), the vault stays in the
        // list and deleteKeyRing can simply be called again - nothing is
        // orphaned. Removing the vault first and purging second would leave
        // a vaultId with no UI entry point to retry cleanup if the purge
        // failed after the vault was already gone.
        await purgeWalletData(vaultId, local);

        await local.set('vaults', updatedVaults);

        // last vault - nuke everything
        if (updatedVaults.length === 0) {
          await get().keyRing.eraseAll();
          return;
        }

        // re-select if needed
        const currentSelectedId = await local.get('selectedVaultId');
        const selectedId = selectionAfterDelete(updatedVaults, vaultId, currentSelectedId);
        if (selectedId !== currentSelectedId) {
          await local.set('selectedVaultId', selectedId);
        }

        const keyInfos = vaultsToKeyInfos(updatedVaults, selectedId);
        const updatedWallets = (await local.get('penumbraWallets')) ?? [];
        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          state.wallets.all = updatedWallets.map((w: { vaultId?: string }) => ({
            ...w,
            vaultId: w.vaultId ?? '',
          })) as typeof state.wallets.all;
          if (state.wallets.activeIndex >= updatedWallets.length) {
            state.wallets.activeIndex = Math.max(0, updatedWallets.length - 1);
          }
        });
      },

      setMultisigHidden: async (vaultId: string, hidden: boolean) => {
        // flip `hidden` on BOTH records (vault.insensitive + wallet.multisig) so recover/re-hide is
        // consistent everywhere. Non-destructive - no key material touched.
        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const updatedVaults = vaults.map(v =>
          v.id === vaultId ? { ...v, insensitive: { ...v.insensitive, hidden } } : v,
        );
        await local.set('vaults', updatedVaults);

        const zcashWallets = ((await local.get('zcashWallets')) ?? []) as ZcashWalletJson[];
        const updatedWallets = zcashWallets.map(w =>
          w.vaultId === vaultId && w.multisig ? { ...w, multisig: { ...w.multisig, hidden } } : w,
        );
        await local.set('zcashWallets', updatedWallets);

        const selectedId = await local.get('selectedVaultId');
        const keyInfos = vaultsToKeyInfos(updatedVaults, selectedId);
        set(state => {
          state.keyRing.keyInfos = keyInfos;
          state.keyRing.selectedKeyInfo = keyInfos.find(k => k.isSelected);
          state.wallets.zcashWallets = updatedWallets;
        });
      },

      getMultisigStatus: async (
        vaultId: string,
        opts?: { workerSyncHeight?: number; chainTip?: number },
      ) => {
        // balance: cached IDB read via the worker - NO network sync triggered. For an unsynced vault
        // this is a LOWER BOUND (may read 0 while a deposit is unscanned/mempool); the policy module
        // (app-managed-tables.ts) treats !synced as possibly-funded, so a stale 0 is safe here.
        const { getBalanceInWorker } = await import('./network-worker');
        let balanceZat = 0n;
        try {
          balanceZat = BigInt(await getBalanceInWorker('zcash', vaultId));
        } catch {
          balanceZat = 0n;
        }

        // synced: PROVEN only. ⚠️ MONEY-SAFETY - do NOT "improve" this to derive `synced` from the
        // worker's persisted IDB scan height: a hidden table is never actively synced, its
        // syncHeight is stuck at ~tip (its birthday), and getBalance ignores mempool/0-conf - so a
        // never-scanned FUNDED table would read synced && balance 0 and earn the low-friction delete
        // (permanent loss). We only trust `synced` when the CALLER passes a scan height it knows is
        // this vault's AND a freshly-fetched chain tip. Hidden tables never get those, so they
        // resolve to synced:false - the fail-closed default the policy module relies on.
        const synced =
          typeof opts?.workerSyncHeight === 'number' &&
          typeof opts?.chainTip === 'number' &&
          opts.chainTip > 0 &&
          opts.workerSyncHeight >= opts.chainTip;

        return { balanceZat, synced };
      },

      // ── secrets ──

      getMnemonic: async (vaultId: string) => decryptVault(ctx, await mnemonicVault(vaultId)),

      getVaultUnlock: async (vaultId: string) => {
        await mnemonicVault(vaultId);
        // the box and the key it opens with are read together, never across a swap
        return {
          sealTo: to =>
            keyUse(async () => ({
              box: (await mnemonicVault(vaultId)).encryptedData,
              seal: await sealSessionKeyTo(ctx, to),
            })),
        };
      },

      sealSecret: (plaintext: string) => encrypt(ctx, plaintext),

      getBoxUnlock: (box: string) => ({
        sealTo: to => keyUse(async () => ({ box, seal: await sealSessionKeyTo(ctx, to) })),
      }),

      openSealed: async (box: string) => {
        const key = await requireKey(ctx);
        const plain = await key.unseal(Box.fromJson(JSON.parse(box)));
        if (!plain) {
          throw new Error('this sealed key could not be opened');
        }
        return plain;
      },

      getMultisigSecrets: async (vaultId: string) => {
        const vaults = ((await local.get('vaults')) ?? []) as EncryptedVault[];
        const vault = vaults.find(v => v.id === vaultId);

        if (vault?.type === 'frost-multisig') {
          // airgapSigner wallets keep the share on zigner - no secrets to surface here
          if (vault.insensitive['custody'] === 'airgapSigner') {
            return null;
          }
          const decrypted = await decryptVault(ctx, vault);
          try {
            const parsed = JSON.parse(decrypted);
            if (!parsed.keyPackage || !parsed.ephemeralSeed) {
              return null;
            }
            return {
              keyPackage: parsed.keyPackage as string,
              ephemeralSeed: parsed.ephemeralSeed as string,
            };
          } catch {
            return null;
          }
        }

        // fallback: legacy zcash wallet records
        const zcashWallets = ((await local.get('zcashWallets')) ?? []) as ZcashWalletJson[];
        const wallet = zcashWallets.find(w => w.vaultId === vaultId);
        if (!wallet?.multisig || wallet.multisig.custody === 'airgapSigner') {
          return null;
        }
        if (!wallet.multisig.keyPackage || !wallet.multisig.ephemeralSeed) {
          return null;
        }
        return decryptMultisigSecrets(
          ctx,
          wallet.multisig.keyPackage,
          wallet.multisig.ephemeralSeed,
        );
      },

      deriveKey: async (vaultId: string, network: NetworkType, accountIndex = 0) => {
        const { keyInfos } = get().keyRing;
        const keyInfo = keyInfos.find(k => k.id === vaultId);
        if (!keyInfo) {
          throw new Error('vault not found');
        }

        return {
          keyInfoId: vaultId,
          network,
          address: `${network}:placeholder`,
          derivationPath: `m/44'/${network}'/0'/0/${accountIndex}`,
          accountIndex,
        };
      },

      // ── network management ──

      toggleNetwork: async (network: NetworkType) => {
        const { enabledNetworks, activeNetwork } = get().keyRing;
        const disabling = enabledNetworks.includes(network);
        const newNetworks = disabling
          ? enabledNetworks.filter(n => n !== network)
          : [...enabledNetworks, network];

        await local.set('enabledNetworks', newNetworks);
        set(state => {
          state.keyRing.enabledNetworks = newNetworks;
        });

        if (disabling && activeNetwork === network && newNetworks.length > 0) {
          await get().keyRing.setActiveNetwork(newNetworks[0]!);
        }
      },

      setActiveNetwork: async (network: NetworkType) => {
        await local.set('activeNetwork', network);

        const { keyInfos, selectedKeyInfo } = get().keyRing;
        const currentSupports = selectedKeyInfo
          ? keyInfoSupportsNetwork(selectedKeyInfo, network)
          : false;

        if (!currentSupports) {
          const compatible = findCompatibleVault(keyInfos, network);
          if (compatible) {
            await local.set('selectedVaultId', compatible.id);

            if (network === 'penumbra') {
              const wallets = (await local.get('penumbraWallets')) ?? [];
              const idx = findWalletIndex(wallets as { vaultId?: string }[], compatible.id);
              if (idx >= 0) {
                await local.set('activeWalletIndex', idx);
              }
            }

            set(state => {
              state.keyRing.activeNetwork = network;
              state.keyRing.keyInfos = state.keyRing.keyInfos.map(k => ({
                ...k,
                isSelected: k.id === compatible.id,
              }));
              state.keyRing.selectedKeyInfo = state.keyRing.keyInfos.find(k => k.isSelected);
            });
            return;
          }
        }

        set(state => {
          state.keyRing.activeNetwork = network;
        });
      },
    };

    // every method that reads, seals or rewrites the vaults runs as a key
    // user, so a password change waits for it and it waits for the change
    for (const name of KEY_USERS) {
      const run = slice[name] as (...a: unknown[]) => Promise<unknown>;
      (slice[name] as unknown) = (...a: unknown[]) => keyUse(() => run(...a));
    }
    return slice;
  };

/** how long a replaced key stays to move boxes a stale context writes back */
const RETIRED_KEY_MS = 60_000;

const KEY_USERS = [
  'init',
  'newMnemonicKey',
  'newZignerZafuKey',
  'addZignerUnencrypted',
  'addLedgerUnencrypted',
  'newFrostMultisigKey',
  'selectKeyRing',
  'renameKeyRing',
  'markBackedUp',
  'eraseAll',
  'deleteKeyRing',
  'setMultisigHidden',
  'getMnemonic',
  'getMultisigSecrets',
  'deriveKey',
] as const satisfies readonly (keyof KeyRingSlice)[];

// ── selectors ──

export const keyRingSelector = (state: AllSlices) => state.keyRing;

export const selectActiveNetwork = (state: AllSlices) => state.keyRing.activeNetwork;
export const selectEnabledNetworks = (state: AllSlices) => state.keyRing.enabledNetworks;
export const selectSetActiveNetwork = (state: AllSlices) => state.keyRing.setActiveNetwork;
export const selectSelectedKeyInfo = (state: AllSlices) => state.keyRing.selectedKeyInfo;
export const selectKeyInfos = (state: AllSlices) => state.keyRing.keyInfos;
export const selectStatus = (state: AllSlices) => state.keyRing.status;
export const selectLock = (state: AllSlices) => state.keyRing.lock;
export const selectUnlock = (state: AllSlices) => state.keyRing.unlock;
export const selectSelectKeyRing = (state: AllSlices) => state.keyRing.selectKeyRing;
export const selectPenumbraAccount = (state: AllSlices) => state.keyRing.penumbraAccount;
export const selectSetPenumbraAccount = (state: AllSlices) => state.keyRing.setPenumbraAccount;
export const selectGetMnemonic = (state: AllSlices) => state.keyRing.getMnemonic;
export const selectGetVaultUnlock = (state: AllSlices) => state.keyRing.getVaultUnlock;
export const selectDeriveKey = (state: AllSlices) => state.keyRing.deriveKey;
export const selectToggleNetwork = (state: AllSlices) => state.keyRing.toggleNetwork;
export const selectDeleteKeyRing = (state: AllSlices) => state.keyRing.deleteKeyRing;
export const selectRenameKeyRing = (state: AllSlices) => state.keyRing.renameKeyRing;

// hidden vaults (poker tables) stay out of the header switcher; sign-time lookups
// use selectMultisigWallets (unfiltered) so payout signing still resolves them.
const isHidden = (k: KeyInfo) => k.insensitive?.['hidden'] === true;

/** every wallet the accounts sheet lists, whichever networks it serves */
export const selectSwitcherKeyInfos = (state: AllSlices) =>
  state.keyRing.keyInfos.filter(k => !isHidden(k));

export const selectKeyInfosForActiveNetwork = (state: AllSlices) => {
  const { keyInfos, activeNetwork } = state.keyRing;
  return keyInfos.filter(k => keyInfoSupportsNetwork(k, activeNetwork) && !isHidden(k));
};

/** the selected wallet holds penumbra only (a 12-word phrase): zcash has nothing for it */
export const selectPenumbraOnly = (state: AllSlices) => {
  const k = state.keyRing.selectedKeyInfo;
  return !!k && keyInfoSupportsNetwork(k, 'penumbra') && !keyInfoSupportsNetwork(k, 'zcash');
};

/** the id of the wallet on screen: what wallet-scoped caches are keyed by */
export const selectEffectiveWalletId = (state: AllSlices) => selectEffectiveKeyInfo(state)?.id;

export const selectEffectiveKeyInfo = (state: AllSlices) => {
  const { keyInfos, selectedKeyInfo, activeNetwork } = state.keyRing;
  if (
    selectedKeyInfo &&
    keyInfoSupportsNetwork(selectedKeyInfo, activeNetwork) &&
    !isHidden(selectedKeyInfo)
  ) {
    return selectedKeyInfo;
  }
  return keyInfos.find(k => keyInfoSupportsNetwork(k, activeNetwork) && !isHidden(k));
};
