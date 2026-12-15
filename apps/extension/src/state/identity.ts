/**
 * zid  - seed-derived ed25519 signing identity
 *
 * a zid is a cross-network identity: not penumbra, not zcash - it's the
 * person behind the wallet. one seed -> named identities -> derived keypairs.
 *
 * derivation hierarchy:
 *   root              = HMAC-SHA512("zid-v1", mnemonic)
 *   identity["poker"] = HMAC-SHA512(root, "identity:poker")     <- named persona
 *   per-site          = HMAC-SHA512(identity, "site:" + origin [+ ":" + N]) <- default, unlinkable
 *                       an origin ending in an explicit port instead uses
 *                       "site\0" + origin + "\0" + N so it cannot collide with N
 *   per-contact       = HMAC-SHA512(identity, "contact:" + contactId)
 *   cross-site        = HMAC-SHA512(identity, "cross-site")     <- opt-in, dangerous
 *   key               = ed25519.fromSeed(seed[0:32])
 *
 * identities are named, not numbered. "poker" and "personal" derive
 * different subtrees. the name is a derivation path component, not a
 * secret - the mnemonic provides all entropy.
 *
 * identities are unlinkable - no one can tell identity["poker"] and
 * identity["personal"] came from the same seed.
 *
 * contacts are scoped to the identity - poker identity's contacts are
 * completely separate from personal identity's contacts.
 *
 * cross-site key: links your activity across origins WITHIN one identity.
 * opt-in only, requires explicit confirmation. never displayed by default.
 * it does NOT link across identities - "poker" cross-site key cannot be
 * correlated with "personal" cross-site key.
 *
 * limitations:
 *   - no forward secrecy. compromised seed decrypts all past e2ee messages.
 *     for poker game channels, consider ephemeral DH with ratcheting (future).
 *   - no revocation. compromised identity has no signal mechanism. a revocation
 *     certificate protocol (sign "revoked, trust new key" with old key) is
 *     planned but requires a distribution channel (future).
 *
 * separation of concerns:
 *   diversified address  -> payment routing + referral tracking
 *   per-site zid         -> website authentication
 *   per-contact zid      -> sender auth + e2ee (X25519 DH)
 *
 * ==========================================================================
 * DESIGN: ZID on Zigner (air-gapped cold wallet)
 * ==========================================================================
 *
 * zigner already holds the mnemonic (imported via QR from zafu, or generated
 * natively). since ZID derivation is fully deterministic from the mnemonic,
 * zigner can derive the SAME ZID keys independently - no secret transfer
 * needed.
 *
 * what zigner needs ZID for:
 *   1. FROST participation identity - zigner must prove it holds the same
 *      seed when co-signing. the cross-site ZID (or a FROST-specific
 *      derivation) acts as the persistent participant identity.
 *   2. backup verification - when zafu shows "verify backup" flow, zigner
 *      can sign a challenge with its ZID to prove seed possession without
 *      revealing the seed itself.
 *   3. zigner-to-zigner contact auth - if two zigner devices communicate
 *      (e.g., multisig setup via QR relay), per-contact ZID authenticates
 *      each party.
 *
 * what zigner does NOT need ZID for:
 *   - per-site identity (zigner never talks to websites)
 *   - password derivation (zigner has no browser)
 *   - WebAuthn/passkeys (zigner has no USB/NFC)
 *   - ring VRF key (zigner does not interact with zidecar)
 *
 * derivation on zigner:
 *   zigner derives: root = HMAC-SHA512("zid-v1", mnemonic)
 *   zigner derives: identity = HMAC-SHA512(root, "identity:" + name)
 *   the identity name must be communicated from zafu to zigner (see below).
 *   zigner does NOT need site preferences, rotation indices, or share logs.
 *
 * rotation sync:
 *   zigner does NOT track rotation. rotation is a zafu-side concept for
 *   web origins. when zafu needs zigner to sign with a rotated key (rare -
 *   only if a site somehow needs zigner to authenticate), zafu includes the
 *   full derivation parameters in the QR sign request:
 *     { tag: "site", origin: "...", rotation: N }
 *   zigner blindly derives and signs. it does not persist rotation state.
 *
 * QR protocol additions needed:
 *   1. ur:zid-challenge - zafu shows challenge QR for zigner to sign
 *      CBOR: { challenge: bytes(32), identity: text, tag: text, params: text }
 *      zigner signs with the derived ed25519 key, displays ur:zid-response
 *   2. ur:zid-response - zigner displays signed challenge
 *      CBOR: { signature: bytes(64), publicKey: bytes(32) }
 *      zafu scans and verifies signature + pubkey matches expected ZID
 *   3. ur:zid-identity - zafu tells zigner which identity name to use
 *      sent during initial seed backup flow or as a separate config QR.
 *      CBOR: { name: text, label: text }
 *      zigner stores the identity name alongside the seed.
 *
 * privacy analysis - zigner screen:
 *   zigner displays the ZID pubkey on its screen during verification.
 *   this is acceptable because:
 *   - the user is physically holding the device, screen is private
 *   - the pubkey is only shown momentarily during the flow
 *   - zigner should display truncated form ("zid" + first 16 hex chars)
 *     same as zafu, to avoid unnecessary full-key exposure
 *   - zigner MUST NOT display the cross-site key unprompted. it should
 *     only show the identity-level key (equivalent to deriveZidCrossSite
 *     for that identity name) since zigner has no "site" concept
 *   - shoulder-surfing risk: the 16-char truncated address is not enough
 *     to reconstruct the full key. acceptable for verification UX.
 *
 * threat model:
 *   - compromised zafu (hot wallet): attacker gets mnemonic, derives all
 *     ZIDs. this is already the threat model - ZID adds no new risk.
 *   - compromised zigner QR channel (camera/screen observed): attacker
 *     sees pubkeys and signatures but NOT private keys. signatures are
 *     challenge-response, so replay is useless. no new risk.
 *   - evil QR injection (attacker shows fake challenge QR to zigner):
 *     zigner signs arbitrary challenges. but the signature is only valid
 *     for ed25519 verify - it cannot leak the private key. the attacker
 *     gets proof-of-identity for one challenge. mitigation: zigner should
 *     display the challenge context (e.g., "backup verify" vs "FROST sign")
 *     so the user can reject unexpected requests.
 *
 * implementation plan:
 *   phase 1: add ZID derivation to zigner app (same HMAC-SHA512 chain)
 *   phase 2: add ur:zid-challenge / ur:zid-response to ur-parser.ts
 *   phase 3: backup verification flow (zafu shows challenge, zigner signs)
 *   phase 4: FROST participant identity (zigner uses ZID in DKG)
 * ==========================================================================
 */

import { ed25519, x25519 } from '@noble/curves/ed25519';
import { p256 } from '@noble/curves/p256';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { hmac } from '@noble/hashes/hmac';
import { hkdf } from '@noble/hashes/hkdf';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { xwingPublicKeyFromSeed, XWING_LENGTHS } from '@zafu/pq';
import { localExtStorage } from '@repo/storage-chrome/local';
import { isPasswordSuffix } from './password-suffixes';

/**
 * ZID domain separator - v2 uses two-stage KDF.
 *
 * v1 derived directly from the mnemonic string:
 *   root = HMAC-SHA512("zid-v1", mnemonic)
 *
 * v2 derives from the BIP39 seed through HKDF, providing:
 *   1. cryptographic separation from spending keys (HKDF is one-way)
 *   2. legal separation - zid_seed can be handed over without exposing wallet
 *   3. key management - zid has different lifetime/rotation than spending keys
 *
 * derivation:
 *   mnemonic_hash = SHA-256(mnemonic_string)   // hash the words directly
 *   zid_seed = HKDF-SHA256(mnemonic_hash, "zafu-zid-v2", "identity-root", 64)
 *   identity[name] = HMAC-SHA512(zid_seed, "identity:" + name)
 *
 * NOTE: we derive from SHA-256(mnemonic), NOT from BIP39Seed(mnemonic).
 * BIP39Seed is what spending keys use. by hashing the mnemonic string
 * directly, ZID shares zero intermediate material with spending keys.
 * this is the strongest possible separation per Jeff Burdges' guidance:
 * "do not mix encryption and signing keys"
 */
