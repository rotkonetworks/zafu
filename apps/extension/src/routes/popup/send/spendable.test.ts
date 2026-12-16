import { describe, expect, it } from 'vitest';
import {
  computeFeeZat,
  isPqTransparentAddress,
  maxSendable,
  pqShieldFeeZat,
  quoteSend,
  shieldFeeFor,
  shieldFeeZat,
  MARGINAL_FEE,
} from './spendable';

const zec = (n: number) => BigInt(Math.round(n * 1e8));

describe('computeFeeZat - ZIP-317, mirroring the worker', () => {
  it('prices a minimal shielded send at the 2-action floor', () => {
    // 1 spend, 1 shielded output, change -> max(1, 2, 2) = 2 actions
    expect(computeFeeZat(1, 1, 0, true)).toBe(MARGINAL_FEE * 2n);
  });

  it('is NOT a flat 10,000 once the spend count exceeds the floor', () => {
    // the assumption the send form used to ship: any wallet holding several
    // small notes pays more, and a send priced at 10,000 cannot be built
    expect(computeFeeZat(5, 1, 0, true)).toBe(MARGINAL_FEE * 5n);
    expect(computeFeeZat(5, 1, 0, true)).not.toBe(10_000n);
  });

  it('charges the transparent output on top of the shielded actions', () => {
    expect(computeFeeZat(1, 0, 1, true)).toBe(MARGINAL_FEE * 3n);
  });
});

describe('maxSendable', () => {
  it('deducts the fee the max transaction would actually pay', () => {
    const notes = [zec(1), zec(1), zec(1)];
    const max = maxSendable(notes, { transparentRecipient: false });
    // 3 spends, 1 output, no change -> 3 actions
    expect(max.feeZat).toBe(MARGINAL_FEE * 3n);
    expect(max.amountZat).toBe(zec(3) - MARGINAL_FEE * 3n);
  });

  it('produces an amount that is actually buildable', () => {
    const notes = [zec(0.5), zec(0.25), zec(0.1), zec(0.05)];
    const max = maxSendable(notes, { transparentRecipient: false });
    const quote = quoteSend(notes, max.amountZat, { transparentRecipient: false });
    expect(quote.ok).toBe(true);
  });

  it('the old flat-fee max was NOT buildable for a many-note wallet', () => {
    const notes = [zec(0.1), zec(0.1), zec(0.1), zec(0.1), zec(0.1)];
    const total = notes.reduce((s, v) => s + v, 0n);
    const oldMax = total - 10_000n; // what the form used to offer
    expect(quoteSend(notes, oldMax, { transparentRecipient: false }).ok).toBe(false);
  });

  it('reports zero, not a negative, when the fee exceeds the balance', () => {
    const max = maxSendable([1000n], { transparentRecipient: false });
    expect(max.amountZat).toBe(0n);
  });

  it('is empty for a wallet with no notes in the pool', () => {
    expect(maxSendable([], { transparentRecipient: false }).amountZat).toBe(0n);
  });

  it('costs more to a transparent recipient', () => {
    const notes = [zec(1)];
    const shielded = maxSendable(notes, { transparentRecipient: false });
    const transparent = maxSendable(notes, { transparentRecipient: true });
    expect(transparent.feeZat).toBeGreaterThan(shielded.feeZat);
    expect(transparent.amountZat).toBeLessThan(shielded.amountZat);
  });
});

describe('quoteSend - the check that used to happen after a two-minute prove', () => {
  it('accepts an amount the notes cover with fee', () => {
    const q = quoteSend([zec(1)], zec(0.5), { transparentRecipient: false });
    expect(q.ok).toBe(true);
    expect(q.nSpends).toBe(1);
  });

  it('rejects an amount that only fits if the fee is ignored', () => {
    const q = quoteSend([zec(1)], zec(1), { transparentRecipient: false });
    expect(q.ok).toBe(false);
    expect(q.error).toBe('insufficient');
  });

  it('selects largest-first, as the worker does', () => {
    const q = quoteSend([zec(0.1), zec(1), zec(0.2)], zec(0.9), { transparentRecipient: false });
    expect(q.nSpends).toBe(1);
  });

  it('rejects a zero or negative amount', () => {
    expect(quoteSend([zec(1)], 0n, { transparentRecipient: false }).ok).toBe(false);
  });

  it('rejects everything when the pool is empty, whatever the other pool holds', () => {
    // the orchard-funds-but-no-ironwood case: the form must not offer this
    const q = quoteSend([], zec(0.01), { transparentRecipient: false });
    expect(q.ok).toBe(false);
    expect(q.error).toBe('insufficient');
  });
});

describe('shield fee', () => {
  it('one coin pays three actions, not the 0.0001 the sheet once showed', () => {
    expect(shieldFeeZat(1)).toBe(15_000n);
    expect(shieldFeeZat(2)).toBe(20_000n);
    // 75 inputs fill exactly 74 actions of transparent bytes
    expect(shieldFeeZat(75)).toBe(MARGINAL_FEE * 76n);
  });

  it('prices one transaction per address, or one for all when zigner signs them together', () => {
    const coins = ['t1a', 't1a', 't1b'];
    expect(shieldFeeFor(coins, false)).toBe(shieldFeeZat(2) + shieldFeeZat(1));
    expect(shieldFeeFor(coins, true)).toBe(shieldFeeZat(3));
    expect(shieldFeeFor([], true)).toBe(0n);
  });

  it('prices NU8 post-quantum transparent shielding and sends per ZIP-317 rev 3', () => {
    expect(isPqTransparentAddress('tu1abc')).toBe(true);
    expect(isPqTransparentAddress('tutest1abc')).toBe(true);
    expect(isPqTransparentAddress('t1abc')).toBe(false);
    // matches zafu_wasm::zip317_pq_shielding_fee: ceil(7901*n/800) + 2 actions
    expect(pqShieldFeeZat(1)).toBe(60_000n);
    expect(pqShieldFeeZat(2)).toBe(110_000n);
    // mixed PQ + legacy coins shield in separate txs
    expect(shieldFeeFor(['tu1x', 't1a'], false)).toBe(60_000n + 15_000n);
    // Ironwood -> PQ output is 42 bytes -> ceil(42/34) = 2 transparent output actions
    const notes = [zec(1)];
    const pqMax = maxSendable(notes, { transparentRecipient: true, pqTransparentRecipient: true });
    expect(pqMax.feeZat).toBe(20_000n);
    expect(pqMax.amountZat).toBe(zec(1) - 20_000n);
    const pqQuote = quoteSend(notes, pqMax.amountZat, {
      transparentRecipient: true,
      pqTransparentRecipient: true,
    });
    expect(pqQuote.ok).toBe(true);
    expect(pqQuote.feeZat).toBe(20_000n);
  });
});

describe('sending the whole max', () => {
  // one big note and a few small ones, each worth more than the fee it adds:
  // largest-first selection for amount + a two-action estimate stops short of them
  const notes = [100_000_000n, 9_000n, 8_000n, 7_000n, 6_000n];

  it('the max the form offers can be sent, spending every note', () => {
    const max = maxSendable(notes, { transparentRecipient: false });
    const q = quoteSend(notes, max.amountZat, { transparentRecipient: false });
    expect(q.ok).toBe(true);
    expect(q.feeZat).toBe(max.feeZat);
    expect(q.nSpends).toBe(notes.length);
  });

  it('one zatoshi more than the max is still too much', () => {
    const max = maxSendable(notes, { transparentRecipient: false });
    expect(quoteSend(notes, max.amountZat + 1n, { transparentRecipient: false }).ok).toBe(false);
  });
});
