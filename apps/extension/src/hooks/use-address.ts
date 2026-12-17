/**
 * hook to get active wallet address for current network
 *
 * supports two vault types:
 * - mnemonic: derive addresses on demand for any network
 * - zigner-zafu: use stored viewing keys/addresses (watch-only)
 */

import { useState, useEffect } from 'react';
import { useStore } from '../state';
import { zcashViewKey } from '../state/zcash-view-key';
import {
  selectActiveNetwork,
  selectEffectiveKeyInfo,
  selectPenumbraAccount,
  selectGetMnemonic,
  selectGetVaultUnlock,
} from '../state/keyring';
import {
  selectActiveZcashWallet,
  selectPenumbraWalletOfKey,
  selectZcashIsMainnet,
} from '../state/wallets';
import { activeAccountIndex } from '../state/pockets';
import { getNetworkConfig, isIbcNetwork } from '../state/keyring/network-types';
import { spawnNetworkWorker, deriveAddressInWorker } from '../state/keyring/network-worker';
import {
  encodeBonsaiUnifiedAddress,
  fixOrchardAddress,
} from '@repo/wallet/networks/zcash/unified-address';
import { createZafuWasmMemory } from '../config/zafu-wasm-memory';
import { SHIELDED_DIVERSIFIER_KEY, readShieldedDiversifier } from '../state/shielded-receive-index';

/** derive cosmos/ibc address from mnemonic */
async function deriveCosmosAddress(mnemonic: string, prefix: string): Promise<string> {
  const { deriveCosmosWallet } = await import('@repo/wallet/networks/cosmos/signer');
  const wallet = await deriveCosmosWallet(mnemonic, 0, prefix);
  return wallet.address;
}

/** derive penumbra address from mnemonic */
async function derivePenumbraAddress(mnemonic: string, index = 0): Promise<string> {
  const { generateSpendKey, getFullViewingKey, getAddressByIndex } =
    await import('@penumbrafi/wasm/keys');
  const { bech32mAddress } = await import('@penumbra-zone/bech32m/penumbra');

  const spendKey = await generateSpendKey(mnemonic);
  const fvk = await getFullViewingKey(spendKey);
  const address = await getAddressByIndex(fvk, index);
  return bech32mAddress(address);
}

/** derive a random ephemeral penumbra address from mnemonic (each call returns a different address) */
async function derivePenumbraEphemeralFromMnemonic(mnemonic: string, index = 0): Promise<string> {
  const { generateSpendKey, getFullViewingKey, getEphemeralByIndex } =
    await import('@penumbrafi/wasm/keys');
  const { bech32mAddress } = await import('@penumbra-zone/bech32m/penumbra');

  const spendKey = await generateSpendKey(mnemonic);
  const fvk = await getFullViewingKey(spendKey);
  const address = await getEphemeralByIndex(fvk, index);
  return bech32mAddress(address);
}

/** derive a random ephemeral penumbra address from stored FVK JSON */
async function derivePenumbraEphemeralFromFvk(fvkJson: string, index = 0): Promise<string> {
  const { FullViewingKey } = await import('@penumbra-zone/protobuf/penumbra/core/keys/v1/keys_pb');
  const { getEphemeralByIndex } = await import('@penumbrafi/wasm/keys');
  const { bech32mAddress } = await import('@penumbra-zone/bech32m/penumbra');

  const fvk = FullViewingKey.fromJsonString(fvkJson);
  const address = await getEphemeralByIndex(fvk, index);
  return bech32mAddress(address);
}

export { derivePenumbraEphemeralFromMnemonic, derivePenumbraEphemeralFromFvk };

/** derive zcash transparent (t1) address from mnemonic */
export async function deriveZcashTransparent(
  mnemonic: string,
  account: number,
  index: number,
  mainnet = true,
): Promise<string> {
  const { deriveZcashTransparentAddress } = await import('@repo/wallet/networks/zcash/derive');
  return deriveZcashTransparentAddress(mnemonic, account, index, mainnet);
}

