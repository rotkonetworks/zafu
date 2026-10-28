import { describe, expect, test } from 'vitest';
import { humanTtl, isApproval, parseCertRequest } from './ssh-bridge';

// shared with ssh2fa crates/api/src/approval.rs and zigner's ssh2fa.rs
const VECTOR =
  'ssh2fa-cert-request-v1\norigin: ssh2fa://prod.example\nuser: alice\nprincipals: alice,deploy\nttl: 28800\nkeys: SHA256:abc SHA256:def\nnonce: 00112233445566778899aabbccddeeff\nissued: 1793216533';

describe('ssh2fa bridge', () => {
  test('reads the shared request vector', () => {
    expect(parseCertRequest(VECTOR)).toEqual({
      origin: 'prod.example',
      user: 'alice',
      principals: ['alice', 'deploy'],
      ttl: 28800,
      keys: ['SHA256:abc', 'SHA256:def'],
      nonce: '00112233445566778899aabbccddeeff',
    });
    expect(parseCertRequest(VECTOR.replace('-v1', '-v2'))).toBeUndefined();
    expect(parseCertRequest('hello')).toBeUndefined();
  });

  test('recognises an approval line', () => {
    const line = `ssh2fa-cert-approval-v1 ${'0'.repeat(32)} ${'a'.repeat(64)} ${'b'.repeat(128)}`;
    expect(isApproval(line)).toBe(true);
    expect(isApproval(`${line}\n`)).toBe(true);
    expect(isApproval(line.replace('v1', 'v2'))).toBe(false);
    expect(isApproval(line.slice(0, -1))).toBe(false);
  });

  test('lifetimes read like the cli prints them', () => {
    expect([28800, 5400, 86400, 45].map(humanTtl)).toEqual(['8h', '90m', '1d', '45s']);
  });
});
