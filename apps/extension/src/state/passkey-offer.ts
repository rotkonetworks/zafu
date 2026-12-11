import { localExtStorage } from '@repo/storage-chrome/local';
import type { OriginPermissions } from '@repo/storage-chrome/capabilities';
import { getAllPermissions } from '@repo/storage-chrome/origin';
import { getCapabilityMode } from './capability-modes';

/**
 * Whether zafu has anything to offer a page's passkey call, answered without
 * an await so the side panel can open inside the click that asked. The
 * intercept wraps WebAuthn on every page, and a panel that opens on a site zafu
 * holds nothing for (or with passkeys off) reads as zafu watching what people
 * type. This mirror only decides the panel; the worker's own checks still
 * decide the answer. Until it is seeded (a cold worker), it says no and an
 * approval falls back to a window.
 */
interface Offer {
  enabled: boolean;
  sites: readonly OriginPermissions[];
}

let offer: Offer = { enabled: false, sites: [] };

const refresh = (): void => {
  void Promise.all([getCapabilityMode('passkey'), getAllPermissions()])
    .then(([mode, sites]) => {
      offer = { enabled: mode === 'enabled', sites };
    })
    .catch(() => undefined);
};

/** Call once at service-worker startup. */
export const initPasskeyOffer = (): void => {
  refresh();
  try {
    localExtStorage.addListener(() => refresh());
  } catch {
    // no storage listener: the seeded value still serves
  }
};

const hostOf = (origin: string): string => {
  try {
    return new URL(origin).hostname;
  } catch {
    return '';
  }
};

/** a passkey made on one page of an rpId signs in on its siblings */
const underRpId = (origin: string, rpId: string): boolean => {
  const host = hostOf(origin);
  return host === rpId || host.endsWith(`.${rpId}`);
};

export const passkeyOffered = (
  kind: 'create' | 'get',
  origin: string,
  rpId: string,
  current: Offer = offer,
): boolean =>
  current.enabled &&
  (kind === 'create' ||
    current.sites.some(p =>
      p.origin === origin
        ? p.granted.includes('passkey') || p.granted.includes('connect')
        : p.granted.includes('passkey') && underRpId(p.origin, rpId),
    ));
