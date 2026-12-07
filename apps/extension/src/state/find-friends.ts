/**
 * "friends can find you here": the per-site grant for private contact
 * discovery (spec design-social 2.10, founder answer 4: off until the person
 * turns it on). A site may run zafu_discover_contacts only when discovery is
 * on AND this site holds the grant. Kept on the site's own preference
 * (`zidPreferences[origin].findFriends`), so it lives and dies with the site.
 */

import { localExtStorage } from '@repo/storage-chrome/local';
import { discoveryOn } from '../config/contact-discovery-relay';
import type { OnlineVisibility, ZidSitePreference } from './identity';
import type { PresencePolicy } from './contact-discovery';

const DEFAULT_PREF: ZidSitePreference = { mode: 'site', rotation: 0, identity: 'default' };

type Prefs = Record<string, ZidSitePreference>;

export const siteFindsFriends = async (origin: string): Promise<boolean> =>
  ((await localExtStorage.get('zidPreferences')) as Prefs | undefined)?.[origin]?.findFriends ===
  true;

/** read one site's stored identity preference (mode, rotation, identity, findFriends, visibility) */
export const getSiteZidPref = async (origin: string): Promise<ZidSitePreference | undefined> => {
  const raw = ((await localExtStorage.get('zidPreferences')) as Prefs | undefined)?.[origin];
  if (!raw) {
    return undefined;
  }
  return {
    mode: raw.mode === 'cross-site' ? 'cross-site' : 'site',
    rotation: raw.rotation ?? 0,
    identity: raw.identity ?? 'default',
    ...(raw.findFriends !== undefined ? { findFriends: raw.findFriends } : {}),
    ...(raw.visibility ? { visibility: raw.visibility } : {}),
    ...(raw.visibilityGroups?.length ? { visibilityGroups: raw.visibilityGroups } : {}),
  };
};

/** switch one site between per-site and cross-site identity, keeping rotation and findFriends */
export const setSiteZidMode = async (
  origin: string,
  mode: 'site' | 'cross-site',
): Promise<ZidSitePreference> => {
  const prefs = { ...((await localExtStorage.get('zidPreferences')) as Prefs | undefined) };
  const next: ZidSitePreference = { ...(prefs[origin] ?? DEFAULT_PREF), mode };
  prefs[origin] = next;
  await localExtStorage.set('zidPreferences', prefs);
  return next;
};

/** read wallet-wide gradual online visibility policy (defaults to 'friends' when unset) */
export const getOnlineVisibility = async (): Promise<PresencePolicy> => {
  const stored = await localExtStorage.get('zidDiscovery');
  return {
    visibility: stored?.visibility ?? 'friends',
    ...(stored?.visibilityGroups?.length ? { groups: stored.visibilityGroups } : {}),
  };
};

/** update wallet-wide gradual online visibility without clobbering relay settings */
export const setOnlineVisibility = async (
  visibility: OnlineVisibility,
  groups?: string[],
): Promise<void> => {
  const stored = await localExtStorage.get('zidDiscovery');
  const clean = groups?.map(g => g.trim().toLowerCase()).filter(Boolean);
  await localExtStorage.set('zidDiscovery', {
    enabled: discoveryOn(stored),
    relayEndpoint: stored?.relayEndpoint ?? '',
    relayToken: stored?.relayToken ?? '',
    visibility,
    ...(clean?.length ? { visibilityGroups: [...new Set(clean)] } : {}),
  });
};

/** update a single site's gradual visibility override (`undefined` follows wallet-wide setting) */
export const setSiteVisibility = async (
  origin: string,
  visibility?: OnlineVisibility,
  groups?: string[],
): Promise<void> => {
  const prefs = { ...((await localExtStorage.get('zidPreferences')) as Prefs | undefined) };
  const cur: ZidSitePreference = { ...(prefs[origin] ?? DEFAULT_PREF) };
  if (visibility) {
    cur.visibility = visibility;
  } else {
    delete cur.visibility;
  }
  const clean = groups?.map(g => g.trim().toLowerCase()).filter(Boolean);
  if (visibility === 'groups' && clean?.length) {
    cur.visibilityGroups = [...new Set(clean)];
  } else {
    delete cur.visibilityGroups;
  }
  prefs[origin] = cur;
  await localExtStorage.set('zidPreferences', prefs);
};

/** read a site's optional visibility override (undefined = inherit wallet-wide policy) */
export const siteVisibilityPolicy = async (origin: string): Promise<PresencePolicy | undefined> => {
  const pref = await getSiteZidPref(origin);
  if (!pref?.visibility) {
    return undefined;
  }
  return {
    visibility: pref.visibility,
    ...(pref.visibilityGroups?.length ? { groups: pref.visibilityGroups } : {}),
  };
};

/**
 * Turn the grant on or off for one site. Turning it on also turns discovery
 * on (keeping any relay the person configured): the first grant is the
 * opt-in for the one discovery destination in "everything zafu talks to".
 * Turning it off touches only this site, and withdraws its beacon at once
 * (discovery-presence-port).
 */
export const setSiteFindsFriends = async (origin: string, on: boolean): Promise<void> => {
  // discovery first: an open page of this site starts holding presence the
  // moment its grant lands, and must find discovery already on
  if (on) {
    const stored = await localExtStorage.get('zidDiscovery');
    await localExtStorage.set('zidDiscovery', {
      ...stored,
      enabled: true,
      relayEndpoint: stored?.relayEndpoint ?? '',
      relayToken: stored?.relayToken ?? '',
    });
  }
  const prefs = { ...((await localExtStorage.get('zidPreferences')) as Prefs | undefined) };
  prefs[origin] = { ...(prefs[origin] ?? DEFAULT_PREF), findFriends: on };
  await localExtStorage.set('zidPreferences', prefs);
};

/** discovery on wallet-wide (the relay may still be refused by the site gate) */
export const discoveryEnabled = async (): Promise<boolean> =>
  discoveryOn(await localExtStorage.get('zidDiscovery'));
