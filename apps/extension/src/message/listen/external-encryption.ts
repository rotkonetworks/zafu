/**
 * external encryption API - sealed box encryption for third-party web apps.
 *
 * exposes zafu's ZID-derived encryption keys to external apps via
 * chrome.runtime.onMessageExternal. keys never leave the extension.
 *
 * supported messages:
 * - { type: 'zafu_encrypt', recipient, plaintext } - sealed box encrypt
 * - { type: 'zafu_decrypt', ciphertext, ephemeral_pubkey } - sealed box decrypt
 * - { type: 'zafu_zid_pubkey' } - get site-specific ZID ed25519 pubkey
 *
 * crypto: ephemeral x25519 DH -> HKDF-SHA256 -> AES-256-GCM
 * this is the NaCl crypto_box_seal pattern using Web Crypto + @noble/curves.
 */

import { ed25519 } from '@noble/curves/ed25519';
import { edwardsToMontgomeryPub, edwardsToMontgomeryPriv } from '@noble/curves/ed25519';
import { x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';
import { aesGcmEncrypt, aesGcmDecrypt } from '../../crypto/aes-gcm';
import { getOriginPermissions } from '@repo/storage-chrome/origin';
import { hasCapability, isDenied } from '@repo/storage-chrome/capabilities';
import type {
  ZafuEncryptRequest,
  ZafuEncryptResponse,
  ZafuDecryptRequest,
  ZafuDecryptResponse,
  ZafuZidPubkeyResponse,
} from '@zafu/protocol';
import {
  CONNECT_KA_MIKE_SUITE,
  CONNECT_KA_SUITE,
  CONNECT_MIKE_SUITE,
  SITE_FALCONED_SUITE,
  SITE_KEYS_SUITE,
  siteKeysVouched,
} from '@zafu/protocol';
import { ENCRYPTION_PUBLIC_METHODS } from './zafu-method-names';
import { sealXWing, openXWing, XWING_LENGTHS, pqKeyAuthMessage } from '@zafu/pq';
import { isValidExternalSender } from '../../senders/external';
import { requestCapabilityApprovalPopup } from './external-easteregg';
import { unlockedMnemonic } from './unlocked-mnemonic';

// PQ prekey rotation epoch: a coarse 1-week time bucket that indexes the site's
// X-Wing seed (P2 - epoch compartmentalization). Advertised alongside the key
// and echoed back on decrypt so the recipient derives the same epoch's seed.
//
// This is NOT forward secrecy, of any grain. Every epoch's seed is re-derived
// from the mnemonic on demand, and the epoch a decrypt uses comes from the
// caller, so whoever holds the mnemonic opens every past epoch, forever. What
// the rotation does buy: a leak of ONE epoch's seed (not the mnemonic) opens
// that week's boxes and no other.
const PQ_EPOCH_MS = 7 * 24 * 60 * 60 * 1000;
const pqEpoch = (): number => Math.floor(Date.now() / PQ_EPOCH_MS);

// -- types --
// the request/response shapes are the shared @zafu/protocol contract, imported
// here so a field that drifts from the wallet<->dapp wire is a compile error.

// -- rate limiting --

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 100;

/** per-origin call timestamps for rate limiting */
const callLog = new Map<string, number[]>();

const isRateLimited = (origin: string): boolean => {
  const now = Date.now();
  const calls = callLog.get(origin) ?? [];

  // prune old entries
  const recent = calls.filter(t => now - t < RATE_LIMIT_WINDOW_MS);
  callLog.set(origin, recent);

  if (recent.length >= RATE_LIMIT_MAX) {
    return true;
  }

  recent.push(now);
  return false;
};

// -- permission tracking --

/**
 * check if origin has encryption permission, or prompt for approval.
 * returns true if approved, false if denied.
 *
 * The persistent capability in storage is re-read on EVERY call (no in-memory
 * approved-origins cache): a cache would keep granting access after the user
 * revokes the capability in Settings until the service worker restarted. This
 * matches the FROST path's per-call re-check.
 *
 * The approval popup itself is opened by the SHARED
 * `requestCapabilityApprovalPopup` (external-easteregg.ts), not a local copy:
 * this module used to run its own window-open-and-wait loop, keyed by its
 * own `pendingApprovals` map, while the `#/approval/capability` screen it
 * opened always replies with `zafu_capability_result` - a message type only
 * external-easteregg.ts's listener ever read. Nothing in this file listened
 * for that reply (the dead `zafu_encryption_approval_result` internal type
 * this module DID listen for was never sent by anything), so every approval
 * was silently lost and `ensureApproved` always resolved as "cancelled" -
 * this was a real bug, made load-bearing once `encrypt` started expiring:
 * every renewal now runs the popup path, where it always used to fail. Going
 * through the shared helper fixes it by using the round-trip that actually
 * works, and also picks up the per-origin popup-spam guard
 * (`openApprovalPopup`'s `originsWithOpenPopup`) for free.
 */
const ensureApproved = async (
  origin: string,
  sender: chrome.runtime.MessageSender,
): Promise<boolean> => {
  // check persistent capability (authoritative; reflects revocation immediately)
  const perms = await getOriginPermissions(origin);
  if (hasCapability(perms, 'encrypt')) {
    return true;
  }
  if (isDenied(perms, 'encrypt')) {
    return false;
  }

  const outcome = await requestCapabilityApprovalPopup(origin, 'encrypt', sender);
  return outcome === 'approved';
};

// -- input validation --

const HEX_RE = /^[0-9a-fA-F]+$/;

const isValidHexPubkey = (hex: unknown, expectedBytes: number): hex is string =>
  typeof hex === 'string' && hex.length === expectedBytes * 2 && HEX_RE.test(hex);

/** upper bound on a single message (base64 chars); ~256 KiB of plaintext. Bounds
 *  service-worker CPU/memory from a hostile dapp and keeps sizes sane. */
const MAX_B64_LEN = 350_000;

const isValidBase64 = (s: unknown): s is string => {
  if (typeof s !== 'string' || s.length === 0 || s.length > MAX_B64_LEN) {
    return false;
  }
  try {
    const decoded = Uint8Array.from(atob(s), c => c.charCodeAt(0));
    return decoded.length > 0;
  } catch {
    return false;
  }
};

const base64ToBytes = (s: string): Uint8Array => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// chunked so a large buffer does not blow the argument limit of
// String.fromCharCode(...b) (that spread throws RangeError on ~100k+ bytes).
const bytesToBase64 = (b: Uint8Array): string => {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < b.length; i += CHUNK) {
    s += String.fromCharCode(...b.subarray(i, i + CHUNK));
  }
  return btoa(s);
};

