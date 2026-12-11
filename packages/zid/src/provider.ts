/**
 * zafu wallet provider detection and session delegation.
 *
 * The wallet calls go through a pluggable ZafuTransport (./transport) carrying
 * typed @zafu/protocol requests, so the message shapes here are the SAME
 * contract the wallet handlers are checked against - no more hand-built,
 * drifting message literals.
 */

import type { ZidOptions } from './types';
import { createExtensionTransport, type ZafuHandle } from './transport';
import { ZafuError, classifyWalletError } from './errors';
import { ed25519 } from '@noble/curves/ed25519';
import { randomBytes } from '@noble/hashes/utils';

/**
 * ed25519 session keypair.
 *
 * Derived from a fresh 32-byte seed with @noble/curves rather than WebCrypto so
 * the raw SEED is available as `privkey`: the hybrid Noise channel needs the
 * ed25519 seed to derive its X25519 static key (edPrivToX), which WebCrypto's
 * opaque Ed25519 handle cannot supply. Existing callers are unaffected - the
 * pubkey is still hex, `sign` still returns hex, `verify` still returns a bool.
 */
export async function createSessionKey() {
  const privkey = randomBytes(32);
  const pubkey = hex(ed25519.getPublicKey(privkey));

  return {
    pubkey,
    privkey,
    sign: async (data: Uint8Array): Promise<string> => hex(ed25519.sign(data, privkey)),
    verify: async (data: Uint8Array, sigHex: string, pubkeyHex: string): Promise<boolean> => {
      try {
        return ed25519.verify(unhex(sigHex), data, unhex(pubkeyHex));
      } catch {
        return false;
      }
    },
  };
}

/**
 * Detect the zafu wallet among the injected penumbra providers.
 *
 * There can be several (e.g. Prax installed alongside zafu), so we ping each and
 * return the one that answers the zafu handshake (`{ zafu: true }`). Picking
 * `entries[0]` blindly - as this did before - silently fails detection whenever
 * another penumbra wallet happens to be listed first.
 */
export async function detectZafu(): Promise<ZafuHandle | null> {
  const providers = (globalThis as Record<symbol, unknown>)[Symbol.for('penumbra')];
  if (!providers || typeof providers !== 'object') {
    return null;
  }
  for (const [origin, provider] of Object.entries(providers as Record<string, unknown>)) {
    if (!provider) {
      continue;
    }
    const handle: ZafuHandle = { origin, provider };
    try {
      const pong = await createExtensionTransport(handle).request('ping', { type: 'ping' });
      if (
        pong &&
        typeof pong === 'object' &&
        'zafu' in pong &&
        (pong as { zafu?: unknown }).zafu === true
      ) {
        return handle;
      }
    } catch {
      // unreachable or non-zafu provider - try the next entry
    }
  }
  return null;
}

/**
 * Map a failed `provider.connect()` to a typed error. The penumbra provider
 * rejects with `cause` set to a PenumbraRequestFailure string ('Denied',
 * 'NeedsLogin', ...); matched by value so this package needs no dependency on
 * @penumbra-zone/client.
 */
function connectFailure(e: unknown): ZafuError {
  const cause = (e as { cause?: unknown } | null)?.cause;
  const message = e instanceof Error ? e.message : String(e);
  if (cause === 'NeedsLogin') {
    return new ZafuError('locked', 'unlock zafu, then try again');
  }
  if (cause === 'Denied') {
    return new ZafuError('denied', 'the connection was declined in zafu');
  }
  return new ZafuError('transport_error', message);
}

/**
 * Request delegation from the zafu wallet. Throws a typed ZafuError (`denied`,
 * `locked`, `transport_error`, ...) instead of returning null, so callers can
 * tell "you declined" from "unlock your wallet".
 *
 * No timeout: the user may be typing their password. The old 3s race gave up
 * mid-approval, and zid.connect() then silently handed back a guest identity.
 */
