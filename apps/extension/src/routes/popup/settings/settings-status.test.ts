import { describe, expect, it } from 'vitest';
import type { AllSlices } from '../../../state';
import { DEFAULT_PRIVACY_SETTINGS, type PrivacySettings } from '../../../state/privacy';
import type { ZcashWalletJson } from '../../../state/wallets';
import {
  devicesStatus,
  displayStatus,
  networkNames,
  networkStatus,
  featuresStatus,
  sitesStatus,
  peopleStatus,
  securityStatus,
  selectZcashOpenings,
  unbackedSeats,
} from './settings-status';

const seat = (multisig: Partial<NonNullable<ZcashWalletJson['multisig']>>) =>
  ({ id: String(Math.random()), multisig }) as unknown as ZcashWalletJson;

describe('settings status lines', () => {
  it('counts only self-custody, visible seats that were never exported', () => {
    const wallets = [
      seat({}),
      seat({ custody: 'self' }),
      seat({ backedUpAt: 1 }),
      seat({ hidden: true }),
      seat({ custody: 'airgapSigner' }),
      { id: 'plain' } as unknown as ZcashWalletJson,
    ];
    expect(unbackedSeats(wallets)).toHaveLength(2);
  });

  it('shows auto-lock, and an unbacked seat as a warning beside it', () => {
    expect(securityStatus(1, '15 min')).toEqual({
      text: 'auto-lock 15 min',
      warn: '1 group seat not backed up',
    });
    expect(securityStatus(2, '15 min').warn).toBe('2 group seats not backed up');
    expect(securityStatus(0, '15 min')).toEqual({ text: 'auto-lock 15 min', warn: undefined });
    expect(securityStatus(0, 'off').text).toBe('auto-lock off');
  });

  it('reads each group plainly, from real values', () => {
    expect(networkStatus(['zcash'], 9, 0).text).toBe('zcash on · 9 destinations on');
    // the policy view is read once; until then only the networks show
    expect(networkStatus([], undefined, 0).text).toBe('no networks on');
    expect(networkStatus(['zcash', 'penumbra'], 1, 2)).toEqual({
      text: 'zcash, penumbra on · 1 destination on · ',
      warn: '2 settings less private',
    });
    expect(sitesStatus(3).text).toBe('3 sites connected');
    expect(sitesStatus(0).text).toBe('no sites connected');
    expect(featuresStatus(2).text).toBe('2 on');
    expect(featuresStatus(0).text).toBe('all off');
    expect(peopleStatus(true, true, 'off').text).toBe('discovery on · zcash.me off');
    expect(peopleStatus(true, false, undefined).text).toBe('discovery off');
    expect(peopleStatus(false, true, 'off').text).toBe('zid off');
    expect(displayStatus('sumi', false).text).toBe('sumi · balances shown');
    expect(displayStatus('washi', true).text).toBe('washi · balances hidden');
    expect(devicesStatus(2, true).text).toBe('2 wallets · zigner paired');
    expect(devicesStatus(1, false).text).toBe('1 wallet');
    expect(networkNames(['zcash', 'penumbra', 'noble', 'osmosis'])).toEqual(['zcash', 'penumbra']);
  });

  const state = (
    settings: Partial<PrivacySettings>,
    enabled: string[],
    zcash: { endpoint?: string; memoSyncStrategy?: string; mempoolWatch?: string } = {},
  ) =>
    ({
      privacy: { settings: { ...DEFAULT_PRIVACY_SETTINGS, ...settings } },
      keyRing: { enabledNetworks: enabled },
      networks: { networks: { zcash: { backend: 'zidecar', ...zcash } } },
    }) as unknown as AllSlices;

  it('counts what really lets a node or an explorer see more', () => {
    expect(selectZcashOpenings(state({}, ['zcash']))).toBe(0);
    expect(selectZcashOpenings(state({ explorerLinks: 'open' }, ['zcash']))).toBe(1);
    expect(selectZcashOpenings(state({ explorerLinks: 'copy' }, ['zcash']))).toBe(0);
    // history stays on this computer: nobody else sees it
    expect(selectZcashOpenings(state({ enableTransactionHistory: true }, ['zcash']))).toBe(0);
    expect(
      selectZcashOpenings(
        state({ zcashTransparentEachBlock: true }, ['zcash'], {
          memoSyncStrategy: 'fast',
          mempoolWatch: 'on',
        }),
      ),
    ).toBe(3);
    // a lightwalletd node has no memo decoys or mempool watch to switch
    expect(
      selectZcashOpenings(
        state({}, ['zcash'], { backend: 'lightwalletd', memoSyncStrategy: 'fast' } as never),
      ),
    ).toBe(0);
  });
});