// -- crypto primitives --

/**
 * build the HKDF info string that binds to both pubkeys.
 * prevents key confusion attacks by committing the DH to its participants.
 */
const buildInfo = (ephemeralPub: Uint8Array, recipientPub: Uint8Array): Uint8Array => {
  const infoStr = 'zafu-seal-v1:' + bytesToHex(ephemeralPub) + ':' + bytesToHex(recipientPub);
  return new TextEncoder().encode(infoStr);
};

/**
 * perform x25519 DH + HKDF-SHA256 -> 32-byte AES key.
 */
const deriveAesKey = (
  sharedSecret: Uint8Array,
  ephemeralPub: Uint8Array,
  recipientX25519Pub: Uint8Array,
): Uint8Array => {
  const info = buildInfo(ephemeralPub, recipientX25519Pub);
  return hkdf(sha256, sharedSecret, undefined, info, 32);
};

/**
 * validate an ed25519 public key by checking it's on the curve.
 * rejects low-order points, identity point, and malformed encodings.
 */
const validateEd25519Pubkey = (pubkeyBytes: Uint8Array): boolean => {
  try {
    // ExtendedPoint.fromHex validates the point is on the curve
    ed25519.ExtendedPoint.fromHex(pubkeyBytes);
    return true;
  } catch {
    return false;
  }
};

// -- handlers --

