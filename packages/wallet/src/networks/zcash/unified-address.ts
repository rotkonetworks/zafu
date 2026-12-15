/**
 * ZIP-316 unified address encoding for Zcash Orchard
 *
 * Converts raw orchard receiver bytes into proper bech32m-encoded
 * unified addresses (u1...). Used to fix the debug-format output
 * from zafu-wasm's get_receiving_address_at().
 *
 * References:
 * - ZIP-316: https://zips.z.cash/zip-0316
 * - F4Jumble: https://zips.z.cash/zip-0316#jumbling
 * - bech32m: BIP-350
 */

import { blake2b } from '@noble/hashes/blake2b';

// ── bech32m encoding (BIP-350) ──

const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32M_CONST = 0x2bc830a3;

function bech32mPolymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((b >>> i) & 1) {
        chk ^= GEN[i]!;
      }
    }
  }
  return chk;
}

function bech32mHrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (let i = 0; i < hrp.length; i++) {
    ret.push(hrp.charCodeAt(i) >>> 5);
  }
  ret.push(0);
  for (let i = 0; i < hrp.length; i++) {
    ret.push(hrp.charCodeAt(i) & 31);
  }
  return ret;
}

function bech32mCreateChecksum(hrp: string, data: number[]): number[] {
  const values = bech32mHrpExpand(hrp).concat(data).concat([0, 0, 0, 0, 0, 0]);
  const polymod = bech32mPolymod(values) ^ BECH32M_CONST;
  const ret: number[] = [];
  for (let i = 0; i < 6; i++) {
    ret.push((polymod >>> (5 * (5 - i))) & 31);
  }
  return ret;
}

