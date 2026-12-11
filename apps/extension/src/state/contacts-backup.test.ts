import { localExtStorage } from '@repo/storage-chrome/local';
import { sessionExtStorage } from '@repo/storage-chrome/session';
import { beforeEach, describe, expect, test } from 'vitest';
import { create } from 'zustand';
import { AllSlices, initializeStore, TestStore } from '.';
import { restoreContacts, type Contact } from './contacts';
import { mintRelationshipIndex } from './identity';
import { readEncrypted } from './encrypted-storage';
import { readRooms, readThreads, writeRooms, writeThreads, THREAD_CAP } from '../people/vault';
import type { PeopleRoom, ThreadItem } from '../people/vault';

const localMock = (chrome.storage.local as unknown as { mock: Map<string, unknown> }).mock;
const sessionMock = (chrome.storage.session as unknown as { mock: Map<string, unknown> }).mock;

const card = { suite: 'x25519-v1' as const, publicKey: 'ab'.repeat(32) };

describe('personal-data backup keeps relationships', () => {
  let useStore: TestStore;

  beforeEach(async () => {
    localMock.clear();
    sessionMock.clear();
    useStore = create<AllSlices>()(initializeStore(sessionExtStorage, localExtStorage));
    await useStore.getState().keyRing.setPassword('s0meUs3rP@ssword');
  });

  test('an export/import round-trip keeps contact ids and cards', async () => {
    const { contacts } = useStore.getState();
    const bob = await contacts.addContact({ name: 'bob', card, zid: 'cd'.repeat(32) });
    await contacts.addAddress(bob.id, { network: 'zcash', address: 'u1bob' });
    const before = useStore.getState().contacts.contacts as Contact[];

    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    await useStore.getState().contacts.clearAll();
    const n = await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');

    expect(n.contacts).toBe(1);
    const after = useStore.getState().contacts.contacts as Contact[];
    expect(after).toEqual(before);
    expect(after[0]!.id).toBe(bob.id);
    expect(after[0]!.card).toEqual(card);
  });

  test('a second restore does not duplicate', async () => {
    await useStore.getState().contacts.addContact({ name: 'bob', card });
    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    const n = await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');
    expect(n.contacts).toBe(0);
    expect(useStore.getState().contacts.contacts).toHaveLength(1);
  });
});

describe('personal-data backup keeps people rooms', () => {
  let useStore: TestStore;

  beforeEach(async () => {
    localMock.clear();
    sessionMock.clear();
    useStore = create<AllSlices>()(initializeStore(sessionExtStorage, localExtStorage));
    await useStore.getState().keyRing.setPassword('s0meUs3rP@ssword');
  });

  const room: PeopleRoom = {
    id: 'g:00112233445566778899aabbccddeeff',
    walletId: 'w1',
    kind: 'group',
    name: 'treasury',
    appScope: 'zafu-group-v1',
    secret: '07'.repeat(32),
    size: 4096,
    relay: 'https://zcash.rotko.net',
    signer: { gen: 0, G: '00112233445566778899aabbccddeeff' },
    nick: 'alice',
    joined: true,
    createdAt: 1,
  };
  const item = (n: number): ThreadItem => ({
    hash: n.toString(16).padStart(64, '0'),
    author: 'ab'.repeat(32),
    name: 'bob',
    body: `line ${n}`,
    ts: 1_000 + n,
    epoch: 1,
    kind: 'msg',
    mine: false,
  });

  test('rooms, nicks and the newest 500 lines per thread survive a wipe', async () => {
    await writeRooms([room]);
    const items = Array.from({ length: THREAD_CAP + 20 }, (_, i) => item(i));
    await writeThreads({ 'w1/g:00112233445566778899aabbccddeeff': { items, read: 3 } });
    // rooms are sealed at rest like contacts
    expect(JSON.stringify(localMock.get('peopleRooms'))).not.toContain('treasury');

    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    await writeRooms([]);
    await writeThreads({});
    await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');

    expect(await readRooms()).toEqual([room]);
    const t = (await readThreads())!['w1/g:00112233445566778899aabbccddeeff']!;
    expect(t.items).toHaveLength(THREAD_CAP);
    expect(t.items[0]!.body).toBe('line 20');
    expect(t.read).toBe(3);
  });

  test('a backup made before people rooms restores and leaves them alone', async () => {
    await writeRooms([room]);
    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    // an older backup: same envelope, no people field (rooms empty at export)
    await writeRooms([]);
    const old = await useStore.getState().contacts.exportPersonalData('backup-pass');
    await writeRooms([room]);
    await useStore.getState().contacts.importPersonalData(old, 'backup-pass', 'merge');
    expect(await readRooms()).toEqual([room]);
    // and restoring twice never duplicates a room
    await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');
    expect(await readRooms()).toHaveLength(1);
  });
});