const ZID_SALT = 'zafu-zid-v2';
const ZID_INFO = 'identity-root';
const enc = new TextEncoder();

export interface Zid {
  publicKey: string; // hex-encoded 32 bytes
  address: string; // display: "zid" + first 16 hex chars of pubkey
}

/** a named identity persona */
export interface ZidIdentity {
  /** derivation name ("personal", "poker", "anon") - stable, part of key path */
  name: string;
  /** user-facing label (can be renamed without changing keys) */
  label: string;
}

/** gradual online-presence visibility tier for private contact discovery */
export type OnlineVisibility = 'off' | 'pinned' | 'groups' | 'friends';

/** per-origin identity preference */
export interface ZidSitePreference {
  /** 'cross-site' = same key across origins (dangerous). 'site' = origin-specific (default). */
  mode: 'cross-site' | 'site';
  /** rotation counter for site mode (0 = first key for this origin) */
  rotation: number;
  /** which identity name to use for this origin */
  identity: string;
  /**
   * "friends can find you here": this site may run private contact discovery
   * (zafu_discover_contacts). Off unless the person turned it on for this
   * site, on its sheet or by accepting the site's own request.
   */
  findFriends?: boolean;
  /** optional per-site online visibility override (defaults to wallet-wide setting) */
  visibility?: OnlineVisibility;
  /** group tags allowed on this site when visibility === 'groups' */
  visibilityGroups?: string[];
}

/** format a public key as a zid address */
const formatZid = (pubkeyHex: string): string => 'zid' + pubkeyHex.slice(0, 16);

// -- derivation primitives --

/**
 * derive the ZID root from the mnemonic words via HKDF.
 *
 * input: SHA-256(mnemonic_string) - NOT the BIP39 seed.
 * BIP39 seed = PBKDF2(mnemonic, "mnemonic" + passphrase) is what spending
 * keys derive from. we deliberately avoid it so ZID shares zero intermediate
 * material with spending keys.
 *
 * same mnemonic, completely separate derivation path.
 * caller must zeroize the returned bytes.
 */
const deriveRoot = (mnemonic: string): Uint8Array => {
  const mnemonicHash = sha256(enc.encode(mnemonic));
  const zidSeed = hkdf(sha256, mnemonicHash, ZID_SALT, ZID_INFO, 64);
  mnemonicHash.fill(0);
  return zidSeed;
};

/** derive a named identity subtree root. caller must zeroize. */
const deriveIdentity = (root: Uint8Array, name: string): Uint8Array =>
  hmac(sha512, root, enc.encode('identity:' + name));

/** a field's bytes behind its u32be length, so no two inputs share bytes */
const lpBytes = (b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(4 + b.length);
  new DataView(out.buffer).setUint32(0, b.length);
  out.set(b, 4);
  return out;
};

/** derive seed from identity + tag. caller must zeroize. */
const deriveSeed = (identity: Uint8Array, tag: Uint8Array): Uint8Array =>
  hmac(sha512, identity, tag);

/**
 * True when an origin ends with an explicit port. The legacy tag is
 * 'site:' + origin (+ ':' + rotation), so an origin ending in ':<digits>'
 * collides with another origin's rotation suffix: 'a.com:7' at rotation 0
 * hashed the same bytes as 'a.com' at rotation 7. Exactly those origins take
 * the NUL-delimited form; every other origin keeps the legacy tag
 * byte-for-byte, so no already-issued key changes. (A scheme colon or an IPv6
 * literal is not a port and does not collide.)
 */
const hasExplicitPort = (origin: string): boolean => /:\d+$/.test(origin);

/**
 * derive per-site seed. Identical bytes to the original
 * 'site:'+origin (rot 0) / 'site:'+origin+':'+rotation form, except for an
 * origin that ends with an explicit port - that one gets the unambiguous
 * NUL-delimited, always-rotation-encoded tag (same shape as
 * deriveSeedForSiteXWing) so it cannot collide with the rotation field.
 * zigner MUST branch identically (see identity.test.ts).
 */
const deriveSeedForSite = (identity: Uint8Array, origin: string, rotation: number): Uint8Array => {
  const tag = hasExplicitPort(origin)
    ? enc.encode('site\0' + origin + '\0' + rotation)
    : enc.encode('site:' + origin + (rotation > 0 ? ':' + rotation : ''));
  return deriveSeed(identity, tag);
};

/** derive cross-site seed. opt-in only. */
const deriveSeedCrossSite = (identity: Uint8Array): Uint8Array =>
  deriveSeed(identity, enc.encode('cross-site'));

/** derive per-contact seed. */
const deriveSeedForContact = (identity: Uint8Array, contactId: string): Uint8Array =>
  deriveSeed(identity, enc.encode('contact:' + contactId));

/**
 * derive the site-scoped X-Wing (X25519 + ML-KEM-768) seed. Domain-separated
 * from the ed25519 site key (tag 'xwing-site:' vs 'site:') so the two algorithms
 * never share key material. This is the recipient's post-quantum sealed-box key:
 * its public half is advertised (zafu_zid_pubkey.pq_pubkey), the 32-byte seed IS
 * the decapsulation secret and is recoverable from the mnemonic.
 */
const deriveSeedForSiteXWing = (identity: Uint8Array, origin: string, rotation = 0): Uint8Array => {
  // NUL-delimited so an origin containing ':' (e.g. a port) can't collide with
  // the rotation field: 'a.com:7' at rotation 0 must differ from 'a.com' at
  // rotation 7. Rotation is always encoded. (Safe to shape now - unshipped.)
  const tag = enc.encode('xwing-site\0' + origin + '\0' + rotation);
  return deriveSeed(identity, tag);
};

/** derive a site-scoped X25519 seed: an app may introduce two people by these keys */
const deriveSeedForSiteKa = (identity: Uint8Array, origin: string, rotation = 0): Uint8Array =>
  deriveSeed(
    identity,
    enc.encode(rotation > 0 ? `ka-site\0${origin}\0${rotation}` : `ka-site\0${origin}`),
  );

/** derive a cross-site X25519 seed for introductions on opted-in cross-site origins */
const deriveSeedCrossSiteKa = (identity: Uint8Array): Uint8Array =>
  deriveSeed(identity, enc.encode('ka-cross-site'));

/** derive ring VRF seed for anonymous pro membership (never rotates). */
const deriveSeedForRingVrf = (identity: Uint8Array): Uint8Array =>
  deriveSeed(identity, enc.encode('ring-vrf-v1'));

/** derive hot wallet entropy from identity (for zigner-derived hot wallets). */
const deriveSeedForHotWallet = (identity: Uint8Array): Uint8Array =>
  deriveSeed(identity, enc.encode('hot-wallet-v1'));

// ========================================================================
// POST-QUANTUM RECOVERY: reserved derivation paths
// ========================================================================
//
// The entire derivation tree above (deriveRoot -> deriveIdentity -> deriveSeed)
// is hash-based (HKDF-SHA256 + HMAC-SHA512) and quantum-safe. Only the final
// step (ed25519 keypair) is vulnerable to Shor's algorithm.
//
// When post-quantum signatures are needed, derive PQ keys from the SAME seed
// using reserved domain tags. This allows recovery from an existing mnemonic
// without any protocol-breaking changes.
//
// Reserved derivation tags (DO NOT USE until PQ migration):
//   'zid-falcon-v1'      - FALCON-512 site-scoped identity (replaces ed25519)
//   'zid-falcon-cross-v1'- FALCON-512 cross-site identity
//   'ring-vrf-pq-v1'     - post-quantum ring VRF (when available)
//
// Migration flow:
//   1. same mnemonic, same deriveRoot(), same deriveIdentity()
//   2. deriveSeed(identity, 'zid-falcon-v1') -> 48 bytes -> FALCON-512 keypair
//   3. dual-sign period: ed25519 + FALCON-512 via falconed (rotkonetworks/falconed)
//   4. verifiers accept either signature during transition
//   5. drop ed25519 when ecosystem is ready
//
// FALCON-512 chosen over Dilithium for QR-friendliness:
//   FALCON-512:  897B pubkey,  666B signature (fits in single QR)
//   Dilithium2: 1312B pubkey, 2420B signature (needs animated QR)
//
// The falconed crate (hybrid ed25519+FALCON-512) is ready at rotkonetworks/falconed.
// It compiles to WASM for zafu and native for zigner. Substrate compat included.
//
// Trigger for activation: first credible demonstration of 1000+ logical qubits.
// ========================================================================