/** derive NU8 post-quantum transparent (tu1 / tutest1) address from mnemonic */
export async function deriveZcashPqTransparent(
  mnemonic: string,
  account: number,
  mainnet = true,
): Promise<string> {
  const zcashWasm = (await loadZcashWasm()) as {
    derive_bonsai_address(
      seedPhrase: string,
      accountIndex: number,
      mainnet: boolean,
    ): { address: string };
  };
  return zcashWasm.derive_bonsai_address(mnemonic, account, mainnet).address;
}

/** derive NU8 post-quantum transparent (tu1 / tutest1) address from a 40-byte hex Bonsai pubkey */
export function deriveZcashPqTransparentFromPubkey(
  bonsaiPubkeyHex: string,
  mainnet = true,
): string | undefined {
  const clean = bonsaiPubkeyHex.trim().toLowerCase();
  if (!/^[0-9a-f]{80}$/.test(clean)) {
    return undefined;
  }
  const bytes = new Uint8Array(40);
  for (let i = 0; i < 40; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return encodeBonsaiUnifiedAddress(bytes, mainnet ? 'main' : 'test');
}

/** load zcash wasm module from extension root (cached after first init) */
let zcashWasmCache: unknown;
async function loadZcashWasm() {
  if (zcashWasmCache) {
    return zcashWasmCache;
  }
  const wasmJsUrl = chrome.runtime.getURL('zafu-wasm/zafu_wasm.js');
  const wasmBinaryUrl = chrome.runtime.getURL('zafu-wasm/zafu_wasm_bg.wasm');
  const zcashWasm = await import(/* webpackIgnore: true */ wasmJsUrl);
  // Page count lives in src/config/zafu-wasm-memory.ts (single source of
  // truth) and is checked against the wasm glue at build time - see
  // assertZafuWasmMemoryPages in webpack.config.ts.
  const memory = createZafuWasmMemory();
  await zcashWasm.default({ module_or_path: wasmBinaryUrl, memory });
  zcashWasmCache = zcashWasm;
  return zcashWasm;
}

/**
 * derive zcash address from UFVK string (for watch-only wallets) at an 11-byte
 * diversifier index (22 hex chars)
 */
export async function deriveZcashAddressFromUfvk(
  ufvk: string,
  diversifierHex: string,
): Promise<string> {
  const zcashWasm = await loadZcashWasm();
  if (ufvk.startsWith('uview')) {
    const raw = zcashWasm.address_from_ufvk_at_index(ufvk, diversifierHex);
    return fixOrchardAddress(raw, !ufvk.startsWith('uviewtest'));
  }
  // the ufvk field can also hold the zigner QR hex format
  const wallet = zcashWasm.WatchOnlyWallet.from_qr_hex(ufvk);
  try {
    return wallet.get_address_at_index(diversifierHex);
  } finally {
    wallet.free();
  }
}

/** derive transparent address from UFVK at given index (uses cached wasm) */
export async function deriveZcashTransparentFromUfvk(
  ufvk: string,
  addressIndex = 0,
): Promise<string> {
  const zcashWasm = await loadZcashWasm();
  return zcashWasm.transparent_address_from_ufvk(ufvk, addressIndex) as string;
}

export function useActiveAddress() {
  const activeNetwork = useStore(selectActiveNetwork);
  const selectedKeyInfo = useStore(selectEffectiveKeyInfo);
  const penumbraAccount = useStore(selectPenumbraAccount);
  const getMnemonic = useStore(selectGetMnemonic);
  const getVaultUnlock = useStore(selectGetVaultUnlock);
  const penumbraWallet = useStore(selectPenumbraWalletOfKey);
  const zcashWallet = useStore(selectActiveZcashWallet);
  const pocket = useStore(activeAccountIndex);
  const zcashMainnet = useStore(selectZcashIsMainnet);

  // which wallet+network an address belongs to. A new diversifier for the same
  // one is a value update: the address on screen stays until its replacement
  // arrives. Another wallet's address is never returned, not even while the
  // new one derives, so a copy right after a switch can't take the old one.
  const identity = `${activeNetwork}:${zcashMainnet}:${selectedKeyInfo?.id}:${pocket}:${penumbraAccount}:${zcashWallet?.ufvk ?? zcashWallet?.orchardFvk ?? ''}`;
  const [derived, setDerived] = useState({ identity: '', address: '' });
  const address = derived.identity === identity ? derived.address : '';
  const [loading, setLoading] = useState(true);
  // the random diversifier index of the zcash shielded address on offer
  // (22 hex chars); undefined until read, and nothing is derived before then,
  // so there is no fallback to a fixed index that every sender would share
  const [diversifier, setDiversifier] = useState<string>();
  // the index `address` was derived at, so a caller can tell a freshly rotated
  // address from the one it replaced
  const [derivedIndex, setDerivedIndex] = useState<string>();

  useEffect(() => {
    if (activeNetwork !== 'zcash') {
      return;
    }
    // a rotation that lands (via the listener below) before this read resolves
    // is newer; don't let the read overwrite it
    void readShieldedDiversifier().then(d => setDiversifier(prev => prev ?? d));
  }, [activeNetwork]);

  // listen for storage changes so receive page bumps propagate here
  useEffect(() => {
    if (activeNetwork !== 'zcash') {
      return;
    }
    const listener = (changes: Record<string, chrome.storage.StorageChange>) => {
      const next = changes[SHIELDED_DIVERSIFIER_KEY]?.newValue as string | undefined;
      if (next !== undefined) {
        setDiversifier(next);
      }
    };
    chrome.storage.local.onChanged.addListener(listener);
    return () => chrome.storage.local.onChanged.removeListener(listener);
  }, [activeNetwork]);

  useEffect(() => {
    let cancelled = false;
    const setAddress = (a: string) => setDerived({ identity, address: a });

    const deriveAddress = async () => {
      if (derived.identity !== identity) {
        setLoading(true);
      }

      try {
        // mnemonic vault - derive addresses from seed for all networks
        if (selectedKeyInfo?.type === 'mnemonic') {
          try {
            // zcash derives in its worker from the sealed vault: the phrase is
            // neither decrypted here nor sent over the message bus
            const mnemonic = activeNetwork === 'zcash' ? '' : await getMnemonic(selectedKeyInfo.id);
            const vault =
              activeNetwork === 'zcash' ? await getVaultUnlock(selectedKeyInfo.id) : undefined;

            // penumbra - derive from seed
            if (activeNetwork === 'penumbra') {
              const addr = await derivePenumbraAddress(mnemonic, penumbraAccount);
              if (!cancelled) {
                setAddress(addr);
              }
              if (!cancelled) {
                setLoading(false);
              }
              return;
            }

            // zcash - derive orchard address via worker (avoids main-thread wasm)
            if (activeNetwork === 'zcash' && vault) {
              // retry worker spawn - rescan may have terminated it
              for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
                try {
                  await spawnNetworkWorker('zcash');
                  const rawAddr = await deriveAddressInWorker(
                    'zcash',
                    vault,
                    0,
                    diversifier,
                    pocket,
                    zcashMainnet,
                  );
                  const addr = fixOrchardAddress(rawAddr, zcashMainnet);
                  if (!cancelled) {
                    setAddress(addr);
                  }
                  if (!cancelled) {
                    setLoading(false);
                  }
                  return;
                } catch {
                  if (attempt < 2) {
                    await new Promise(r => setTimeout(r, 1000));
                  }
                }
              }
              // All retries failed - never fall through to zigner wallet, and
              // never leave the PREVIOUS pocket's address on screen. Without
              // this, switching to a pocket the wasm can't derive yet (see
              // workers/pocket-keys.ts) silently kept showing the address it
              // last derived - a real address, just the wrong pocket's - as
              // if it were current.
              if (!cancelled) {
                setAddress('');
                setLoading(false);
              }
              return;
            }

            // cosmos/ibc chains
            if (isIbcNetwork(activeNetwork)) {
              const config = getNetworkConfig(activeNetwork);
              const addr = await deriveCosmosAddress(mnemonic, config.bech32Prefix!);
              if (!cancelled) {
                setAddress(addr);
              }
              if (!cancelled) {
                setLoading(false);
              }
              return;
            }

            // ethereum - need ethers or viem (not available)
            if (activeNetwork === 'ethereum') {
              if (!cancelled) {
                setAddress('');
              }
              if (!cancelled) {
                setLoading(false);
              }
              return;
            }

            // bitcoin - need bitcoinjs-lib (not available)
            if (activeNetwork === 'bitcoin') {
              if (!cancelled) {
                setAddress('');
              }
              if (!cancelled) {
                setLoading(false);
              }
              return;
            }
          } catch (err) {
            console.error('failed to derive from mnemonic:', err);
          }
        }

        // zigner-zafu vault or fallback - use stored viewing keys
        if (activeNetwork === 'penumbra' && penumbraWallet?.fullViewingKey) {
          const { FullViewingKey } =
            await import('@penumbra-zone/protobuf/penumbra/core/keys/v1/keys_pb');
          const { getAddressByIndex } = await import('@penumbrafi/wasm/keys');
          const { bech32mAddress } = await import('@penumbra-zone/bech32m/penumbra');

          // fullViewingKey is stored as JSON string: {"inner":"base64..."}
          const fvk = FullViewingKey.fromJsonString(penumbraWallet.fullViewingKey);
          const address = await getAddressByIndex(fvk, penumbraAccount);
          const addr = bech32mAddress(address);
          if (!cancelled) {
            setAddress(addr);
          }
          if (!cancelled) {
            setLoading(false);
          }
          return;
        }

        if (activeNetwork === 'zcash' && zcashWallet) {
          const mainnet = zcashWallet.mainnet ?? true;
          // an old zigner code's raw orchard key reads as its unified key too
          const ufvkStr = zcashViewKey(zcashWallet);
          if (ufvkStr) {
            try {
              const addr = await deriveZcashAddressFromUfvk(ufvkStr, diversifier!);
              if (!cancelled) {
                setAddress(addr);
              }
              if (!cancelled) {
                setLoading(false);
              }
              return;
            } catch (err) {
              console.error('failed to derive address from ufvk:', err);
            }
          }
          // fallback: use stored address if available
          if (zcashWallet.address) {
            if (!cancelled) {
              setAddress(fixOrchardAddress(zcashWallet.address, mainnet));
            }
            if (!cancelled) {
              setLoading(false);
            }
            return;
          }
        }

        // zigner-zafu vault - check insensitive data for stored keys
        if (selectedKeyInfo?.type === 'zigner-zafu') {
          const insensitive = selectedKeyInfo.insensitive ?? {};

          // check for stored cosmos/ibc address
          if (isIbcNetwork(activeNetwork)) {
            const addrs = insensitive['cosmosAddresses'] as
              | { chainId: string; address: string; prefix: string }[]
              | undefined;
            if (addrs) {
              const match = addrs.find(a => a.chainId === activeNetwork);
              if (match) {
                if (!cancelled) {
                  setAddress(match.address);
                }
                if (!cancelled) {
                  setLoading(false);
                }
                return;
              }
              // derive from any stored address using bech32 prefix conversion
              if (addrs.length > 0) {
                try {
                  const { deriveChainAddress } =
                    await import('@repo/wallet/networks/cosmos/signer');
                  const addr = deriveChainAddress(addrs[0]!.address, activeNetwork);
                  if (!cancelled) {
                    setAddress(addr);
                  }
                  if (!cancelled) {
                    setLoading(false);
                  }
                  return;
                } catch (err) {
                  console.error('failed to derive cosmos address:', err);
                }
              }
            }
          }
        }

        // fallback - no address available
        if (!cancelled) {
          setAddress('');
        }
      } catch (err) {
        console.error('failed to derive address:', err);
        if (!cancelled) {
          setAddress('');
        }
      }

      if (!cancelled) {
        setLoading(false);
      }
    };

    if (activeNetwork === 'zcash' && !diversifier) {
      return;
    }
    const index = diversifier;
    void deriveAddress().then(() => {
      if (!cancelled) {
        setDerivedIndex(index);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeNetwork,
    selectedKeyInfo?.id,
    selectedKeyInfo?.type,
    penumbraAccount,
    penumbraWallet?.fullViewingKey,
    zcashWallet?.address,
    zcashWallet?.orchardFvk,
    zcashWallet?.ufvk,
    getMnemonic,
    getVaultUnlock,
    diversifier,
    pocket,
    zcashMainnet,
  ]);

  return {
    address,
    loading: loading || derived.identity !== identity,
    shieldedIndex: derivedIndex,
  };
}
