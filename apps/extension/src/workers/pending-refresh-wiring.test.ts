/**
 * Wiring of the pending-send banner refresh inside the zcash worker, read from
 * its source: the worker boots wasm and IndexedDB, so its paths are checked
 * here the way pocket-isolation.test.ts checks its own.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = readFileSync(resolve(process.cwd(), 'src/workers/zcash-worker.ts'), 'utf8');

const body = (start: string, end: string): string => {
  const a = SRC.indexOf(start);
  const b = SRC.indexOf(end, a + start.length);
  expect(a).toBeGreaterThan(-1);
  expect(b).toBeGreaterThan(a);
  return SRC.slice(a, b);
};

describe('pending send banner refresh', () => {
  it('announces a send written at broadcast, and wakes the tip wait', () => {
    const record = body('const recordSentTx =', 'const applyReconciliation');
    expect(record).toContain('tipWaitWoken.add(rec.walletId)');
    expect(record).toContain('notifySentChanged(rec.walletId)');
  });

  it('announces sends confirmed or pruned by reconciliation', () => {
    const apply = body('const applyReconciliation =', 'cold-send continuity');
    expect(apply).toContain('notifySentChanged(walletId)');
  });

  it('announces a send the scan just saw mined, after the batch is saved', () => {
    const saved = SRC.indexOf('lastSaved = currentHeight;');
    const mined = SRC.indexOf('const mined = new Set<string>();');
    const progress = SRC.indexOf("type: 'sync-progress'", mined);
    expect(saved).toBeGreaterThan(-1);
    expect(mined).toBeGreaterThan(saved);
    expect(progress).toBeGreaterThan(mined);
    expect(SRC.slice(mined, progress)).toContain('notifySentChanged(walletId)');
  });

  it('lets a broadcast send end the caught-up sleep early', () => {
    expect(SRC).toContain('sleepUnlessWoken(signal, 10000, () => tipWaitWoken.delete(walletId))');
    expect(SRC).not.toContain('await sleepUnlessAborted(signal, 10000);');
  });

  it('asks about transparent-only sends from the tip pass and the pending read', () => {
    const caughtUp = body('when off (default), no mempool calls.', "type: 'sync-progress'");
    expect(caughtUp).toContain('confirmTransparentSends(');
    const pending = body("case 'get-pending-sends': {", "type: 'pending-sends'");
    expect(pending).toContain('confirmTransparentSends(');
  });

  it('only ever asks through ownTxHeights, which skips shielded sends', () => {
    const confirm = body('const confirmTransparentSends =', 'const makeZcashClient');
    expect(confirm).toContain('sent.some(needsOwnLookup)');
    expect(confirm).toContain('ownTxHeights(');
    expect(confirm).not.toContain('lookupOwnTx(');
    expect(confirm).not.toContain('getTransaction(');
    // the one direct lookup stays where it was: the explicit lookup-tx call
    expect(SRC.match(/lookupOwnTx\(/g)).toHaveLength(1);
  });
});
