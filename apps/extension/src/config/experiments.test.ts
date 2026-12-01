import { describe, expect, it } from 'vitest';
import { compileEgress, describeEgress } from '../net/egress-policy';
import { decideEgress } from '../net/egress-table';
import { EXPERIMENT_IDS, experimentIn } from './experiments';

describe('experiments', () => {
  it('each has its own switch, then the old single one, then the build default (off here)', () => {
    expect(experimentIn({}, 'vote')).toBe(false);
    expect(experimentIn({ betaFeatures: true }, 'vote')).toBe(true);
    expect(experimentIn({ betaFeatures: true, experiments: { vote: false } }, 'vote')).toBe(false);
    expect(experimentIn({ experiments: { vote: true } }, 'vote')).toBe(true);
    expect(experimentIn({ experiments: { vote: true } }, 'stake')).toBe(false);
  });

  it('one this build does not have is never on, whatever is stored', () => {
    expect(EXPERIMENT_IDS).not.toContain('hyperliquid');
    expect(experimentIn({ experiments: { hyperliquid: true } }, 'hyperliquid')).toBe(false);
  });

  // off is off in the code too: no destination of it is reached or asked for
  it.each([
    ['vote', 'voting'],
    ['buy', 'peer'],
  ] as const)('%s off: %s is off and not askable', (id, destination) => {
    const off = describeEgress({ experiments: { [id]: false } }).find(d => d.id === destination);
    expect(off).toMatchObject({ on: false, why: 'experiment-off' });
    // allowing it by hand earlier changes nothing while the experiment is off
    const allowed = describeEgress({
      experiments: { [id]: false },
      netEgress: { optIns: { [destination]: 'allowed' } },
    }).find(d => d.id === destination);
    expect(allowed?.on).toBe(false);
  });

  it('the in-wallet buy off: peer is refused even when it was allowed', () => {
    const url = 'https://api.zkp2p.xyz/v3/quote/exact-fiat';
    const optIns = { peer: 'allowed' } as const;
    const at = (buy: boolean) =>
      decideEgress(url, 'page', compileEgress({ experiments: { buy }, netEgress: { optIns } }))
        .allow;
    expect(at(false)).toBe(false);
    expect(at(true)).toBe(true);
  });

  it.each([
    ['vote', 'voting'],
    ['buy', 'peer'],
  ] as const)('%s on: %s asks first, as before', (id, destination) => {
    const view = describeEgress({ experiments: { [id]: true } }).find(d => d.id === destination);
    expect(view).toMatchObject({ on: false, why: 'default-off' });
  });
});
