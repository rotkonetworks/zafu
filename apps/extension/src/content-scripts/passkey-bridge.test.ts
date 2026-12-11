/**
 * The page writes every byte of a passkey request. Before this fix the bridge
 * spread the page's payload after `type`, so a page could name any handler
 * (`ZafuKeplr`, an approval result) and speak for any origin. These tests pin
 * that the bridge sets `type` itself and forwards only the fields each kind uses.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  passkeyMessage,
  passkeyPageResult,
  promptCooldown,
  recentHand,
  PASSKEY_ASK_WINDOW_MS,
} from './passkey-wire';

const sendMessage = chrome.runtime.sendMessage as unknown as ReturnType<typeof vi.fn>;

const site = { origin: window.location.origin, granted: ['passkey'], denied: [], grantedAt: 0 };
/** the mock storage fires no change events: hand the bridge's listener the change */
const store = async (modes: unknown, sites: unknown) => {
  await chrome.storage.local.set({ capabilityModes: modes, knownSites: sites });
  const onChanged = chrome.storage.onChanged.addListener as unknown as ReturnType<typeof vi.fn>;
  for (const [listener] of onChanged.mock.calls) {
    (listener as (c: Record<string, unknown>, area: string) => void)(
      { capabilityModes: {}, knownSites: {} },
      'local',
    );
  }
};

beforeAll(async () => {
  await store({ passkey: 'enabled' }, [site]);
  await import('./passkey-bridge');
});

/** the bridge reads the switch from storage before it relays */
const settle = () => new Promise(r => setTimeout(r, 0));

const clicked = (isActive: boolean) =>
  Object.defineProperty(navigator, 'userActivation', { value: { isActive }, configurable: true });

beforeEach(() => {
  sendMessage.mockClear();
  clicked(true);
});

/** what a hostile page posts: a valid passkey kind wrapping a Keplr request */
const hostile = (kind: string) => ({
  channel: 'zafu-passkey',
  direction: 'request',
  id: `req-${kind}`,
  kind,
  payload: {
    rpId: 'evil.example',
    challenge: 'aa',
    clientDataHash: 'bb',
    type: 'ZafuKeplr',
    method: 'getKey',
    params: { chainId: 'osmosis-1' },
    origin: 'https://app.skip.build',
    requestId: 'r',
    result: { approved: true },
  },
});

const pagePosts = (data: unknown): void => {
  const ev = new MessageEvent('message', { data });
  Object.defineProperty(ev, 'source', { value: window });
  window.dispatchEvent(ev);
};