/** extract ed25519 keypair from seed. zeroizes the seed. */
const keypairFromSeed = (seed: Uint8Array): { privateKey: Uint8Array; publicKey: Uint8Array } => {
  const privateKey = seed.slice(0, 32);
  const publicKey = ed25519.getPublicKey(privateKey);
  seed.fill(0);
  return { privateKey, publicKey };
};

/** extract P-256 keypair from seed (for WebAuthn/passkey compat). zeroizes the seed. */
const p256KeypairFromSeed = (
  seed: Uint8Array,
): { privateKey: Uint8Array; publicKey: Uint8Array } => {
  // domain-separate from ed25519: HMAC to get a valid P-256 scalar
  const derived = hmac(sha256, enc.encode('zid-p256'), seed.slice(0, 32));
  seed.fill(0);
  const privateKey = derived.slice(0, 32);
  const publicKey = p256.getPublicKey(privateKey, false); // uncompressed (0x04 || x || y)
  return { privateKey, publicKey };
};

/** helper: derive named identity, run fn, zeroize. */
const withIdentity = <T>(
  mnemonic: string,
  identityName: string,
  fn: (identity: Uint8Array) => T,
): T => {
  const root = deriveRoot(mnemonic);
  const identity = deriveIdentity(root, identityName);
  root.fill(0);
  const result = fn(identity);
  identity.fill(0);
  return result;
};

// -- public API --

/** default identity name for new wallets */
export const DEFAULT_IDENTITY = 'default';

/**
 * derive a site-specific zid for an origin under a named identity.
 * this is the DEFAULT mode - each site sees a unique key.
 */
export const deriveZidForSite = (
  mnemonic: string,
  identity: string,
  origin: string,
  rotation = 0,
): Zid =>
  withIdentity(mnemonic, identity, id => {
    const { privateKey, publicKey } = keypairFromSeed(deriveSeedForSite(id, origin, rotation));
    privateKey.fill(0);
    const hex = bytesToHex(publicKey);
    return { publicKey: hex, address: formatZid(hex) };
  });

/**
 * A site's key-agreement key: X25519, its own seed, never the ed25519 key
 * converted and never the X-Wing component. An app has both people's keys
 * and so can introduce them (zafu_connect); it can never compute the secret.
 */
export const deriveZidKaForSite = (
  mnemonic: string,
  identity: string,
  origin: string,
): { seed: Uint8Array; publicKey: string } =>
  withIdentity(mnemonic, identity, id => {
    const full = deriveSeedForSiteKa(id, origin);
    const seed = full.slice(0, 32);
    full.fill(0);
    return { seed, publicKey: bytesToHex(x25519.getPublicKey(seed)) };
  });

/**
 * A site's MIKE seed (pqContacts): from the site KA seed under its own label,
 * so the X25519 and MIKE keys an app is given are independent.
 */
export const deriveZidMikeSeedForSite = (
  mnemonic: string,
  identity: string,
  origin: string,
): Uint8Array => {
  const ka = deriveZidKaForSite(mnemonic, identity, origin);
  const seed = hkdfLabel(ka.seed, 'zafu-site-mike-v1');
  ka.seed.fill(0);
  return seed;
};

/** the post-quantum sealed-box suite advertised alongside a site's ZID pubkey. */
export const ZID_PQ_SUITE = 'xwing-v1';

/**
 * derive the site-scoped X-Wing PUBLIC key (hex, 1216 bytes) for an origin.
 * A dapp fetches this (zafu_zid_pubkey.pq_pubkey) and encapsulates to it so the
 * message is post-quantum confidential (harvest-now-decrypt-later).
 */
export const deriveZidPqPublicKey = (
  mnemonic: string,
  identity: string,
  origin: string,
  rotation = 0,
): string =>
  withIdentity(mnemonic, identity, id => {
    const full = deriveSeedForSiteXWing(id, origin, rotation);
    const seed = full.slice(0, XWING_LENGTHS.seed);
    full.fill(0); // zeroize the full 64-byte HMAC output, not just the 32-byte copy
    const pub = xwingPublicKeyFromSeed(seed);
    seed.fill(0);
    return bytesToHex(pub);
  });

/**
 * derive the site-scoped X-Wing SEED (32 bytes = the decapsulation secret) for an
 * origin. Used to OPEN a hybrid sealed box addressed to this site. The caller
 * MUST zeroize the returned seed after use.
 */
export const deriveZidPqSeed = (
  mnemonic: string,
  identity: string,
  origin: string,
  rotation = 0,
): Uint8Array =>
  withIdentity(mnemonic, identity, id => {
    const full = deriveSeedForSiteXWing(id, origin, rotation);
    const seed = full.slice(0, XWING_LENGTHS.seed);
    full.fill(0); // zeroize the full 64-byte HMAC output; caller zeroizes `seed`
    return seed;
  });

/**
 * derive the cross-site zid for an identity. OPT-IN ONLY.
 *
 * this key is the same across all origins for this identity.
 * sharing it lets sites collude to link your sessions.
 * it does NOT link across different identities.
 *
 * never display by default. buried in settings > identity > advanced.
 */
export const deriveZidCrossSite = (mnemonic: string, identity: string): Zid =>
  withIdentity(mnemonic, identity, id => {
    const { privateKey, publicKey } = keypairFromSeed(deriveSeedCrossSite(id));
    privateKey.fill(0);
    const hex = bytesToHex(publicKey);
    return { publicKey: hex, address: formatZid(hex) };
  });

// ========================================================================
// CONTACT KEY-AGREEMENT (legacy card shape)
// ========================================================================
//
// Cards used to carry ONE identity-wide discovery key (`ka`, tag
// `contact-ka-v1`), the same in every card, so any two cards could be linked
// to each other. Discovery now runs per relationship (see `discoverySecret`),
// and new cards carry no `ka`. The stored shape below stays only because
// contacts saved from an older card still hold it; nothing derives or reads
// it for discovery any more.

/** contact key-agreement suite id an older card declared. */
export type ContactSuite = 'x25519-v1';

/** the public half of an older card's discovery key, as a contact stores it. */
export interface ContactCardKey {
  suite: ContactSuite;
  /** hex. X25519 public key. */
  publicKey: string;
}

/**
 * derive the ring VRF seed for anonymous pro membership.
 *
 * this seed NEVER rotates - it's the permanent ring identity.
 * the Bandersnatch pubkey derived from this seed goes in the payment memo.
 * the same seed feeds ring_vrf_prove() for anonymous sync proofs.
 *
 * one key serves both roles (payment identity + ring member), eliminating
 * the zpro-to-ring mapping that would let the license server correlate
 * payment identity with ring membership.
 *
 * independent of ZID rotation so subscriptions survive key rotation.
 */
export const deriveRingVrfSeed = (mnemonic: string, identity = DEFAULT_IDENTITY): Uint8Array =>
  withIdentity(mnemonic, identity, id => {
    const seed = deriveSeedForRingVrf(id);
    const out = seed.slice(0, 32);
    seed.fill(0);
    return out;
  });

/**
 * derive a 12-word BIP39 hot wallet mnemonic from a master mnemonic.
 *
 * this lets zigner (cold wallet) users deterministically create a hot wallet
 * for ZID identity, pro subscription, and day-to-day spending.
 *
 * the derived mnemonic is:
 *   - deterministic: same master seed always produces same hot wallet
 *   - recoverable: if zigner has the master seed, hot wallet can be re-derived
 *   - independent: compromise of hot wallet does not expose cold storage keys
 *
 * derivation: HMAC-SHA512(identity, "hot-wallet-v1") -> 16 bytes -> BIP39 12 words
 */
