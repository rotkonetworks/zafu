/**
 * The pair-room session (ZID spec section 6): a handshake over keys both
 * sides already hold, then a triple ratchet - a hash chain per message, an
 * X25519 step per change of direction, and an ML-KEM-768 step per round trip.
 *
 * Handshake. Either side starts one when it has no session. The starter draws
 * an ephemeral X25519 key e and takes
 *   SK = HKDF(root ‖ X25519(e, ka_peer) ‖ X25519(ka_me, ka_peer),
 *             "zafu-session-v2", lp(bind) ‖ e ‖ t)
 * where root is the pair room's secret (X25519 + MIKE or X-Wing of the two
 * relationship keys: post-quantum) and bind names both identities. No
 * signature: starting one takes a relationship private key, never only the
 * stored room secret. A fresh e each time, so a restore that starts again
 * never reuses a key. Lines of the starter's first chain are readable by
 * whoever later holds the peer's long-lived keys (no one-time prekeys), so
 * the peer answers at once and the chain turns.
 *
 * Sessions. A room keeps a few. You send on the one most recently made or
 * taken on this device; both directions work on every session, so two
 * handshakes that cross lose nothing even when the two sides pick different
 * ones. A handshake is refused when seen before, dated in the future, dated
 * before this state's floor (a restored device sets it, so the room's old
 * handshake read again after a restore cannot bring a dead session back), or
 * more than the relay's retention older than the newest one.
 *
 * Ratchets. Each sending chain starts with a fresh X25519 key and, in its
 * header, either a fresh ML-KEM encapsulation key or a ciphertext answering
 * the peer's latest one; the shared secret goes into the root step that
 * starts the chain. The header (and the handshake, in the starter's first
 * chain) is repeated on every line of the chain, so any one line that lands
 * is enough. Lines are ChaCha20-Poly1305 under a one-time key, the header as
 * associated data. Keys for lines not yet arrived are kept at most
 * {@link MAX_SKIPPED} and {@link SKIP_TTL} seconds; a line whose key is gone
 * reports `lost`, never `seen`.
 *
 * Pure: state in, state out, randomness and time passed in. The caller
 * stores the new state before the line leaves, keeps the line for retries
 * (never seals the same text twice), and never backs the state up.
 */

import { x25519 } from '@noble/curves/ed25519';
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes } from '@noble/hashes/utils.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';

const VERSION = 1;
const ID = 8;
const EK = 1184;
const KEM_CT = 1088;
/** what follows a header's counters: nothing, the handshake, an ML-KEM key, or an answer to one */
const KIND = { none: 0, init: 1, ek: 2, ct: 3 } as const;
const KIND_BYTES = [0, 4, EK, ID + KEM_CT];
/** sessions kept per room: the one in use and the two before it */
const KEEP_SESSIONS = 3;
/** handshake ids remembered, so a replayed one is refused after its session is gone */
const KEEP_IDS = 256;
/** one-time keys kept for lines that arrive out of order, across all sessions */
export const MAX_SKIPPED = 1000;
/** how long such a key is kept: the relay's 48 h and a week of saying lines again */
export const SKIP_TTL = 9 * 24 * 3600;
/** the most lines one chain may jump ahead (only the last MAX_SKIPPED keep a key) */
const MAX_ADVANCE = 100_000;
/** clocks differ: how far a handshake may be dated ahead, or before a floor */
const SKEW = 600;
/** a handshake this much older than the newest is from a room history long gone */
const RETENTION = 49 * 3600;

const enc = new TextEncoder();
const label = (s: string) => enc.encode(s);
const u32 = (n: number) => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n);
  return out;
};
const readU32 = (b: Uint8Array, at: number) =>
  new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at);
const lp = (b: Uint8Array) => concatBytes(u32(b.length), b);
const idOf = (b: Uint8Array) => bytesToHex(sha256(b).slice(0, ID));

/** what the two sides already hold: the room and their long-lived keys */
export interface RatchetStatics {
  /** the pair room's secret, 32 bytes */
  root: Uint8Array;
  /** my relationship X25519 private key */
  myKa: Uint8Array;
  /** their relationship X25519 public key */
  peerKa: Uint8Array;
  /** both identities, the same bytes on both sides (the caller orders them) */
  bind: Uint8Array;
}