export async function requestDelegation(
  zafu: ZafuHandle,
  sessionPubkey: string,
  opts: ZidOptions = {},
): Promise<{ walletPubkey: string; signature: string; network: string }> {
  const provider = zafu.provider as { connect: () => Promise<void> };
  await provider.connect().catch((e: unknown) => {
    throw connectFailure(e);
  });

  const appName = opts.appName || globalThis.location?.hostname || 'zid-app';
  const delegationMsg = `zid:delegate:${sessionPubkey}:${appName}`;
  const challengeHex = hex(new TextEncoder().encode(delegationMsg));

  // NOTE: opts.tradingMode / opts.sessionMinutes are session-layer hints the
  // v1 wallet handler does not read, so they are NOT put on the wire (that was
  // live drift - fields the wallet silently ignored). They belong to the
  // QUIC-style session/resumption design (v2), not the v1 zafu_sign request.
  // NOTE: the signature covers only `challengeHex` - the wallet does not bind
  // the origin. `delegationMsg` above therefore commits the session pubkey and
  // app name into the signed bytes; a server verifying this delegation must
  // also pin a fresh nonce + its own origin to stop cross-site replay.
  const transport = createExtensionTransport(zafu);
  const resp = await transport
    .request('zafu_sign', {
      type: 'zafu_sign',
      challengeHex,
      statement: `Authorize ${appName}\nSession: ${sessionPubkey.slice(0, 16)}...`,
    })
    .catch((e: unknown) => {
      throw new ZafuError('transport_error', e instanceof Error ? e.message : String(e));
    });

  if (resp.success && resp.publicKey && resp.signature) {
    return {
      walletPubkey: resp.publicKey,
      signature: resp.signature,
      // v1 zafu_sign carries no network field; zafu identity keys are penumbra-rooted.
      network: 'penumbra',
    };
  }
  const failed = resp as { error?: string; code?: string };
  throw classifyWalletError(failed.error ?? 'wallet returned no delegation', failed.code);
}

/** pick contacts from zafu address book (opens extension picker UI) */
export async function pickContacts(
  zafu: ZafuHandle,
  opts: { purpose?: string; max?: number; appName?: string } = {},
): Promise<{ handle: string; displayName: string }[] | null> {
  try {
    // no appOrigin on the wire: the wallet uses the browser-attested
    // sender.origin, never a caller-supplied origin (privacy + anti-spoof).
    const transport = createExtensionTransport(zafu);
    const resp = await transport.request('zafu_pick_contacts', {
      type: 'zafu_pick_contacts',
      purpose: opts.purpose || `${opts.appName || 'App'} wants to pick contacts`,
      max: opts.max || 1,
    });

    if ('success' in resp && resp.success && Array.isArray(resp.contacts)) {
      return resp.contacts; // [{ handle, displayName }] - handles are app-scoped BLAKE2b
    }
    return null;
  } catch {
    return null;
  }
}

/** what this site knows about one of its people: their site keys, from their zafu_zid_pubkey */
export interface ConnectPeer {
  pubkey: string;
  ka: string;
  ka_sig: string;
}

/**
 * Ask to connect this person with another person on this site (two players at
 * a table). zafu asks once; when both said yes they share a private room in
 * zafu. The answer is 'pending' until then, whatever the other said: a site
 * never learns a no. A connection shows up in {@link listFriends}.
 */
export async function connectPeer(
  zafu: ZafuHandle,
  peer: ConnectPeer,
  name?: string,
): Promise<{ status: 'pending' } | { status: 'connected'; handle: string }> {
  const resp = await createExtensionTransport(zafu).request('zafu_connect', {
    type: 'zafu_connect',
    peer,
    ...(name ? { name } : {}),
  });
  if ('status' in resp) {
    return resp;
  }
  throw classifyWalletError(resp.error, resp.code);
}

/** the people this site introduced this person to, connected now (handle = their site pubkey) */
export async function listFriends(zafu: ZafuHandle): Promise<{ handle: string; name: string }[]> {
  const resp = await createExtensionTransport(zafu).request('zafu_friends', {
    type: 'zafu_friends',
  });
  if ('friends' in resp) {
    return resp.friends;
  }
  throw classifyWalletError(resp.error, resp.code);
}