export const deriveHotWalletMnemonic = async (
  mnemonic: string,
  identity = DEFAULT_IDENTITY,
): Promise<string> => {
  const entropy = withIdentity(mnemonic, identity, id => {
    const seed = deriveSeedForHotWallet(id);
    // 16 bytes = 128 bits = 12-word mnemonic
    const ent = seed.slice(0, 16);
    seed.fill(0);
    return ent;
  });
  const { entropyToMnemonic } = await import('bip39');
  const words = entropyToMnemonic(Buffer.from(entropy));
  entropy.fill(0);
  return words;
};

/**
 * derive a per-contact zid under a named identity.
 *
 * contacts are scoped to the identity - "poker" contacts are separate
 * from "personal" contacts. the same contactId under different identities
 * produces different keypairs.
 *
 * contactId must be STABLE for the lifetime of the relationship.
 */
export const deriveZidForContact = (mnemonic: string, identity: string, contactId: string): Zid =>
  withIdentity(mnemonic, identity, id => {
    const { privateKey, publicKey } = keypairFromSeed(deriveSeedForContact(id, contactId));
    privateKey.fill(0);
    const hex = bytesToHex(publicKey);
    return { publicKey: hex, address: formatZid(hex) };
  });

/**
 * ZID rotation index, per wallet. Mirrors the zcashShieldedIndex pattern -
 * a chrome.storage.local counter that lets the user rotate a wallet's entire
 * ZID universe at once ("burn this identity, start over"). Per-site
 * rotation in ZidSitePreference still works on top of this salt.
 *
 * Scoped by walletId for the same reason the pins are: a generation is a
 * derivation from ONE wallet's seed. A single global counter meant rotating
 * wallet A silently moved wallet B to a new identity too.
 *
 * Callers that omit `walletId` get the selected vault - the one the
 * background signing paths derive from. The bare 'zidIndex' key is the
 * pre-scoping global value: a wallet with no scoped index yet inherits it, so
 * nobody's presented identity changes on upgrade.
 *
 * Ring VRF seed (deriveRingVrfSeed) is intentionally NOT folded into
 * this rotation - the comment above explains why (subscriptions must
 * survive rotation).
 */
export const ZID_INDEX_STORAGE_KEY = 'zidIndex';

const zidIndexKey = (walletId: string): string => `${ZID_INDEX_STORAGE_KEY}:${walletId}`;

async function selectedWalletId(): Promise<string> {
  const r = await chrome.storage.local.get('selectedVaultId');
  const v = r['selectedVaultId'];
  return typeof v === 'string' ? v : '';
}

const validIndex = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0;

export async function getZidIndex(walletId?: string): Promise<number> {
  const id = walletId ?? (await selectedWalletId());
  const r = await chrome.storage.local.get(
    id ? [zidIndexKey(id), ZID_INDEX_STORAGE_KEY] : [ZID_INDEX_STORAGE_KEY],
  );
  const scoped = id ? r[zidIndexKey(id)] : undefined;
  if (validIndex(scoped)) {
    return scoped;
  }
  const legacy = r[ZID_INDEX_STORAGE_KEY];
  return validIndex(legacy) ? legacy : 0;
}

export async function setZidIndex(value: number, walletId?: string): Promise<void> {
  const id = walletId ?? (await selectedWalletId());
  await chrome.storage.local.set({ [id ? zidIndexKey(id) : ZID_INDEX_STORAGE_KEY]: value });
}

export async function rotateZidIndex(walletId?: string): Promise<number> {
  const id = walletId ?? (await selectedWalletId());
  const current = await getZidIndex(id);
  const next = current + 1;
  await setZidIndex(next, id);
  return next;
}

/**
 * Rotate the ZID index DOWN to a previous generation. Floors at 0 so the
 * original identity is always reachable. Rotation is fully reversible:
 * every generation is a deterministic derivation from its index, so
 * rotating up never destroys the old identity - rotating back down
 * restores it exactly. This is what makes identity switching reversible
 * ("morph back") rather than a one-way burn.
 */
export async function rotateZidIndexDown(walletId?: string): Promise<number> {
  const id = walletId ?? (await selectedWalletId());
  const current = await getZidIndex(id);
  const next = current > 0 ? current - 1 : 0;
  await setZidIndex(next, id);
  return next;
}

/** A pinned (bookmarked) ZID generation the user can jump back to by name. */
export interface ZidPin {
  index: number;
  label: string;
}

/**
 * chrome.storage.local key holding a wallet's pinned ZID generations.
 *
 * Pins are labels the user attaches to ZID generations, and a ZID is derived
 * from the wallet's seed - so the pins MUST be scoped to the wallet. A single
 * global key meant a label pinned on one wallet ("tommi") showed up on every
 * other wallet's (different) identity. Keyed by walletId, each wallet keeps its
 * own labels. The bare 'zidPins' constant is retained only so a stale onChanged
 * listener still matches the scoped keys via prefix.
 */
export const ZID_PINS_STORAGE_KEY = 'zidPins';

const zidPinsKey = (walletId: string): string => `${ZID_PINS_STORAGE_KEY}:${walletId}`;

export async function getZidPins(walletId: string): Promise<ZidPin[]> {
  if (!walletId) {
    return [];
  }
  const key = zidPinsKey(walletId);
  const r = await chrome.storage.local.get(key);
  const v = r[key];
  return Array.isArray(v)
    ? v.filter(
        (p): p is ZidPin =>
          !!p &&
          typeof p.index === 'number' &&
          Number.isFinite(p.index) &&
          p.index >= 0 &&
          typeof p.label === 'string',
      )
    : [];
}

/** Pin the given generation with a label (replaces any existing pin at that index). */
export async function addZidPin(walletId: string, index: number, label: string): Promise<ZidPin[]> {
  const pins = await getZidPins(walletId);
  const next = pins.filter(p => p.index !== index);
  // blank stays blank: the screens name an unnamed identity, storage never invents one
  next.push({ index, label: label.trim() });
  next.sort((a, b) => a.index - b.index);
  await chrome.storage.local.set({ [zidPinsKey(walletId)]: next });
  return next;
}

/** Remove the pin at the given generation index. */
export async function removeZidPin(walletId: string, index: number): Promise<ZidPin[]> {
  const pins = await getZidPins(walletId);
  const next = pins.filter(p => p.index !== index);
  await chrome.storage.local.set({ [zidPinsKey(walletId)]: next });
  return next;
}

/**
 * Apply the global rotation index to an identity name. At index 0 the
 * original identity is returned unchanged (so existing keys stay stable
 * before any rotation). At index > 0 a suffix is appended so the
 * downstream HKDF derives a fresh root.
 */
export function rotatedIdentity(baseIdentity: string, zidIndex: number): string {
  return zidIndex > 0 ? `${baseIdentity}-v${zidIndex}` : baseIdentity;
}

/** chrome.storage.local key prefix: per wallet, a map of generation index ->
 * zid public key hex. Populated whenever a generation is actually derived, so
 * display surfaces can show the real key for the active generation without
 * secret access.
 *
 * Scoped by walletId: the unscoped map mixed keys from every wallet's seed, so
 * one wallet's display could show (and copy) another wallet's identity. The
 * old unscoped map is ignored rather than migrated - it is only a cache, and
 * nothing in it says which wallet a key came from. */
export const ZID_GEN_KEYS_STORAGE_KEY = 'zidGenKeys';

const zidGenKeysKey = (walletId: string): string => `${ZID_GEN_KEYS_STORAGE_KEY}:${walletId}`;

export async function getZidGenKeys(walletId?: string): Promise<Record<number, string>> {
  const id = walletId ?? (await selectedWalletId());
  if (!id) {
    return {};
  }
  const key = zidGenKeysKey(id);
  const v = (await chrome.storage.local.get(key))[key] as Record<number, string> | undefined;
  return v ?? {};
}

/** derive the identity-level zid for a generation and record its public key.
 * `mnemonic` must be the seed of `walletId` (default: the selected vault). */
