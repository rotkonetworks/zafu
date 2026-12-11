import { describe, expect, it } from 'vitest';
import {
  bonsaiOutputPays,
  bonsaiReceiver,
  bonsaiReceiverOf,
  encodeBonsaiUnifiedAddress,
  encodeUnifiedItems,
} from './unified-address';

const ZIP_BODY =
  '28c7dafd90b356690c2fc2e5f89bbe5174172acde077a719deace0852d8a65eec1bbb72d4c40759d07ba';
const ZIP_COMMITMENT = '28e3c0184c4c19c99ba71f135629cc9be25f4ecd0dc8429265e1c6e6cb70012e';

function hexToBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

describe('bonsai unified address', () => {
  const publicKey = hexToBytes(ZIP_BODY).slice(1, 41);

  it('locks the ZIP commitment and a turegtest address', () => {
    const receiver = bonsaiReceiver(publicKey);
    expect(receiver[0]).toBe(0x01);
    expect(bytesToHex(receiver.slice(1))).toBe(ZIP_COMMITMENT);
    const address = encodeBonsaiUnifiedAddress(publicKey, 'regtest');
    expect(address.startsWith('turegtest1')).toBe(true);
    expect(bonsaiReceiverOf(address)).toEqual(receiver);
    expect(encodeBonsaiUnifiedAddress(publicKey, 'main').startsWith('tu1')).toBe(true);
    expect(encodeBonsaiUnifiedAddress(publicKey, 'test').startsWith('tutest1')).toBe(true);
    expect(bonsaiOutputPays(publicKey, 0, 0x01, receiver.slice(1))).toBe(true);
    const flipped = new Uint8Array(receiver.slice(1));
    flipped[0] ^= 1;
    expect(bonsaiOutputPays(publicKey, 0, 0x01, flipped)).toBe(false);
    expect(bonsaiOutputPays(publicKey, 1, 0x01, receiver.slice(1))).toBe(false);
  });

  it('rejects a transparent receiver, a second pq receiver, and unknown must-understand metadata', () => {
    const receiver = bonsaiReceiver(publicKey);
    const transparent = encodeUnifiedItems(
      [
        { typecode: 0x00, bytes: new Uint8Array(20) },
        { typecode: 0x04, bytes: receiver },
      ],
      'turegtest',
    );
    expect(bonsaiReceiverOf(transparent)).toBeUndefined();
    const doubled = encodeUnifiedItems(
      [
        { typecode: 0x04, bytes: receiver },
        { typecode: 0x04, bytes: receiver },
      ],
      'tu',
    );
    expect(bonsaiReceiverOf(doubled)).toBeUndefined();
    const must = encodeUnifiedItems(
      [
        { typecode: 0x04, bytes: receiver },
        { typecode: 0xe2, bytes: new Uint8Array([1]) },
      ],
      'tutest',
    );
    expect(bonsaiReceiverOf(must)).toBeUndefined();
    const expiry = encodeUnifiedItems(
      [
        { typecode: 0x04, bytes: receiver },
        { typecode: 0xe0, bytes: new Uint8Array(4) },
      ],
      'tu',
    );
    expect(bonsaiReceiverOf(expiry)).toEqual(receiver);
    const shieldedPrefix = encodeUnifiedItems([{ typecode: 0x04, bytes: receiver }], 'zu');
    expect(bonsaiReceiverOf(shieldedPrefix)).toBeUndefined();
    const short = encodeUnifiedItems(
      [{ typecode: 0x04, bytes: receiver.slice(0, 32) }],
      'turegtest',
    );
    expect(bonsaiReceiverOf(short)).toBeUndefined();
    const withOrchard = encodeUnifiedItems(
      [
        { typecode: 0x03, bytes: new Uint8Array(43) },
        { typecode: 0x04, bytes: receiver },
      ],
      'tu',
    );
    expect(bonsaiReceiverOf(withOrchard)).toEqual(receiver);
  });
});
