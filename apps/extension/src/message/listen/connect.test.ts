import { describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { x25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { pqKeyAuthMessage } from '@zafu/pq';
import { CONNECT_KA_MIKE_SUITE, CONNECT_KA_SUITE, CONNECT_MIKE_SUITE } from '@zafu/protocol';
import type { Contact } from '../../state/contacts';
import { pairId } from '../../people/protocol';
import { createConnectListener, friendsOf, verifiedPeer, type ConnectDeps } from './connect';

const APP = 'https://zk.poker';

const person = (origin = APP, mike?: string) => {
  const sk = ed25519.utils.randomPrivateKey();
  const ka = bytesToHex(x25519.getPublicKey(x25519.utils.randomPrivateKey()));
  const sig = (suite: string, key: string) =>
    bytesToHex(ed25519.sign(pqKeyAuthMessage(suite, origin, 0, Buffer.from(key, 'hex')), sk));
  return {
    pubkey: bytesToHex(ed25519.getPublicKey(sk)),
    ka,
    ka_sig: sig(CONNECT_KA_SUITE, ka),
    ...(mike
      ? {
          mike,
          mike_sig: sig(CONNECT_MIKE_SUITE, mike),
          ka_mike_sig: sig(CONNECT_KA_MIKE_SUITE, ka + mike),
        }
      : {}),
  };
};

const senderFor = (origin: string) =>
  ({
    tab: { id: 1 } as chrome.tabs.Tab,
    frameId: 0,
    documentId: 'doc-1',
    documentLifecycle: 'active',
    origin,
    url: `${origin}/index.html`,
  }) as chrome.runtime.MessageSender;

const contact = (id: string, origin: string, handle: string): Contact =>
  ({ id, name: id, addresses: [], createdAt: 0, introduced: { origin, handle, at: 0 } }) as Contact;

const call = (deps: ConnectDeps, req: unknown, origin = APP) =>
  new Promise<unknown>(resolve => createConnectListener(deps)(req, senderFor(origin), resolve));

const depsWith = (over: Partial<ConnectDeps> = {}): ConnectDeps => ({
  locked: async () => false,
  contacts: async () => [],
  pairRooms: async () => new Set(),
  ask: vi.fn(async () => undefined),
  say: vi.fn(async () => undefined),
  ...over,
});

describe('zafu_connect', () => {
  it('takes a peer whose key signs its KA key for this site', () => {
    const p = person();
    expect(verifiedPeer(APP, p)).toEqual(p);
  });

  it('takes a signed MIKE key along, and refuses the peer when it does not verify', () => {
    const p = person(APP, 'ab'.repeat(96));
    expect(verifiedPeer(APP, p)).toEqual(p);
    // swapped, unsigned, or half there: the whole peer is refused, never quietly X25519
    expect(verifiedPeer(APP, { ...p, mike: 'cd'.repeat(96) })).toBeUndefined();
    expect(verifiedPeer(APP, { ...p, mike_sig: undefined })).toBeUndefined();
    expect(verifiedPeer(APP, { ...p, ka_mike_sig: undefined })).toBeUndefined();
    expect(verifiedPeer(APP, { ...p, mike: 'ab'.repeat(80) })).toBeUndefined();
    // another person's MIKE key, signed by them, beside this ka: refused
    const other = person(APP, 'ef'.repeat(96));
    expect(verifiedPeer(APP, { ...p, mike: other.mike, mike_sig: other.mike_sig })).toBeUndefined();
  });

  it('an older zafu reads a new peer: ka_sig covers ka alone', () => {
    const p = person(APP, 'ab'.repeat(96));
    // what a zafu from before MIKE checks, and all it passes on
    const { pubkey, ka, ka_sig } = p;
    expect(
      ed25519.verify(
        ka_sig,
        pqKeyAuthMessage(CONNECT_KA_SUITE, APP, 0, Buffer.from(ka, 'hex')),
        pubkey,
      ),
    ).toBe(true);
    expect(verifiedPeer(APP, { pubkey, ka, ka_sig })).toEqual({ pubkey, ka, ka_sig });
  });

  it('refuses a swapped KA key, and a key signed for another site', () => {
    const p = person();
    expect(verifiedPeer(APP, { ...p, ka: person().ka })).toBeUndefined();
    expect(verifiedPeer(APP, person('https://other.app'))).toBeUndefined();
  });

  it('answers pending whatever the person said, so the app never learns a no', async () => {
    const deps = depsWith();
    expect(await call(deps, { type: 'zafu_connect', peer: person(), name: 'mira' })).toEqual({
      status: 'pending',
    });
    expect(deps.ask).toHaveBeenCalledOnce();
  });

  it('a friend already connected here is said so, without asking again', async () => {
    const p = person();
    const deps = depsWith({
      contacts: async () => [contact('c1', APP, p.pubkey)],
      pairRooms: async () => new Set([pairId('c1')]),
    });
    expect(await call(deps, { type: 'zafu_connect', peer: p })).toEqual({
      status: 'connected',
      handle: p.pubkey,
    });
    expect(deps.ask).not.toHaveBeenCalled();
  });
});

describe('zafu_friends', () => {
  it('lists only the people this site introduced who are connected', () => {
    const rooms = new Set([pairId('a'), pairId('c')]);
    const all = [
      contact('a', APP, 'h1'),
      contact('b', APP, 'h2'),
      contact('c', 'https://other.app', 'h3'),
    ];
    expect(friendsOf(all, APP, rooms).map(f => f.handle)).toEqual(['h1']);
  });

  it('says nothing while locked', async () => {
    expect(
      await call(depsWith({ locked: async () => true }), { type: 'zafu_friends' }),
    ).toMatchObject({
      code: 'not_available',
    });
  });
});

describe('zafu_invite_friend', () => {
  it("puts a line into the friend's room, said as from this site", async () => {
    const deps = depsWith({
      contacts: async () => [contact('a', APP, 'h1')],
      pairRooms: async () => new Set([pairId('a')]),
    });
    expect(
      await call(deps, {
        type: 'zafu_invite_friend',
        handle: 'h1',
        text: 'table 7-fern-dusk',
        path: '/t/7',
      }),
    ).toEqual({ sent: true });
    expect(deps.say).toHaveBeenCalledWith(pairId('a'), 'table 7-fern-dusk · https://zk.poker/t/7');
  });

  it('refuses someone this site did not introduce', async () => {
    const deps = depsWith({
      contacts: async () => [contact('a', 'https://other.app', 'h1')],
      pairRooms: async () => new Set([pairId('a')]),
    });
    expect(
      await call(deps, { type: 'zafu_invite_friend', handle: 'h1', text: 'hi' }),
    ).toMatchObject({
      code: 'invalid_request',
    });
    expect(deps.say).not.toHaveBeenCalled();
  });

  it('finds merged cross-site friends whose secondary site lives in contact.sites', async () => {
    const hexHandle = 'ab'.repeat(32);
    const merged: Contact = {
      ...contact('a', 'https://other.app', 'cd'.repeat(32)),
      sites: [{ site: 'zk.poker', handle: hexHandle, name: 'ace' }],
    };
    const deps = depsWith({
      contacts: async () => [merged],
      pairRooms: async () => new Set([pairId('a')]),
    });
    expect(await call(deps, { type: 'zafu_friends' })).toEqual({
      friends: [{ handle: hexHandle, name: 'ace' }],
    });
  });
});