export async function deriveAndCacheZidGeneration(
  mnemonic: string,
  zidIndex: number,
  walletId?: string,
): Promise<string> {
  const zid = deriveZidCrossSite(mnemonic, rotatedIdentity(DEFAULT_IDENTITY, zidIndex));
  const id = walletId ?? (await selectedWalletId());
  if (!id) {
    return zid.publicKey;
  }
  const keys = await getZidGenKeys(id);
  if (keys[zidIndex] !== zid.publicKey) {
    keys[zidIndex] = zid.publicKey;
    await chrome.storage.local.set({ [zidGenKeysKey(id)]: keys });
  }
  return zid.publicKey;
}

/**
 * The person's choice for a site, set on the identity page: which identity,
 * a site or cross-site key, and its rotation. Every key a site sees derives
 * through it, so a rotated site signs, opens boxes and is introduced with the
 * same key.
 */
export const zidPreferenceFor = async (origin: string): Promise<ZidSitePreference | undefined> => {
  const raw = (await localExtStorage.get('zidPreferences'))?.[origin] as
    | Partial<ZidSitePreference>
    | undefined;
  return raw
    ? {
        mode: raw.mode === 'cross-site' ? 'cross-site' : 'site',
        rotation: raw.rotation ?? 0,
        identity: raw.identity ?? DEFAULT_IDENTITY,
      }
    : undefined;
};

/**
 * a site's keys, resolved once: the ed25519 key's inputs and the scope the
 * others hang off. Multisig, license and escrow keys never come through here:
 * they stay pinned to their generation, or funds would rotate away.
 */
export interface ZidSiteKeys {
  pref?: ZidSitePreference;
  zidIndex: number;
  identityName: string;
  /**
   * what the post-quantum box and key-agreement keys are scoped to: the origin,
   * the origin and its rotation, or one cross-site scope. An origin never holds
   * NUL, so a rotated or cross-site scope never equals a real origin's.
   */
  scope: string;
}

export const zidSiteKeys = async (origin: string): Promise<ZidSiteKeys> => {
  const pref = await zidPreferenceFor(origin);
  const zidIndex = await getZidIndex();
  return {
    pref,
    zidIndex,
    identityName: siteIdentityName(pref, zidIndex),
    scope:
      pref?.mode === 'cross-site'
        ? '\0cross-site'
        : pref?.rotation
          ? `${origin}\0${pref.rotation}`
          : origin,
  };
};

const siteIdentityName = (pref: ZidSitePreference | undefined, zidIndex: number): string =>
  rotatedIdentity(pref?.identity ?? DEFAULT_IDENTITY, zidIndex);

const siteSeed = (identity: Uint8Array, origin: string, pref?: ZidSitePreference): Uint8Array =>
  pref?.mode === 'cross-site'
    ? deriveSeedCrossSite(identity)
    : deriveSeedForSite(identity, origin, pref?.rotation ?? 0);

/** the ed25519 key a site sees: the one zafu_sign signs with. The caller zeroizes privateKey. */
export const zidKeypairFor = (
  mnemonic: string,
  origin: string,
  pref?: ZidSitePreference,
  zidIndex = 0,
): { privateKey: Uint8Array; publicKey: Uint8Array } =>
  withIdentity(mnemonic, siteIdentityName(pref, zidIndex), id =>
    keypairFromSeed(siteSeed(id, origin, pref)),
  );

/**
 * The site's falconed seed: from the seed of the ed25519 key `zafu_sign`
 * signs with, under its own label, so the two keys stay independent. The
 * caller zeroizes it.
 */
export const siteFalconedSeed = (
  mnemonic: string,
  origin: string,
  pref?: ZidSitePreference,
  zidIndex = 0,
): { seed: Uint8Array; sitePublicKey: Uint8Array } => {
  const kp = zidKeypairFor(mnemonic, origin, pref, zidIndex);
  const seed = hkdfLabel(kp.privateKey, 'zafu-site-falconed-v1');
  kp.privateKey.fill(0);
  return { seed, sitePublicKey: kp.publicKey };
};

/**
 * resolve which zid to use for a given origin based on preference.
 * default: site-specific for the "default" identity.
 *
 * Pass `zidIndex` from getZidIndex() to apply global rotation.
 */
export const resolveZid = (
  mnemonic: string,
  origin: string,
  pref?: ZidSitePreference,
  zidIndex = 0,
): Zid => {
  const identity = rotatedIdentity(pref?.identity ?? DEFAULT_IDENTITY, zidIndex);
  if (pref?.mode === 'cross-site') {
    return deriveZidCrossSite(mnemonic, identity);
  }
  return deriveZidForSite(mnemonic, identity, origin, pref?.rotation ?? 0);
};

/**
 * resolve the ed25519 keypair for an origin based on its preference (`site` vs `cross-site`
 * and `rotation`). Shared by zafu_sign, zafu_zid_pubkey, and zafu_decrypt so every API
 * presents and decrypts with the exact same key. Caller MUST zeroize `privateKey`.
 */
export const resolveZidKeypair = (
  mnemonic: string,
  origin: string,
  pref?: ZidSitePreference,
  zidIndex = 0,
): { privateKey: Uint8Array; publicKey: Uint8Array } =>
  withIdentity(mnemonic, rotatedIdentity(pref?.identity ?? DEFAULT_IDENTITY, zidIndex), identity =>
    keypairFromSeed(
      pref?.mode === 'cross-site'
        ? deriveSeedCrossSite(identity)
        : deriveSeedForSite(identity, origin, pref?.rotation ?? 0),
    ),
  );

/**
 * resolve the X25519 key-agreement key for `zafu_connect` introductions on an origin,
 * matching its `site` vs `cross-site` and `rotation` preference. Caller MUST zeroize `seed`.
 */
export const resolveZidKa = (
  mnemonic: string,
  origin: string,
  pref?: ZidSitePreference,
  zidIndex = 0,
): { seed: Uint8Array; publicKey: string } =>
  withIdentity(
    mnemonic,
    rotatedIdentity(pref?.identity ?? DEFAULT_IDENTITY, zidIndex),
    identity => {
      const full =
        pref?.mode === 'cross-site'
          ? deriveSeedCrossSiteKa(identity)
          : deriveSeedForSiteKa(identity, origin, pref?.rotation ?? 0);
      const seed = full.slice(0, 32);
      full.fill(0);
      return { seed, publicKey: bytesToHex(x25519.getPublicKey(seed)) };
    },
  );

/**
 * sign a challenge with the appropriate zid for an origin.
 */
export const signZid = (
  mnemonic: string,
  origin: string,
  challenge: Uint8Array,
  pref?: ZidSitePreference,
  zidIndex = 0,
): { signature: string; publicKey: string } => {
  const { privateKey, publicKey } = zidKeypairFor(mnemonic, origin, pref, zidIndex);
  const signature = ed25519.sign(challenge, privateKey);
  privateKey.fill(0);
  return {
    signature: bytesToHex(signature),
    publicKey: bytesToHex(publicKey),
  };
};

// -- P-256 / WebAuthn / passkey --

/**
 * derive a site-specific P-256 public key (for WebAuthn/passkey registration).
 * same origin scoping as ed25519 ZID - same rotation, same identity.
 * returns uncompressed public key (65 bytes: 0x04 || x || y).
 */
export const deriveP256ForSite = (
  mnemonic: string,
  identity: string,
  origin: string,
  rotation = 0,
): { publicKey: string } =>
  withIdentity(mnemonic, identity, id => {
    const { privateKey, publicKey } = p256KeypairFromSeed(deriveSeedForSite(id, origin, rotation));
    privateKey.fill(0);
    return { publicKey: bytesToHex(publicKey) };
  });

/**
 * sign a challenge with the P-256 key for an origin: ES256, i.e. ECDSA over
 * SHA-256(challenge), DER-encoded, low-S. Bound to the ZID generation like
 * signZid, so burning a generation retires this key too.
 */
