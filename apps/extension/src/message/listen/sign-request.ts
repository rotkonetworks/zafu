/**
 * listen for identity sign requests from web origins ("login with zafu").
 *
 * flow:
 * 1. dApp sends { type: 'zafu_sign', challengeHex, statement? } via chrome.runtime.sendMessage
 * 2. validate the challenge (hex, even length, 1-1024 bytes)
 * 3. open the SignRequest popup for explicit per-request user confirmation
 *    (the popup shows the calling origin + the challenge / statement)
 * 4. on approval the popup signs with the SITE-SCOPED ZID ed25519 key and
 *    returns { signature, publicKey }; sign_identity is granted afterwards
 *    (unless the person turned it off for this site), so the site shows up on
 *    the identity page and its next sign-ins are remembered
 * 5. a site holding sign_identity (time-limited, see TIME_LIMITED_CAPABILITIES)
 *    is signed for without a popup while a phrase wallet is unlocked: the key
 *    is the site's own, so the grant is "this site may know it is me", never
 *    a key another site or zafu's own messages answer to
 *
 * Gate: requests must come from a valid top-level page (isValidExternalSender
 * rejects sub-frames and malformed senders), but there is NO connect-first
 * requirement - any such origin may prompt, and the user's per-request approval
 * in the popup IS the consent. This is safe because the signing key is derived
 * PER ORIGIN: a signature obtained by one site is under that site's ZID key and
 * cannot be replayed at another, so an unapproved origin can at most prompt the
 * user, never obtain a cross-site-usable signature. Relying parties must still
 * bind their origin + a fresh nonce into the challenge (SIWE-style) - the wallet
 * signs exactly the challenge bytes it is given.
 */

import { getOriginPermissions, grantCapability } from '@repo/storage-chrome/origin';
import { hasCapability, isDenied } from '@repo/storage-chrome/capabilities';
import { UserChoice } from '@repo/storage-chrome/records';
import { PopupType } from '../popup';
import { popup } from '../../popup';
import { openPanelOnGesture } from '../../side-panel-pref';
import { isValidExternalSender } from '../../senders/external';
import { localExtStorage } from '@repo/storage-chrome/local';
import type { EncryptedVault } from '../../state/keyring/types';
import type { ZidShareRecord } from '../../state/identity';
import type { ZafuSignRequest, ZafuSignResponse } from '@zafu/protocol';
import { SIGN_REQUEST_TYPE } from './zafu-method-names';
import { CAPS, walletKind } from '../../signing/wallet-kind';
import { unlockedMnemonic } from './unlocked-mnemonic';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { pqKeyAuthMessage } from '@zafu/pq';
import { ZAFU_SIGN_PQ_SUITE } from '@zafu/protocol';

// request/response shapes come from the shared @zafu/protocol contract, so any
// drift from the wallet<->dapp wire (and from the @zafu/zid SDK that builds
// these messages) is a compile error. SignResponse is re-exported under its
// historical name for the popups that import it from here.
type SignRequestMessage = ZafuSignRequest;
export type SignResponse = ZafuSignResponse;

const isSignRequest = (req: unknown): req is SignRequestMessage =>
  typeof req === 'object' &&
  req !== null &&
  'type' in req &&
  (req as { type: unknown }).type === SIGN_REQUEST_TYPE &&
  'challengeHex' in req &&
  typeof (req as { challengeHex: unknown }).challengeHex === 'string';

export const signRequestListener = (
  req: unknown,
  sender: chrome.runtime.MessageSender,
  respond: (r: SignResponse) => void,
): boolean => {
  if (!isSignRequest(req)) {
    return false;
  }

  if (!isValidExternalSender(sender)) {
    return false;
  }

  void handleSignRequest(req, sender).then(respond);
  return true;
};

