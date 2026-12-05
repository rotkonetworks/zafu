import { describe, expect, test } from 'vitest';
import { nextWalletName } from './onboarding';

describe('nextWalletName', () => {
  test('starts at Wallet 1 when no wallets exist', () => {
    expect(nextWalletName([])).toBe('Wallet 1');
  });

  test('picks the next unused numbered label, case-insensitively', () => {
    expect(nextWalletName([{ name: 'Wallet 1' }])).toBe('Wallet 2');
    expect(nextWalletName([{ name: 'wallet 1' }, { name: 'Wallet 3' }])).toBe('Wallet 2');
    expect(nextWalletName([{ name: 'Wallet 1' }, { name: 'Wallet 2' }])).toBe('Wallet 3');
  });
});
