/**
 * Pure Steam-style contact organization: tiers, cross-site identities,
 * categories, filtering, section grouping, and pending invites.
 */

import {
  isMutual,
  normalizeSite,
  type Contact,
  type ContactSiteIdentity,
} from '../../../state/contacts';
import type { ZidPin } from '../../../state/identity';
import type { PeopleRoom } from '../../../people/vault';
import { identityLabel } from '../identity/use-identity';
import { cardLine, listed } from '../inbox/waiting-cards';

export type GroupByMode = 'people' | 'groups' | 'identities' | 'sites';

export type ContactTier = 'friend' | 'waiting' | 'address';

export interface ContactSection {
  id: string;
  title: string;
  contacts: Contact[];
}

export interface ContactFilter {
  query?: string;
  group?: string;
  identityGen?: number;
  site?: string;
}

export interface LinkedSite extends ContactSiteIdentity {
  /** true when this entry came from an app introduction (`zafu_connect`) */
  introduced?: boolean;
}

export interface IdentityBucket {
  gen: number;
  label: string;
  count: number;
}

export type PendingInvite =
  | {
      kind: 'card';
      roomId: string;
      title: string;
      at: number;
      answers: number;
      cancelling: boolean;
    }
  | {
      kind: 'connect';
      roomId: string;
      name: string;
      site: string;
      at: number;
    };

export const byPinAndName = (a: Contact, b: Contact): number =>
  Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name);

/** whether a contact is a mutual friend, a one-way/older card, or address-only */
export const contactTier = (c: Contact, walletId?: string): ContactTier => {
  if (walletId ? isMutual(c, walletId) : !!(c.rel && c.pairKa && c.zid)) {
    return 'friend';
  }
  if (c.zid || c.card) {
    return 'waiting';
  }
  return 'address';
};

