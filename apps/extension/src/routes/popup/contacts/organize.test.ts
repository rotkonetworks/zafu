import { describe, expect, it } from 'vitest';
import {
  mergeContactRecords,
  normalizeGroups,
  normalizeSite,
  pickMergeOrder,
  type Contact,
} from '../../../state/contacts';
import { buildDiscoveryPeers, isDiscoverableOn } from '../../../state/contact-discovery';
import { contactPubkey } from '../pick-contacts';
import type { PeopleRoom } from '../../../people/vault';
import {
  allContactIdentities,
  allContactSites,
  allGroups,
  contactSites,
  contactTier,
  filterContacts,
  groupContactsIntoSections,
  pendingInvitesOf,
} from './organize';

const W = 'w1';
const makeContact = (overrides: Partial<Contact> & { id: string; name: string }): Contact => ({
  createdAt: 1000,
  addresses: [],
  ...overrides,
});

const mutual = (id: string, name: string, extra: Partial<Contact> = {}): Contact =>
  makeContact({
    id,
    name,
    zid: 'aa'.repeat(32),
    pairKa: 'bb'.repeat(32),
    rel: { walletId: W, gen: 0, j: 1 },
    ...extra,
  });

describe('contact organization', () => {
  const alice = mutual('a', 'alice', {
    favorite: true,
    groups: ['poker', 'friends'],
    introduced: { origin: 'https://poker.rotko.net', handle: 'pk1', at: 10, name: 'ace' },
    sites: [{ site: 'github.com', handle: '@alice' }],
  });
  const bob = mutual('b', 'bob', {
    rel: { walletId: W, gen: 1, j: 2 },
    groups: ['work'],
    sites: [{ site: 'poker.rotko.net', handle: 'pk2' }],
  });
  const carol = makeContact({
    id: 'c',
    name: 'carol',
    notes: 'hardware store',
    addresses: [{ id: 'a1', network: 'zcash', address: 'u1carol' }],
  });
  const all = [carol, bob, alice];
  const pins = [{ index: 1, label: 'poker', createdAt: 1 }];

  it('classifies mutual friends, one-way cards, and address-only contacts', () => {
    expect(contactTier(alice, W)).toBe('friend');
    expect(contactTier(makeContact({ id: 'x', name: 'x', zid: '11'.repeat(32) }), W)).toBe(
      'waiting',
    );
    expect(contactTier(carol, W)).toBe('address');
  });

  it('builds Steam-style people sections: pinned, friends, saved addresses', () => {
    const sections = groupContactsIntoSections(all, 'people', { walletId: W, pins });
    expect(sections.map(s => [s.id, s.contacts.map(c => c.name)])).toEqual([
      ['pinned', ['alice']],
      ['friends', ['bob']],
      ['addresses', ['carol']],
    ]);
  });

  it('groups by custom categories with ungrouped last', () => {
    const sections = groupContactsIntoSections(all, 'groups', { walletId: W, pins });
    expect(sections.map(s => [s.title, s.contacts.map(c => c.name)])).toEqual([
      ['friends', ['alice']],
      ['poker', ['alice']],
      ['work', ['bob']],
      ['ungrouped', ['carol']],
    ]);
  });

  it('groups by your identities using pin labels', () => {
    const sections = groupContactsIntoSections(all, 'identities', { walletId: W, pins });
    expect(sections.map(s => [s.title, s.contacts.map(c => c.name)])).toEqual([
      ['personal', ['alice']],
      ['poker', ['bob']],
      ['no identity linked', ['carol']],
    ]);
    expect(allContactIdentities(all, pins, 0)).toEqual([
      { gen: 0, label: 'personal', count: 1 },
      { gen: 1, label: 'poker', count: 1 },
    ]);
  });

  it('groups by linked sites and puts unlinked contacts under direct', () => {
    const sections = groupContactsIntoSections(all, 'sites', { walletId: W, pins });
    expect(sections.map(s => [s.title, s.contacts.map(c => c.name)])).toEqual([
      ['github.com', ['alice']],
      ['poker.rotko.net', ['alice', 'bob']],
      ['direct', ['carol']],
    ]);
    expect(allContactSites(all)).toEqual(['github.com', 'poker.rotko.net']);
    expect(allGroups(all)).toEqual(['friends', 'poker', 'work']);
  });

  it('filters by query across name, tags, sites, handles, notes, and addresses', () => {
    expect(filterContacts(all, { query: 'github' }).map(c => c.name)).toEqual(['alice']);
    expect(filterContacts(all, { query: '@alice' }).map(c => c.name)).toEqual(['alice']);
    expect(filterContacts(all, { query: 'work' }).map(c => c.name)).toEqual(['bob']);
    expect(filterContacts(all, { query: 'hardware' }).map(c => c.name)).toEqual(['carol']);
    expect(filterContacts(all, { query: 'u1carol' }).map(c => c.name)).toEqual(['carol']);
    expect(filterContacts(all, { identityGen: 1 }).map(c => c.name)).toEqual(['bob']);
    expect(filterContacts(all, { site: 'https://poker.rotko.net/' }).map(c => c.name)).toEqual([
      'bob',
      'alice',
    ]);
  });

  it('collects pending outbound cards (answers first) and site introductions', () => {
    const base = {
      walletId: W,
      appScope: 'zafu-pair-v1',
      secret: '00'.repeat(32),
      size: 4096,
      relay: 'https://relay.zafu.pro',
      signer: { gen: 0, j: 1 },
      joined: true,
      createdAt: 1,
    };
    const rooms: PeopleRoom[] = [
      {
        ...base,
        id: 'c:waiting',
        kind: 'card',
        name: '',
        card: { bytes: '', mine: true, contactId: 'p1', shown: 100, copied: 200, state: 'waiting' },
      },
      {
        ...base,
        id: 'i:poker',
        kind: 'connect',
        name: 'dave',
        connect: {
          origin: 'https://poker.rotko.net',
          peer: 'ff'.repeat(32),
          role: 'answer',
          contactId: 'p2',
          state: 'waiting',
          at: 300,
        },
      },
      {
        ...base,
        id: 'c:answered',
        kind: 'card',
        name: '',
        card: {
          bytes: '',
          mine: true,
          contactId: 'p3',
          shown: 50,
          state: 'waiting',
          answers: [{ b64: 'x', via: 'relay', sealed: true, at: 150 }],
        },
      },
    ];
    const pending = pendingInvitesOf(rooms);
    expect(pending.map(p => [p.kind, p.roomId])).toEqual([
      ['card', 'c:answered'],
      ['connect', 'i:poker'],
      ['card', 'c:waiting'],
    ]);
  });
});