function convertBits(data: Uint8Array, fromBits: number, toBits: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const maxv = (1 << toBits) - 1;
  const result: number[] = [];
  for (const byte of data) {
    acc = (acc << fromBits) | byte;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      result.push((acc >>> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) {
      result.push((acc << (toBits - bits)) & maxv);
    }
  }
  return result;
}

function bech32mEncode(hrp: string, data: Uint8Array, limit = 1023): string {
  const words = convertBits(data, 8, 5, true);
  const checksum = bech32mCreateChecksum(hrp, words);
  let result = hrp + '1';
  for (const w of words.concat(checksum)) {
    result += CHARSET[w]!;
  }
  if (result.length > limit) {
    throw new Error(`bech32m result exceeds limit: ${result.length} > ${limit}`);
  }
  return result;
}

// ── F4Jumble (ZIP-316) ──
// Reference: https://zips.z.cash/zip-0316#jumbling
// Matches librustzcash f4jumble implementation exactly.

const OUTBYTES = 64; // BLAKE2b max output

/**
 * H personalization: "UA_F4Jumble_H" (13 bytes) + round (1 byte) + 0x0000 (2 bytes)
 * Per spec: H_i has no chunk counter — bytes 14-15 are always zero.
 */
const hPers = (round: number): Uint8Array => {
  // [85,65,95,70,52,74,117,109,98,108,101,95,72, round, 0, 0]
  const p = new Uint8Array(16);
  const tag = 'UA_F4Jumble_H';
  for (let i = 0; i < tag.length; i++) {
    p[i] = tag.charCodeAt(i);
  }
  p[13] = round;
  // bytes 14-15 remain 0
  return p;
};

/**
 * G personalization: "UA_F4Jumble_G" (13 bytes) + round (1 byte) + chunk_j (2 bytes LE)
 * Per spec: G_i uses chunk counter j in bytes 14-15 for long-output PRF.
 */
const gPers = (round: number, chunkJ: number): Uint8Array => {
  // [85,65,95,70,52,74,117,109,98,108,101,95,71, round, j_lo, j_hi]
  const p = new Uint8Array(16);
  const tag = 'UA_F4Jumble_G';
  for (let i = 0; i < tag.length; i++) {
    p[i] = tag.charCodeAt(i);
  }
  p[13] = round;
  p[14] = chunkJ & 0xff;
  p[15] = (chunkJ >>> 8) & 0xff;
  return p;
};

/**
 * H round: BLAKE2b-lL(right, personalization=hPers(round))
 * H always produces <= 64 bytes (since lL <= 64), so single hash call.
 */
function hRound(round: number, input: Uint8Array, outputLen: number): Uint8Array {
  return blake2b(input, { dkLen: outputLen, personalization: hPers(round) });
}

/**
 * G round: long-output PRF using BLAKE2b-64 with chunk counter in personalization.
 * For outputLen <= 64: single BLAKE2b call with j=0.
 * For outputLen > 64: concatenate ceil(outputLen/64) BLAKE2b-64 blocks,
 * each with chunk counter j in bytes 14-15 of the personalization.
 */
function gRound(round: number, input: Uint8Array, outputLen: number): Uint8Array {
  // Always hash with dkLen=OUTBYTES (matches librustzcash: hash_length(OUTBYTES)).
  // BLAKE2b encodes dkLen in the parameter block, so dkLen=24 != truncate(dkLen=64, 24).
  const result = new Uint8Array(outputLen);
  let offset = 0;
  let j = 0;
  while (offset < outputLen) {
    const chunk = blake2b(input, { dkLen: OUTBYTES, personalization: gPers(round, j) });
    const take = Math.min(OUTBYTES, outputLen - offset);
    for (let k = 0; k < take; k++) {
      result[offset + k] = chunk[k]!;
    }
    offset += take;
    j++;
  }
  return result;
}

/** XOR b into a in-place */
function xorInPlace(a: Uint8Array, b: Uint8Array): void {
  for (let i = 0; i < a.length; i++) {
    a[i]! ^= b[i]!;
  }
}

/**
 * F4Jumble forward transform per ZIP-316.
 * 4-round unbalanced Feistel: G, H, G, H
 * Matches librustzcash: g_round(0), h_round(0), g_round(1), h_round(1)
 */
export function f4Jumble(M: Uint8Array): Uint8Array {
  const l = M.length;
  if (l < 48 || l > 4194368) {
    throw new Error(`f4Jumble: invalid length ${l}`);
  }

  const lL = Math.min(Math.floor(l / 2), OUTBYTES);
  const lR = l - lL;

  // split into left and right (mutable copies)
  const left = M.slice(0, lL);
  const right = M.slice(lL);

  // round 1: right ^= G_0(left)
  xorInPlace(right, gRound(0, left, lR));
  // round 2: left ^= H_0(right)
  xorInPlace(left, hRound(0, right, lL));
  // round 3: right ^= G_1(left)
  xorInPlace(right, gRound(1, left, lR));
  // round 4: left ^= H_1(right)
  xorInPlace(left, hRound(1, right, lL));

  const result = new Uint8Array(l);
  result.set(left, 0);
  result.set(right, lL);
  return result;
}

// ── unified address encoding ──

/**
 * Encode a ZIP-316 "Unified Encoding" container: per item a CompactSize
 * typecode, a CompactSize length, the raw item bytes, then the HRP
 * (US-ASCII, right-padded with 0x00 to 16 bytes) - F4Jumbled, then
 * bech32m-encoded with the given HRP. Shared by unified addresses (typecode
 * 0x03, 43-byte orchard receiver, HRP "u"/"utest") and unified full viewing
 * keys (typecode 0x03, 96-byte orchard FVK, HRP "uview"/"uviewtest") - ZIP-316
 * defines both as instances of the same generic container/jumble/bech32m
 * pipeline, only the HRP and item differ.
 */
export function encodeUnifiedItems(
  items: { typecode: number; bytes: Uint8Array }[],
  hrp: string,
): string {
  const body = items.flatMap(i => [i.typecode, i.bytes.length, ...i.bytes]);
  const container = new Uint8Array(body.length + 16);
  container.set(body, 0);
  for (let i = 0; i < hrp.length; i++) {
    container[body.length + i] = hrp.charCodeAt(i);
  }
  return bech32mEncode(hrp, f4Jumble(container));
}

const encodeUnifiedSingleItem = (typecode: number, bytes: Uint8Array, hrp: string): string =>
  encodeUnifiedItems([{ typecode, bytes }], hrp);

/**
 * Encode raw orchard receiver bytes as a ZIP-316 unified address.
 *
 * Layout: [typecode=0x03][length=43][43 raw bytes] + 16 zero padding bytes
 * Then F4Jumble, then bech32m with HRP "u" (mainnet) or "utest" (testnet).
 */
export function encodeOrchardUnifiedAddress(rawBytes: Uint8Array, mainnet = true): string {
  if (rawBytes.length !== 43) {
    throw new Error(`orchard receiver must be 43 bytes, got ${rawBytes.length}`);
  }
  return encodeUnifiedSingleItem(0x03, rawBytes, mainnet ? 'u' : 'utest');
}

/**
 * Encode a raw 96-byte Orchard FVK as a ZIP-316 unified full viewing key
 * (`uview1...` / `uviewtest1...`).
 *
 * Same container/F4Jumble/bech32m pipeline as `encodeOrchardUnifiedAddress`
 * (ZIP-316 defines UFVKs and unified addresses as the same "Unified Encoding"
 * construction), just a 96-byte item under the "uview"/"uviewtest" HRP
 * instead of a 43-byte receiver under "u"/"utest". Needed because zafu-wasm's
 * `WalletKeys` (mnemonic-derived hot wallet) only exports the raw FVK bytes
 * (`get_fvk_hex`), not a bech32m UFVK string - watch-only/Ledger imports get
 * a real UFVK string directly from the user, but a hot wallet's account has
 * none stored anywhere until this encodes one.
 */
export function encodeOrchardUfvk(fvkBytes: Uint8Array, mainnet = true): string {
  if (fvkBytes.length !== 96) {
    throw new Error(`orchard FVK must be 96 bytes, got ${fvkBytes.length}`);
  }
  return encodeUnifiedSingleItem(0x03, fvkBytes, mainnet ? 'uview' : 'uviewtest');
}

/**
 * Fix an address that comes back as "u1orchard:{hex}" from the WASM debug format.
 * Converts to proper bech32m unified address.
 * If the address doesn't match the debug format, returns it unchanged.
 */
export function fixOrchardAddress(addr: string, mainnet = true): string {
  const orchardPrefix = mainnet ? 'u1orchard:' : 'utest1orchard:';
  if (!addr.startsWith(orchardPrefix)) {
    return addr;
  }

  const hex = addr.slice(orchardPrefix.length);
  if (hex.length !== 86) {
    return addr;
  } // 43 bytes = 86 hex chars

  const rawBytes = new Uint8Array(43);
  for (let i = 0; i < 43; i++) {
    rawBytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  return encodeOrchardUnifiedAddress(rawBytes, mainnet);
}

// ── unified address decoding (the receiver a note arrived on) ──

function bech32mDecode(text: string): { hrp: string; data: Uint8Array } | undefined {
  const s = text.toLowerCase();
  const sep = s.lastIndexOf('1');
  if (sep < 1 || s.length - sep < 7 || (text !== s && text !== text.toUpperCase())) {
    return undefined;
  }
  const hrp = s.slice(0, sep);
  const words: number[] = [];
  for (const c of s.slice(sep + 1)) {
    const v = CHARSET.indexOf(c);
    if (v < 0) {
      return undefined;
    }
    words.push(v);
  }
  if (bech32mPolymod(bech32mHrpExpand(hrp).concat(words)) !== BECH32M_CONST) {
    return undefined;
  }
  const bytes = convertBits(Uint8Array.from(words.slice(0, -6)), 5, 8, false);
  return { hrp, data: Uint8Array.from(bytes) };
}

/** F4Jumble inverse per ZIP-316: the four rounds undone in reverse order */
export function f4Unjumble(M: Uint8Array): Uint8Array {
  const l = M.length;
  if (l < 48 || l > 4194368) {
    throw new Error(`f4Unjumble: invalid length ${l}`);
  }
  const lL = Math.min(Math.floor(l / 2), OUTBYTES);
  const lR = l - lL;
  const left = M.slice(0, lL);
  const right = M.slice(lL);
  xorInPlace(left, hRound(1, right, lL));
  xorInPlace(right, gRound(1, left, lR));
  xorInPlace(left, hRound(0, right, lL));
  xorInPlace(right, gRound(0, left, lR));
  const result = new Uint8Array(l);
  result.set(left, 0);
  result.set(right, lL);
  return result;
}

/** CompactSize as ZIP-316 uses it (a typecode or a length); [value, bytes read] */
const readCompactSize = (b: Uint8Array, at: number): [number, number] | undefined => {
  const first = b[at];
  if (first === undefined) {
    return undefined;
  }
  if (first < 0xfd) {
    return [first, 1];
  }
  const lo = b[at + 1];
  const hi = b[at + 2];
  if (first === 0xfd && lo !== undefined && hi !== undefined) {
    return [lo | (hi << 8), 3];
  }
  return undefined;
};

/**
 * The raw 43-byte Orchard receiver inside a unified address, or undefined
 * when the text is not a unified address with one. Checks the bech32m
 * checksum and the HRP padding, so a mistyped address never matches.
 */
export function orchardReceiverOf(ua: string): Uint8Array | undefined {
  const decoded = bech32mDecode(ua.trim());
  if (!decoded || !/^u(test|regtest)?$/.test(decoded.hrp) || decoded.data.length < 48) {
    return undefined;
  }
  const raw = f4Unjumble(decoded.data);
  const pad = raw.slice(raw.length - 16);
  for (let i = 0; i < 16; i++) {
    if (pad[i] !== (i < decoded.hrp.length ? decoded.hrp.charCodeAt(i) : 0)) {
      return undefined;
    }
  }
  const items = raw.slice(0, raw.length - 16);
  for (let at = 0; at < items.length; ) {
    const type = readCompactSize(items, at);
    if (!type) {
      return undefined;
    }
    const len = readCompactSize(items, at + type[1]);
    if (!len) {
      return undefined;
    }
    const start = at + type[1] + len[1];
    if (start + len[0] > items.length) {
      return undefined;
    }
    if (type[0] === 0x03) {
      return len[0] === 43 ? items.slice(start, start + 43) : undefined;
    }
    at = start + len[0];
  }
  return undefined;
}

/** Provisional ZIP 316 typecode for a format-0 post-quantum receiver. */
export const BONSAI_UA_TYPECODE = 0x04;
export const BONSAI_SCHEME = 0x01;
export const BONSAI_RECEIVER_LEN = 33;

export type BonsaiUaNetwork = 'main' | 'test' | 'regtest';

/** ZIP 316 defines `tu` and `tutest`. `turegtest` is that same prefix for regtest. */
export function bonsaiUaHrp(network: BonsaiUaNetwork): string {
  if (network === 'main') {
    return 'tu';
  }
  if (network === 'test') {
    return 'tutest';
  }
  return 'turegtest';
}

/** `PUSH<40>(public key) OP_CHECKPQSIG`. */
export function bonsaiSingleKeyBody(publicKey: Uint8Array): Uint8Array {
  if (publicKey.length !== 40) {
    throw new Error(`bonsai public key must be 40 bytes, got ${publicKey.length}`);
  }
  const body = new Uint8Array(42);
  body[0] = 40;
  body.set(publicKey, 1);
  body[41] = 0xba;
  return body;
}

const BONSAI_COMMITMENT_PERS = new TextEncoder().encode('ZcashIP273Script');

/** 33 bytes: scheme `0x01`, then BLAKE2b-256 (`ZcashIP273Script`) of the single-key body. */
export function bonsaiReceiver(publicKey: Uint8Array): Uint8Array {
  const receiver = new Uint8Array(BONSAI_RECEIVER_LEN);
  receiver[0] = BONSAI_SCHEME;
  receiver.set(
    blake2b(bonsaiSingleKeyBody(publicKey), {
      dkLen: 32,
      personalization: BONSAI_COMMITMENT_PERS,
    }),
    1,
  );
  return receiver;
}

export function encodeBonsaiUnifiedAddress(
  publicKey: Uint8Array,
  network: BonsaiUaNetwork,
): string {
  return encodeUnifiedItems(
    [{ typecode: BONSAI_UA_TYPECODE, bytes: bonsaiReceiver(publicKey) }],
    bonsaiUaHrp(network),
  );
}

/** Format 0 and this key's scheme and commitment. */
export function bonsaiOutputPays(
  publicKey: Uint8Array,
  format: number,
  scheme: number,
  commitment: Uint8Array,
): boolean {
  if (format !== 0 || commitment.length !== 32) {
    return false;
  }
  const receiver = bonsaiReceiver(publicKey);
  return scheme === receiver[0] && commitment.every((byte, i) => byte === receiver[i + 1]);
}

/**
 * The 33-byte PQ receiver inside a `tu` address.
 * An unknown scheme is kept. A transparent, Sapling, or second PQ receiver
 * is rejected, and so is an unknown MUST-understand metadata item.
 */
export function bonsaiReceiverOf(ua: string): Uint8Array | undefined {
  const decoded = bech32mDecode(ua.trim());
  if (!decoded || !/^tu(test|regtest)?$/.test(decoded.hrp) || decoded.data.length < 48) {
    return undefined;
  }
  let raw: Uint8Array;
  try {
    raw = f4Unjumble(decoded.data);
  } catch {
    return undefined;
  }
  const endOfItems = raw.length - 16;
  for (let i = 0; i < 16; i++) {
    if (raw[endOfItems + i] !== (i < decoded.hrp.length ? decoded.hrp.charCodeAt(i) : 0)) {
      return undefined;
    }
  }
  const body = raw.subarray(0, endOfItems);
  let receiver: Uint8Array | undefined;
  let previous = -1;
  for (let at = 0; at < endOfItems; ) {
    const type = readCompactSize(body, at);
    const len = type && readCompactSize(body, at + type[1]);
    if (!type || !len) {
      return undefined;
    }
    const start = at + type[1] + len[1];
    const end = start + len[0];
    if (end > endOfItems || type[0] <= previous) {
      return undefined;
    }
    previous = type[0];
    const allowed =
      (type[0] === BONSAI_UA_TYPECODE && len[0] === BONSAI_RECEIVER_LEN) ||
      (type[0] === 0x03 && len[0] === 43) ||
      (type[0] >= 0xc0 && type[0] <= 0xdf) ||
      (type[0] === 0xe0 && len[0] === 4) ||
      (type[0] === 0xe1 && len[0] === 8);
    if (!allowed) {
      return undefined;
    }
    if (type[0] === BONSAI_UA_TYPECODE) {
      receiver = body.slice(start, end);
    }
    at = end;
  }
  return receiver;
}
