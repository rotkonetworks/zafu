import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, it, expect } from 'vitest';
import { fixOrchardAddress } from '@repo/wallet/networks/zcash/unified-address';
import { parseConnectCode, parseConnectCodeBytes } from './parse-connect-code';
import { buildZignerImport } from './connect-device';
import { fullViewingKeyFromBech32m } from '@penumbra-zone/bech32m/penumbrafullviewingkey';

// ── fixture builders, from the documented wire formats in
// packages/wallet/src/{zigner-signer,zcash-zigner}.ts (legacy binary QR) and
// ur-parser.ts (zcash-accounts CBOR map) - not invented, just hand-assembled
// bytes for the documented shape. ──

function toHex(bytes: number[]): string {
  return bytes.map(b => b.toString(16).padStart(2, '0')).join('');
}

function u32le(n: number): number[] {
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
}

/** legacy zigner penumbra FVK export QR (see zigner-signer.ts parseZignerFvkQR) */
function penumbraLegacyHex(): string {
  const label = 'cold keys';
  const labelBytes = Array.from(new TextEncoder().encode(label));
  return toHex([
    0x53,
    0x03,
    0x01,
    ...u32le(0),
    labelBytes.length,
    ...labelBytes,
    ...new Array(64).fill(0xab), // fvk: ak || nk
    ...new Array(32).fill(0xcd), // wallet_id
  ]);
}

/** legacy zigner zcash FVK export QR (see zcash-zigner.ts parseZcashFvkQR) */
function zcashLegacyHex(fvk: number[] | null = new Array(96).fill(0xef), mainnet = true): string {
  const label = 'zigner zcash';
  const labelBytes = Array.from(new TextEncoder().encode(label));
  // bit 0 mainnet, bit 1 has orchard; no transparent
  const flags = (mainnet ? 0b01 : 0) | (fvk ? 0b10 : 0);
  return toHex([
    0x53,
    0x04,
    0x01,
    flags,
    ...u32le(0),
    labelBytes.length,
    ...labelBytes,
    ...(fvk ?? []),
  ]);
}

// ── minimal hand-rolled CBOR encoder, just enough for the zcash-accounts
// map shape parseZcashAccountsCbor expects (map(2): {1: bytes(16), 2: [map]})

function cborUint(n: number): number[] {
  if (n < 24) {
    return [n];
  }
  if (n < 256) {
    return [0x18, n];
  }
  throw new Error('fixture uint too large');
}
function cborLenPrefix(majorByte: number, len: number): number[] {
  if (len < 24) {
    return [majorByte | len];
  }
  if (len < 256) {
    return [majorByte | 24, len];
  }
  return [majorByte | 25, (len >> 8) & 0xff, len & 0xff];
}
function cborBytes(bytes: number[]): number[] {
  return [...cborLenPrefix(0x40, bytes.length), ...bytes];
}
function cborText(s: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(s));
  return [...cborLenPrefix(0x60, bytes.length), ...bytes];
}

/** a `zcash-accounts` CBOR map: {1: seed_fingerprint(16), 2: [{1: ufvk, 2: 0, 3: name[, 4: zid][, 5: bonsai_pk]}]} */
function zcashAccountsCbor(opts: {
  ufvk: string;
  name: string;
  zidHex?: string;
  bonsaiPubkeyHex?: string;
}): Uint8Array {
  const zidField = opts.zidHex
    ? [...cborUint(4), ...cborBytes(Array.from(Buffer.from(opts.zidHex, 'hex')))]
    : [];
  const bonsaiField = opts.bonsaiPubkeyHex
    ? [...cborUint(5), ...cborBytes(Array.from(Buffer.from(opts.bonsaiPubkeyHex, 'hex')))]
    : [];
  const account = [
    0xa0 | (3 + (opts.zidHex ? 1 : 0) + (opts.bonsaiPubkeyHex ? 1 : 0)), // map(3..5)
    ...cborUint(1),
    ...cborText(opts.ufvk),
    ...cborUint(2),
    ...cborUint(0),
    ...cborUint(3),
    ...cborText(opts.name),
    ...zidField,
    ...bonsaiField,
  ];
  const bytes = [
    0xa2, // map(2)
    ...cborUint(1),
    ...cborBytes(new Array(16).fill(0x11)),
    ...cborUint(2),
    0x81, // array(1)
    ...account,
  ];
  return new Uint8Array(bytes);
}