/**
 * The site's ed25519 key signs `zafu_sign` challenges as they are (the v1
 * contract every relying party verifies) and also signs zafu's own messages,
 * such as the PQ prekey authentication (`lp("zafu-pq-key-auth-v1") || ...`).
 * Without a domain prefix on `zafu_sign`, a site could have the user sign a
 * crafted prekey message for a PQ key of its choosing. Adding a prefix would
 * break every verifier, so instead a challenge shaped like one of zafu's own -
 * a big-endian u32 length followed by "zafu-" - is refused.
 */
export const isReservedChallenge = (challengeHex: string): boolean => {
  const head = challengeHex.slice(0, 18).toLowerCase();
  if (head.length < 18) {
    return false;
  }
  const len = Number.parseInt(head.slice(0, 8), 16);
  // "zafu-" in hex
  return head.slice(8) === '7a6166752d' && len >= 5 && len <= challengeHex.length / 2 - 4;
};

/** origins whose last sign-in went through without a popup (this worker's lifetime) */
const silentOrigins = new Set<string>();

const handleSignRequest = async (
  req: SignRequestMessage,
  sender: { origin: string; tab: chrome.tabs.Tab },
): Promise<SignResponse> => {
  // validate challenge up front: 1-1024 bytes, hex, even length. Rejecting
  // malformed input here (invalid_request) avoids showing the user a sign popup
  // for a challenge that would only fail post-crypto with a generic error.
  if (
    !req.challengeHex ||
    req.challengeHex.length < 2 ||
    req.challengeHex.length > 2048 ||
    req.challengeHex.length % 2 !== 0 ||
    !/^[0-9a-fA-F]+$/.test(req.challengeHex)
  ) {
    return {
      success: false,
      error: 'invalid challenge: must be 1-1024 bytes hex-encoded',
      code: 'invalid_request',
    };
  }

  if (isReservedChallenge(req.challengeHex)) {
    return {
      success: false,
      error: 'invalid challenge: these bytes are reserved for zafu itself',
      code: 'invalid_request',
    };
  }

  // before the first await, so the sign-in click still counts. A site that
  // signed in silently last time most likely does again: no panel for it.
  if (!silentOrigins.has(sender.origin)) {
    openPanelOnGesture(sender);
  }

  try {
    // who holds the key: a phrase signs here, a zigner answers a QR, and a
    // device that cannot sign a ZID is told so before any popup opens.
    const vaults = ((await localExtStorage.get('vaults')) ?? []) as EncryptedVault[];
    const selectedId = await localExtStorage.get('selectedVaultId');
    const selectedVault = vaults.find(v => v.id === selectedId);
    const kind = selectedVault && walletKind(selectedVault);
    const refusal = kind && CAPS[kind].zid;
    if (refusal) {
      return { success: false, error: refusal, code: 'not_available' };
    }
    const isAirgap = kind === 'zigner';
    const zidPubkey = isAirgap
      ? (selectedVault?.insensitive?.['zid'] as string | undefined)
      : undefined;

    const perms = await getOriginPermissions(sender.origin);
    // a cross-site key is the one every cross-site site sees: what it signs could
    // be presented elsewhere, so it is never signed without the person looking
    const { zidPreferenceFor } = await import('../../state/identity');
    const crossSite = (await zidPreferenceFor(sender.origin))?.mode === 'cross-site';
    if (kind === 'hot' && !crossSite && hasCapability(perms, 'sign_identity')) {
      const signed = await signRemembered(sender.origin, req.challengeHex);
      if (signed) {
        silentOrigins.add(sender.origin);
        await logShare(sender.origin, signed.publicKey);
        const pq = await pqSignIn(sender.origin, req.challengeHex, signed.publicKey);
        return { success: true, ...signed, ...(pq ? { pq } : {}) };
      }
      return { success: false, error: 'wallet locked', code: 'locked' };
    }
    silentOrigins.delete(sender.origin);

    const popupResponse = await popup(PopupType.SignRequest, {
      origin: sender.origin,
      favIconUrl: sender.tab?.favIconUrl,
      title: sender.tab?.title,
      challengeHex: req.challengeHex,
      statement: req.statement,
      isAirgap,
      zidPubkey,
    });

    if (popupResponse?.choice !== UserChoice.Approved) {
      return { success: false, error: 'user denied', code: 'denied' };
    }

    const { signature, publicKey } = popupResponse;

    // remember this site's sign-ins from now on, unless the person said no for it
    if (!isDenied(perms, 'sign_identity')) {
      await grantCapability(sender.origin, 'sign_identity');
    }

    if (publicKey) {
      await logShare(sender.origin, publicKey);
    }

    // a phrase signed it: the same sign-in, post-quantum (zigner holds no falconed key)
    const pq =
      isAirgap || !publicKey
        ? undefined
        : await pqSignIn(sender.origin, req.challengeHex, publicKey);
    return {
      success: true,
      signature,
      publicKey,
      ...(pq ? { pq } : {}),
    };
  } catch (e) {
    console.error('sign request failed:', e);
    return { success: false, error: 'signing failed', code: 'internal_error' };
  }
};