const handleEncrypt = async (msg: ZafuEncryptRequest): Promise<ZafuEncryptResponse> => {
  if (!isValidBase64(msg.plaintext)) {
    return {
      error: 'invalid plaintext: expected non-empty base64 string',
      code: 'invalid_request',
    };
  }

  // hybrid post-quantum path: the recipient advertised an X-Wing key
  // (zafu_zid_pubkey.pq_pubkey). Seal with X-Wing so a recorder cannot decrypt
  // it even with a future quantum computer. The ephemeral is inside the wire, so
  // ephemeral_pubkey is empty.
  if (msg.recipient_pq !== undefined) {
    if (!isValidHexPubkey(msg.recipient_pq, XWING_LENGTHS.publicKey)) {
      return {
        error: `invalid recipient_pq: expected ${XWING_LENGTHS.publicKey * 2} hex chars (X-Wing public key)`,
        code: 'invalid_request',
      };
    }
    try {
      const wire = sealXWing(hexToBytes(msg.recipient_pq), base64ToBytes(msg.plaintext));
      return { ciphertext: bytesToBase64(wire), ephemeral_pubkey: '' };
    } catch (e) {
      return { error: 'encryption failed: ' + String(e), code: 'internal_error' };
    }
  }

  // classical x25519 path
  if (!isValidHexPubkey(msg.recipient, 32)) {
    return {
      error: 'invalid recipient: expected 64 hex chars (32-byte ed25519 pubkey)',
      code: 'invalid_request',
    };
  }

  const recipientEd25519 = hexToBytes(msg.recipient);
  if (!validateEd25519Pubkey(recipientEd25519)) {
    return { error: 'invalid recipient: not a valid ed25519 public key', code: 'invalid_request' };
  }

  try {
    // convert recipient ed25519 pubkey to x25519
    const recipientX25519 = edwardsToMontgomeryPub(recipientEd25519);

    // generate ephemeral x25519 keypair
    const ephemeralPriv = randomBytes(32);
    const ephemeralPub = x25519.getPublicKey(ephemeralPriv);

    // DH: ephemeral_priv * recipient_x25519_pub
    const sharedSecret = x25519.getSharedSecret(ephemeralPriv, recipientX25519);
    ephemeralPriv.fill(0);

    // HKDF -> AES key
    const aesKey = deriveAesKey(sharedSecret, ephemeralPub, recipientX25519);
    sharedSecret.fill(0);

    // encrypt
    const plaintext = base64ToBytes(msg.plaintext);
    const sealed = await aesGcmEncrypt(aesKey, plaintext);
    aesKey.fill(0);

    return {
      ciphertext: bytesToBase64(sealed),
      ephemeral_pubkey: bytesToHex(ephemeralPub),
    };
  } catch (e) {
    return { error: 'encryption failed: ' + String(e), code: 'internal_error' };
  }
};

const handleDecrypt = async (
  msg: ZafuDecryptRequest,
  origin: string,
): Promise<ZafuDecryptResponse> => {
  // identity feature gate: if the user has disabled the zid layer,
  // decryption is unavailable (it'd derive their site-keypair which
  // is exactly the surface they turned off).
  const { isIdentityEnabledFromStorage } = await import('../../state/privacy');
  if (!(await isIdentityEnabledFromStorage())) {
    return { error: 'identity disabled in zafu settings', code: 'not_available' };
  }

  if (!isValidBase64(msg.ciphertext)) {
    return {
      error: 'invalid ciphertext: expected non-empty base64 string',
      code: 'invalid_request',
    };
  }

  // An empty ephemeral_pubkey marks a hybrid (X-Wing) sealed box - its ephemeral
  // is inside the ciphertext. A non-empty one is the classical x25519 path.
  const hybrid = !msg.ephemeral_pubkey || msg.ephemeral_pubkey.length === 0;
  if (!hybrid && !isValidHexPubkey(msg.ephemeral_pubkey, 32)) {
    return {
      error: 'invalid ephemeral_pubkey: expected 64 hex chars (32-byte x25519 pubkey)',
      code: 'invalid_request',
    };
  }

  try {
    // get user's ed25519 keypair for this origin
    const mnemonic = await unlockedMnemonic(origin);
    if (!mnemonic) {
      return { error: 'wallet locked', code: 'locked' };
    }
    const { zidSiteKeys, zidKeypairFor, deriveZidPqSeed } = await import('../../state/identity');
    const site = await zidSiteKeys(origin);

    // hybrid: open the X-Wing sealed box with the site's post-quantum secret seed
    if (hybrid) {
      // Use the rotation epoch the ciphertext was sealed at (P2). Absent =>
      // epoch 0, so legacy boxes (sealed before rotation existed) still open.
      const seed = deriveZidPqSeed(mnemonic, site.identityName, site.scope, msg.pq_epoch ?? 0);
      try {
        const plaintext = openXWing(seed, base64ToBytes(msg.ciphertext));
        return { plaintext: bytesToBase64(plaintext) };
      } finally {
        seed.fill(0);
      }
    }

    // classical: the site's ed25519 keypair, the one zafu_sign signs with
    const { privateKey: ed25519Priv, publicKey: ed25519Pub } = zidKeypairFor(
      mnemonic,
      origin,
      site.pref,
      site.zidIndex,
    );

    // convert our ed25519 private key to x25519
    const ourX25519Priv = edwardsToMontgomeryPriv(ed25519Priv);
    const ourX25519Pub = edwardsToMontgomeryPub(ed25519Pub);
    ed25519Priv.fill(0);

    const ephemeralPub = hexToBytes(msg.ephemeral_pubkey);

    // DH: our_x25519_priv * ephemeral_pub
    const sharedSecret = x25519.getSharedSecret(ourX25519Priv, ephemeralPub);
    ourX25519Priv.fill(0);

    // HKDF -> AES key (info binds ephemeral + our static x25519 pub)
    const aesKey = deriveAesKey(sharedSecret, ephemeralPub, ourX25519Pub);
    sharedSecret.fill(0);

    // decrypt
    const ciphertextBytes = base64ToBytes(msg.ciphertext);
    const plaintext = await aesGcmDecrypt(aesKey, ciphertextBytes);
    aesKey.fill(0);

    return { plaintext: bytesToBase64(plaintext) };
  } catch (e) {
    return { error: 'decryption failed', code: 'internal_error' };
  }
};