const REAL_UFVK = 'uview1' + 'q'.repeat(250);

describe('parseConnectCode', () => {
  it('reads a real penumbra FVK export (legacy binary QR) - always a zigner', () => {
    const result = parseConnectCode(penumbraLegacyHex());
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.network).toBe('penumbra');
    expect(result.device).toBe('zigner');
    expect(result.accountIndex).toBe(0);
  });

  it('reads a real zcash FVK export (legacy binary QR)', () => {
    const result = parseConnectCode(zcashLegacyHex());
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.network).toBe('zcash');
    expect(result.mainnet).toBe(true);
    // the raw orchard key, as the orchard-only unified key sync needs
    expect(result.ufvk).toMatch(/^uview1/);
  });

  it('a testnet legacy code reads as a testnet key', () => {
    const result = parseConnectCode(zcashLegacyHex(undefined, false));
    expect(result.ok && result.ufvk).toMatch(/^uviewtest1/);
  });

  it('refuses a legacy zcash code with no key to sync from, calmly', () => {
    const result = parseConnectCode(zcashLegacyHex(null));
    expect(result).toEqual({
      ok: false,
      reason: 'older-code',
      message: 'this zigner shows an older code · please update zigner and scan again',
    });
  });

  it('declines a substrate connect code calmly (polkadot is gone)', () => {
    const result = parseConnectCode('substrate:5F...someaddress:0xdeadbeef');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.reason).toBe('garbage');
    expect(result.message).not.toMatch(/!/);
  });

  it('declines a cosmos-accounts json code calmly (zigner scope is zcash + penumbra)', () => {
    const result = parseConnectCode(
      JSON.stringify({
        type: 'cosmos-accounts',
        addresses: [{ chain_id: 'noble', address: 'noble1x', prefix: 'noble' }],
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.reason).toBe('garbage');
  });

  it('refuses garbage', () => {
    const result = parseConnectCode('not a connect code at all');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.reason).toBe('garbage');
  });

  it('refuses an empty paste', () => {
    const result = parseConnectCode('   ');
    expect(result.ok).toBe(false);
  });

  it('names a signing request instead of silently refusing it', () => {
    // a zcash-pczt UR is a different flow (sign), not a connect code
    const result = parseConnectCode('ur:zcash-pczt/1-1/data');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.reason).toBe('signing-request');
  });

  it('names a bonsai signature instead of treating it as a connect code', () => {
    const result = parseConnectCode('ur:zcash-pq-sig/1-1/data');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.reason).toBe('signing-request');
    expect(result.message).toMatch(/bonsai signature/);
  });
});