/**
 * Sign for a remembered site with its own identity key, unlocking zafu first if
 * its session lapsed (the unlock is the only prompt). Null when it stays locked.
 */
const signRemembered = async (
  origin: string,
  challengeHex: string,
): Promise<{ signature: string; publicKey: string } | null> => {
  const mnemonic = await unlockedMnemonic(origin);
  if (!mnemonic) {
    return null;
  }
  const { signZid, getZidIndex, zidPreferenceFor } = await import('../../state/identity');
  return signZid(
    mnemonic,
    origin,
    hexToBytes(challengeHex),
    await zidPreferenceFor(origin),
    await getZidIndex(),
  );
};

/**
 * The sign-in signed by the site's falconed key too, once this site was
 * given one (state/site-pq): over `pqKeyAuthMessage(ZAFU_SIGN_PQ_SUITE, origin, 0,
 * challenge)`, so it names the site it is for (no replay elsewhere) and is
 * never one of zafu's own signatures. Undefined when not given, locked, or
 * when `publicKey` is not this site's key.
 */
export const pqSignIn = async (
  origin: string,
  challengeHex: string,
  publicKey: string,
): Promise<{ falconedKey: string; falconedSignature: string } | undefined> => {
  const mnemonic = await unlockedMnemonic(origin);
  const { siteGetsFalconed } = await import('../../state/site-pq');
  if (!mnemonic || !(await siteGetsFalconed(origin))) {
    return undefined;
  }
  const { siteFalconedSeed, zidSiteKeys } = await import('../../state/identity');
  const { falconedPublicKey, falconedSign } = await import('../../state/falconed');
  const site = await zidSiteKeys(origin);
  const { seed, sitePublicKey } = siteFalconedSeed(mnemonic, origin, site.pref, site.zidIndex);
  try {
    // only beside the key that signed: another identity (or an es256 sign-in) gets none
    if (bytesToHex(sitePublicKey) !== publicKey.toLowerCase()) {
      return undefined;
    }
    return {
      falconedKey: bytesToHex(await falconedPublicKey(seed)),
      falconedSignature: bytesToHex(
        await falconedSign(
          seed,
          pqKeyAuthMessage(ZAFU_SIGN_PQ_SUITE, origin, 0, hexToBytes(challengeHex)),
        ),
      ),
    };
  } finally {
    seed.fill(0);
  }
};

/** log the shared zid (done in service worker so it persists even if popup closes) */
const logShare = async (origin: string, publicKey: string): Promise<void> => {
  const log = ((await localExtStorage.get('zidShareLog')) ?? []) as ZidShareRecord[];
  // a log another build wrote in a shape this one cannot read is left
  // alone: rewriting it as a fresh list would drop its entries
  const alreadyLogged =
    !Array.isArray(log) || log.some(r => r.publicKey === publicKey && r.sharedWith === origin);
  if (!alreadyLogged) {
    log.push({ publicKey, sharedWith: origin, sharedAt: Date.now(), identity: 'default' });
    await localExtStorage.set('zidShareLog', log);
  }
};