const handleZidPubkey = async (origin: string): Promise<ZafuZidPubkeyResponse> => {
  try {
    const { isIdentityEnabledFromStorage } = await import('../../state/privacy');
    if (!(await isIdentityEnabledFromStorage())) {
      return { error: 'identity disabled in zafu settings', code: 'not_available' };
    }
    const mnemonic = await unlockedMnemonic(origin);
    if (!mnemonic) {
      return { error: 'wallet locked', code: 'locked' };
    }

    const {
      zidSiteKeys,
      zidKeypairFor,
      deriveZidPqPublicKey,
      deriveZidKaForSite,
      deriveZidMikeSeedForSite,
      siteFalconedSeed,
      ZID_PQ_SUITE,
    } = await import('../../state/identity');
    const site = await zidSiteKeys(origin);
    const { privateKey, publicKey } = zidKeypairFor(mnemonic, origin, site.pref, site.zidIndex);

    // advertise the hybrid post-quantum sealed-box key too, so dapps can seal
    // messages that stay confidential against a future quantum attacker. Derive
    // it at the CURRENT rotation epoch (P2 epoch compartmentalization; not
    // forward secrecy - the mnemonic re-derives every epoch).
    const pq_epoch = pqEpoch();
    const pq_pubkey = deriveZidPqPublicKey(mnemonic, site.identityName, site.scope, pq_epoch);

    // AUTHENTICATE the prekey (P1): sign (suite || origin || epoch || pq_pubkey)
    // with the SAME site ed25519 identity that `pubkey` is, so a dapp can verify
    // the pq_pubkey genuinely came from this ZID and REFUSE a substituted key
    // rather than silently seal to an attacker's key. The signing key is
    // `pubkey`, the site's key as the person chose it; the PQ prekey also
    // rotates by epoch.
    const pq_sig = bytesToHex(
      ed25519.sign(
        pqKeyAuthMessage(ZID_PQ_SUITE, origin, pq_epoch, hexToBytes(pq_pubkey)),
        privateKey,
      ),
    );
    // the key an app introduces two people by (zafu_connect), signed the same way.
    // ka_sig covers ka alone, as every zafu reads it; with a MIKE key (post-quantum
    // contacts on) ka_mike_sig binds the two, so a newer zafu takes MIKE only with its ka
    const ka = deriveZidKaForSite(mnemonic, site.identityName, site.scope);
    ka.seed.fill(0);
    const { pqContactsOn, mikeKey } = await import('../../state/mike');
    let mike: { mike: string; mike_sig: string; ka_mike_sig: string } | undefined;
    if (await pqContactsOn()) {
      const seed = deriveZidMikeSeedForSite(mnemonic, site.identityName, site.scope);
      const key = await mikeKey(seed).finally(() => seed.fill(0));
      mike = {
        mike: key,
        mike_sig: bytesToHex(
          ed25519.sign(
            pqKeyAuthMessage(CONNECT_MIKE_SUITE, origin, 0, hexToBytes(key)),
            privateKey,
          ),
        ),
        ka_mike_sig: bytesToHex(
          ed25519.sign(
            pqKeyAuthMessage(CONNECT_KA_MIKE_SUITE, origin, 0, hexToBytes(ka.publicKey + key)),
            privateKey,
          ),
        ),
      };
    }
    const ka_sig = bytesToHex(
      ed25519.sign(
        pqKeyAuthMessage(CONNECT_KA_SUITE, origin, 0, hexToBytes(ka.publicKey)),
        privateKey,
      ),
    );
    // the site's falconed key (given to this site, state/site-pq): it vouches for the
    // site's other keys, and the site key vouches for it
    let falconed: { falconed: string; falconed_sig: string; falconed_bind: string } | undefined;
    const { siteGetsFalconed } = await import('../../state/site-pq');
    if (await siteGetsFalconed(origin)) {
      const { falconedPublicKey, falconedSign } = await import('../../state/falconed');
      const { seed } = siteFalconedSeed(mnemonic, origin, site.pref, site.zidIndex);
      try {
        const key = bytesToHex(await falconedPublicKey(seed));
        const keys = siteKeysVouched({
          pubkey: bytesToHex(publicKey),
          pq_pubkey,
          ka: ka.publicKey,
          ...(mike ? { mike: mike.mike } : {}),
        });
        falconed = {
          falconed: key,
          falconed_sig: bytesToHex(
            await falconedSign(seed, pqKeyAuthMessage(SITE_KEYS_SUITE, origin, 0, keys)),
          ),
          falconed_bind: bytesToHex(
            ed25519.sign(
              pqKeyAuthMessage(SITE_FALCONED_SUITE, origin, 0, hexToBytes(key)),
              privateKey,
            ),
          ),
        };
      } finally {
        seed.fill(0);
      }
    }
    privateKey.fill(0);

    return {
      pubkey: bytesToHex(publicKey),
      pq_pubkey,
      pq_suite: ZID_PQ_SUITE,
      pq_sig,
      pq_epoch,
      ka: ka.publicKey,
      ka_sig,
      ...mike,
      ...falconed,
      origin,
    };
  } catch (e) {
    return { error: 'failed to derive pubkey: ' + String(e), code: 'internal_error' };
  }
};