describe('parseConnectCodeBytes (keystone / multi-frame path)', () => {
  it('classifies a keystone zcash-accounts payload (no zid) as keystone', () => {
    const cbor = zcashAccountsCbor({ ufvk: REAL_UFVK, name: 'keystone zcash' });
    const result = parseConnectCodeBytes(cbor);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.network).toBe('zcash');
    expect(result.device).toBe('keystone');
    expect(result.ufvk).toBe(REAL_UFVK);
    expect(result.zidPublicKey).toBeUndefined();
  });

  it('classifies a zigner zcash-accounts payload (zid present) as zigner', () => {
    const cbor = zcashAccountsCbor({
      ufvk: REAL_UFVK,
      name: 'zigner zcash',
      zidHex: 'ab'.repeat(32),
    });
    const result = parseConnectCodeBytes(cbor);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.device).toBe('zigner');
    expect(result.zidPublicKey).toBe('ab'.repeat(32));
  });

  it('parses optional 40-byte bonsai pubkey (CBOR key 5) and threads it into buildZignerImport', () => {
    const bonsaiHex = '42'.repeat(40);
    const cbor = zcashAccountsCbor({
      ufvk: REAL_UFVK,
      name: 'zigner zcash',
      zidHex: 'ab'.repeat(32),
      bonsaiPubkeyHex: bonsaiHex,
    });
    const result = parseConnectCodeBytes(cbor);
    expect(result.ok).toBe(true);
    if (!result.ok || result.network !== 'zcash') {
      return;
    }
    expect(result.bonsaiPubkey).toBe(bonsaiHex);
    expect(buildZignerImport(result).bonsaiPubkey).toBe(bonsaiHex);
  });

  it('refuses malformed cbor', () => {
    const result = parseConnectCodeBytes(new Uint8Array([0xff, 0xff]));
    expect(result.ok).toBe(false);
  });
});

interface Wasm {
  initSync(opts: { module: Uint8Array }): void;
  validate_ufvk(ufvk: string): boolean;
  address_from_ufvk(ufvk: string, index: number): string;
  WalletKeys: new (seed: string) => {
    get_fvk_hex(): string;
    get_receiving_address(mainnet: boolean): string;
    free(): void;
  };
}

describe('an old-firmware zigner code, with the real zafu-wasm', () => {
  const SEED =
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  let wasm: Wasm;
  beforeAll(async () => {
    wasm = (await import('@repo/zcash-wasm')) as unknown as Wasm;
    // vitest runs from apps/extension
    const blob = resolve(process.cwd(), '../../packages/zcash-wasm/zafu_wasm_bg.wasm');
    wasm.initSync({ module: readFileSync(blob) });
  });

  it('becomes a valid viewing key of the same account, so the wallet syncs', () => {
    const keys = new wasm.WalletKeys(SEED);
    const fvkHex = keys.get_fvk_hex();
    const address = fixOrchardAddress(keys.get_receiving_address(true));
    keys.free();
    const fvk = fvkHex.match(/../g)!.map(h => parseInt(h, 16));
    expect(fvk).toHaveLength(96);

    const result = parseConnectCode(zcashLegacyHex(fvk));
    expect(result.ok).toBe(true);
    if (!result.ok || result.network !== 'zcash') {
      return;
    }
    expect(wasm.validate_ufvk(result.ufvk)).toBe(true);
    expect(fixOrchardAddress(wasm.address_from_ufvk(result.ufvk, 0))).toBe(address);
    // what the keyring stores is the unified key the sync hook reads
    expect(buildZignerImport(result).viewingKey).toBe(result.ufvk);
  });
});

describe('buildZignerImport: penumbra', () => {
  const fvkBech32m =
    'penumbrafullviewingkey1vzfytwlvq067g2kz095vn7sgcft47hga40atrg5zu2crskm6tyyjysm28qg5nth2fqmdf5n0q530jreumjlsrcxjwtfv6zdmfpe5kqsa5lg09';

  it("stores a UR code's bech32m key as the inner bytes the keyring reads back", () => {
    const data = buildZignerImport({
      ok: true,
      network: 'penumbra',
      device: 'zigner',
      accountIndex: 0,
      label: null,
      walletIdBytes: new Uint8Array(32),
      fvkBytes: new Uint8Array(64), // what parseConnectCode leaves for a UR code
      fvkBech32m,
      zidPublicKey: 'zid',
    });
    // createZignerWalletEntries does atob(fullViewingKey): it must be the key itself
    const stored = Uint8Array.from(atob(data.fullViewingKey!), c => c.charCodeAt(0));
    expect(stored).toEqual(fullViewingKeyFromBech32m(fvkBech32m).inner);
    expect(stored).toHaveLength(64);
  });
});