export interface RatchetDeps {
  rand: (n: number) => Uint8Array;
  /** seconds */
  now: () => number;
}

interface Send {
  ck: string;
  n: number;
  pn: number;
  /** the header's kind byte and field, the same on every line of the chain */
  head: string;
}

interface Session {
  id: string;
  t: number;
  rk: string;
  /** my ratchet private key; '' while it is still my long-lived key (never stored) */
  dhs: string;
  dhsPub: string;
  dhr: string;
  send?: Send;
  recv?: { ck: string; n: number };
  myEk?: { ek: string; dk: string };
  theirEk?: string;
  /** the id of their last key answered: repeated on their chain, never answered twice */
  answered?: string;
  /** their chain keys before this one, so a re-read line is known as seen */
  past?: string[];
  /** the last sending chain's length, for the next header's pn */
  sent: number;
}

export interface RatchetState {
  v: 2;
  /** handshakes dated before this (seconds, less SKEW) are refused: set by a restored device */
  floor: number;
  /** the one you send on first, then the ones still opened */
  sessions: Session[];
  /** handshake ids seen, newest first */
  ids: string[];
  /** `${session}:${dh}:${n}` -> one-time key, kept at (seconds); oldest first */
  skipped: [string, string, number][];
  /** `${session}:${dh}` -> the highest line whose key was let go */
  gone: Record<string, number>;
}

/** a new state; a device restored from a backup passes now, so old handshakes stay dead */
export const emptyRatchet = (floor = 0): RatchetState => ({
  v: 2,
  floor,
  sessions: [],
  ids: [],
  skipped: [],
  gone: {},
});

const kdfRoot = (rk: Uint8Array, ikm: Uint8Array) => {
  const out = hkdf(sha256, ikm, rk, label('zafu-ratchet-v1'), 64);
  return { rk: out.slice(0, 32), ck: out.slice(32) };
};
const msgKey = (ck: Uint8Array) => hmac(sha256, ck, new Uint8Array([1]));
const nextCk = (ck: Uint8Array) => hmac(sha256, ck, new Uint8Array([2]));
/** the line cipher: a one-time key, so a fixed derivation of key and nonce; the header bound in */
const aead = (mk: Uint8Array, head: Uint8Array) => {
  const kn = hkdf(sha256, mk, undefined, label('zafu-line-v1'), 44);
  return chacha20poly1305(kn.slice(0, 32), kn.slice(32), head);
};

/** keep a session: first when it was just made or taken here, else where it was */
const keep = (s: RatchetState, sess: Session, first = false): RatchetState => {
  const i = s.sessions.findIndex(x => x.id === sess.id);
  const others = s.sessions.filter(x => x.id !== sess.id);
  const sessions =
    first || i < 0 ? [sess, ...others] : [...others.slice(0, i), sess, ...others.slice(i)];
  const kept = sessions.slice(0, KEEP_SESSIONS);
  const live = (k: string) => kept.some(x => x.id === k.slice(0, ID * 2));
  return {
    ...s,
    sessions: kept,
    skipped: s.skipped.filter(([k]) => live(k)),
    gone: Object.fromEntries(Object.entries(s.gone).filter(([k]) => live(k))),
  };
};

/** let keys go: past the cap or the age; each chain remembers the highest it let go */
const letGo = (s: RatchetState, skipped: [string, string, number][], now: number) => {
  const young = skipped.filter(([, , at]) => now - at <= SKIP_TTL);
  const kept = young.slice(-MAX_SKIPPED);
  const gone = { ...s.gone };
  const kept_ = new Set(kept.map(([k]) => k));
  for (const [k] of skipped) {
    if (!kept_.has(k)) {
      const at = k.lastIndexOf(':');
      const chain = k.slice(0, at);
      gone[chain] = Math.max(gone[chain] ?? -1, Number(k.slice(at + 1)));
    }
  }
  return { ...s, skipped: kept, gone };
};

const isEk = (ek: Uint8Array) => {
  try {
    ml_kem768.encapsulate(ek, new Uint8Array(32));
    return true;
  } catch {
    return false;
  }
};

const remember = (s: RatchetState, id: string): RatchetState =>
  s.ids.includes(id) ? s : { ...s, ids: [id, ...s.ids].slice(0, KEEP_IDS) };