export const signP256 = (
  mnemonic: string,
  origin: string,
  challenge: Uint8Array,
  pref?: ZidSitePreference,
  zidIndex = 0,
): { signature: string; publicKey: string } => {
  const { privateKey, publicKey } = withIdentity(mnemonic, siteIdentityName(pref, zidIndex), id =>
    p256KeypairFromSeed(siteSeed(id, origin, pref)),
  );
  // prehash: noble's default treats the input as a digest and keeps only its
  // first 32 bytes, so a longer challenge was signed on its prefix alone
  const signature = p256.sign(challenge, privateKey, { prehash: true, lowS: true });

  privateKey.fill(0);

  return {
    signature: bytesToHex(signature.toDERRawBytes()),
    publicKey: bytesToHex(publicKey),
  };
};

/**
 * verify an ES256 signature: ECDSA P-256 over SHA-256(challenge).
 */
export const verifyP256 = (
  publicKeyHex: string,
  signatureHex: string,
  challenge: Uint8Array,
): boolean => {
  try {
    return p256.verify(hexToBytes(signatureHex), challenge, hexToBytes(publicKeyHex), {
      prehash: true,
    });
  } catch {
    return false;
  }
};

// -- passkey (non-rotating, long-lived WebAuthn credential) --
//
// Passkeys take the identity node, not the phrase: deriveIdentity's output is
// all they need, and it cannot reach a spending key. They are NOT affected by
// ZID rotation - passkeys are long-lived, rotating would lock the user out.

/** the identity node passkeys and passwords derive from. caller must zeroize. */
export const identityKey = (mnemonic: string, name = DEFAULT_IDENTITY): Uint8Array => {
  const root = deriveRoot(mnemonic);
  const identity = deriveIdentity(root, name);
  root.fill(0);
  return identity;
};

/**
 * A passkey's seed. With a user id it is per relying party AND account (v3),
 * so two accounts at one site are unlinkable; without one it is the per-rpId
 * seed every passkey made before v3 uses, unchanged.
 */
const deriveSeedForPasskey = (identity: Uint8Array, rpId: string, userId?: Uint8Array) =>
  userId?.length
    ? deriveSeed(
        identity,
        new Uint8Array([
          ...enc.encode('passkey:v3'),
          ...lpBytes(enc.encode(rpId)),
          ...lpBytes(userId),
        ]),
      )
    : deriveSeed(identity, enc.encode('passkey:' + rpId));

/** run `fn` on a passkey's P-256 key and zeroize it */
const withPasskey = <T>(
  identity: Uint8Array,
  rpId: string,
  userId: Uint8Array | undefined,
  fn: (key: { privateKey: Uint8Array; publicKey: Uint8Array }) => T,
): T => {
  const key = p256KeypairFromSeed(deriveSeedForPasskey(identity, rpId, userId));
  try {
    return fn(key);
  } finally {
    key.privateKey.fill(0);
  }
};

/** a passkey's uncompressed P-256 public key */
export const passkeyPublicKey = (
  identity: Uint8Array,
  rpId: string,
  userId?: Uint8Array,
): Uint8Array => withPasskey(identity, rpId, userId, k => k.publicKey);

/**
 * sign with a passkey: ES256 over SHA-256(message), as WebAuthn relying
 * parties verify it. Returns the DER signature.
 */
export const signPasskey = (
  identity: Uint8Array,
  rpId: string,
  message: Uint8Array,
  userId?: Uint8Array,
): Uint8Array =>
  withPasskey(identity, rpId, userId, k =>
    p256.sign(message, k.privateKey, { prehash: true, lowS: true }).toDERRawBytes(),
  );

/**
 * the per-rpId passkey's credential id (v2): 16 bytes keyed by its seed, so it
 * is different for every user and every relying party.
 */
export const derivePasskeyCredentialId = (identity: Uint8Array, rpId: string): Uint8Array => {
  const seed = deriveSeedForPasskey(identity, rpId);
  const credId = hmac(sha256, seed.slice(0, 32), enc.encode('zafu passkey credential id v2'));
  seed.fill(0);
  return credId.slice(0, 16);
};

/** the key a relying party's v3 credential ids are sealed under. caller must zeroize. */
export const derivePasskeyWrapKey = (identity: Uint8Array, rpId: string): Uint8Array => {
  const seed = deriveSeed(
    identity,
    new Uint8Array([...enc.encode('passkey-wrap:v3'), ...lpBytes(enc.encode(rpId))]),
  );
  const key = seed.slice(0, 32);
  seed.fill(0);
  return key;
};

// -- PRF (WebAuthn pseudo-random function) --

/**
 * derive a PRF output for a passkey - the WebAuthn hmac-secret / prf extension:
 * HMAC-SHA256(passkey seed, "prf:" + salt_hex). Deterministic: same seed, same
 * passkey, same salt, same output, as the PRF extension requires.
 */
export const derivePrf = (
  identity: Uint8Array,
  rpId: string,
  saltHex: string,
  userId?: Uint8Array,
): Uint8Array => {
  const seed = deriveSeedForPasskey(identity, rpId, userId);
  const result = hmac(sha256, seed.slice(0, 32), enc.encode('prf:' + saltHex));
  seed.fill(0);
  return result;
};

// -- deterministic passwords --

/** base85 alphabet (RFC 1924 - URL-safe, no quotes) */
const B85 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~';

/**
 * Deterministic passwords. Same seed, same site, same username, same rotation
 * -> same password, always; nothing is stored but the saved login's inputs.
 *
 * Two schemes, and a saved login records which one made it, so a password a
 * person already uses never changes under them:
 *
 *   v1  HMAC-SHA512(identity, "password:" + v1site + "\0" + username [+ "\0" + index])
 *       v1site strips one leading common label (www, mail, my, app, id, ...)
 *       with no public suffix check, so mail.com, my.com, app.com and id.com
 *       all became "com" and shared a password; and a username ending in
 *       "\0<digits>" collided with a rotation. Kept only for saved logins.
 *   v2  HMAC-SHA512(identity, "password:v2" || lp(site) || lp(username) || u32be(index))
 *       site strips a common label only while what is left is still a
 *       registrable domain (not a public suffix), and every field is
 *       length-prefixed, so no two inputs share bytes.
 *
 * output: first 32 bytes -> base85 -> at most 40 characters, cut to `length`.
 */
export type PasswordScheme = 1 | 2;

/** the scheme a new login is made with */
export const PASSWORD_SCHEME: PasswordScheme = 2;

/** leading labels that usually share the account of the domain below them */
const COMMON_LABEL = /^(www|api|app|login|auth|sso|accounts|mail|my|portal|secure|id)\./i;

/** the host of what someone typed: no scheme, path or port, lowercase */
const hostOfTyped = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');

/** v1 site normalization, byte for byte as it was: only for v1 saved logins */
export const normalizeOriginV1 = (raw: string): string =>
  hostOfTyped(raw).replace(COMMON_LABEL, '');

/**
 * normalize a site for password derivation: strip the scheme, path and port,
 * and one leading common label (`www.`, `login.`, ...) when what is left is
 * still a registrable domain. `www.forum.z.cash` -> `forum.z.cash`, but
 * `mail.com`, `mail.ru`, `id.me` and `app.github.io` stay as they are.
 */
export const normalizeOrigin = (raw: string): string => {
  const host = hostOfTyped(raw);
  const rest = host.replace(COMMON_LABEL, '');
  return rest !== host && !isPasswordSuffix(rest) ? rest : host;
};

/** the site a scheme derives from */
export const normalizeOriginFor = (scheme: PasswordScheme, raw: string): string =>
  scheme === 1 ? normalizeOriginV1(raw) : normalizeOrigin(raw);

const passwordTag = (
  scheme: PasswordScheme,
  site: string,
  username: string,
  index: number,
): Uint8Array => {
  if (scheme === 1) {
    const suffix = index > 0 ? '\0' + index : '';
    return enc.encode('password:' + site + '\0' + username + suffix);
  }
  const i = new Uint8Array(4);
  new DataView(i.buffer).setUint32(0, index);
  return new Uint8Array([
    ...enc.encode('password:v2'),
    ...lpBytes(enc.encode(site)),
    ...lpBytes(enc.encode(username)),
    ...i,
  ]);
};

