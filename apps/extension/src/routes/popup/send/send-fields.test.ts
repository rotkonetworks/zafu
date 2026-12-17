import { describe, expect, test } from 'vitest';
import { matchesSearch, parseDecimalInput } from './send-fields';

describe('asset picker search', () => {
  test('"usdt" matches every registry-named USDT variant by symbol', () => {
    const variants = ['USDT.axl', 'nUSDT', 'USDT.eth.rt', 'USDC', 'OSMO'];
    expect(variants.filter(v => matchesSearch(v, 'usdt'))).toEqual([
      'USDT.axl',
      'nUSDT',
      'USDT.eth.rt',
    ]);
  });

  test('is case-insensitive and ignores surrounding whitespace', () => {
    expect(matchesSearch('USDT.axl', '  UsDt  ')).toBe(true);
  });

  test('an empty query matches everything', () => {
    expect(matchesSearch('UM', '')).toBe(true);
    expect(matchesSearch('UM', '   ')).toBe(true);
  });

  test('a query with no match matches nothing', () => {
    expect(matchesSearch('USDT.axl', 'zzz')).toBe(false);
  });
});

describe('decimal amount input guard (#236)', () => {
  test('accepts valid non-negative partial decimals and trims outer whitespace', () => {
    expect(parseDecimalInput('')).toBe('');
    expect(parseDecimalInput('0')).toBe('0');
    expect(parseDecimalInput('12')).toBe('12');
    expect(parseDecimalInput('12.')).toBe('12.');
    expect(parseDecimalInput('.5')).toBe('.5');
    expect(parseDecimalInput(' 12.345 ')).toBe('12.345');
  });

  test('rejects letters, signs, scientific notation, commas, internal spaces, and extra dots', () => {
    for (const bad of ['e', '1e3', '-1', '+5', '1,5', '1.2.3', '12abc', '1 2', '$5']) {
      expect(parseDecimalInput(bad), bad).toBeUndefined();
    }
  });

  test('enforces optional fractional digit cap', () => {
    expect(parseDecimalInput('1.12345678', 8)).toBe('1.12345678');
    expect(parseDecimalInput('1.123456789', 8)).toBeUndefined();
    expect(parseDecimalInput('12', 0)).toBe('12');
    expect(parseDecimalInput('12.', 0)).toBeUndefined();
    expect(parseDecimalInput('12.1', 0)).toBeUndefined();
  });
});
