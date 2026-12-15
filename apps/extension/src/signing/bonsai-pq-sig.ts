/**
 * Airgap for a Bonsai signature.
 *
 * The cold signer fountain-encodes bare signatures (7812 bytes each, PQ-input
 * order) as a CBOR byte string under `ur:zcash-pq-sig`. Fragments are 200
 * bytes with 1.3× redundancy, the same fountain as a signed PCZT. One
 * signature is 52 parts. The animated display shifts one part every few
 * hundred milliseconds.
 *
 * This module does not implement the signature scheme.
 */

import { UR, URDecoder, UREncoder } from '@ngraveio/bc-ur';

export const BONSAI_PQ_SIG_UR = 'zcash-pq-sig';
export const BONSAI_SIGNATURE_LEN = 7812;
export const BONSAI_MAX_SIGNATURES = 40;
/** Payload bytes per fountain fragment. Matches the signer's animated QR. */
export const BONSAI_QR_FRAGMENT = 200;
/** Extra fountain parts, 13/10, matching the signer's PCZT redundancy. */
const REDUNDANCY_NUM = 13;
const REDUNDANCY_DEN = 10;

/**
 * CBOR byte string for a legal signature body. One signature is 7812 bytes
 * (header `0x59`). Forty is past 65535 (header `0x5a`).
 */
export function cborByteString(data: Uint8Array): Uint8Array {
  const len = data.length;
  const header =
    len <= 0xffff
      ? [0x59, (len >> 8) & 0xff, len & 0xff]
      : [0x5a, (len >>> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff];
  const out = new Uint8Array(header.length + len);
  out.set(header, 0);
  out.set(data, header.length);
  return out;
}

/** Bare signatures from the CBOR byte string a `ur:zcash-pq-sig` reassembles to. */
export function unwrapBonsaiSignatures(cbor: Uint8Array): Uint8Array {
  if (cbor.length === 0) {
    throw new Error('bonsai signature: empty');
  }
  const first = cbor[0]!;
  if (first >> 5 !== 2) {
    throw new Error('bonsai signature: expected a byte string');
  }
  const info = first & 0x1f;
  let offset: number;
  let len: number;
  if (info === 25) {
    if (cbor.length < 3) {
      throw new Error('bonsai signature: truncated');
    }
    len = (cbor[1]! << 8) | cbor[2]!;
    offset = 3;
  } else if (info === 26) {
    if (cbor.length < 5) {
      throw new Error('bonsai signature: truncated');
    }
    len = ((cbor[1]! << 24) | (cbor[2]! << 16) | (cbor[3]! << 8) | cbor[4]!) >>> 0;
    offset = 5;
  } else {
    throw new Error('bonsai signature: bad length');
  }
  if (offset + len !== cbor.length) {
    throw new Error('bonsai signature: trailing bytes');
  }
  const signatures = cbor.slice(offset);
  checkSignatures(signatures);
  return signatures;
}

function checkSignatures(signatures: Uint8Array): void {
  if (
    signatures.length === 0 ||
    signatures.length % BONSAI_SIGNATURE_LEN !== 0 ||
    signatures.length / BONSAI_SIGNATURE_LEN > BONSAI_MAX_SIGNATURES
  ) {
    throw new Error('bonsai signature: length');
  }
}

/**
 * Fountain parts for an animated QR. Each string is one frame. Show the next
 * frame a few hundred milliseconds later.
 */
export function encodeBonsaiSignatureFrames(signatures: Uint8Array): string[] {
  checkSignatures(signatures);
  const cbor = cborByteString(signatures);
  const encoder = new UREncoder(new UR(Buffer.from(cbor), BONSAI_PQ_SIG_UR), BONSAI_QR_FRAGMENT);
  const emit = Math.ceil((encoder.fragmentsLength * REDUNDANCY_NUM) / REDUNDANCY_DEN);
  const frames: string[] = [];
  for (let i = 0; i < emit; i++) {
    frames.push(encoder.nextPart());
  }
  return frames;
}

/** Reassemble fountain parts back into bare signatures. */
export function decodeBonsaiSignatureFrames(parts: string[]): Uint8Array {
  const decoder = new URDecoder();
  for (const part of parts) {
    decoder.receivePart(part);
  }
  if (!decoder.isComplete() || !decoder.isSuccess()) {
    throw new Error(`ur:${BONSAI_PQ_SIG_UR} decode incomplete (${parts.length} parts)`);
  }
  const result = decoder.resultUR();
  if (result.type !== BONSAI_PQ_SIG_UR) {
    throw new Error(`unexpected UR type '${result.type}', expected '${BONSAI_PQ_SIG_UR}'`);
  }
  return unwrapBonsaiSignatures(new Uint8Array(Buffer.from(result.cbor)));
}
