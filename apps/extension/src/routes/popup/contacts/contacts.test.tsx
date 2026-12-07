import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Contact } from '../../../state/contacts';
import type { PeopleRoom } from '../../../people/vault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navigate = vi.fn();
let params = new URLSearchParams();
const setParams = vi.fn();
let contacts: Contact[] = [];
let rooms: PeopleRoom[] = [];
const toggleFavorite = vi.fn(async (id: string) => {
  contacts = contacts.map(c => (c.id === id ? { ...c, favorite: !c.favorite } : c));
});
const updateContact = vi.fn(async () => undefined);
const mergeContacts = vi.fn(async () => undefined);
const store = {
  keyRing: {
    keyInfos: [{ id: 'w1', type: 'mnemonic', name: 'main', insensitive: {} }],
    selectedKeyInfo: { id: 'w1', type: 'mnemonic', name: 'main', insensitive: {} },
    activeNetwork: 'zcash',
  },
  contacts: {
    get contacts() {
      return contacts;
    },
    toggleFavorite,
    updateContact,
    mergeContacts,
    addContact: vi.fn(),
    addAddress: vi.fn(),
    removeAddress: vi.fn(),
    removeContact: vi.fn(),
  },
};

vi.mock('../../../state', () => ({
  useStore: (selector?: (s: typeof store) => unknown) => (selector ? selector(store) : store),
}));
vi.mock('../../../people/client', () => ({
  useMyRooms: () => rooms,
  peopleCall: vi.fn(async () => ({ ok: true })),
}));
vi.mock('../identity/use-identity', () => ({
  identityLabel: (i: number) => (i === 0 ? 'personal' : i === 1 ? 'poker' : `identity ${i}`),
  useIdentity: () => ({
    keyInfo: store.keyRing.selectedKeyInfo,
    walletId: 'w1',
    zidIndex: 0,
    zidPubkey: 'aa'.repeat(32),
    pins: [{ index: 1, label: 'poker', createdAt: 1 }],
    label: 'personal',
  }),
}));
vi.mock('../identity/site-list', () => ({
  hostOf: (o: string) => o.replace(/^https?:\/\//, ''),
  useSites: () => ({ sites: [], log: [], reload: vi.fn() }),
}));
vi.mock('../../../state/find-friends', () => ({
  discoveryEnabled: vi.fn(async () => false),
  getOnlineVisibility: vi.fn(async () => ({ visibility: 'pinned' })),
  setOnlineVisibility: vi.fn(async () => undefined),
  setSiteFindsFriends: vi.fn(async () => undefined),
  setSiteZidMode: vi.fn(async () => undefined),
}));
vi.mock('../../../components/screen-header', () => ({
  ScreenHeader: ({ title, meta }: { title: string; meta?: React.ReactNode }) =>
    createElement('header', null, createElement('h1', null, title), meta),
}));
vi.mock('react-router-dom', () => ({
  useNavigate: () => navigate,
  useSearchParams: () => [params, setParams],
  useParams: () => ({ contactId: 'a' }),
}));

vi.mock('../../../hooks/use-share-card', () => ({
  useShareCard: () => undefined,
}));

import { ContactsPage } from '.';
import { ContactPage } from './contact';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  params = new URLSearchParams();
  rooms = [];
  contacts = [
    {
      id: 'a',
      name: 'alice',
      favorite: true,
      zid: 'aa'.repeat(32),
      pairKa: 'bb'.repeat(32),
      rel: { walletId: 'w1', gen: 0, j: 1 },
      groups: ['poker'],
      introduced: { origin: 'https://poker.rotko.net', handle: 'pk1', at: 10, name: 'ace' },
      createdAt: 1,
      addresses: [{ id: 'a1', network: 'zcash', address: 'u1' + 'a'.repeat(140) }],
    },
    {
      id: 'b',
      name: 'bob',
      zid: 'cc'.repeat(32),
      pairKa: 'dd'.repeat(32),
      rel: { walletId: 'w1', gen: 1, j: 2 },
      groups: ['work'],
      createdAt: 2,
      addresses: [],
    },
    {
      id: 'c',
      name: 'carol',
      createdAt: 3,
      addresses: [{ id: 'c1', network: 'zcash', address: 'u1' + 'c'.repeat(140) }],
    },
  ];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

const render = () => act(async () => root.render(createElement(ContactsPage)));
const text = () => container.textContent ?? '';

describe('ContactsPage Steam-style organization', () => {
  it('renders pinned, friends, and saved addresses sections with quick actions', async () => {
    await render();
    expect(text()).toContain('online · pinned only');
    expect(text()).toContain('pinned · 1');
    expect(text()).toContain('friends · 1');
    expect(text()).toContain('saved addresses · 1');

    const pinBob = container.querySelector<HTMLButtonElement>('button[aria-label="pin bob"]')!;
    expect(pinBob).toBeTruthy();
    await act(async () => pinBob.click());
    expect(toggleFavorite).toHaveBeenCalledWith('b');
  });

  it('switches cleanly between people, groups, identities, and sites views', async () => {
    await render();
    const radio = (label: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
        b => b.textContent === label,
      )!;

    await act(async () => radio('groups').click());
    expect(text()).toContain('poker · 1');
    expect(text()).toContain('work · 1');
    expect(text()).toContain('ungrouped · 1');

    await act(async () => radio('identities').click());
    expect(text()).toContain('personal · 1');
    expect(text()).toContain('poker · 1');
    expect(text()).toContain('no identity linked · 1');

    await act(async () => radio('sites').click());
    expect(text()).toContain('poker.rotko.net · 1');
    expect(text()).toContain('direct · 2');
  });

  it('surfaces pending invites at the top of the contact book', async () => {
    rooms = [
      {
        id: 'i:poker',
        walletId: 'w1',
        kind: 'connect',
        name: 'dave',
        appScope: 'zafu-pair-v1',
        secret: '00'.repeat(32),
        size: 4096,
        relay: 'https://relay.zafu.pro',
        signer: { gen: 0, j: 3 },
        joined: true,
        createdAt: 1,
        connect: {
          origin: 'https://poker.rotko.net',
          peer: 'ee'.repeat(32),
          role: 'answer',
          contactId: 'd1',
          state: 'waiting',
          at: Date.now(),
        },
      },
    ];
    await render();
    expect(text()).toContain('pending · 1');
    expect(text()).toContain('dave · poker.rotko.net');
  });

  it('navigates to the unified add-friend hub when clicking add', async () => {
    await render();
    const addBtn = container.querySelector<HTMLButtonElement>('button[aria-label="add friend"]')!;
    await act(async () => addBtn.click());
    expect(navigate).toHaveBeenCalledWith('/inbox/add?from=contacts');
  });
});

describe('ContactPage cross-site identities, groups, discovery, and merge', () => {
  const renderContact = () => act(async () => root.render(createElement(ContactPage)));

  it('shows identity badge, linked site, groups, and per-contact discovery toggle', async () => {
    await renderContact();
    expect(text()).toContain('id: personal');
    expect(text()).toContain('poker.rotko.net');
    expect(text()).toContain('sites and identities');
    expect(text()).toContain('organization');
    expect(text()).toContain('can find you on sites');
    expect(text()).toContain('merge with another contact');
  });

  it('toggles per-contact discovery opt-out via updateContact', async () => {
    await renderContact();
    const toggle = container.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="can find you on sites"]',
    )!;
    expect(toggle).toBeTruthy();
    await act(async () => toggle.click());
    expect(updateContact).toHaveBeenCalledWith('a', { discoveryHidden: true });
  });
});