/** an invite (a table, a link on this site) into a friend's private room, said as from this site */
export async function inviteFriend(
  zafu: ZafuHandle,
  handle: string,
  text: string,
  path?: string,
): Promise<void> {
  const resp = await createExtensionTransport(zafu).request('zafu_invite_friend', {
    type: 'zafu_invite_friend',
    handle,
    text,
    ...(path ? { path } : {}),
  });
  if (!('sent' in resp)) {
    throw classifyWalletError(resp.error, resp.code);
  }
}

/**
 * Invite people from this person's own contacts, including people who never
 * used this site: zafu shows this site and `text`, the person picks, and zafu
 * puts the invite (with a link to `path` on this site) in each one's private
 * room. Resolves to how many it went to, never who. Throws a ZafuError:
 * `denied` when the person said not now, `locked`, `invalid_request` (a path
 * off this origin, a text over 280 characters or carrying a link),
 * `rate_limited`.
 */
export async function inviteContacts(
  zafu: ZafuHandle,
  opts: { text: string; path?: string; max?: number },
): Promise<number> {
  const resp = await createExtensionTransport(zafu).request('zafu_invite_contacts', {
    type: 'zafu_invite_contacts',
    text: opts.text,
    ...(opts.path !== undefined ? { path: opts.path } : {}),
    ...(opts.max !== undefined ? { max: opts.max } : {}),
  });
  if ('sent' in resp) {
    return resp.sent;
  }
  throw classifyWalletError(resp.error, resp.code);
}

/**
 * Deliver an invite to a contact by opaque handle. The wallet carries a site's
 * invite only to people the same site introduced ({@link inviteFriend}) or
 * that the person picks themselves ({@link inviteContacts}); for a handle this
 * reports `{ sent: false }` and the caller (zid.connect's `invite`) delivers
 * over its own zid channel.
 */
export function sendInvite(
  _zafu: ZafuHandle,
  _handle: string,
  _payload: { type: string; data: Record<string, unknown>; ttl?: number },
  _opts: { appName?: string; relayUrl?: string } = {},
): Promise<{ sent: boolean; delivered?: boolean }> {
  return Promise.resolve({ sent: false });
}

/** subscribe to incoming invites via zafu extension */
export function listenInvites(
  zafu: ZafuHandle,
  handler: (invite: {
    appOrigin: string;
    type: string;
    data: Record<string, unknown>;
    fromName: string;
    accept: () => void;
    decline: () => void;
  }) => void,
): () => void {
  // reach chrome.runtime via globalThis - zid ships to plain web pages and
  // carries no @types/chrome; this call is a no-op where the extension bus is
  // absent (returns an unsubscribe that does nothing).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- chrome.runtime is untyped here (no @types/chrome)
  const rt = (globalThis as { chrome?: { runtime?: any } }).chrome?.runtime;
  if (!rt?.onMessage) {
    return () => {
      /* no wallet message bus present: nothing to unsubscribe */
    };
  }
  const extId = zafu.origin.replace('chrome-extension://', '').replace(/\/$/, '');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- chrome message + sender args are untyped
  const listener = (msg: any, sender: any) => {
    if (sender.id !== extId) {
      return;
    }
    if (msg?.type !== 'zafu_incoming_invite') {
      return;
    }
    handler({
      appOrigin: msg.appOrigin,
      type: msg.inviteType,
      data: msg.data,
      fromName: msg.fromName,
      accept: () => {
        rt.sendMessage(extId, { type: 'zafu_invite_response', id: msg.inviteId, accepted: true });
      },
      decline: () => {
        rt.sendMessage(extId, { type: 'zafu_invite_response', id: msg.inviteId, accepted: false });
      },
    });
  };
  rt.onMessage.addListener(listener);
  return () => rt.onMessage.removeListener(listener);
}

// hex helpers
function hex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
function unhex(h: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < h.length; i += 2) {
    bytes[i / 2] = parseInt(h.slice(i, i + 2), 16);
  }
  return bytes;
}
