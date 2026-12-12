/**
 * contacts state slice - address book with multi-network support
 *
 * each contact (person) can have multiple addresses across different networks.
 * addresses are expandable in the UI.
 */

import { readPasswordLogins, restorePasswordLogins } from './password-logins';
import { readPasskeyGrants, restorePasskeyGrants } from './passkey-grants';
import { readYourAddresses, restoreYourAddresses } from './your-addresses';
import type { AllSlices, SliceCreator } from '.';
import type { ExtensionStorage } from '@repo/storage-chrome/base';
import type { LocalStorageState } from '@repo/storage-chrome/local';
import type { SessionStorageState } from '@repo/storage-chrome/session';
import { Key } from '@repo/encryption/key';
import { Box, type BoxJson } from '@repo/encryption/box';
import type { KeyPrintJson } from '@repo/encryption/key-print';
import { readSentRecords, writeSentRecords, readTxNotes, writeTxNotes } from './personal-data';
import type { SentTxRecord } from '../workers/sent-tx-reconcile';
import { pocketOwner } from './pockets';
import {
  raiseRelationshipCounters,
  readRelationshipCounters,
  relationshipFloor,
  type ContactCardKey,
  type RelationshipCounters,
} from './identity';
import { readPeopleBackup, restorePeopleBackup } from '../people/vault';
import { exportEgressChoices, importEgressChoices, type EgressChoices } from '../net/ledger';
import {
  exportSettings,
  importPrefs,
  importBirthdays,
  importNodePools,
  importHyperliquidAccounts,
  importTIndices,
  importProxy,
  restoredPrivacy,
  type SettingsBackup,
} from './settings-backup';
import type { PrivacySettings } from './privacy';
import { exportLp, exportLpRune, restoreLp, restoreLpRune } from '../lp/store';

/**
 * Encrypted backup of ALL local, chain-irreplaceable personal data: contacts +
 * send history + per-tx "from" notes + zcash pocket names + wallet labels +
 * settings. Same password-derived-key envelope as the contacts-only export,
 * one version up. This is the "carry it across devices / recover after a
 * full wipe" layer for data the chain can never give back.
 */
export interface PersonalDataBackup {
  version: 4;
  exportedAt: number;
  /** encrypted { contacts, sent, txNotes, pockets, egress, settings, walletNames, passwordLogins, passkeyGrants, yourAddresses, relNext, people, lp, lpRune } JSON */
  data: BoxJson;
  keyPrint: KeyPrintJson;
}

export type ContactNetwork =
  | 'penumbra'
  | 'zcash'
  | 'cosmos'
  | 'ethereum'
  | 'bitcoin'
  | 'solana'
  | 'near'
  | 'base'
  | 'arbitrum'
  | 'avalanche'
  | 'polygon'
  | 'optimism'
  | 'bsc';

/** a single address entry within a contact */
export interface ContactAddress {
  id: string;
  network: ContactNetwork;
  address: string;
  /** for cosmos chains (osmosis, noble, etc) */
  chainId?: string;
  /** notes specific to this address */
  notes?: string;
  /** last time this address was used for sending */
  lastUsedAt?: number;
}

/** a site or app where you know this contact (cross-site alias or link) */
export interface ContactSiteIdentity {
  /** host or origin, e.g. "poker.rotko.net" or "github.com" */
  site: string;
  /** their handle, username or site pubkey there */
  handle?: string;
  /** how they are known on that site */
  name?: string;
  /** when linked (ms) */
  at?: number;
}

/** a contact (person) with multiple addresses */
export interface Contact {
  id: string;
  name: string;
  /**
   * the contact's ZID (identity pubkey), when known. This is the identity
   * ANCHOR - addresses are endpoints of this identity, not the identity itself.
   * Optional + backward-compatible: an address-only contact can be linked to a
   * ZID later. Foundation for the wallet-held social graph (see zafu#28).
   */
  zid?: string;
  /**
   * the contact's contact-card key-agreement key, for private, non-interactive
   * contact discovery (zafu_discover_contacts). OPTIONAL by design - this IS
   * the legacy-contact migration: contacts saved before discovery existed have
   * no card, load unchanged, and discovery silently SKIPS them (never crashes).
   * They gain it only when the relationship is re-exchanged.
   */
  card?: ContactCardKey;
  /**
   * the relationship you gave them (xid-rel-v1): which wallet, generation and
   * index the card you handed them was minted from. With their card's `zid`
   * (its inception key) and `card` (its KA key) it makes the pair room;
   * nothing secret is stored, the keys come from the seed and these numbers.
   */
  rel?: ContactRel;
  /**
   * their relationship's pair-room key-agreement key (card TLV 0x06), hex:
   * with `rel` and `zid` it makes your 1:1 pair room. Not `card`, which is
   * the discovery key and the same for every card they give.
   */
  pairKa?: string;
  /** the relay your chats with them go through, when not the default (a base url) */
  relay?: string;
  /** their latest verified v2 card (base64url): what you pay and reach them by */
  cardV2?: string;
  /** how their card came, shown until you check the seal in person */
  source?: 'link' | 'scan' | 'memo' | 'app';
  /** ms: you compared the pair seal with them in person and it matched */
  sealChecked?: number;
  /** the post-quantum box your pair room moved by (people/pair-pq): public, it rebuilds the room */
  pqBox?: string;
  /**
   * their MIKE key, hex, when the two cards that made your pair room both
   * carried one: the room was keyed with X25519 and MIKE (people/pair-mike),
   * and a rebuilt room needs it. Fixed for the room's life.
   */
  pairMike?: string;
  /** the site that introduced you (zafu_connect) and their key there: that site may list them */
  introduced?: { origin: string; handle: string; at: number; name?: string };
  /** additional sites and handles where you know this person */
  sites?: ContactSiteIdentity[];
  /** user-defined categories/tags for organizing the contact book */
  groups?: string[];
  /** when true, omit this contact from private site friend-discovery */
  discoveryHidden?: boolean;
  /** specific site origins/hosts where this contact is excluded from discovery */
  discoveryBlockedSites?: string[];
  /** the card you last gave them (people/my-card), so a change sends an update */
  given?: GivenCard;
  /** bumped when you give them a new address */
  addrGen?: number;
  /**
   * zcash.me username this contact was saved from (or linked to). A
   * directory handle, not an identity anchor - it says where the address
   * came from so the UI can show the profile link and verification state.
   */
  zcashme?: string;
  /**
   * a website / social link for this contact - the address book is a social
   * graph, not just a list of wallet addresses. A person is a name, a ZID, and
   * where to find them, of which their chain addresses are only one part.
   */
  website?: string;
  /** general notes about the contact */
  notes?: string;
  favorite?: boolean;
  createdAt: number;
  /** addresses across different networks */
  addresses: ContactAddress[];
}

