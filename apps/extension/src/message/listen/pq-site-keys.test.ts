/**
 * A site's falconed key (post-quantum contacts on): zafu_zid_pubkey binds it
 * to the site's other keys both ways, and zafu_sign's `pq` signs the sign-in
 * with it so a relying party that pinned it can require it. Real falconed wasm.
 *
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { hexToBytes } from '@noble/hashes/utils';
import { pqKeyAuthMessage } from '@zafu/pq';
import { SITE_FALCONED_SUITE, SITE_KEYS_SUITE } from '@zafu/protocol';
import { verifyPqSignIn } from '@zafu/zid';
import { grantCapability } from '@repo/storage-chrome/origin';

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
vi.mock('../../state/mike', async importOriginal => ({
  ...(await importOriginal<typeof import('../../state/mike')>()),
  pqContactsOn: () => Promise.resolve(true),
}));
vi.mock('./unlocked-mnemonic', () => ({ unlockedMnemonic: async () => PHRASE }));
vi.mock('../../popup', () => ({ popup: vi.fn() }));
vi.mock('../../side-panel-pref', () => ({ openPanelOnGesture: vi.fn() }));
vi.mock('../../needs-login', () => ({ throwIfNeedsLogin: async () => undefined }));
vi.mock('../../state/privacy', () => ({ isIdentityEnabledFromStorage: async () => true }));
vi.mock('../../state', () => ({
  useStore: {
    getState: () => ({
      keyRing: { selectedKeyInfo: { id: 'k' }, getMnemonic: async () => PHRASE },
    }),
  },
}));

const { encryptionMessageListener } = await import('./external-encryption');
const { pqSignIn } = await import('./sign-request');
const { falconedVerify } = await import('@repo/falconed-wasm');
const { falconedReady } = await import('../../state/falconed');

const call = (req: unknown, origin: string): Promise<Record<string, string>> =>
  new Promise(resolve => {
    encryptionMessageListener(
      req,
      {
        tab: { id: 1 } as chrome.tabs.Tab,
        frameId: 0,
        documentId: 'doc-1',
        documentLifecycle: 'active',
        origin,
        url: `${origin}/`,
      },
      resolve as never,
    );
  });

describe('a site falconed key', () => {
  it('zafu_zid_pubkey binds it to the site keys both ways', async () => {
    await falconedReady();
    const origin = 'https://pq.example';
    await grantCapability(origin, 'encrypt');
    const r = await call({ type: 'zafu_zid_pubkey' }, origin);
    expect(r['falconed']).toHaveLength(929 * 2);
    const keys = hexToBytes(r['pubkey']! + r['pq_pubkey']! + r['ka']! + r['mike']!);
    const vouched = pqKeyAuthMessage(SITE_KEYS_SUITE, origin, 0, keys);
    expect(
      falconedVerify(hexToBytes(r['falconed']!), vouched, hexToBytes(r['falconed_sig']!)),
    ).toBe(true);
    // another origin, or another key set, does not verify
    expect(
      falconedVerify(
        hexToBytes(r['falconed']!),
        pqKeyAuthMessage(SITE_KEYS_SUITE, 'https://other.example', 0, keys),
        hexToBytes(r['falconed_sig']!),
      ),
    ).toBe(false);
    const bound = pqKeyAuthMessage(SITE_FALCONED_SUITE, origin, 0, hexToBytes(r['falconed']!));
    expect(ed25519.verify(r['falconed_bind']!, bound, r['pubkey']!)).toBe(true);
  });

  it("zafu_sign's pq signs the sign-in with that same key, for this origin only", async () => {
    await falconedReady();
    const origin = 'https://pq.example';
    await grantCapability(origin, 'encrypt');
    const advertised = (await call({ type: 'zafu_zid_pubkey' }, origin))['falconed']!;
    const challengeHex = 'deadbeef00112233';
    const pq = (await pqSignIn(origin, challengeHex))!;
    expect(pq.falconedKey).toBe(advertised);
    const ok = (o: string, pinned?: string) =>
      verifyPqSignIn({ origin: o, challengeHex, pq, pinned }, falconedVerify);
    expect(ok(origin)).toBe(true);
    expect(ok(origin, advertised)).toBe(true);
    // replayed to another site, or under a key other than the pinned one: no
    expect(ok('https://evil.example')).toBe(false);
    expect(ok(origin, 'ab'.repeat(929))).toBe(false);
    expect(verifyPqSignIn({ origin, challengeHex: 'deadbeef00112234', pq }, falconedVerify)).toBe(
      false,
    );
  });
});
