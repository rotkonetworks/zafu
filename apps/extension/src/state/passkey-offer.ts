import type { OriginPermissions } from '@repo/storage-chrome/capabilities';

/**
 * Whether zafu has anything to offer a page's passkey call. The intercept wraps
 * WebAuthn on every page, and a zafu screen on a site it holds nothing for (or
 * with passkeys off) reads as zafu watching what people type, beside their own
 * password manager. The page's bridge answers this from storage before it asks
 * the worker at all, so a cold worker is never woken for nothing; the worker's
 * own checks still decide the answer.
 */
export interface PasskeyOffer {
  enabled: boolean;
  sites: readonly OriginPermissions[];
}

/** the plain stored values the bridge reads: `capabilityModes` and `knownSites` */
export const offerFrom = (modes: unknown, sites: unknown): PasskeyOffer => ({
  enabled: (modes as { passkey?: unknown } | undefined)?.passkey === 'enabled',
  sites: Array.isArray(sites)
    ? (sites as unknown[]).filter(
        (s): s is OriginPermissions =>
          typeof s === 'object' &&
          s !== null &&
          typeof (s as { origin?: unknown }).origin === 'string' &&
          Array.isArray((s as { granted?: unknown }).granted),
      )
    : [],
});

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
  offer: PasskeyOffer,
): boolean =>
  offer.enabled &&
  (kind === 'create' ||
    offer.sites.some(p =>
      p.origin === origin
        ? p.granted.includes('passkey') || p.granted.includes('connect')
        : p.granted.includes('passkey') && underRpId(p.origin, rpId),
    ));
