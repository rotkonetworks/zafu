import { describe, expect, it } from 'vitest';
import { mergeTargetFor } from './zigner-merge';
import type { EncryptedVault } from './types';

const vault = (id: string, zid?: string, accountIndex = 0) =>
  ({
    id,
    type: 'zigner-zafu',
    name: id,
    createdAt: 0,
    encryptedData: '',
    salt: '',
    insensitive: { accountIndex, ...(zid ? { zid } : {}) },
  }) as EncryptedVault;

describe('mergeTargetFor: a code joins a wallet only by proof of the same seed', () => {
  const vaults = [vault('v1', 'zid-a'), vault('v2')];

  it('joins the wallet with the same ZID and account', () => {
    expect(
      mergeTargetFor(vaults, [], { zidPublicKey: 'zid-a', accountIndex: 0 } as never)?.id,
    ).toBe('v1');
  });

  it("never joins another zigner's wallet, or one with no ZID", () => {
    expect(mergeTargetFor(vaults, [], { zidPublicKey: 'zid-b', accountIndex: 0 } as never)).toBe(
      undefined,
    );
    expect(mergeTargetFor(vaults, [], { accountIndex: 0 } as never)).toBe(undefined);
  });

  it('keeps another account of the same zigner apart', () => {
    expect(mergeTargetFor(vaults, [], { zidPublicKey: 'zid-a', accountIndex: 1 } as never)).toBe(
      undefined,
    );
  });
});

// one seed has the same ZID on testnet: a testnet code is a wallet of its own
describe('mergeTargetFor: testnet and mainnet stay apart', () => {
  const vaults = [vault('main', 'zid-a'), vault('test', 'zid-a')];
  const wallets = [
    { vaultId: 'main', orchardFvk: 'uview1main', mainnet: true },
    { vaultId: 'test', orchardFvk: 'uviewtest1test', mainnet: false },
  ];
  const code = (viewingKey?: string) =>
    ({ zidPublicKey: 'zid-a', accountIndex: 0, ...(viewingKey ? { viewingKey } : {}) }) as never;

  it('a testnet code joins only the testnet wallet', () => {
    expect(mergeTargetFor(vaults, wallets, code('uviewtest1other'))?.id).toBe('test');
    expect(mergeTargetFor([vaults[0]!], wallets, code('uviewtest1other'))).toBe(undefined);
  });

  it('a mainnet or penumbra code never joins the testnet wallet', () => {
    expect(mergeTargetFor([vaults[1]!], wallets, code('uview1other'))).toBe(undefined);
    expect(mergeTargetFor([vaults[1]!], wallets, code())).toBe(undefined);
    expect(mergeTargetFor(vaults, wallets, code('uview1other'))?.id).toBe('main');
  });
});

describe('a testnet code is marked on its vault', () => {
  it('flags a testnet viewing key, never a mainnet one', async () => {
    const { buildZignerVault } = await import('./vault-ops');
    const build = (viewingKey: string) =>
      buildZignerVault('v', 'n', '', { viewingKey, accountIndex: 0, deviceId: 'd' }, ['zcash'])
        .insensitive;
    expect(build('uviewtest1abc')['zcashTestnet']).toBe(true);
    expect(build('uview1abc')['zcashTestnet']).toBeUndefined();
  });
});