export const derivePassword = (
  /** the identity node (identityKey), never the phrase */
  identity: Uint8Array,
  origin: string,
  username: string,
  length = 32,
  /** rotation index - increment when site requires password change */
  index = 0,
  /** which scheme: a saved login's own, else the current one */
  scheme: PasswordScheme = PASSWORD_SCHEME,
): string => {
  if (!Number.isInteger(index) || index < 0 || index > 0xffffffff) {
    throw new Error('a password rotation is a u32');
  }
  const tag = passwordTag(scheme, normalizeOriginFor(scheme, origin), username, index);
  const seed = deriveSeed(identity, tag);
  const bytes = seed.slice(0, 32);
  seed.fill(0);

  // base85 encode for high entropy density + printable chars
  let result = '';
  for (let i = 0; i < bytes.length && result.length < length; i += 4) {
    let val = 0;
    for (let j = 0; j < 4 && i + j < bytes.length; j++) {
      // unsigned: `<<` on a byte >= 0x80 would make val negative after 4
      // shifts, and `%` keeps the dividend's sign, so B85[val % 85] reads
      // out of range and returns undefined - a password with the literal
      // word "undefined" baked in. `>>> 0` forces the unsigned reading.
      val = ((val << 8) | bytes[i + j]!) >>> 0;
    }
    for (let j = 0; j < 5 && result.length < length; j++) {
      result += B85[val % 85]!;
      val = Math.floor(val / 85);
    }
  }
  bytes.fill(0);
  return result.slice(0, length);
};

// -- backwards compatibility --

/**
 * derive the display zid (default identity, cross-site key).
 * @deprecated use deriveZidForSite with explicit identity name.
 */
export const deriveZid = (mnemonic: string): Zid => deriveZidCrossSite(mnemonic, DEFAULT_IDENTITY);

// -- share log --

/** a record of a zid shared with a site during authentication */
export interface ZidShareRecord {
  /** the zid pubkey we signed with (hex) */
  publicKey: string;
  /** the origin we authenticated to */
  sharedWith: string;
  /** when we signed */
  sharedAt: number;
  /** which identity name was used */
  identity: string;
}

/** look up the most recent zid shared with a site */
export const lookupSharedZid = (
  log: ZidShareRecord[],
  origin: string,
): ZidShareRecord | undefined => log.filter(r => r.sharedWith === origin).pop();

/** verify a zid signature */
export const verifyZid = (
  publicKeyHex: string,
  signatureHex: string,
  challenge: Uint8Array,
): boolean => {
  try {
    return ed25519.verify(hexToBytes(signatureHex), challenge, hexToBytes(publicKeyHex));
  } catch {
    return false;
  }
};

// ========================================================================
// XIDs: one per room (groups design 4.1), never the anchor or a site key
// ========================================================================

/**
 * `d9 9c56 82 02 58 20`: CBOR tag 40022 (signing public key), array(2),
 * scheme 2 (Ed25519), bytes(32). An XID is the SHA-256 of this prefix and the
 * key (xid plan, checked against @bcts/xid), so computing one needs no library.
 */
const XID_PREIMAGE_PREFIX = hexToBytes('d99c5682025820');

/** XID of an ed25519 public key (hex in, hex out). */
export const xidOf = (ed25519PubHex: string): string =>
  bytesToHex(sha256(new Uint8Array([...XID_PREIMAGE_PREFIX, ...hexToBytes(ed25519PubHex)])));

/** the short form a person sees, `b2b14788` (rendered `XID(b2b14788)`) */
export const shortXid = (xid: string): string => xid.slice(0, 8);

/**
 * The keys one XID context hands out. `seed` is the ed25519 secret and
 * `xwingSeed` the X-Wing decapsulation secret: the caller zeroizes both.
 */
export interface XidKeys {
  /** ed25519 inception key, hex: signs every record under this XID */
  pubkey: string;
  xid: string;
  seed: Uint8Array;
  /** X-Wing public key, hex: what a peer seals to */
  xwingPublicKey: string;
  xwingSeed: Uint8Array;
  /** falconed seed: the post-quantum key that signs beside `seed` (pqContacts) */
  falconedSeed: Uint8Array;
}

/** `HKDF-SHA256(ikm = material, no salt, info = label)`, 32 bytes */
const hkdfLabel = (material: Uint8Array, label: string): Uint8Array =>
  hkdf(sha256, material, undefined, enc.encode(label), 32);

const xidKeysFrom = (material: Uint8Array): XidKeys => {
  const seed = hkdfLabel(material, 'inception');
  const pubkey = bytesToHex(ed25519.getPublicKey(seed));
  const xwingSeed = hkdfLabel(material, 'xwing');
  const falconedSeed = hkdfLabel(material, 'falconed');
  material.fill(0);
  return {
    pubkey,
    xid: xidOf(pubkey),
    seed,
    xwingPublicKey: bytesToHex(xwingPublicKeyFromSeed(xwingSeed)),
    xwingSeed,
    falconedSeed,
  };
};

/** `lp(text)`: u32be byte length, then the UTF-8 bytes (zid's `lpText`) */
const lpText = (text: string): Uint8Array => {
  const b = enc.encode(text);
  return new Uint8Array([
    (b.length >>> 24) & 0xff,
    (b.length >>> 16) & 0xff,
    (b.length >>> 8) & 0xff,
    b.length & 0xff,
    ...b,
  ]);
};

/** a group's genesis id: 16 random bytes, lowercase hex, chosen before anyone signs */
export const GENESIS_ID_RE = /^[0-9a-f]{32}$/;

/**
 * This member's key in one room (groups design 4.1):
 *
 *   room[gen, G] = HMAC-SHA512(identity[gen], "xid-room-v1" || lp(G))
 *   inception    = ed25519 seed HKDF(room, "inception")
 *   xwing        = X-Wing seed  HKDF(room, "xwing")
 *
 * `G` is the genesis id as its 32-character hex text. It is not secret; the
 * HMAC key is, so a room key links to no other room, relationship or anchor.
 * Pinned to `gen`: a room keeps the generation it was joined under, so
 * rotating the identity never re-keys a room.
 */
export const deriveRoomKeys = (mnemonic: string, gen: number, genesisId: string): XidKeys => {
  if (!GENESIS_ID_RE.test(genesisId)) {
    throw new Error('a genesis id is 16 bytes of lowercase hex');
  }
  return withIdentity(mnemonic, rotatedIdentity(DEFAULT_IDENTITY, gen), id =>
    xidKeysFrom(
      hmac(sha512, id, new Uint8Array([...enc.encode('xid-room-v1'), ...lpText(genesisId)])),
    ),
  );
};

// ========================================================================
// relationships: one XID per person you gave a card to (xid plan, PR 3)
// ========================================================================

/** a relationship's keys: its XID context, plus the X25519 key a pair room agrees with */
export interface RelationshipKeys extends XidKeys {
  /** X25519 public key, hex: the card's key-agreement key */
  kaPublicKey: string;
  kaSeed: Uint8Array;
  /** MIKE seed: the post-quantum half of discovery, when both cards carry a MIKE key */
  mikeSeed: Uint8Array;
}

/**
 * What you give person `j` (xid plan, design-social 2.2):
 *
 *   rel[gen, j] = HMAC-SHA512(identity[gen], "xid-rel-v1" || u32be(j))
 *   inception   = ed25519 seed HKDF(rel, "inception")  -> XID[gen, j]
 *   ka          = x25519 seed  HKDF(rel, "contact-ka")
 *   xwing       = X-Wing seed  HKDF(rel, "xwing")
 *   mike        = MIKE seed    HKDF(rel, "contact-mike")
 *   falconed    = falconed seed HKDF(rel, "falconed")
 *
 * `j` is a per-(wallet, gen) counter that only grows, so a relationship is
 * regenerable from the seed and an index, and two people never hold keys
 * that link to each other or to your anchor. Pinned to `gen`.
 */