describe('restoreContacts', () => {
  test('an old backup without ids gets fresh ones and skips names already here', () => {
    const existing: Contact[] = [{ id: 'x', name: 'Bob', createdAt: 1, addresses: [] }];
    const restored = restoreContacts(
      [
        { name: 'bob', addresses: [] },
        { name: 'carol', addresses: [{ network: 'zcash', address: 'u1carol' }] },
      ],
      existing,
      'merge',
    );
    expect(restored.map(c => c.name)).toEqual(['carol']);
    expect(restored[0]!.id).toBeTruthy();
    expect(restored[0]!.addresses[0]!.id).toBeTruthy();
  });
});

describe('personal-data backup keeps the relationship counter', () => {
  const PHRASE =
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  let useStore: TestStore;

  beforeEach(async () => {
    localMock.clear();
    sessionMock.clear();
    useStore = create<AllSlices>()(initializeStore(sessionExtStorage, localExtStorage));
    await useStore.getState().keyRing.setPassword('s0meUs3rP@ssword');
  });

  test('a restore on a fresh install never hands out a j already given', async () => {
    const id = await useStore.getState().keyRing.newMnemonicKey(PHRASE, 'main');
    // three cards shown (no contact for them), and a contact holding j 1
    for (let i = 0; i < 3; i++) {
      await mintRelationshipIndex(id, 0);
    }
    await useStore
      .getState()
      .contacts.addContact({ name: 'bob', rel: { walletId: id, gen: 0, j: 1 } });
    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');

    // a fresh install: storage wiped, the same seed imported under a new vault id
    localMock.clear();
    sessionMock.clear();
    useStore = create<AllSlices>()(initializeStore(sessionExtStorage, localExtStorage));
    await useStore.getState().keyRing.setPassword('s0meUs3rP@ssword');
    const again = await useStore.getState().keyRing.newMnemonicKey(PHRASE, 'main');
    expect(again).not.toBe(id);
    await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');

    // the counter came back, and bob's relationship names the wallet it is on now
    expect(await mintRelationshipIndex(again, 0)).toBe(3);
    const bob = (useStore.getState().contacts.contacts as Contact[]).find(c => c.name === 'bob');
    expect(bob?.rel).toEqual({ walletId: again, gen: 0, j: 1 });
  });

  test('a contact holding a j past the backed-up counter raises it', async () => {
    const id = await useStore.getState().keyRing.newMnemonicKey(PHRASE, 'main');
    await useStore
      .getState()
      .contacts.addContact({ name: 'carol', rel: { walletId: id, gen: 2, j: 9 } });
    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    await chrome.storage.local.remove(`xidRelNext:${id}`);
    await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');
    expect(await mintRelationshipIndex(id, 2)).toBe(10);
    expect(await mintRelationshipIndex(id, 0)).toBe(0);
  });

  test('a card you showed and no one answered keeps its j through a restore', async () => {
    const id = await useStore.getState().keyRing.newMnemonicKey(PHRASE, 'main');
    await writeRooms([
      {
        id: 'c:' + 'ab'.repeat(32),
        walletId: id,
        kind: 'card',
        name: '',
        appScope: 'zafu-pair-v1',
        secret: '07'.repeat(32),
        size: 4096,
        relay: 'https://relay.zafu.pro',
        signer: { gen: 0, j: 7 },
        joined: true,
        createdAt: 1,
        card: { bytes: '', mine: true, contactId: 'next', shown: 1, state: 'waiting' },
      },
    ]);
    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    await chrome.storage.local.remove(`xidRelNext:${id}`);
    await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');
    expect(await mintRelationshipIndex(id, 0)).toBe(8);
  });
});

