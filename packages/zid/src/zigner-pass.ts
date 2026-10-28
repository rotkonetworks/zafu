/**
 * Ask a Zigner for a site's password and TOTP code by QR, and open its
 * answer. The wire format is zigner's rust/signer/src/webfill.rs:
 *
 *   request (text, shown as a QR):
 *     zigner-pass-request-v1
 *     site: github.com      (normalizeOrigin of the tab's host, never page content)
 *     login: alice
 *     length: 32
 *     rotation: 0
 *     key: <hex x25519 public key, one-time>
 *     nonce: <32 hex>
 *
 *   answer (one line, Zigner's QR):
 *     zigner-pass-response-v1 <hex ephemeral key> <base64(nonce24 || ciphertext)>
 *
 *   key = HKDF-SHA256(salt = nonce, ikm = x25519(secret, ephemeral),
 *                     info = "zigner-pass-v1" || our key || ephemeral)
 *   plaintext = XChaCha20-Poly1305(key, nonce24, aad = request text)
 *
 * Zigner derives with zafu's password scheme 2, so the same inputs give the
 * same password a hot zafu would derive. Only the one-time secret opens the
 * answer, and the answer only opens against the request it was made for.
 */

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { hkdf } from '@noble/hashes/hkdf';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';

export interface PassQuery {
  /** already normalized (normalizeOrigin, scheme 2) */
  site: string;
  login: string;
  length: number;
  rotation: number;
}

export interface PassAnswer {
  login: string;
  password?: string;
  totp?: string;
}

export interface PassRequest {
  text: string;
  /** the one-time x25519 secret; drop it once the answer is read */
  secret: Uint8Array;
}

const REQUEST_V1 = 'zigner-pass-request-v1';
const RESPONSE_V1 = 'zigner-pass-response-v1';
const enc = new TextEncoder();

export const buildPassRequest = (
  q: PassQuery,
  secret = randomBytes(32),
  nonce = randomBytes(16),
): PassRequest => {
  const control = Array.from(q.login).some(c => c.charCodeAt(0) < 0x20);
  if (!q.site || /\s/.test(q.site) || q.login !== q.login.trim() || control) {
    throw new Error('site or login not fit for a request');
  }
  const text = [
    REQUEST_V1,
    `site: ${q.site}`,
    `login: ${q.login}`,
    `length: ${q.length}`,
    `rotation: ${q.rotation}`,
    `key: ${bytesToHex(x25519.getPublicKey(secret))}`,
    `nonce: ${bytesToHex(nonce)}`,
  ].join('\n');
  return { text, secret };
};

const field = (text: string, key: string) =>
  text
    .split('\n')
    .find(l => l.startsWith(`${key}: `))
    ?.slice(key.length + 2) ?? '';

export const openPassResponse = (req: PassRequest, line: string): PassAnswer => {
  const parts = line.trim().split(' ');
  const [tag, ephHex, body] = parts;
  if (
    parts.length !== 3 ||
    tag !== RESPONSE_V1 ||
    !ephHex ||
    !body ||
    !/^[0-9a-f]{64}$/.test(ephHex)
  ) {
    throw new Error("that isn't zigner's password answer");
  }
  const eph = hexToBytes(ephHex);
  const ours = hexToBytes(field(req.text, 'key'));
  const nonce = hexToBytes(field(req.text, 'nonce'));
  const raw = Uint8Array.from(atob(body), c => c.charCodeAt(0));
  if (raw.length < 24 + 16) {
    throw new Error("that isn't zigner's password answer");
  }
  const shared = x25519.getSharedSecret(req.secret, eph);
  const info = new Uint8Array([...enc.encode('zigner-pass-v1'), ...ours, ...eph]);
  const key = hkdf(sha256, shared, nonce, info, 32);
  shared.fill(0);
  let plain: Uint8Array;
  try {
    plain = xchacha20poly1305(key, raw.slice(0, 24), enc.encode(req.text)).decrypt(raw.slice(24));
  } catch {
    throw new Error('this answer is for another request');
  } finally {
    key.fill(0);
  }
  const json = JSON.parse(new TextDecoder().decode(plain)) as Partial<PassAnswer>;
  plain.fill(0);
  if (typeof json.login !== 'string') {
    throw new Error("that isn't zigner's password answer");
  }
  return {
    login: json.login,
    ...(typeof json.password === 'string' && { password: json.password }),
    ...(typeof json.totp === 'string' && { totp: json.totp }),
  };
};
