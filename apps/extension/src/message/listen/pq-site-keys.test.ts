/**
 * A site's falconed key: zafu_zid_pubkey binds it to the site's other keys
 * both ways (and the SDK's own check accepts exactly that), zafu_sign's `pq`
 * signs the sign-in with it beside the key that signed, and once a site was
 * given it, it stays given. Real falconed and MIKE wasm.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { hexToBytes } from '@noble/hashes/utils';
import { pqKeyAuthMessage } from '@zafu/pq';
import { SITE_FALCONED_SUITE, SITE_KEYS_SUITE, siteKeysVouched } from '@zafu/protocol';
import { checkFalconedKeys, verifyPqSignIn } from '@zafu/zid';
import { grantCapability } from '@repo/storage-chrome/origin';
import { localExtStorage } from '@repo/storage-chrome/local';
import { UserChoice } from '@repo/storage-chrome/records';

const PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

// read from the package (vitest runs from apps/extension)
const wasm = (pkg: string, file: string) =>
  readFileSync(resolve(process.cwd(), '../../packages', pkg, file));
vi.mock('@repo/falconed-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/falconed-wasm')>();
  return {
    ...m,
    default: () =>
      Promise.resolve(m.initSync({ module: wasm('falconed-wasm', 'falconed_wasm_bg.wasm') })),
  };
});
vi.mock('@repo/mike-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/mike-wasm')>();
  return {
    ...m,
    default: () => Promise.resolve(m.initSync({ module: wasm('mike-wasm', 'mike_wasm_bg.wasm') })),
  };
});
const pq = vi.hoisted(() => ({ on: true }));
vi.mock('../../state/mike', async importOriginal => ({
  ...(await importOriginal<typeof import('../../state/mike')>()),
  pqContactsOn: () => Promise.resolve(pq.on),
}));
const popup = vi.hoisted(() => vi.fn());
vi.mock('./unlocked-mnemonic', () => ({ unlockedMnemonic: async () => PHRASE }));
vi.mock('../../popup', () => ({ popup }));
vi.mock('../../side-panel-pref', () => ({ openPanelOnGesture: vi.fn() }));
vi.mock('../../needs-login', () => ({ throwIfNeedsLogin: async () => undefined }));
vi.mock('../../state/privacy', async importOriginal => ({
  ...(await importOriginal<typeof import('../../state/privacy')>()),
  isIdentityEnabledFromStorage: async () => true,
}));
vi.mock('../../state', () => ({
  useStore: {
    getState: () => ({
      keyRing: { selectedKeyInfo: { id: 'k' }, getMnemonic: async () => PHRASE },
    }),
  },
}));

const { encryptionMessageListener } = await import('./external-encryption');
const { signRequestListener } = await import('./sign-request');
const { SIGN_REQUEST_TYPE } = await import('./zafu-method-names');
const { signZid } = await import('../../state/identity');
const { exportSettings } = await import('../../state/settings-backup');
const falconedWasm = await import('@repo/falconed-wasm');
const { falconedReady } = await import('../../state/falconed');
const { falconedVerify } = falconedWasm;

const senderOf = (origin: string): chrome.runtime.MessageSender => ({
  tab: { id: 1 } as chrome.tabs.Tab,
  frameId: 0,
  documentId: 'doc-1',
  documentLifecycle: 'active',
  origin,
  url: `${origin}/`,
});

const pubkeyOf = async (origin: string): Promise<Record<string, string>> => {
  await grantCapability(origin, 'encrypt');
  return new Promise(done => {
    encryptionMessageListener({ type: 'zafu_zid_pubkey' }, senderOf(origin), done as never);
  });
};

const signIn = (origin: string, challengeHex: string): Promise<Record<string, any>> =>
  new Promise(done => {
    signRequestListener({ type: SIGN_REQUEST_TYPE, challengeHex }, senderOf(origin), done as never);
  });

const memoryPins = () => {
  const m = new Map<string, string>();
  return { get: (k: string) => m.get(k), set: (k: string, v: string) => void m.set(k, v) };
};

beforeEach(async () => {
  await falconedReady();
  pq.on = true;
  popup.mockReset();
  await localExtStorage.remove('zidPqSites');
  await localExtStorage.remove('zidPreferences');
  await localExtStorage.set('vaults', [
    { id: 'v1', type: 'mnemonic', name: 'w', createdAt: 0, encryptedData: '', salt: '' },
  ] as never);
  await localExtStorage.set('selectedVaultId', 'v1');
});

describe('zafu_zid_pubkey - the site falconed key', () => {
  it('is bound both ways, and the SDK check accepts the real response', async () => {
    const origin = 'https://pq.example';
    const r = await pubkeyOf(origin);
    expect(r['falconed']).toHaveLength(929 * 2);
    expect(r['mike']).toBeDefined();
    const vouched = pqKeyAuthMessage(SITE_KEYS_SUITE, origin, 0, siteKeysVouched(r as never));
    expect(
      falconedVerify(hexToBytes(r['falconed']!), vouched, hexToBytes(r['falconed_sig']!)),
    ).toBe(true);
    const bound = pqKeyAuthMessage(SITE_FALCONED_SUITE, origin, 0, hexToBytes(r['falconed']!));
    expect(ed25519.verify(r['falconed_bind']!, bound, r['pubkey']!)).toBe(true);

    const pins = memoryPins();
    expect(() => checkFalconedKeys(r as never, falconedWasm, pins)).not.toThrow();
    expect(pins.get(r['pubkey']!)).toBe(r['falconed']);
  });

  it('refuses bytes moved between fields, a dropped field, or another origin', async () => {
    const r = (await pubkeyOf('https://pq.example')) as Record<string, string | undefined>;
    const { mike, ...noMike } = r;
    const shifted = { ...noMike, ka: r['ka']! + mike! };
    for (const bad of [shifted, noMike, { ...r, origin: 'https://other.example' }]) {
      expect(() => checkFalconedKeys(bad as never, falconedWasm, memoryPins())).toThrow(
        /does not vouch/,
      );
    }
  });

  it('once given to a site, stays given with the experiment off; a new site gets none', async () => {
    const given = await pubkeyOf('https://given.example');
    pq.on = false;
    const again = await pubkeyOf('https://given.example');
    expect(again['falconed']).toBe(given['falconed']);
    expect(again['mike']).toBeUndefined();
    expect(() => checkFalconedKeys(again as never, falconedWasm, memoryPins())).not.toThrow();
    expect((await pubkeyOf('https://new.example'))['falconed']).toBeUndefined();
    // and the list is in the backup
    const backup = await exportSettings({} as never);
    expect(backup.prefs?.zidPqSites).toEqual(['https://given.example']);
  });
});

describe('zafu_sign - the post-quantum sign-in', () => {
  const challengeHex = 'deadbeef00112233';

  it('a remembered rotated site: pq signs with the advertised key, for this origin only', async () => {
    const origin = 'https://rotated.example';
    await localExtStorage.set('zidPreferences', {
      [origin]: { mode: 'site', rotation: 2, identity: 'default' },
    });
    await grantCapability(origin, 'sign_identity');
    const advertised = (await pubkeyOf(origin))['falconed']!;
    const res = await signIn(origin, challengeHex);
    expect(popup).not.toHaveBeenCalled();
    expect(res['success']).toBe(true);
    expect(res['pq'].falconedKey).toBe(advertised);
    const ok = (o: string, c = challengeHex) =>
      verifyPqSignIn(
        { origin: o, challengeHex: c, pq: res['pq'], pinned: advertised },
        falconedVerify,
      );
    expect(ok(origin)).toBe(true);
    expect(ok('https://evil.example')).toBe(false);
    expect(ok(origin, 'deadbeef00112234')).toBe(false);
    expect(
      verifyPqSignIn(
        { origin, challengeHex, pq: res['pq'], pinned: 'ab'.repeat(929) },
        falconedVerify,
      ),
    ).toBe(false);
  });

  it('a cross-site sign-in through the popup: pq beside the key the person signed with', async () => {
    const origin = 'https://cross.example';
    const pref = { mode: 'cross-site', rotation: 0, identity: 'default' } as const;
    await localExtStorage.set('zidPreferences', { [origin]: pref });
    const signed = signZid(PHRASE, origin, hexToBytes(challengeHex), pref);
    popup.mockResolvedValue({ choice: UserChoice.Approved, ...signed });
    const advertised = (await pubkeyOf(origin))['falconed']!;
    const res = await signIn(origin, challengeHex);
    expect(popup).toHaveBeenCalled();
    expect(res['pq'].falconedKey).toBe(advertised);
    expect(verifyPqSignIn({ origin, challengeHex, pq: res['pq'] }, falconedVerify)).toBe(true);
  });

  it('gives no pq when the popup signed with a key that is not this site key', async () => {
    const origin = 'https://other-key.example';
    const elsewhere = signZid(PHRASE, 'https://elsewhere.example', hexToBytes(challengeHex));
    popup.mockResolvedValue({ choice: UserChoice.Approved, ...elsewhere });
    const res = await signIn(origin, challengeHex);
    expect(res['success']).toBe(true);
    expect(res['pq']).toBeUndefined();
  });

  it('gives no pq to a site never given the key while the experiment is off', async () => {
    pq.on = false;
    const origin = 'https://off.example';
    await grantCapability(origin, 'sign_identity');
    const res = await signIn(origin, challengeHex);
    expect(res['success']).toBe(true);
    expect(res['pq']).toBeUndefined();
  });
});
