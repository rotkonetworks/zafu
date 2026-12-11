import { describe, expect, it, vi } from 'vitest';
import { pairId, reachablePeople } from '../../people/protocol';
import type { PeopleRoom } from '../../people/vault';
import {
  createInviteContactsListener,
  inviteContactsResultListener,
  inviteMax,
  invitePath,
  inviteText,
  MAX_TEXT,
  type InviteContactsDeps,
} from './invite-contacts';

// the rate limit is per site and shared, so every test speaks as its own site
let n = 0;
const nextSite = () => `https://${++n}.tee.rotko.net`;

const senderFor = (origin: string, over: Partial<chrome.runtime.MessageSender> = {}) =>
  ({
    tab: { id: 1 } as chrome.tabs.Tab,
    frameId: 0,
    documentId: 'doc-1',
    documentLifecycle: 'active',
    origin,
    url: `${origin}/index.html`,
    ...over,
  }) as chrome.runtime.MessageSender;

const depsWith = (over: Partial<InviteContactsDeps> = {}): InviteContactsDeps => ({
  locked: async () => false,
  reachable: async () => new Set(['mira', 'tuomas']),
  pick: vi.fn(async () => ['mira', 'tuomas']),
  say: vi.fn(async () => undefined),
  ...over,
});

const call = (
  deps: InviteContactsDeps,
  req: unknown,
  sender: chrome.runtime.MessageSender = senderFor(nextSite()),
) => new Promise<unknown>(resolve => createInviteContactsListener(deps)(req, sender, resolve));

const invite = (over: Record<string, unknown> = {}) => ({
  type: 'zafu_invite_contacts',
  text: 'join the family enclave',
  path: '/join/7-fern-dusk',
  ...over,
});

describe('zafu_invite_contacts', () => {
  it('answers only a count, and the line names the attested origin, not one the message gives', async () => {
    const site = nextSite();
    const deps = depsWith();
    const res = await call(
      deps,
      invite({ origin: 'https://evil.example', appOrigin: 'https://evil.example' }),
      senderFor(site),
    );
    expect(res).toEqual({ sent: 2 });
    expect(deps.pick).toHaveBeenCalledWith({
      origin: site,
      text: 'join the family enclave',
      path: '/join/7-fern-dusk',
      max: 10,
    });
    expect(deps.say).toHaveBeenCalledWith(
      pairId('mira'),
      `join the family enclave · ${site}/join/7-fern-dusk`,
    );
    expect(deps.say).toHaveBeenCalledTimes(2);
  });

  it('delivers only to people it can reach, once each, never past max', async () => {
    const deps = depsWith({
      reachable: async () => new Set(['mira', 'tuomas', 'aino']),
      pick: async () => ['mira', 'mira', 'stranger', 'tuomas', 'aino'],
    });
    expect(await call(deps, invite({ max: 2 }))).toEqual({ sent: 2 });
    expect(vi.mocked(deps.say).mock.calls.map(c => c[0])).toEqual([
      pairId('mira'),
      pairId('tuomas'),
    ]);
  });

  it('counts only the rooms the line reached', async () => {
    const deps = depsWith({
      say: async roomId => {
        if (roomId === pairId('tuomas')) {
          throw new Error('the relay is off');
        }
      },
    });
    expect(await call(deps, invite())).toEqual({ sent: 1 });
  });

  it('not now is denied, and nothing is sent', async () => {
    const deps = depsWith({ pick: async () => undefined });
    expect(await call(deps, invite())).toEqual({ error: 'denied', code: 'denied' });
    expect(deps.say).not.toHaveBeenCalled();
  });

  it('a locked wallet is locked, before any window opens', async () => {
    const deps = depsWith({ locked: async () => true });
    expect(await call(deps, invite())).toMatchObject({ code: 'locked' });
    expect(deps.pick).not.toHaveBeenCalled();
  });

  it('a frame that is not the top https page is denied without a window', async () => {
    const deps = depsWith();
    expect(await call(deps, invite(), senderFor(nextSite(), { frameId: 3 }))).toEqual({
      error: 'denied',
      code: 'denied',
    });
    expect(deps.pick).not.toHaveBeenCalled();
  });

  it.each([
    ['a path to another host', { path: '//evil.example/x' }],
    ['a full url as path', { path: 'https://evil.example/x' }],
    ['a relative path', { path: 'join' }],
    ['a payment link as path', { path: '/zcash:t1abc?amount=9' }],
    ['a text with a payment link', { text: 'pay zcash:t1abc?amount=9' }],
    ['a text too long', { text: 'a'.repeat(MAX_TEXT + 1) }],
    ['a max of zero', { max: 0 }],
  ])('refuses %s as invalid_request, without a window', async (_, over) => {
    const deps = depsWith();
    expect(await call(deps, invite(over))).toMatchObject({ code: 'invalid_request' });
    expect(deps.pick).not.toHaveBeenCalled();
  });

  it('is rate limited per site', async () => {
    const site = nextSite();
    const deps = depsWith({ pick: async () => undefined });
    const answers = [];
    for (let i = 0; i < 21; i++) {
      answers.push(await call(deps, invite(), senderFor(site)));
    }
    expect(answers.at(-1)).toMatchObject({ code: 'rate_limited' });
  });

  it('leaves other messages to other listeners', () => {
    const listener = createInviteContactsListener(depsWith());
    expect(listener({ type: 'zafu_invite_friend' }, senderFor(nextSite()), vi.fn())).toBe(false);
  });
});