/** start a session to them: the handshake rides on the first chain */
const handshake = (st: RatchetStatics, deps: RatchetDeps): Sending => {
  const eSk = deps.rand(32);
  const ePub = x25519.getPublicKey(eSk);
  const t = Math.floor(deps.now());
  const init = u32(t);
  const sk = sessionKey(st, x25519.getSharedSecret(eSk, st.peerKa), ePub, init);
  const { rk, ck } = kdfRoot(sk, x25519.getSharedSecret(eSk, st.peerKa));
  const id = idOf(concatBytes(ePub, init));
  return {
    id,
    t,
    rk: bytesToHex(rk),
    dhs: bytesToHex(eSk),
    dhsPub: bytesToHex(ePub),
    dhr: bytesToHex(st.peerKa),
    // the starter's first chain carries the handshake, never an ML-KEM field: its only
    // chain until it hears back, so every line of it can start the session
    send: {
      ck: bytesToHex(ck),
      n: 0,
      pn: 0,
      head: bytesToHex(concatBytes(new Uint8Array([KIND.init]), init)),
    },
    sent: 0,
  };
};

/** the session key: the room, the ephemeral, and both long-lived private halves */
const sessionKey = (st: RatchetStatics, dhE: Uint8Array, ePub: Uint8Array, init: Uint8Array) =>
  hkdf(
    sha256,
    concatBytes(st.root, dhE, x25519.getSharedSecret(st.myKa, st.peerKa)),
    label('zafu-session-v2'),
    concatBytes(lp(st.bind), ePub, init),
    32,
  );

/** a new sending chain: fresh X25519, and an ML-KEM answer or proposal */
type Sending = Session & { send: Send };

const sendingOf = (sess: Session, deps: RatchetDeps): Sending =>
  sess.send ? { ...sess, send: sess.send } : stepSend(sess, deps);

const stepSend = (from: Session, deps: RatchetDeps): Sending => {
  let sess = from;
  const dhs = deps.rand(32);
  const dhsPub = x25519.getPublicKey(dhs);
  let kem: Uint8Array;
  let kind: number;
  let ss: Uint8Array = new Uint8Array(0);
  let { myEk, theirEk } = sess;
  if (theirEk) {
    const ek = hexToBytes(theirEk);
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(ek, deps.rand(32));
    kem = concatBytes(hexToBytes(idOf(ek)), cipherText);
    kind = KIND.ct;
    ss = sharedSecret;
    theirEk = undefined;
    sess = { ...sess, answered: idOf(ek) };
  } else {
    if (!myEk) {
      const kp = ml_kem768.keygen(deps.rand(64));
      myEk = { ek: bytesToHex(kp.publicKey), dk: bytesToHex(kp.secretKey) };
    }
    kem = hexToBytes(myEk.ek);
    kind = KIND.ek;
  }
  const dh = x25519.getSharedSecret(dhs, hexToBytes(sess.dhr));
  const { rk, ck } = kdfRoot(hexToBytes(sess.rk), concatBytes(dh, ss));
  return {
    ...sess,
    rk: bytesToHex(rk),
    dhs: bytesToHex(dhs),
    dhsPub: bytesToHex(dhsPub),
    myEk,
    theirEk,
    send: {
      ck: bytesToHex(ck),
      n: 0,
      pn: sess.sent,
      head: bytesToHex(concatBytes(new Uint8Array([kind]), kem)),
    },
  };
};

const header = (sess: Sending): Uint8Array =>
  concatBytes(
    new Uint8Array([VERSION]),
    hexToBytes(sess.id),
    hexToBytes(sess.dhsPub),
    u32(sess.send.pn),
    u32(sess.send.n),
    hexToBytes(sess.send.head),
  );

/** the bytes a line's header takes before any text: what a caller budgets against */
export const SEAL_OVERHEAD = 1 + ID + 32 + 4 + 4 + 1 + EK + 16;

/**
 * Seal a line. Starts a session when there is none (or when `fresh`: the
 * sessions held are not the peer's any more), and a new sending chain when the
 * last line received was theirs. Store `state` before sending `wire`.
 */