/** every site a contact is linked to: their introduction site plus any added site aliases */
export const contactSites = (c: Contact): LinkedSite[] => {
  const out: LinkedSite[] = [];
  const seen = new Set<string>();
  const add = (entry: LinkedSite) => {
    const site = normalizeSite(entry.site);
    if (!site) {
      return;
    }
    const key = `${site}|${(entry.handle ?? '').toLowerCase()}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    out.push({ ...entry, site });
  };
  if (c.introduced) {
    add({
      site: c.introduced.origin,
      handle: c.introduced.handle,
      name: c.introduced.name,
      at: c.introduced.at,
      introduced: true,
    });
  }
  for (const s of c.sites ?? []) {
    add(s);
  }
  return out;
};

/** sorted unique custom categories across all contacts */
export const allGroups = (contacts: readonly Contact[]): string[] => {
  const set = new Set<string>();
  for (const c of contacts) {
    for (const g of c.groups ?? []) {
      const t = g.trim().toLowerCase();
      if (t) {
        set.add(t);
      }
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
};

/** sorted unique site hosts across all contacts */
export const allContactSites = (contacts: readonly Contact[]): string[] => {
  const set = new Set<string>();
  for (const c of contacts) {
    for (const s of contactSites(c)) {
      set.add(s.site);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
};

/** all identity generations known from pins, active generation, or contacts */
export const allContactIdentities = (
  contacts: readonly Contact[],
  pins: readonly ZidPin[],
  activeGen: number,
): IdentityBucket[] => {
  const counts = new Map<number, number>();
  for (const c of contacts) {
    if (c.rel) {
      counts.set(c.rel.gen, (counts.get(c.rel.gen) ?? 0) + 1);
    }
  }
  const gens = new Set<number>([0, activeGen, ...pins.map(p => p.index), ...counts.keys()]);
  return [...gens]
    .sort((a, b) => a - b)
    .map(gen => ({
      gen,
      label: identityLabel(gen, pins),
      count: counts.get(gen) ?? 0,
    }));
};

/** filter contacts by search query, group tag, identity generation, and/or site */
export const filterContacts = (contacts: readonly Contact[], filter: ContactFilter): Contact[] => {
  const q = filter.query?.trim().toLowerCase() ?? '';
  const group = filter.group?.trim().toLowerCase();
  const site = filter.site ? normalizeSite(filter.site) : undefined;
  return contacts.filter(c => {
    if (group && !c.groups?.some(g => g.toLowerCase() === group)) {
      return false;
    }
    if (filter.identityGen !== undefined && c.rel?.gen !== filter.identityGen) {
      return false;
    }
    if (site && !contactSites(c).some(s => s.site === site)) {
      return false;
    }
    if (!q) {
      return true;
    }
    return (
      c.name.toLowerCase().includes(q) ||
      !!c.notes?.toLowerCase().includes(q) ||
      !!c.website?.toLowerCase().includes(q) ||
      !!c.zcashme?.toLowerCase().includes(q) ||
      !!c.groups?.some(g => g.toLowerCase().includes(q)) ||
      contactSites(c).some(
        s =>
          s.site.includes(q) ||
          !!s.handle?.toLowerCase().includes(q) ||
          !!s.name?.toLowerCase().includes(q),
      ) ||
      c.addresses.some(a => a.address.toLowerCase().includes(q))
    );
  });
};

/** group contacts into Steam-style sections for the active view mode */
export const groupContactsIntoSections = (
  contacts: readonly Contact[],
  mode: GroupByMode,
  opts: { walletId?: string; pins: readonly ZidPin[] },
): ContactSection[] => {
  if (!contacts.length) {
    return [];
  }
  if (mode === 'people') {
    const pinned = contacts.filter(c => c.favorite).sort(byPinAndName);
    const rest = contacts.filter(c => !c.favorite);
    const friends = rest
      .filter(c => contactTier(c, opts.walletId) !== 'address')
      .sort(byPinAndName);
    const addresses = rest
      .filter(c => contactTier(c, opts.walletId) === 'address')
      .sort(byPinAndName);
    return [
      { id: 'pinned', title: 'pinned', contacts: pinned },
      { id: 'friends', title: 'friends', contacts: friends },
      { id: 'addresses', title: 'saved addresses', contacts: addresses },
    ].filter(s => s.contacts.length > 0);
  }

  if (mode === 'groups') {
    const tags = allGroups(contacts);
    const sections: ContactSection[] = tags.map(tag => ({
      id: `group:${tag}`,
      title: tag,
      contacts: contacts.filter(c => c.groups?.includes(tag)).sort(byPinAndName),
    }));
    const ungrouped = contacts.filter(c => !c.groups?.length).sort(byPinAndName);
    if (ungrouped.length) {
      sections.push({ id: 'group:none', title: 'ungrouped', contacts: ungrouped });
    }
    return sections.filter(s => s.contacts.length > 0);
  }

  if (mode === 'identities') {
    const byGen = new Map<number, Contact[]>();
    const unlinked: Contact[] = [];
    for (const c of contacts) {
      if (c.rel) {
        const list = byGen.get(c.rel.gen) ?? [];
        list.push(c);
        byGen.set(c.rel.gen, list);
      } else {
        unlinked.push(c);
      }
    }
    const sections: ContactSection[] = [...byGen.entries()]
      .sort(([a], [b]) => a - b)
      .map(([gen, list]) => ({
        id: `id:${gen}`,
        title: identityLabel(gen, opts.pins),
        contacts: list.sort(byPinAndName),
      }));
    if (unlinked.length) {
      sections.push({
        id: 'id:none',
        title: 'no identity linked',
        contacts: unlinked.sort(byPinAndName),
      });
    }
    return sections;
  }

  // mode === 'sites'
  const bySite = new Map<string, Contact[]>();
  const direct: Contact[] = [];
  for (const c of contacts) {
    const linked = contactSites(c);
    if (!linked.length) {
      direct.push(c);
      continue;
    }
    const hosts = new Set(linked.map(s => s.site));
    for (const host of hosts) {
      const list = bySite.get(host) ?? [];
      list.push(c);
      bySite.set(host, list);
    }
  }
  const sections: ContactSection[] = [...bySite.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([site, list]) => ({
      id: `site:${site}`,
      title: site,
      contacts: list.sort(byPinAndName),
    }));
  if (direct.length) {
    sections.push({ id: 'site:direct', title: 'direct', contacts: direct.sort(byPinAndName) });
  }
  return sections;
};

/** pending friend activity: waiting outbound cards (answers first) + pending site introductions */
export const pendingInvitesOf = (rooms: readonly PeopleRoom[]): PendingInvite[] => {
  const out: PendingInvite[] = [];
  for (const r of rooms) {
    if (listed(r) && r.card) {
      const [title, at] = cardLine(r.card);
      out.push({
        kind: 'card',
        roomId: r.id,
        title,
        at,
        answers: r.card.answers?.length ?? 0,
        cancelling: r.card.state === 'cancelling',
      });
    } else if (r.kind === 'connect' && r.joined && r.connect && r.connect.state !== 'done') {
      out.push({
        kind: 'connect',
        roomId: r.id,
        name: r.name || 'someone',
        site: normalizeSite(r.connect.origin),
        at: r.connect.at,
      });
    }
  }
  return out.sort((a, b) => {
    const aAns = a.kind === 'card' && a.answers > 0 ? 1 : 0;
    const bAns = b.kind === 'card' && b.answers > 0 ? 1 : 0;
    return bAns - aAns || b.at - a.at;
  });
};
