import { describe, expect, test } from 'vitest';
import { unwrapCborBytes } from './backups';

describe('zigner backup payloads', () => {
  test('strips the CBOR byte-string wrapper zigner adds', () => {
    const body = new Uint8Array(300).fill(7);
    expect(unwrapCborBytes(new Uint8Array([0x59, 0x01, 0x2c, ...body]))).toEqual(body);
    expect(unwrapCborBytes(new Uint8Array([0x43, 1, 2, 3]))).toEqual(new Uint8Array([1, 2, 3]));
  });

  test('leaves an unwrapped payload alone, even one that starts like CBOR', () => {
    // a sealed vault starts with "ZTV1": 0x5a, but its "length" is nonsense
    const vault = new TextEncoder().encode('ZTV1rest-of-the-vault');
    expect(unwrapCborBytes(vault)).toEqual(vault);
    const kdbx = new Uint8Array([0x03, 0xd9, 0xa2, 0x9a]);
    expect(unwrapCborBytes(kdbx)).toEqual(kdbx);
  });
});