export const sealLine = (
  state: RatchetState,
  st: RatchetStatics,
  plaintext: Uint8Array,
  deps: RatchetDeps,
  opts: { fresh?: boolean } = {},
): { state: RatchetState; wire: Uint8Array; session: string } => {
  const current = opts.fresh ? undefined : state.sessions[0];
  const sess = current ? sendingOf(current, deps) : handshake(st, deps);
  const { send } = sess;
  const ck = hexToBytes(send.ck);
  const head = header(sess);
  const wire = concatBytes(head, aead(msgKey(ck), head).encrypt(plaintext));
  const next: Session = {
    ...sess,
    send: { ...send, ck: bytesToHex(nextCk(ck)), n: send.n + 1 },
    sent: send.n + 1,
  };
  const s = letGo(remember(state, sess.id), state.skipped, Math.floor(deps.now()));
  return { state: keep(s, next, !current), wire, session: sess.id };
};

interface Parsed {
  head: Uint8Array;
  id: string;
  dh: string;
  pn: number;
  n: number;
  init?: Uint8Array;
  ek?: Uint8Array;
  ct?: { ekId: string; ct: Uint8Array };
  body: Uint8Array;
}

const parse = (wire: Uint8Array): Parsed | undefined => {
  const fixed = 1 + ID + 32 + 4 + 4 + 1;
  if (wire.length < fixed + 16 || wire[0] !== VERSION) {
    return undefined;
  }
  const kind = wire[fixed - 1] ?? -1;
  const size = KIND_BYTES[kind];
  if (size === undefined || wire.length < fixed + size + 16) {
    return undefined;
  }
  const field = wire.slice(fixed, fixed + size);
  const at = fixed + size;
  const init = kind === KIND.init ? field : undefined;
  const ek = kind === KIND.ek ? field : undefined;
  const ct =
    kind === KIND.ct ? { ekId: bytesToHex(field.slice(0, ID)), ct: field.slice(ID) } : undefined;
  return {
    head: wire.slice(0, at),
    id: bytesToHex(wire.slice(1, 1 + ID)),
    dh: bytesToHex(wire.slice(1 + ID, 1 + ID + 32)),
    pn: readU32(wire, 1 + ID + 32),
    n: readU32(wire, 1 + ID + 36),
    init,
    ek,
    ct,
    body: wire.slice(at),
  };
};

export type OpenResult =
  /** `started`: this line began a session they made; answer it, so their first chain turns */
  | { ok: true; state: RatchetState; plaintext: Uint8Array; session: string; started: boolean }
  /**
   * seen: already opened (a re-read, or the same bytes again); lost: its key was let go;
   * unknown: a session this state never had; stale: a handshake too old to take;
   * refused or broken: not a line this room can open
   */
  | { ok: false; why: 'seen' | 'lost' | 'unknown' | 'stale' | 'refused' | 'broken' };

/** take a session they started, when its handshake is one this state may take */
const accept = (
  s: RatchetState,
  st: RatchetStatics,
  p: Parsed,
  now: number,
): Session | 'unknown' | 'stale' | 'refused' => {
  if (!p.init) {
    return 'unknown';
  }
  const t = readU32(p.init, 0);
  const id = idOf(concatBytes(hexToBytes(p.dh), p.init));
  const newest = Math.max(0, ...s.sessions.map(x => x.t));
  if (id !== p.id || t > now + SKEW) {
    return 'refused';
  }
  if (s.ids.includes(id) || t + SKEW < s.floor || t + RETENTION < newest) {
    return 'stale';
  }
  const ePub = hexToBytes(p.dh);
  return {
    id,
    t,
    rk: bytesToHex(sessionKey(st, x25519.getSharedSecret(st.myKa, ePub), ePub, p.init)),
    dhs: '',
    dhsPub: bytesToHex(x25519.getPublicKey(st.myKa)),
    dhr: bytesToHex(st.peerKa),
    sent: 0,
  };
};