describe('invite fields', () => {
  const site = 'https://09396cbf.tee.rotko.net';

  it('a path stays on the site, or is refused', () => {
    expect(invitePath(site, undefined)).toBe('');
    expect(invitePath(site, '/join/7?k=v#x')).toBe('/join/7?k=v#x');
    for (const bad of [
      '',
      'join',
      '//evil.example',
      '/a//b',
      '/\\evil.example',
      '/a b',
      '/a"b',
      '/ZCASH:t1abc',
      '/x?go=zafu:swap',
    ]) {
      expect(invitePath(site, bad), bad).toBeUndefined();
    }
  });

  it('a line is one plain line, without links', () => {
    expect(inviteText('  join\nthe‮ enclave ')).toBe('join the enclave');
    expect(inviteText('open zafu:swap')).toBeUndefined();
    expect(inviteText('see https://x.example')).toBeUndefined();
    expect(inviteText('   ')).toBeUndefined();
    expect(inviteText(7)).toBeUndefined();
  });

  it('max defaults to 10 and is held to 50', () => {
    expect(inviteMax(undefined)).toBe(10);
    expect(inviteMax(500)).toBe(50);
    expect(inviteMax(1.5)).toBeUndefined();
    expect(inviteMax('3')).toBeUndefined();
  });
});

describe('reachablePeople', () => {
  const room = (personId: string, over: Partial<PeopleRoom> = {}): PeopleRoom =>
    ({
      id: pairId(personId),
      walletId: 'w1',
      kind: 'pair',
      joined: true,
      pair: { personId, peer: 'zid' },
      ...over,
    }) as PeopleRoom;

  it('is the people with a joined pair room in this wallet, and no one else', () => {
    const rooms = [
      room('mira'),
      room('aino', { walletId: 'w2' }),
      room('tuomas', { joined: false }),
      room('eero', { pair: { personId: 'eero', peer: 'zid', waiting: true } }),
      { ...room('group'), kind: 'group', pair: undefined } as PeopleRoom,
    ];
    expect([...reachablePeople(rooms, 'w1')]).toEqual(['mira']);
    expect(reachablePeople(rooms, undefined).size).toBe(0);
  });
});

describe('zafu_invite_contacts_result', () => {
  it('is taken only from zafu itself', () => {
    expect(
      inviteContactsResultListener(
        { type: 'zafu_invite_contacts_result', requestId: 'r', ids: ['mira'] },
        senderFor(nextSite()),
        vi.fn(),
      ),
    ).toBe(false);
  });
});