export const deriveRelationshipKeys = (
  mnemonic: string,
  gen: number,
  j: number,
): RelationshipKeys => {
  if (!Number.isInteger(j) || j < 0 || j > 0xffffffff) {
    throw new Error('a relationship index is a u32');
  }
  return withIdentity(mnemonic, rotatedIdentity(DEFAULT_IDENTITY, gen), id => {
    const rel = hmac(
      sha512,
      id,
      new Uint8Array([
        ...enc.encode('xid-rel-v1'),
        (j >>> 24) & 0xff,
        (j >>> 16) & 0xff,
        (j >>> 8) & 0xff,
        j & 0xff,
      ]),
    );
    const kaSeed = hkdfLabel(rel, 'contact-ka');
    const mikeSeed = hkdfLabel(rel, 'contact-mike');
    const kaPublicKey = bytesToHex(x25519.getPublicKey(kaSeed));
    return { ...xidKeysFrom(rel), kaSeed, kaPublicKey, mikeSeed };
  });
};

/**
 * The MIKE half of a relationship secret: the MIKE shared secret and both
 * MIKE keys, which the info binds in the same order as the XIDs.
 */
export interface MikeHalf {
  shared: Uint8Array;
  mine: string;
  theirs: string;
}

/**
 * X25519 of the two relationship KA keys, then HKDF bound to both XIDs. With
 * a MIKE half the input is X25519 || MIKE under a salt of its own, so the
 * secret holds while either of the two does, and never equals the X25519 one.
 */
const relationshipSecret = (
  salt: string,
  kaSeed: Uint8Array,
  peerKa: string,
  myXid: string,
  peerXid: string,
  mike?: MikeHalf,
): Uint8Array => {
  const root = x25519.getSharedSecret(kaSeed, hexToBytes(peerKa));
  const mineFirst = myXid < peerXid;
  const [lo, hi] = mineFirst ? [myXid, peerXid] : [peerXid, myXid];
  const ids = [...hexToBytes(lo), ...hexToBytes(hi)];
  const ikm = mike ? new Uint8Array([...root, ...mike.shared]) : root;
  const out = mike
    ? hkdf(
        sha256,
        ikm,
        enc.encode(salt + '+mike-r1'),
        new Uint8Array([
          ...ids,
          ...hexToBytes(mineFirst ? mike.mine : mike.theirs),
          ...hexToBytes(mineFirst ? mike.theirs : mike.mine),
        ]),
        32,
      )
    : hkdf(sha256, root, enc.encode(salt), new Uint8Array(ids), 32);
  root.fill(0);
  ikm.fill(0);
  return out;
};

/**
 * The secret two people's pair room is keyed by (design-social 2.2):
 *
 *   pairRoot  = X25519(ka_mine, ka_theirs)
 *   pairSecret = HKDF(pairRoot, salt "zafu-pair-v1", info min(XID) || max(XID))
 *
 * Both sides compute it from what their cards carry: no invite, no handshake.
 * XIDs order as hex strings, which is their byte order.
 */
export const pairSecret = (
  kaSeed: Uint8Array,
  peerKa: string,
  myXid: string,
  peerXid: string,
  mike?: MikeHalf,
): Uint8Array => relationshipSecret('zafu-pair-v1', kaSeed, peerKa, myXid, peerXid, mike);

/**
 * The root secret private contact discovery runs on for one relationship:
 * the same X25519 as the pair room, under its own salt, so the two secrets
 * are independent.
 *
 *   discoveryRoot = HKDF(X25519(ka_mine, ka_theirs), salt "zafu-discovery-v1",
 *                        info min(XID) || max(XID))
 *
 * When both latest cards carry a MIKE key (card-v2 `pairMikeOf`), the root adds the
 * post-quantum MIKE secret, so a recording of discovery stays closed to a
 * quantum computer:
 *
 *   HKDF(X25519 || MIKE(mike_mine, mike_theirs), salt "zafu-discovery-v1+mike-r1",
 *        info min(XID) || max(XID) || their MIKE keys in the same order)
 *
 * Each person holds a different KA key from you (xid-rel-v1), so nothing a
 * card carries links one person's card to another's, and a site that has
 * one of your cards cannot test whether a visitor knows you.
 */
export const discoverySecret = (
  kaSeed: Uint8Array,
  peerKa: string,
  myXid: string,
  peerXid: string,
  mike?: MikeHalf,
): Uint8Array => relationshipSecret('zafu-discovery-v1', kaSeed, peerKa, myXid, peerXid, mike);

/**
 * The secret two people an app introduced meet under: X25519 of the two site
 * KA keys, HKDF bound to the site and to both site ZIDs. Only the two wallets
 * compute it; the app that introduced them has the public keys only. With
 * both people's site MIKE keys it adds MIKE, as discovery does.
 */
export const connectSecret = (
  kaSeed: Uint8Array,
  peerKa: string,
  myZid: string,
  peerZid: string,
  origin: string,
  mike?: MikeHalf,
): Uint8Array =>
  relationshipSecret('zafu-connect-v1\0' + origin, kaSeed, peerKa, myZid, peerZid, mike);

/** chrome.storage.local, per wallet: the next unused `j` per generation */
export const XID_REL_NEXT_KEY = 'xidRelNext';

/** per generation, the next unused relationship index */
export type RelationshipCounters = Record<string, number>;

const relNextKey = (walletId: string) => `${XID_REL_NEXT_KEY}:${walletId}`;

/** take the next relationship index for this wallet and generation; never reused */
export async function mintRelationshipIndex(walletId: string, gen: number): Promise<number> {
  const key = relNextKey(walletId);
  return navigator.locks.request(key, async () => {
    const next = ((await chrome.storage.local.get(key))[key] ?? {}) as RelationshipCounters;
    const j = next[gen] ?? 0;
    await chrome.storage.local.set({ [key]: { ...next, [gen]: j + 1 } });
    return j;
  });
}

/** this wallet's counters, for the encrypted personal-data backup */
export async function readRelationshipCounters(walletId: string): Promise<RelationshipCounters> {
  const key = relNextKey(walletId);
  return ((await chrome.storage.local.get(key))[key] ?? {}) as RelationshipCounters;
}

/**
 * Raise this wallet's counters to at least `floor`, never lower them. A
 * restore calls it with max(backed-up counter, 1 + every `j` its contacts
 * hold), so a `j` already handed out - on a card, in a memo, to a person -
 * is never handed out again to someone new.
 */
export async function raiseRelationshipCounters(
  walletId: string,
  floor: RelationshipCounters,
): Promise<void> {
  const key = relNextKey(walletId);
  await navigator.locks.request(key, async () => {
    const next = ((await chrome.storage.local.get(key))[key] ?? {}) as RelationshipCounters;
    const raised = { ...next };
    for (const [gen, n] of Object.entries(floor)) {
      if (Number.isSafeInteger(n) && n > (raised[gen] ?? 0)) {
        raised[gen] = n;
      }
    }
    await chrome.storage.local.set({ [key]: raised });
  });
}

/** per generation, 1 + the highest `j` these relationships use */
export const relationshipFloor = (
  rels: readonly { gen: number; j: number }[],
): RelationshipCounters => {
  const floor: RelationshipCounters = {};
  for (const { gen, j } of rels) {
    if (Number.isSafeInteger(gen) && Number.isSafeInteger(j) && j + 1 > (floor[gen] ?? 0)) {
      floor[gen] = j + 1;
    }
  }
  return floor;
};

/**
 * Which of your relationships an answering card names (its TLV 0x05): try
 * every `j` this wallet minted, under every generation up to the current one.
 * Nothing about handed-out cards is stored; the seed and the counters say it.
 */
export async function findRelationship(
  mnemonic: string,
  walletId: string,
  inceptionPub: string,
): Promise<{ gen: number; j: number } | undefined> {
  const next = await readRelationshipCounters(walletId);
  for (const [g, n] of Object.entries(next)) {
    for (let j = 0; j < n; j++) {
      const k = deriveRelationshipKeys(mnemonic, Number(g), j);
      const hit = k.pubkey === inceptionPub;
      k.seed.fill(0);
      k.kaSeed.fill(0);
      k.mikeSeed.fill(0);
      k.falconedSeed.fill(0);
      k.xwingSeed.fill(0);
      if (hit) {
        return { gen: Number(g), j };
      }
    }
  }
  return undefined;
}