/** move a receiving chain to `until`, keeping keys for the lines skipped (the last few) */
const skipTo = (
  sess: Session,
  skipped: [string, string, number][],
  until: number,
  now: number,
): { sess: Session; skipped: [string, string, number][] } | undefined => {
  if (!sess.recv || until <= sess.recv.n) {
    return { sess, skipped };
  }
  if (until - sess.recv.n > MAX_ADVANCE) {
    return undefined;
  }
  let ck = hexToBytes(sess.recv.ck);
  const out = [...skipped];
  for (let n = sess.recv.n; n < until; n++) {
    // only the last MAX_SKIPPED can be kept; the rest are let go (and known as lost) by letGo
    out.push([`${sess.id}:${sess.dhr}:${n}`, bytesToHex(msgKey(ck)), now]);
    ck = nextCk(ck);
  }
  return { sess: { ...sess, recv: { ck: bytesToHex(ck), n: until } }, skipped: out };
};

const lostOrSeen = (s: RatchetState, sess: Session, dh: string, n: number) =>
  n <= (s.gone[`${sess.id}:${dh}`] ?? -1) ? 'lost' : 'seen';

/** open a line of theirs; nothing changes unless it opens */
export const openLine = (
  state: RatchetState,
  st: RatchetStatics,
  wire: Uint8Array,
  now: number,
): OpenResult => {
  const p = parse(wire);
  if (!p) {
    return { ok: false, why: 'broken' };
  }
  try {
    let s = state;
    const had = s.sessions.find(x => x.id === p.id);
    const taken = had ?? accept(s, st, p, now);
    if (typeof taken === 'string') {
      return { ok: false, why: taken };
    }
    let sess = taken;
    const key = `${sess.id}:${p.dh}:${p.n}`;
    const kept = s.skipped.find(([k]) => k === key);
    if (kept) {
      const plaintext = aead(hexToBytes(kept[1]), p.head).decrypt(p.body);
      s = { ...s, skipped: s.skipped.filter(([k]) => k !== key) };
      return { ok: true, state: keep(s, sess), plaintext, session: sess.id, started: false };
    }
    if (sess.past?.includes(p.dh)) {
      return { ok: false, why: lostOrSeen(s, sess, p.dh, p.n) };
    }
    let skipped = s.skipped;
    if (p.dh !== sess.dhr || !sess.recv) {
      // their new chain: close the one before, step the root (with the ML-KEM answer, if any)
      const closed = skipTo(sess, skipped, p.pn, now);
      if (!closed) {
        return { ok: false, why: 'refused' };
      }
      ({ sess, skipped } = closed);
      let ss = new Uint8Array(0);
      let myEk = sess.myEk;
      if (p.ct) {
        if (!myEk || idOf(hexToBytes(myEk.ek)) !== p.ct.ekId) {
          return { ok: false, why: 'refused' };
        }
        ss = ml_kem768.decapsulate(p.ct.ct, hexToBytes(myEk.dk));
        myEk = undefined;
      }
      const dhs = sess.dhs ? hexToBytes(sess.dhs) : st.myKa;
      const dh = x25519.getSharedSecret(dhs, hexToBytes(p.dh));
      const { rk, ck } = kdfRoot(hexToBytes(sess.rk), concatBytes(dh, ss));
      sess = {
        ...sess,
        rk: bytesToHex(rk),
        dhr: p.dh,
        past: sess.recv ? [sess.dhr, ...(sess.past ?? [])].slice(0, 8) : sess.past,
        recv: { ck: bytesToHex(ck), n: 0 },
        send: undefined,
        myEk,
      };
    } else if (p.n < sess.recv.n) {
      return { ok: false, why: lostOrSeen(s, sess, p.dh, p.n) };
    }
    const ahead = skipTo(sess, skipped, p.n, now);
    if (!ahead?.sess.recv) {
      return { ok: false, why: 'refused' };
    }
    ({ sess, skipped } = ahead);
    const ck = hexToBytes(ahead.sess.recv.ck);
    const plaintext = aead(msgKey(ck), p.head).decrypt(p.body);
    // their key, once, and only a well-formed one: a bad key never wedges this side's sending
    const ek = p.ek && idOf(p.ek) !== sess.answered && isEk(p.ek) ? p.ek : undefined;
    sess = {
      ...sess,
      recv: { ck: bytesToHex(nextCk(ck)), n: p.n + 1 },
      ...(ek ? { theirEk: bytesToHex(ek) } : {}),
    };
    s = letGo(remember(s, sess.id), skipped, now);
    return {
      ok: true,
      state: keep(s, sess, !had),
      plaintext,
      session: sess.id,
      started: !had,
    };
  } catch {
    return { ok: false, why: 'broken' };
  }
};