describe('passkey bridge', () => {
  it.each(['get', 'create'])(
    'a %s payload carrying `type` reaches only the passkey handler',
    async kind => {
      pagePosts(hostile(kind));
      await settle();
      expect(sendMessage).toHaveBeenCalledTimes(1);
      const sent = sendMessage.mock.calls[0]![0] as Record<string, unknown>;
      expect(sent['type']).toBe(kind === 'get' ? 'zafu_passkey_get' : 'zafu_passkey_create');
      for (const smuggled of ['method', 'params', 'origin', 'requestId', 'result']) {
        expect(sent).not.toHaveProperty(smuggled);
      }
    },
  );

  it("a page's first sign-in needs no click on it; the next does, and making a passkey always does", async () => {
    // the login page a redirect lands on asks as it loads: the click was on the page before
    clicked(false);
    pagePosts(hostile('create'));
    await settle();
    expect(sendMessage).not.toHaveBeenCalled();
    pagePosts(hostile('get'));
    await settle();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    pagePosts(hostile('get'));
    await settle();
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('never wakes zafu while passkeys are off, or for a sign-in it holds no passkey for', async () => {
    await store({ passkey: 'disabled' }, [site]);
    await settle();
    pagePosts(hostile('create'));
    pagePosts(hostile('get'));
    await settle();
    expect(sendMessage).not.toHaveBeenCalled();

    await store({ passkey: 'enabled' }, []);
    await settle();
    pagePosts(hostile('get'));
    await settle();
    expect(sendMessage).not.toHaveBeenCalled();
    pagePosts(hostile('create'));
    await settle();
    expect(sendMessage).toHaveBeenCalledTimes(1);

    await store({ passkey: 'enabled' }, [site]);
    await settle();
  });

  it("a page's own synthetic click does not count as the person's hand", () => {
    // (this page's one sign-in without a click was used by the test above)
    clicked(false);
    window.dispatchEvent(new PointerEvent('pointerdown'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    pagePosts(hostile('get'));
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('drops a kind it does not relay', () => {
    pagePosts({ ...hostile('get'), kind: 'ZafuKeplr' });
    pagePosts({ ...hostile('get'), kind: 'toString' });
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

describe('passkeyPageResult', () => {
  it("gives the page a fixed refusal, never the worker's own words", () => {
    expect(
      passkeyPageResult({ success: false, error: 'failed to decrypt vault', code: 'failed' }),
    ).toEqual({ success: false, code: 'failed' });
    expect(passkeyPageResult({ success: false, error: 'rpId does not match origin' })).toEqual({
      success: false,
    });
    expect(passkeyPageResult({ success: false, error: 'x', code: 'no-wallet' })).toEqual({
      success: false,
    });
    // the window-closed sweep's shape
    expect(passkeyPageResult({ success: false, error: 'cancelled', cancelled: true })).toEqual({
      success: false,
      code: 'cancelled',
    });
    expect(passkeyPageResult(undefined)).toBeUndefined();
  });

  it('passes only the credential fields on success', () => {
    expect(
      passkeyPageResult({ success: true, credentialId: 'ab', signature: 'cd', secret: 'x' }),
    ).toEqual({ success: true, credentialId: 'ab', signature: 'cd' });
  });
});

describe('promptCooldown', () => {
  it('waits 30 s after not now, then twice as long, and resets after a sign-in', () => {
    const c = promptCooldown();
    expect(c.quiet(0)).toBe(false);
    c.after({ success: false, code: 'denied' }, 0);
    expect(c.quiet(29_999)).toBe(true);
    expect(c.quiet(30_000)).toBe(false);
    c.after({ success: false, code: 'cancelled' }, 30_000);
    expect(c.quiet(89_999)).toBe(true);
    expect(c.quiet(90_000)).toBe(false);
    c.after({ success: true }, 90_000);
    c.after({ success: false, code: 'denied' }, 100_000);
    expect(c.quiet(130_000)).toBe(false);
  });

  it('a sign-in that goes through lifts a wait already running', () => {
    const c = promptCooldown();
    c.after({ success: false, code: 'denied' }, 0);
    c.after({ success: true }, 1_000);
    expect(c.quiet(1_001)).toBe(false);
  });

  it("the person's own click after a not now ends the wait; the page asking again alone does not", () => {
    const c = promptCooldown();
    // the password prompt dismissed at 10 s, after the click at 5 s that asked
    c.after({ success: false, code: 'cancelled' }, 10_000);
    expect(c.quiet(12_000, 5_000)).toBe(true);
    // a new click at 15 s: the next ask is theirs, not the page looping
    expect(c.quiet(16_000, 15_000)).toBe(false);
  });

  it('does not wait after a refusal the person never saw', () => {
    const c = promptCooldown();
    c.after({ success: false }, 0);
    c.after(undefined, 0);
    c.after({ success: false, code: 'failed' }, 0);
    expect(c.quiet(1)).toBe(false);
  });
});

describe('passkeyMessage', () => {
  it('refuses malformed fields instead of forwarding them', () => {
    expect(passkeyMessage('get', { rpId: 'a.example', clientDataHash: 'zz' })).toBeUndefined();
    expect(passkeyMessage('get', { rpId: 1, clientDataHash: 'aa' })).toBeUndefined();
    expect(
      passkeyMessage('get', { rpId: 'a.example', clientDataHash: 'aa', prfSalts: 'x' }),
    ).toBeUndefined();
    expect(
      passkeyMessage('create', { rpId: 'a.example', challenge: 'aa', prfRequested: 'yes' }),
    ).toBeUndefined();
  });

  it('keeps the fields the handlers read', () => {
    expect(
      passkeyMessage('get', {
        rpId: 'a.example',
        challenge: 'ccdd',
        clientDataHash: 'aabb',
        prfSalts: { first: '01' },
        allowCredentials: [{ id: 'cc', type: 'public-key' }],
      }),
    ).toEqual({
      type: 'zafu_passkey_get',
      rpId: 'a.example',
      challenge: 'ccdd',
      clientDataHash: 'aabb',
      prfSalts: { first: '01' },
      allowCredentials: [{ id: 'cc', type: 'public-key' }],
      // the site said nothing: the spec's default
      userVerification: 'preferred',
    });
  });

  it('carries what the site asks of user verification, and nothing it made up', () => {
    const get = (userVerification: unknown) =>
      passkeyMessage('get', {
        rpId: 'a.example',
        challenge: 'ccdd',
        clientDataHash: 'aabb',
        userVerification,
      })?.['userVerification'];
    expect(get('required')).toBe('required');
    expect(get('discouraged')).toBe('discouraged');
    expect(get('always-skip')).toBe('preferred');
  });
});

describe('recentHand', () => {
  it('a click a few seconds before the request still counts (the site fetched its challenge first)', () => {
    const h = recentHand();
    h.saw(1_000);
    expect(h.asked(1_000 + 20_000, false)).toBe(true);
  });

  it('counts for a minute, not longer', () => {
    const h = recentHand();
    h.saw(1_000);
    expect(h.asked(1_000 + PASSKEY_ASK_WINDOW_MS, false)).toBe(true);
    expect(h.asked(1_000 + PASSKEY_ASK_WINDOW_MS + 1, false)).toBe(false);
  });

  it('with no hand at all, only the browser saying so counts', () => {
    const h = recentHand();
    expect(h.asked(5_000, false)).toBe(false);
    expect(h.asked(5_000, undefined)).toBe(false);
    expect(h.asked(5_000, true)).toBe(true);
  });
});