/** what the card you last gave someone said */
export interface GivenCard {
  rev: number;
  zcash?: string;
  penumbra?: string;
  relay: string;
  caps: number;
  /** it carried your MIKE key: with one on their latest card, discovery adds MIKE */
  mike?: true;
  /** it was signed by falconed too: every later card to them is as well */
  falconed?: true;
}

/** the v2 fields a contact carries */
export type ContactV2 = Pick<
  Contact,
  'cardV2' | 'source' | 'sealChecked' | 'given' | 'addrGen' | 'introduced' | 'pqBox' | 'pairMike'
>;

/** one wallet's relationship counters, as the backup carries them */
interface BackupRelNext {
  /** the vault id they were counted under */
  walletId: string;
  next: RelationshipCounters;
}

export interface ContactRel {
  walletId: string;
  gen: number;
  j: number;
}

/** both cards are exchanged: a pair room is possible (design-social 2.1 `mutual`) */
export const isMutual = (
  c: Pick<Contact, 'rel' | 'pairKa' | 'zid'> | undefined,
  walletId: string | undefined,
): boolean => !!c?.rel && c.rel.walletId === walletId && !!c.pairKa && !!c.zid;

/** portable export format - encrypted with a password-derived key */
export interface ContactsExport {
  version: 3;
  exportedAt: number;
  /** encrypted contacts JSON */
  data: BoxJson;
  /** key derivation parameters (salt) for recreating the encryption key */
  keyPrint: KeyPrintJson;
}

export interface ContactsSlice {
  contacts: Contact[];

  /** add a new contact */
  addContact: (
    data: ContactV2 & {
      /** a fixed id: the one your card for them was made under */
      id?: string;
      name: string;
      notes?: string;
      zid?: string;
      zcashme?: string;
      website?: string;
      groups?: string[];
      sites?: ContactSiteIdentity[];
      favorite?: boolean;
      discoveryHidden?: boolean;
      discoveryBlockedSites?: string[];
      /** contact-card KA key; supplied when a discovery-capable share is imported */
      card?: ContactCardKey;
      rel?: ContactRel;
      pairKa?: string;
      /** addresses to save with them, in the same write */
      addresses?: Omit<ContactAddress, 'id'>[];
    },
  ) => Promise<Contact>;

  /** update contact info (name, notes, zid, website, groups, sites, discovery, card) */
  updateContact: (
    id: string,
    updates: {
      name?: string;
      notes?: string;
      zid?: string;
      zcashme?: string;
      website?: string;
      groups?: string[];
      sites?: ContactSiteIdentity[];
      favorite?: boolean;
      discoveryHidden?: boolean;
      discoveryBlockedSites?: string[];
      card?: ContactCardKey;
      rel?: ContactRel;
      pairKa?: string;
      relay?: string;
      /** their newest addresses: put first, the ones they had kept after */
      addresses?: Omit<ContactAddress, 'id'>[];
    } & ContactV2,
  ) => Promise<void>;

  /** merge another contact into `keepId`, combining addresses, sites, groups, and notes */
  mergeContacts: (keepId: string, dropId: string) => Promise<void>;

  /** remove a contact */
  removeContact: (id: string) => Promise<void>;

  /** toggle favorite status */
  toggleFavorite: (id: string) => Promise<void>;

  /** add an address to an existing contact */
  addAddress: (contactId: string, address: Omit<ContactAddress, 'id'>) => Promise<ContactAddress>;

  /** update an address within a contact */
  updateAddress: (
    contactId: string,
    addressId: string,
    updates: Partial<Omit<ContactAddress, 'id'>>,
  ) => Promise<void>;