describe('a v2 person, sealed at rest and in the backup', () => {
  let useStore: TestStore;

  beforeEach(async () => {
    localMock.clear();
    sessionMock.clear();
    useStore = create<AllSlices>()(initializeStore(sessionExtStorage, localExtStorage));
    await useStore.getState().keyRing.setPassword('s0meUs3rP@ssword');
  });

  test('their card, how it came, the seal check, the card you gave, the pq box and their MIKE key survive a wipe', async () => {
    const v2 = {
      cardV2: 'AgAB',
      source: 'link' as const,
      sealChecked: 1_790_000_000_000,
      given: { rev: 2, zcash: '11'.repeat(43), relay: 'https://relay.zafu.pro', caps: 3 },
      addrGen: 1,
      pqBox: 'AQID',
      pairMike: '5a'.repeat(96),
    };
    const ken = await useStore.getState().contacts.addContact({
      id: 'ken-id',
      name: 'ken',
      zid: 'cd'.repeat(32),
      pairKa: 'ef'.repeat(32),
      ...v2,
    });
    expect(ken.id).toBe('ken-id');
    // sealed at rest: nothing of the card is readable in storage
    expect(localMock.get('contacts')).toHaveProperty('encrypted');
    expect(JSON.stringify(localMock.get('contacts'))).not.toContain('cardV2');
    expect(JSON.stringify(localMock.get('contacts'))).not.toContain('pqBox');
    expect(JSON.stringify(localMock.get('contacts'))).not.toContain('pairMike');
    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    await useStore.getState().contacts.clearAll();
    await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');
    expect((useStore.getState().contacts.contacts as Contact[])[0]).toMatchObject({
      id: 'ken-id',
      ...v2,
    });
  });

  test('a v1 person loads unchanged, with nothing v2 yet: the first v2 card is sent on first contact', async () => {
    await useStore
      .getState()
      .contacts.addContact({ name: 'old', zid: 'cd'.repeat(32), pairKa: 'ef'.repeat(32) });
    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    await useStore.getState().contacts.clearAll();
    await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');
    const old = (useStore.getState().contacts.contacts as Contact[])[0]!;
    expect(old.name).toBe('old');
    expect(old.given).toBeUndefined();
    expect(old.cardV2).toBeUndefined();
  });

  test('a newer card puts its address first and keeps the old one', async () => {
    const { contacts } = useStore.getState();
    const ken = await contacts.addContact({
      name: 'ken',
      addresses: [{ network: 'zcash', address: 'u1old' }],
    });
    await useStore.getState().contacts.updateContact(ken.id, {
      addresses: [{ network: 'zcash', address: 'u1new' }],
    });
    const after = (useStore.getState().contacts.contacts as Contact[])[0]!;
    expect(after.addresses.map(a => a.address)).toEqual(['u1new', 'u1old']);
    // the same card again changes nothing
    await useStore.getState().contacts.updateContact(ken.id, {
      addresses: [{ network: 'zcash', address: 'u1new' }],
    });
    expect((useStore.getState().contacts.contacts as Contact[])[0]!.addresses).toHaveLength(2);
  });

  test('a second add under the same id returns the person, never a copy', async () => {
    const { contacts } = useStore.getState();
    const first = await contacts.addContact({ id: 'ken-id', name: 'bob' });
    const again = await useStore.getState().contacts.addContact({ id: 'ken-id', name: 'someone' });
    expect(again).toEqual(first);
    expect(useStore.getState().contacts.contacts).toHaveLength(1);
    expect((useStore.getState().contacts.contacts as Contact[])[0]!.name).toBe('bob');
  });

  test('a quick second write is never reverted by the read the first one started', async () => {
    const { contacts } = useStore.getState();
    const ken = await contacts.addContact({ id: 'ken-id', name: 'someone' });
    // named at once, as the add-a-person screen does
    await useStore.getState().contacts.updateContact(ken.id, { name: 'bob' });
    await new Promise(r => setTimeout(r, 200));
    // a third write persists whatever this realm holds now
    await useStore.getState().contacts.updateContact(ken.id, { sealChecked: 1 });
    await new Promise(r => setTimeout(r, 200));
    expect((useStore.getState().contacts.contacts as Contact[])[0]!.name).toBe('bob');
    const stored = await readEncrypted<Contact[]>(
      localExtStorage,
      sessionExtStorage,
      'contacts' as never,
    );
    expect(stored?.[0]).toMatchObject({
      name: 'bob',
      sealChecked: 1,
    });
  });

  test('groups, cross-site identities, discovery opt-outs, and merged contacts survive backup', async () => {
    const { contacts } = useStore.getState();
    const a = await contacts.addContact({
      name: 'alice',
      groups: ['poker', 'work'],
      sites: [{ site: 'github.com', handle: '@alice', name: 'alice' }],
      discoveryHidden: true,
      discoveryBlockedSites: ['https://poker.rotko.net'],
      addresses: [{ network: 'zcash', address: 'u1alice' }],
    });
    const b = await contacts.addContact({
      name: 'alice extra',
      favorite: true,
      groups: ['family'],
      sites: [{ site: 'poker.rotko.net', handle: 'pk1' }],
      addresses: [{ network: 'ethereum', address: '0x123' }],
    });
    await useStore.getState().contacts.mergeContacts(a.id, b.id);
    expect(useStore.getState().contacts.contacts).toHaveLength(1);

    const backup = await useStore.getState().contacts.exportPersonalData('backup-pass');
    await useStore.getState().contacts.clearAll();
    await useStore.getState().contacts.importPersonalData(backup, 'backup-pass', 'merge');

    const restored = (useStore.getState().contacts.contacts as Contact[])[0]!;
    expect(restored.id).toBe(a.id);
    expect(restored.favorite).toBe(true);
    expect(restored.groups).toEqual(['poker', 'work', 'family']);
    expect(restored.sites?.map(s => s.site)).toEqual(['github.com', 'poker.rotko.net']);
    expect(restored.discoveryHidden).toBe(true);
    expect(restored.discoveryBlockedSites).toEqual(['poker.rotko.net']);
    expect(restored.addresses.map(x => x.address)).toEqual(['u1alice', '0x123']);

    // v3 contacts-only export also keeps groups, sites, and discovery opt-outs
    const v3 = await useStore.getState().contacts.exportContacts('backup-pass');
    await useStore.getState().contacts.clearAll();
    const count = await useStore.getState().contacts.importContacts(v3, 'backup-pass', 'replace');
    expect(count).toBe(1);
    const fromV3 = (useStore.getState().contacts.contacts as Contact[])[0]!;
    expect(fromV3.groups).toEqual(['poker', 'work', 'family']);
    expect(fromV3.sites?.map(s => s.site)).toEqual(['github.com', 'poker.rotko.net']);
    expect(fromV3.discoveryHidden).toBe(true);
    expect(fromV3.discoveryBlockedSites).toEqual(['poker.rotko.net']);
  });
});
