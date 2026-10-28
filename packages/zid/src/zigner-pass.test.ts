import { describe, expect, test } from 'vitest';
import { hexToBytes } from '@noble/hashes/utils';
import { buildPassRequest, openPassResponse } from './zigner-pass';

// made by zigner's webfill.rs (print_vector): the one-time secret is [5; 32]
// and the nonce [9; 16], so the request text is reproducible here.
const SECRET = hexToBytes('0505050505050505050505050505050505050505050505050505050505050505');
const NONCE = new Uint8Array(16).fill(9);
const ZIGNER_RESPONSE =
  'zigner-pass-response-v1 13dec324cd3bf677f08b7985d83c36fd223b5c21b73c0c717b255e0ea5f36f60 f5J0QBo6VsQ6103stcZVsABVLelmOBtjELbju3F6QTUtgyxMSSOcUDLjKwyvbeINobP5YeCIT089Y5uViZ2Jpl7BNoqRDaGxg3OaaTKg5qVHI+o+9KZh2n5YSFFoFTtbMtu2coEZTScQxxONjb3cD4YrC+b5J+U=';

describe('zigner password requests', () => {
  const req = buildPassRequest(
    { site: 'github.com', login: 'alice', length: 32, rotation: 0 },
    SECRET,
    NONCE,
  );

  test('the request is byte for byte what zigner parsed', () => {
    expect(req.text).toBe(
      'zigner-pass-request-v1\nsite: github.com\nlogin: alice\nlength: 32\nrotation: 0\nkey: 50a61409b1ddd0325e9b16b700e719e9772c07000b1bd7786e907c653d20495d\nnonce: 09090909090909090909090909090909',
    );
  });

  test("zigner's answer opens: zafu scheme 2 password and the TOTP code", () => {
    expect(openPassResponse(req, ZIGNER_RESPONSE)).toEqual({
      login: 'alice',
      password: 'G<)WH@t!d3S!<_&~+V~p{_SA!wh3H{3s',
      totp: '287082',
    });
  });

  test('an answer opens only against its own request and secret', () => {
    const other = buildPassRequest(
      { site: 'evil.example', login: 'alice', length: 32, rotation: 0 },
      SECRET,
      NONCE,
    );
    expect(() => openPassResponse(other, ZIGNER_RESPONSE)).toThrow();
    const stranger = { ...req, secret: new Uint8Array(32).fill(6) };
    expect(() => openPassResponse(stranger, ZIGNER_RESPONSE)).toThrow();
    expect(() => openPassResponse(req, 'zigner-pass-response-v1 00 AAAA')).toThrow();
  });

  test('fresh requests use a fresh key', () => {
    const a = buildPassRequest({ site: 'github.com', login: '', length: 32, rotation: 0 });
    const b = buildPassRequest({ site: 'github.com', login: '', length: 32, rotation: 0 });
    expect(a.text).not.toBe(b.text);
  });
});