  /** remove an address from a contact */
  removeAddress: (contactId: string, addressId: string) => Promise<void>;

  /** mark an address as used (updates lastUsedAt) */
  markAddressUsed: (contactId: string, addressId: string) => Promise<void>;

  /** find contact by address string */
  findByAddress: (address: string) => { contact: Contact; address: ContactAddress } | undefined;

  /** get all addresses for a specific network */
  getAddressesByNetwork: (
    network: ContactNetwork,
  ) => { contact: Contact; address: ContactAddress }[];

  /** get favorite contacts */
  getFavorites: () => Contact[];

  /** get recently used addresses */
  getRecentAddresses: (limit?: number) => { contact: Contact; address: ContactAddress }[];

  /** search contacts by name or address */
  search: (query: string) => Contact[];

  /** export all contacts to encrypted portable format */
  exportContacts: (password: string) => Promise<ContactsExport>;

  /** import contacts from encrypted portable format (returns count of imported) */
  importContacts: (
    data: ContactsExport,
    password: string,
    mode: 'merge' | 'replace',
  ) => Promise<number>;

  /** clear all contacts */
  clearAll: () => Promise<void>;

  /** export ALL personal data (contacts + send history + tx notes), encrypted */
  exportPersonalData: (password: string) => Promise<PersonalDataBackup>;

  /** import a personal-data backup; returns how many of each were restored */
  importPersonalData: (
    data: PersonalDataBackup,
    password: string,
    mode: 'merge' | 'replace',
  ) => Promise<{ contacts: number; sent: number; notes: number }>;
}

const generateId = () => crypto.randomUUID();

/** normalize a site/origin string to its lowercase host (with port if any) */
export const normalizeSite = (raw: string): string => {
  const s = raw.trim().replace(/\/+$/, '');
  if (!s) {
    return '';
  }
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
    return u.host.toLowerCase();
  } catch {
    return s.toLowerCase();
  }
};

/** trim, lowercase, and deduplicate category tags */
export const normalizeGroups = (groups?: readonly string[]): string[] | undefined => {
  if (!groups?.length) {
    return undefined;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of groups) {
    const g = raw.trim().toLowerCase();
    if (g && !seen.has(g)) {
      seen.add(g);
      out.push(g);
    }
  }
  return out.length ? out : undefined;
};