// -- main listener --

/**
 * The message `type`s this listener owns: the public @zafu/protocol methods.
 * Named from the dependency-free zafu-method-names leaf so the protocol
 * contract test can read the same runtime values the dispatch uses.
 *
 * There is no internal popup->worker callback type here any more: the
 * approval popup's reply (`zafu_capability_result`) is owned and consumed by
 * `requestCapabilityApprovalPopup` in external-easteregg.ts, via the shared
 * `pendingPicks` registry - see the comment on `ensureApproved` above.
 */
export const ENCRYPTION_TYPES = new Set<string>([...ENCRYPTION_PUBLIC_METHODS]);

export const encryptionMessageListener = (
  req: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (r: unknown) => void,
): boolean => {
  if (typeof req !== 'object' || req === null || !('type' in req)) {
    return false;
  }

  const msg = req as Record<string, unknown>;
  const type = msg['type'] as string;

  if (!ENCRYPTION_TYPES.has(type)) {
    return false;
  }

  // Public dapp methods: require a valid top-frame https sender. Without this a
  // third-party IFRAME could raise an approval prompt for its own origin while
  // the popup shows the host tab's favicon/title (provenance spoof), and could
  // request encryption from an embedded context the user never intended.
  if (!isValidExternalSender(sender)) {
    sendResponse({ error: 'permission denied', code: 'denied' });
    return true;
  }

  const origin = sender.origin || sender.url;
  if (!origin) {
    sendResponse({ error: 'unknown origin', code: 'invalid_request' });
    return true;
  }

  // rate limit check
  if (isRateLimited(origin)) {
    sendResponse({ error: 'rate limited: max 100 calls per minute', code: 'rate_limited' });
    return true;
  }

  // dispatch. Top-level try/catch mirrors the internal-services fix: unhandled
  // rejections from getOriginPermissions / dynamic imports / grant|denyCapability
  // must NOT leave the sender's message channel open until the runtime times it
  // out with "channel closed before response received".
  void (async () => {
    try {
      // check permission (may open approval popup)
      const approved = await ensureApproved(origin, sender);
      if (!approved) {
        sendResponse({ error: 'permission denied', code: 'denied' });
        return;
      }

      switch (type) {
        case 'zafu_encrypt':
          sendResponse(await handleEncrypt(msg as unknown as ZafuEncryptRequest));
          break;
        case 'zafu_decrypt':
          sendResponse(await handleDecrypt(msg as unknown as ZafuDecryptRequest, origin));
          break;
        case 'zafu_zid_pubkey':
          sendResponse(await handleZidPubkey(origin));
          break;
        default:
          sendResponse({ error: 'unknown encryption message type', code: 'invalid_request' });
      }
    } catch {
      sendResponse({ error: 'internal error', code: 'internal_error' });
    }
  })();

  return true;
};
