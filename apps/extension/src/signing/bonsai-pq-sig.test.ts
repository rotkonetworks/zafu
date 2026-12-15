import { describe, expect, it } from 'vitest';

import {
  QR_FRAME_DEFAULT_MS,
  QR_FRAME_MAX_MS,
  QR_FRAME_MIN_MS,
} from '../shared/components/animated-qr-display';
import {
  BONSAI_SIGNATURE_LEN,
  cborByteString,
  decodeBonsaiSignatureFrames,
  encodeBonsaiSignatureFrames,
  unwrapBonsaiSignatures,
} from './bonsai-pq-sig';

describe('bonsai signature airgap', () => {
  it('shifts one frame every few hundred milliseconds', () => {
    expect(QR_FRAME_DEFAULT_MS).toBe(300);
    expect(QR_FRAME_DEFAULT_MS).toBeGreaterThanOrEqual(200);
    expect(QR_FRAME_DEFAULT_MS).toBeLessThan(500);
    expect(QR_FRAME_MIN_MS).toBe(60);
    expect(QR_FRAME_MAX_MS).toBe(700);
    expect(QR_FRAME_DEFAULT_MS).toBeGreaterThanOrEqual(QR_FRAME_MIN_MS);
    expect(QR_FRAME_DEFAULT_MS).toBeLessThanOrEqual(QR_FRAME_MAX_MS);
  });

  it('round-trips one and four signatures as a shifting fountain', () => {
    const one = new Uint8Array(BONSAI_SIGNATURE_LEN).fill(0x11);
    const four = new Uint8Array(BONSAI_SIGNATURE_LEN * 4).fill(0x22);
    const cbor = cborByteString(one);
    expect([...cbor.subarray(0, 3)]).toEqual([0x59, 0x1e, 0x84]);
    expect(unwrapBonsaiSignatures(cbor)).toEqual(one);

    const oneFrames = encodeBonsaiSignatureFrames(one);
    const fourFrames = encodeBonsaiSignatureFrames(four);
    expect(oneFrames.every(part => part.startsWith('ur:zcash-pq-sig/'))).toBe(true);
    expect(fourFrames.every(part => part.startsWith('ur:zcash-pq-sig/'))).toBe(true);
    // Same part counts the signer pins at fragment 200 with 1.3× redundancy.
    expect(oneFrames).toHaveLength(52);
    expect(fourFrames).toHaveLength(205);
    expect(oneFrames.length * QR_FRAME_DEFAULT_MS).toBeLessThan(60_000);
    expect(decodeBonsaiSignatureFrames(oneFrames)).toEqual(one);
    expect(decodeBonsaiSignatureFrames(fourFrames)).toEqual(four);
    expect(() => decodeBonsaiSignatureFrames(oneFrames.slice(0, 1))).toThrow(/incomplete/);
    expect(() => encodeBonsaiSignatureFrames(one.subarray(0, BONSAI_SIGNATURE_LEN - 1))).toThrow(
      /length/,
    );
  });
});