/** clean and deduplicate cross-site identities */
export const normalizeSites = (
  sites?: readonly ContactSiteIdentity[],
): ContactSiteIdentity[] | undefined => {
  if (!sites?.length) {
    return undefined;
  }
  const seen = new Set<string>();
  const out: ContactSiteIdentity[] = [];
  for (const entry of sites) {
    const site = normalizeSite(entry.site);
    if (!site) {
      continue;
    }
    const handle = entry.handle?.trim() || undefined;
    const name = entry.name?.trim() || undefined;
    const key = `${site}|${(handle ?? '').toLowerCase()}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push({
      site,
      ...(handle ? { handle } : {}),
      ...(name ? { name } : {}),
      ...(entry.at ? { at: entry.at } : {}),
    });
  }
  return out.length ? out : undefined;
};

const normalizeBlockedSites = (sites?: readonly string[]): string[] | undefined => {
  if (!sites?.length) {
    return undefined;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of sites) {
    const host = normalizeSite(s);
    if (host && !seen.has(host)) {
      seen.add(host);
      out.push(host);
    }
  }
  return out.length ? out : undefined;
};

/** merge `drop` into `keep`, preserving `keep.id` and combining all addresses, sites, groups, and notes */
export const mergeContactRecords = (keep: Contact, drop: Contact): Contact => {
  const addresses: ContactAddress[] = [...keep.addresses];
  for (const a of drop.addresses) {
    const exists = addresses.some(
      x => x.network === a.network && x.address.toLowerCase() === a.address.toLowerCase(),
    );
    if (!exists) {
      addresses.push(a);
    }
  }
  const introduced = keep.introduced ?? drop.introduced;
  const extraSites: ContactSiteIdentity[] = [...(keep.sites ?? []), ...(drop.sites ?? [])];
  if (keep.introduced && drop.introduced) {
    const sameIntro =
      normalizeSite(keep.introduced.origin) === normalizeSite(drop.introduced.origin) &&
      keep.introduced.handle.toLowerCase() === drop.introduced.handle.toLowerCase();
    if (!sameIntro) {
      extraSites.push({
        site: normalizeSite(drop.introduced.origin),
        handle: drop.introduced.handle,
        name: drop.introduced.name,
        at: drop.introduced.at,
      });
    }
  }
  const introKey = introduced
    ? `${normalizeSite(introduced.origin)}|${introduced.handle.toLowerCase()}`
    : undefined;
  const sites = normalizeSites(
    extraSites.filter(
      s => !introKey || `${normalizeSite(s.site)}|${(s.handle ?? '').toLowerCase()}` !== introKey,
    ),
  );
  const groups = normalizeGroups([...(keep.groups ?? []), ...(drop.groups ?? [])]);
  const blocked = normalizeBlockedSites([
    ...(keep.discoveryBlockedSites ?? []),
    ...(drop.discoveryBlockedSites ?? []),
  ]);
  const noteParts = [keep.notes?.trim(), drop.notes?.trim()].filter((x): x is string => !!x);
  const notes =
    noteParts.length === 2 && noteParts[0] !== noteParts[1] ? noteParts.join('\n') : noteParts[0];

  return {
    ...drop,
    ...keep,
    id: keep.id,
    name: keep.name.trim() || drop.name.trim(),
    createdAt: Math.min(keep.createdAt, drop.createdAt),
    zid: keep.zid ?? drop.zid,
    card: keep.card ?? drop.card,
    rel: keep.rel ?? drop.rel,
    pairKa: keep.pairKa ?? drop.pairKa,
    relay: keep.relay ?? drop.relay,
    cardV2: keep.cardV2 ?? drop.cardV2,
    source: keep.source ?? drop.source,
    sealChecked: keep.sealChecked ?? drop.sealChecked,
    pqBox: keep.pqBox ?? drop.pqBox,
    // the room's MIKE key belongs with the pair key it was made with
    pairMike: keep.pairKa ? keep.pairMike : drop.pairMike,
    given: keep.given ?? drop.given,
    addrGen: keep.addrGen ?? drop.addrGen,
    introduced,
    sites,
    groups,
    website: keep.website ?? drop.website,
    zcashme: keep.zcashme ?? drop.zcashme,
    notes,
    favorite: keep.favorite || drop.favorite ? true : undefined,
    discoveryHidden: keep.discoveryHidden || drop.discoveryHidden ? true : undefined,
    discoveryBlockedSites: blocked,
    addresses,
  };
};

/** choose which contact should be kept on merge so card/pair-room ids stay intact */
export const pickMergeOrder = (
  a: Contact,
  b: Contact,
  walletId?: string,
): { keep: Contact; drop: Contact; bothMutual: boolean } => {
  const aMutual = isMutual(a, walletId);
  const bMutual = isMutual(b, walletId);
  if (aMutual && bMutual) {
    return { keep: a, drop: b, bothMutual: true };
  }
  if (bMutual) {
    return { keep: b, drop: a, bothMutual: false };
  }
  if (aMutual) {
    return { keep: a, drop: b, bothMutual: false };
  }
  const aCard = !!(a.zid || a.card || a.rel);
  const bCard = !!(b.zid || b.card || b.rel);
  if (bCard && !aCard) {
    return { keep: b, drop: a, bothMutual: false };
  }
  return { keep: a, drop: b, bothMutual: false };
};

/** contacts writes this realm made: a read that one overtook is stale (state/persist) */
export const contactsWrites = { n: 0 };

const V2_KEYS = [
  'cardV2',
  'source',
  'sealChecked',
  'given',
  'addrGen',
  'introduced',
  'pqBox',
  'pairMike',
] as const;
const v2Of = (d: ContactV2): ContactV2 =>
  Object.fromEntries(V2_KEYS.filter(k => d[k] !== undefined).map(k => [k, d[k]]));

/** a contact as a backup holds it; backups made before ids were kept have none */
type BackupContact = Omit<Contact, 'id' | 'createdAt' | 'addresses'> & {
  id?: string;
  createdAt?: number;
  addresses: (Omit<ContactAddress, 'id'> & { id?: string })[];
};

/**
 * The contacts a restore adds. Ids and cards come back as they were, so every
 * address and key derived from a contact id stays the same. Merge skips a
 * contact already here by id, or by name when the backup has no id.
 */
export const restoreContacts = (
  backup: BackupContact[],
  existing: Contact[],
  mode: 'merge' | 'replace',
): Contact[] => {
  const ids = new Set(existing.map(c => c.id));
  const names = new Set(existing.map(c => c.name.toLowerCase()));
  const kept = (c: BackupContact) =>
    mode === 'replace' || (c.id ? !ids.has(c.id) : !names.has(c.name.toLowerCase()));
  return backup.filter(kept).map(c => ({
    ...c,
    id: c.id ?? generateId(),
    createdAt: c.createdAt ?? Date.now(),
    addresses: c.addresses.map(a => ({ ...a, id: a.id ?? generateId() })),
  }));
};

export const createContactsSlice =
  (
    local: ExtensionStorage<LocalStorageState>,
    _session: ExtensionStorage<SessionStorageState>,
  ): SliceCreator<ContactsSlice> =>
  (set, get) => {
    /** safely get contacts array - guards against non-iterable state from stale/corrupt storage */
    const safeContacts = (): Contact[] => {
      const c = get().contacts.contacts;
      return Array.isArray(c) ? c : [];
    };
    const backupWallets = () =>
      get().keyRing.keyInfos.map(k => ({ id: k.id, owner: pocketOwner(k) }));
    // use local.set (encrypted proxy) - NOT writeEncrypted directly,
    // since local is already the encrypted proxy and writeEncrypted would double-encrypt
    const persist = () => {
      contactsWrites.n++;
      return local.set('contacts' as keyof LocalStorageState, safeContacts() as never);
    };

    return {
      contacts: [],

      addContact: async data => {
        // one person per id: a second add (two screens, a stale read) returns them
        const have = data.id ? safeContacts().find(c => c.id === data.id) : undefined;
        if (have) {
          return have;
        }
        const groups = normalizeGroups(data.groups);
        const sites = normalizeSites(data.sites);
        const discoveryBlockedSites = normalizeBlockedSites(data.discoveryBlockedSites);
        const contact: Contact = {
          id: data.id ?? generateId(),
          name: data.name.trim(),
          zid: data.zid?.trim() || undefined,
          zcashme: data.zcashme?.trim() || undefined,
          website: data.website?.trim() || undefined,
          notes: data.notes?.trim() || undefined,
          ...(groups ? { groups } : {}),
          ...(sites ? { sites } : {}),
          ...(data.favorite ? { favorite: true } : {}),
          ...(data.discoveryHidden ? { discoveryHidden: true } : {}),
          ...(discoveryBlockedSites ? { discoveryBlockedSites } : {}),
          card: data.card,
          ...(data.rel ? { rel: data.rel } : {}),
          ...(data.pairKa ? { pairKa: data.pairKa } : {}),
          ...v2Of(data),
          createdAt: Date.now(),
          addresses: (data.addresses ?? []).map(a => ({
            ...a,
            id: generateId(),
            address: a.address.trim(),
          })),
        };

        set(state => {
          if (!Array.isArray(state.contacts.contacts)) {
            state.contacts.contacts = [];
          }
          state.contacts.contacts.push(contact);
        });

        await persist();
        return contact;
      },

      updateContact: async (id, updates) => {
        set(state => {
          const contact = (
            Array.isArray(state.contacts.contacts) ? state.contacts.contacts : []
          ).find(c => c.id === id);
          if (contact) {
            if (updates.name !== undefined) {
              contact.name = updates.name.trim();
            }
            if (updates.notes !== undefined) {
              contact.notes = updates.notes.trim() || undefined;
            }
            if (updates.zid !== undefined) {
              contact.zid = updates.zid.trim() || undefined;
            }
            if (updates.zcashme !== undefined) {
              contact.zcashme = updates.zcashme.trim() || undefined;
            }
            if (updates.website !== undefined) {
              contact.website = updates.website.trim() || undefined;
            }
            if (updates.groups !== undefined) {
              contact.groups = normalizeGroups(updates.groups);
            }
            if (updates.sites !== undefined) {
              contact.sites = normalizeSites(updates.sites);
            }
            if (updates.favorite !== undefined) {
              contact.favorite = updates.favorite || undefined;
            }
            if (updates.discoveryHidden !== undefined) {
              contact.discoveryHidden = updates.discoveryHidden || undefined;
            }
            if (updates.discoveryBlockedSites !== undefined) {
              contact.discoveryBlockedSites = normalizeBlockedSites(updates.discoveryBlockedSites);
            }
            if (updates.card !== undefined) {
              contact.card = updates.card;
            }
            if (updates.rel !== undefined) {
              contact.rel = updates.rel;
            }
            if (updates.pairKa !== undefined) {
              contact.pairKa = updates.pairKa;
            }
            if (updates.relay !== undefined) {
              contact.relay = updates.relay || undefined;
            }
            Object.assign(contact, v2Of(updates));
            if (updates.addresses) {
              // newest first (what you pay them at from now), older ones kept:
              // a thread opened on one still finds them, earlier memos stay theirs
              const next = updates.addresses;
              const old = contact.addresses;
              const same = (a: Omit<ContactAddress, 'id'>, o: ContactAddress) =>
                o.network === a.network && o.address === a.address;
              contact.addresses = [
                ...next.map(a => old.find(o => same(a, o)) ?? { ...a, id: generateId() }),
                ...old.filter(o => !next.some(a => same(a, o))),
              ];
            }
          }
        });

        await persist();
      },

      removeContact: async id => {
        set(state => {
          state.contacts.contacts = (
            Array.isArray(state.contacts.contacts) ? state.contacts.contacts : []
          ).filter(c => c.id !== id);
        });

        await persist();
      },

      mergeContacts: async (keepId, dropId) => {
        if (keepId === dropId) {
          return;
        }
        set(state => {
          const list = Array.isArray(state.contacts.contacts) ? state.contacts.contacts : [];
          const keep = list.find(c => c.id === keepId);
          const drop = list.find(c => c.id === dropId);
          if (!keep || !drop) {
            return;
          }
          const merged = mergeContactRecords(keep, drop);
          state.contacts.contacts = list
            .filter(c => c.id !== dropId)
            .map(c => (c.id === keepId ? merged : c));
        });

        await persist();
      },

      toggleFavorite: async id => {
        set(state => {
          const contact = (
            Array.isArray(state.contacts.contacts) ? state.contacts.contacts : []
          ).find(c => c.id === id);
          if (contact) {
            contact.favorite = !contact.favorite;
          }
        });

        await persist();
      },

      addAddress: async (contactId, addressData) => {
        const addr: ContactAddress = {
          id: generateId(),
          network: addressData.network,
          address: addressData.address.trim(),
          chainId: addressData.chainId?.trim() || undefined,
          notes: addressData.notes?.trim() || undefined,
        };

        set(state => {
          const contact = (
            Array.isArray(state.contacts.contacts) ? state.contacts.contacts : []
          ).find(c => c.id === contactId);
          if (contact) {
            contact.addresses.push(addr);
          }
        });

        await persist();
        return addr;
      },

      updateAddress: async (contactId, addressId, updates) => {
        set(state => {
          const contact = (
            Array.isArray(state.contacts.contacts) ? state.contacts.contacts : []
          ).find(c => c.id === contactId);
          if (contact) {
            const addr = contact.addresses.find(a => a.id === addressId);
            if (addr) {
              if (updates.network !== undefined) {
                addr.network = updates.network;
              }
              if (updates.address !== undefined) {
                addr.address = updates.address.trim();
              }
              if (updates.chainId !== undefined) {
                addr.chainId = updates.chainId.trim() || undefined;
              }
              if (updates.notes !== undefined) {
                addr.notes = updates.notes.trim() || undefined;
              }
            }
          }
        });

        await persist();
      },

      removeAddress: async (contactId, addressId) => {
        set(state => {
          const contact = (
            Array.isArray(state.contacts.contacts) ? state.contacts.contacts : []
          ).find(c => c.id === contactId);
          if (contact) {
            contact.addresses = contact.addresses.filter(a => a.id !== addressId);
          }
        });

        await persist();
      },

      markAddressUsed: async (contactId, addressId) => {
        set(state => {
          const contact = (
            Array.isArray(state.contacts.contacts) ? state.contacts.contacts : []
          ).find(c => c.id === contactId);
          if (contact) {
            const addr = contact.addresses.find(a => a.id === addressId);
            if (addr) {
              addr.lastUsedAt = Date.now();
            }
          }
        });

        await persist();
      },

      findByAddress: address => {
        const normalized = address.toLowerCase();
        for (const contact of safeContacts()) {
          const addr = contact.addresses.find(a => a.address.toLowerCase() === normalized);
          if (addr) {
            return { contact, address: addr };
          }
        }
        return undefined;
      },

      getAddressesByNetwork: network => {
        const results: { contact: Contact; address: ContactAddress }[] = [];
        for (const contact of safeContacts()) {
          for (const addr of contact.addresses) {
            if (addr.network === network) {
              results.push({ contact, address: addr });
            }
          }
        }
        return results;
      },

      getFavorites: () => {
        return safeContacts().filter(c => c.favorite);
      },

      getRecentAddresses: (limit = 5) => {
        const results: { contact: Contact; address: ContactAddress; lastUsed: number }[] = [];
        for (const contact of safeContacts()) {
          for (const addr of contact.addresses) {
            if (addr.lastUsedAt) {
              results.push({ contact, address: addr, lastUsed: addr.lastUsedAt });
            }
          }
        }
        return results
          .sort((a, b) => b.lastUsed - a.lastUsed)
          .slice(0, limit)
          .map(({ contact, address }) => ({ contact, address }));
      },

      search: query => {
        const q = query.toLowerCase();
        return safeContacts().filter(
          c =>
            c.name.toLowerCase().includes(q) ||
            c.notes?.toLowerCase().includes(q) ||
            c.website?.toLowerCase().includes(q) ||
            c.zcashme?.toLowerCase().includes(q) ||
            c.groups?.some(g => g.toLowerCase().includes(q)) ||
            c.introduced?.origin.toLowerCase().includes(q) ||
            c.introduced?.name?.toLowerCase().includes(q) ||
            c.sites?.some(
              s =>
                s.site.toLowerCase().includes(q) ||
                s.handle?.toLowerCase().includes(q) ||
                s.name?.toLowerCase().includes(q),
            ) ||
            c.addresses.some(
              a => a.address.toLowerCase().includes(q) || a.notes?.toLowerCase().includes(q),
            ),
        );
      },

      exportContacts: async (password: string) => {
        const allContacts = safeContacts();
        const plaintext = JSON.stringify(
          allContacts.map(c => ({
            name: c.name,
            zid: c.zid,
            website: c.website,
            notes: c.notes,
            favorite: c.favorite,
            zcashme: c.zcashme,
            groups: c.groups,
            sites: c.sites,
            discoveryHidden: c.discoveryHidden,
            discoveryBlockedSites: c.discoveryBlockedSites,
            addresses: c.addresses.map(a => ({
              network: a.network,
              address: a.address,
              chainId: a.chainId,
              notes: a.notes,
            })),
          })),
        );

        const { key, keyPrint } = await Key.create(password);
        const box = await key.seal(plaintext);

        return {
          version: 3 as const,
          exportedAt: Date.now(),
          data: box.toJson(),
          keyPrint: keyPrint.toJson(),
        };
      },

      importContacts: async (data, password, mode) => {
        if (data.version !== 3) {
          throw new Error('unsupported export version - expected v3 (encrypted)');
        }

        const { KeyPrint: KP } = await import('@repo/encryption/key-print');
        const key = await Key.recreate(password, KP.fromJson(data.keyPrint));
        if (!key) {
          throw new Error("that password doesn't open this backup");
        }

        const plaintext = await key.unseal(Box.fromJson(data.data));
        if (!plaintext) {
          throw new Error("this backup didn't open · nothing was changed");
        }

        const imported = JSON.parse(plaintext) as {
          name: string;
          zid?: string;
          website?: string;
          notes?: string;
          favorite?: boolean;
          zcashme?: string;
          groups?: string[];
          sites?: ContactSiteIdentity[];
          discoveryHidden?: boolean;
          discoveryBlockedSites?: string[];
          addresses: {
            network: ContactNetwork;
            address: string;
            chainId?: string;
            notes?: string;
          }[];
        }[];

        const existingNames = new Set(safeContacts().map(c => c.name.toLowerCase()));

        const newContacts: Contact[] = imported
          .filter(c => mode === 'replace' || !existingNames.has(c.name.toLowerCase()))
          .map(c => ({
            id: generateId(),
            name: c.name,
            zid: c.zid,
            website: c.website,
            notes: c.notes,
            favorite: c.favorite,
            zcashme: c.zcashme,
            groups: normalizeGroups(c.groups),
            sites: normalizeSites(c.sites),
            discoveryHidden: c.discoveryHidden || undefined,
            discoveryBlockedSites: normalizeBlockedSites(c.discoveryBlockedSites),
            createdAt: Date.now(),
            addresses: c.addresses.map(a => ({
              id: generateId(),
              network: a.network,
              address: a.address,
              chainId: a.chainId,
              notes: a.notes,
            })),
          }));

        set(state => {
          if (mode === 'replace') {
            state.contacts.contacts = newContacts;
          } else {
            if (!Array.isArray(state.contacts.contacts)) {
              state.contacts.contacts = [];
            }
            state.contacts.contacts.push(...newContacts);
          }
        });

        await persist();
        return newContacts.length;
      },

      clearAll: async () => {
        set(state => {
          state.contacts.contacts = [];
        });
        await persist();
      },

      exportPersonalData: async (password: string) => {
        // whole contacts, ids and cards included: the per-contact address and
        // zid are functions of the id, so a restore must keep it
        const contacts = safeContacts();
        const sent = await readSentRecords();
        const txNotes = await readTxNotes();
        const egress = await exportEgressChoices();

        const pockets = get().pockets.book;
        const settings = await exportSettings(get().privacy.settings, backupWallets());
        // wallet labels, keyed by zid (survives a reinstall) falling back to
        // the vault id, same scheme pockets use for their owner key.
        const walletNames = Object.fromEntries(
          get().keyRing.keyInfos.map(k => [pocketOwner(k), k.name]),
        );
        const passwordLogins = await readPasswordLogins();
        const passkeyGrants = await readPasskeyGrants();
        const yourAddresses = await readYourAddresses();
        // the relationship counters, keyed like walletNames: the vault id a
        // restore makes is new, so the old one rides along to map contacts
        const relNext: Record<string, BackupRelNext> = {};
        for (const k of get().keyRing.keyInfos) {
          relNext[pocketOwner(k)] = { walletId: k.id, next: await readRelationshipCounters(k.id) };
        }
        // rooms you are in and their relay history, capped per thread
        const people = await readPeopleBackup();
        // each pocket's lp address index: a liquidity position is credited to it
        const ownerOf = (id: string) => {
          const k = get().keyRing.keyInfos.find(x => x.id === id);
          return k && pocketOwner(k);
        };
        const lp = await exportLp(ownerOf);
        // only the pockets that chose to add with rune too: their opt-in and index, never a key
        const lpRune = await exportLpRune(ownerOf, box => get().keyRing.openSealed(box));
        const plaintext = JSON.stringify({
          lp,
          lpRune,
          relNext,
          people,
          passwordLogins,
          passkeyGrants,
          yourAddresses,
          contacts,
          sent,
          txNotes,
          pockets,
          egress,
          settings,
          walletNames,
        });
        const { key, keyPrint } = await Key.create(password);
        const box = await key.seal(plaintext);

        return {
          version: 4 as const,
          exportedAt: Date.now(),
          data: box.toJson(),
          keyPrint: keyPrint.toJson(),
        };
      },

      importPersonalData: async (data, password, mode) => {
        if (data.version !== 4) {
          throw new Error('unsupported backup version - expected v4');
        }
        const { KeyPrint: KP } = await import('@repo/encryption/key-print');
        const key = await Key.recreate(password, KP.fromJson(data.keyPrint));
        if (!key) {
          throw new Error("that password doesn't open this backup");
        }
        const plaintext = await key.unseal(Box.fromJson(data.data));
        if (!plaintext) {
          throw new Error("this backup didn't open · nothing was changed");
        }
        const parsed = JSON.parse(plaintext) as {
          /** backups made before ids were kept carry no ids */
          contacts: BackupContact[];
          sent: SentTxRecord[];
          txNotes: Record<string, string>;
          /** zcash pocket names (absent in backups made before pockets) */
          pockets?: unknown;
          /** egress choices (absent in backups made before the egress policy) */
          egress?: Partial<EgressChoices>;
          /** privacy settings + preferences (absent in older backups) */
          settings?: SettingsBackup;
          /** wallet labels by owner key (absent in older backups) */
          walletNames?: Record<string, string>;
          /** the passwords tool's saved logins (absent in older backups) */
          passwordLogins?: unknown;
          /** which wallet made a passkey for which site (absent in older backups) */
          passkeyGrants?: unknown;
          /** your own addresses on other chains (absent in older backups) */
          yourAddresses?: unknown;
          /** people rooms and relay history (absent in older backups) */
          people?: unknown;
          /** relationship counters by owner key (absent in older backups) */
          relNext?: Record<string, BackupRelNext>;
          /** each pocket's lp address index by owner key (absent in older backups) */
          lp?: unknown;
          /** the pockets that opted in to adding with rune: { index, on } (absent unless one did) */
          lpRune?: unknown;
        };

        // the vault id a backup's relationships name may be one this restore
        // replaced: map it to the wallet with the same owner key here
        const walletFor = new Map<string, string>();
        for (const k of get().keyRing.keyInfos) {
          walletFor.set(k.id, k.id);
          const old = parsed.relNext?.[pocketOwner(k)]?.walletId;
          if (typeof old === 'string') {
            walletFor.set(old, k.id);
          }
        }
        const backupContacts = (parsed.contacts ?? []).map(c => {
          const here = c.rel && walletFor.get(c.rel.walletId);
          return here && c.rel ? { ...c, rel: { ...c.rel, walletId: here } } : c;
        });
        const newContacts = restoreContacts(backupContacts, safeContacts(), mode);
        set(state => {
          if (mode === 'replace') {
            state.contacts.contacts = newContacts;
          } else {
            if (!Array.isArray(state.contacts.contacts)) {
              state.contacts.contacts = [];
            }
            state.contacts.contacts.push(...newContacts);
          }
        });
        await persist();

        // send history + tx notes live outside the contacts store
        await writeSentRecords(parsed.sent ?? []);
        await writeTxNotes(parsed.txNotes ?? {}, mode);
        await get().pockets.restore(parsed.pockets, mode);
        for (const [owner, name] of Object.entries(parsed.walletNames ?? {})) {
          const key = get().keyRing.keyInfos.find(k => pocketOwner(k) === owner);
          if (key && key.name !== name) {
            await get()
              .keyRing.renameKeyRing(key.id, name)
              .catch(() => {});
          }
        }
        // never hand a `j` out twice: each wallet's counter goes to at least
        // max(backed-up counter, 1 + every j its contacts hold)
        for (const k of get().keyRing.keyInfos) {
          // and every card you showed, answered or not: its j was handed out too
          const shown = (
            Array.isArray((parsed.people as { rooms?: unknown } | undefined)?.rooms)
              ? (
                  parsed.people as {
                    rooms: { walletId?: string; signer?: { gen?: number; j?: number } }[];
                  }
                ).rooms
              : []
          ).flatMap(r =>
            r.walletId && walletFor.get(r.walletId) === k.id && typeof r.signer?.j === 'number'
              ? [{ walletId: k.id, gen: Number(r.signer.gen), j: r.signer.j }]
              : [],
          );
          const rels = [...safeContacts(), ...backupContacts]
            .map(c => c.rel)
            .filter((r): r is ContactRel => !!r && r.walletId === k.id)
            .concat(shown);
          const floor = relationshipFloor(rels);
          const backed = parsed.relNext?.[pocketOwner(k)]?.next ?? {};
          for (const [gen, n] of Object.entries(backed)) {
            floor[gen] = Math.max(floor[gen] ?? 0, n);
          }
          await raiseRelationshipCounters(k.id, floor);
        }
        await importEgressChoices(parsed.egress);
        await restoreLp(
          parsed.lp,
          owner => get().keyRing.keyInfos.find(k => pocketOwner(k) === owner)?.id,
        );
        await restoreLpRune(
          parsed.lpRune,
          owner => get().keyRing.keyInfos.find(k => pocketOwner(k) === owner)?.id,
          plain => get().keyRing.sealSecret(plain),
        );
        if (parsed.passwordLogins !== undefined) {
          await restorePasswordLogins(parsed.passwordLogins, mode);
        }
        if (parsed.passkeyGrants !== undefined) {
          await restorePasskeyGrants(parsed.passkeyGrants, mode);
        }
        if (parsed.yourAddresses !== undefined) {
          await restoreYourAddresses(parsed.yourAddresses, mode);
        }
        if (parsed.people !== undefined) {
          await restorePeopleBackup(parsed.people, mode);
        }
        const current = get().privacy.settings;
        const privacy = restoredPrivacy(current, parsed.settings?.privacy);
        for (const key of Object.keys(privacy) as (keyof PrivacySettings)[]) {
          if (privacy[key] !== current[key]) {
            await get().privacy.setSetting(key, privacy[key] as never);
          }
        }
        await importPrefs(parsed.settings?.prefs);
        await importNodePools(parsed.settings?.nodePools);
        await importBirthdays(parsed.settings?.birthdays, backupWallets());
        await importTIndices(parsed.settings?.tIndices);
        await importHyperliquidAccounts(parsed.settings?.hyperliquidAccounts);
        await importProxy(parsed.settings?.proxy);

        return {
          contacts: newContacts.length,
          sent: (parsed.sent ?? []).length,
          notes: Object.keys(parsed.txNotes ?? {}).length,
        };
      },
    };
  };

// selectors
export const contactsSelector = (state: AllSlices) => state.contacts;
export const allContactsSelector = (state: AllSlices) =>
  Array.isArray(state.contacts.contacts) ? state.contacts.contacts : [];
export const favoriteContactsSelector = (state: AllSlices) => state.contacts.getFavorites();