describe('merging contacts and cross-site identities', () => {
  it('merges addresses, sites, groups, notes, and preserves both site introductions', () => {
    const a = mutual('a', 'alice', {
      groups: ['poker'],
      notes: 'met at table 1',
      introduced: { origin: 'https://poker.rotko.net', handle: 'h1', at: 10, name: 'ace' },
      addresses: [{ id: '1', network: 'zcash', address: 'u1alice' }],
    });
    const b = makeContact({
      id: 'b',
      name: 'alice alt',
      favorite: true,
      groups: ['work', 'Poker'],
      notes: 'also on github',
      website: 'alice.dev',
      introduced: { origin: 'https://chat.example', handle: 'h2', at: 20, name: 'ali' },
      sites: [{ site: 'https://github.com/', handle: '@alice' }],
      addresses: [
        { id: '2', network: 'zcash', address: 'u1alice' },
        { id: '3', network: 'ethereum', address: '0xabc' },
      ],
    });
    const order = pickMergeOrder(b, a, W);
    expect(order.keep.id).toBe('a');
    expect(order.drop.id).toBe('b');
    expect(order.bothMutual).toBe(false);

    const merged = mergeContactRecords(order.keep, order.drop);
    expect(merged.id).toBe('a');
    expect(merged.favorite).toBe(true);
    expect(merged.website).toBe('alice.dev');
    expect(merged.groups).toEqual(['poker', 'work']);
    expect(merged.notes).toBe('met at table 1\nalso on github');
    expect(merged.addresses.map(x => x.address)).toEqual(['u1alice', '0xabc']);
    expect(contactSites(merged).map(s => [s.site, s.handle])).toEqual([
      ['poker.rotko.net', 'h1'],
      ['github.com', '@alice'],
      ['chat.example', 'h2'],
    ]);
  });

  it('normalizes sites and groups cleanly', () => {
    expect(normalizeSite('https://Poker.Rotko.Net/room/1')).toBe('poker.rotko.net');
    expect(normalizeGroups([' Poker ', 'work', 'poker', ''])).toEqual(['poker', 'work']);
  });
});

describe('per-contact and per-site discovery opt-out', () => {
  it('excludes hidden contacts and per-site blocked contacts from discovery peers', () => {
    const visible = mutual('v', 'visible');
    const hidden = mutual('h', 'hidden', { discoveryHidden: true });
    const siteBlocked = mutual('b', 'blocked', { discoveryBlockedSites: ['poker.rotko.net'] });

    expect(isDiscoverableOn(visible, 'https://poker.rotko.net')).toBe(true);
    expect(isDiscoverableOn(hidden, 'https://poker.rotko.net')).toBe(false);
    expect(isDiscoverableOn(siteBlocked, 'https://poker.rotko.net')).toBe(false);
    expect(isDiscoverableOn(siteBlocked, 'https://chat.example')).toBe(true);

    const secret = new Uint8Array(32).fill(7);
    const secrets = new Map(
      [visible, hidden, siteBlocked].map(c => [
        c.id,
        { secret, myPubHex: '11'.repeat(32), friendPubHex: '22'.repeat(32) },
      ]),
    );
    expect(
      buildDiscoveryPeers([visible, hidden, siteBlocked], 'https://poker.rotko.net', secrets),
    ).toHaveLength(1);
    expect(
      buildDiscoveryPeers([visible, hidden, siteBlocked], 'https://chat.example', secrets),
    ).toHaveLength(2);
  });

  it('contactPubkey anchors on zid before mutable payment addresses', () => {
    const withZid = makeContact({
      id: 'a',
      name: 'alice',
      zid: 'ff'.repeat(32),
      addresses: [{ id: '1', network: 'zcash', address: 'u1alice' }],
    });
    const addrOnly = makeContact({
      id: 'b',
      name: 'bob',
      addresses: [{ id: '2', network: 'zcash', address: 'u1bob' }],
    });
    expect(contactPubkey(withZid)).toBe('ff'.repeat(32));
    expect(contactPubkey(addrOnly)).toBe('u1bob');
  });
});
