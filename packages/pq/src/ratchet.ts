/**
 * The pair-room session (ZID spec section 6): a handshake over keys both
 * sides already hold, then a triple ratchet - a hash chain per message, an
 * X25519 step per change of direction, and an ML-KEM-768 step per round trip.
 *
 * Handshake. Either side starts one when it has no session. The starter draws
 * an ephemeral X25519 key e, encapsulates to the peer's X-Wing key and takes
 *   SK = HKDF(root ‖ X25519(e, ka_peer) ‖ ss_xwing, "zafu-session-v1",
 *             lp(bind) ‖ e ‖ ct ‖ t)
 * where root is the pair room's secret (X25519 + MIKE + X-Wing of the two
 * relationship keys) and bind names both identities. No signature: only the
 * holders of the static keys can derive SK. A fresh e and encapsulation each
 * time, so a restore that starts again never reuses a key.
 *
 * Sessions. A room keeps a few, by handshake id. Both sides send on the same
 * one, the newest handshake (ties: the lower id), and still open lines on
 * the others, so two handshakes started at once lose nothing. A handshake
 * older than the newest, or one seen before, is refused: a replayed handshake
 * cannot roll a session back. A new one counts only once its line opens.
 *
 * Ratchets. Each sending chain starts with a fresh X25519 key and, in its
 * header, either a fresh ML-KEM encapsulation key or a ciphertext answering
 * the peer's latest one; the shared secret goes into the root step that
 * starts the chain. The header (and the handshake, in the starter's first
 * chain) is repeated on every line of the chain, so any one line that lands
 * is enough. Lines are ChaCha20-Poly1305 under a one-time key, the header as
 * associated data.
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
import { ml_kem768_x25519 } from '@noble/post-quantum/hybrid.js';
import { xwingDecapsulate, xwingKeypairFromSeed } from './xwing';

const VERSION = 1;
const ID = 8;
const XW_CT = 1120;
const EK = 1184;
const KEM_CT = 1088;
/** what follows a header's counters: nothing, the handshake, an ML-KEM key, or an answer to one */
const KIND = { none: 0, init: 1, ek: 2, ct: 3 } as const;
const KIND_BYTES = [0, 4 + XW_CT, EK, ID + KEM_CT];
/** sessions kept per room: the one in use and the two before it */
const KEEP_SESSIONS = 3;
/** handshake ids remembered, so a replayed one is refused after its session is gone */
const KEEP_IDS = 32;
/** one-time keys kept for lines that arrive out of order, across all sessions */
export const MAX_SKIPPED = 1000;
/** the most lines one chain may jump ahead */
const MAX_SKIP = 1000;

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
  /** my relationship X-Wing seed, to open a handshake to me */
  myXwingSeed: Uint8Array;
  /** their relationship X-Wing public key */
  peerXwing: Uint8Array;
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
  v: 1;
  sessions: Session[];
  /** handshake ids seen, newest first */
  ids: string[];
  /** `${session}:${dh}:${n}` -> one-time key, oldest first */
  skipped: [string, string][];
}

export const emptyRatchet = (): RatchetState => ({ v: 1, sessions: [], ids: [], skipped: [] });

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

/** the session both sides send on: the newest handshake, ties to the lower id */
const active = (s: RatchetState): Session | undefined =>
  [...s.sessions].sort((a, b) => b.t - a.t || (a.id < b.id ? -1 : 1))[0];

const keep = (s: RatchetState, sess: Session): RatchetState => {
  const others = s.sessions.filter(x => x.id !== sess.id);
  const sessions = [sess, ...others].sort((a, b) => b.t - a.t || (a.id < b.id ? -1 : 1));
  const kept = sessions.slice(0, KEEP_SESSIONS);
  const live = new Set(kept.map(x => x.id));
  return {
    ...s,
    sessions: kept,
    skipped: s.skipped.filter(([k]) => live.has(k.slice(0, ID * 2))),
  };
};

const remember = (s: RatchetState, id: string): RatchetState =>
  s.ids.includes(id) ? s : { ...s, ids: [id, ...s.ids].slice(0, KEEP_IDS) };

/** start a session to them: the handshake rides on the first chain */
const handshake = (st: RatchetStatics, deps: RatchetDeps): Sending => {
  const eSk = deps.rand(32);
  const ePub = x25519.getPublicKey(eSk);
  const { cipherText, sharedSecret } = ml_kem768_x25519.encapsulate(
    st.peerXwing,
    deps.rand(ml_kem768_x25519.lengths.msgRand ?? 32),
  );
  const t = deps.now();
  const init = concatBytes(u32(t), cipherText);
  const sk = sessionKey(st, x25519.getSharedSecret(eSk, st.peerKa), sharedSecret, ePub, init);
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

const sessionKey = (
  st: RatchetStatics,
  dh: Uint8Array,
  ss: Uint8Array,
  ePub: Uint8Array,
  init: Uint8Array,
) =>
  hkdf(
    sha256,
    concatBytes(st.root, dh, ss),
    label('zafu-session-v1'),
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
 * Seal a line. Starts a session when there is none, and a new sending chain
 * when the last line received was theirs. Store `state` before sending `wire`.
 */
export const sealLine = (
  state: RatchetState,
  st: RatchetStatics,
  plaintext: Uint8Array,
  deps: RatchetDeps,
): { state: RatchetState; wire: Uint8Array; session: string } => {
  const current = active(state);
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
  return { state: keep(remember(state, sess.id), next), wire, session: sess.id };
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
  | { ok: true; state: RatchetState; plaintext: Uint8Array; session: string }
  /** a line already opened (a re-read), or from a session or chain long gone */
  | { ok: false; why: 'seen' | 'unknown' | 'refused' | 'broken' };

/** take a session as the one they started, when the handshake is new and newer than ours */
const accept = (
  s: RatchetState,
  st: RatchetStatics,
  p: Parsed,
): Session | 'refused' | 'unknown' => {
  if (!p.init) {
    return 'unknown';
  }
  const t = readU32(p.init, 0);
  const id = idOf(concatBytes(hexToBytes(p.dh), p.init));
  const newest = active(s);
  if (id !== p.id || s.ids.includes(id) || (newest && t < newest.t)) {
    return 'refused';
  }
  let ss: Uint8Array;
  try {
    ss = xwingDecapsulate(p.init.slice(4), xwingKeypairFromSeed(st.myXwingSeed).secretKey);
  } catch {
    return 'refused';
  }
  const ePub = hexToBytes(p.dh);
  const dh = x25519.getSharedSecret(st.myKa, ePub);
  return {
    id,
    t,
    rk: bytesToHex(sessionKey(st, dh, ss, ePub, p.init)),
    dhs: bytesToHex(st.myKa),
    dhsPub: bytesToHex(x25519.getPublicKey(st.myKa)),
    dhr: bytesToHex(st.peerKa),
    sent: 0,
  };
};

const skipTo = (
  sess: Session,
  skipped: [string, string][],
  until: number,
): { sess: Session; skipped: [string, string][] } | undefined => {
  if (!sess.recv) {
    return { sess, skipped };
  }
  if (until - sess.recv.n > MAX_SKIP) {
    return undefined;
  }
  let ck = hexToBytes(sess.recv.ck);
  const out = [...skipped];
  for (let n = sess.recv.n; n < until; n++) {
    out.push([`${sess.id}:${sess.dhr}:${n}`, bytesToHex(msgKey(ck))]);
    ck = nextCk(ck);
  }
  return {
    sess: { ...sess, recv: { ck: bytesToHex(ck), n: Math.max(until, sess.recv.n) } },
    skipped: out.slice(-MAX_SKIPPED),
  };
};

/** open a line of theirs; nothing changes unless it opens */
export const openLine = (state: RatchetState, st: RatchetStatics, wire: Uint8Array): OpenResult => {
  const p = parse(wire);
  if (!p) {
    return { ok: false, why: 'broken' };
  }
  let s = state;
  let sess = s.sessions.find(x => x.id === p.id);
  if (!sess) {
    const taken = accept(s, st, p);
    if (typeof taken === 'string') {
      return { ok: false, why: taken };
    }
    sess = taken;
  }
  const key = `${sess.id}:${p.dh}:${p.n}`;
  const kept = s.skipped.find(([k]) => k === key);
  try {
    if (kept) {
      const plaintext = aead(hexToBytes(kept[1]), p.head).decrypt(p.body);
      s = { ...s, skipped: s.skipped.filter(([k]) => k !== key) };
      return { ok: true, state: keep(s, sess), plaintext, session: sess.id };
    }
    let skipped = s.skipped;
    if (sess.past?.includes(p.dh)) {
      return { ok: false, why: 'seen' };
    }
    if (p.dh !== sess.dhr || !sess.recv) {
      // their new chain: close the one before, step the root (with the ML-KEM answer, if any)
      if (sess.recv) {
        const closed = skipTo(sess, skipped, p.pn);
        if (!closed) {
          return { ok: false, why: 'refused' };
        }
        ({ sess, skipped } = closed);
      }
      let ss = new Uint8Array(0);
      let myEk = sess.myEk;
      if (p.ct) {
        if (!myEk || idOf(hexToBytes(myEk.ek)) !== p.ct.ekId) {
          return { ok: false, why: 'refused' };
        }
        ss = ml_kem768.decapsulate(p.ct.ct, hexToBytes(myEk.dk));
        myEk = undefined;
      }
      const dh = x25519.getSharedSecret(hexToBytes(sess.dhs), hexToBytes(p.dh));
      const { rk, ck } = kdfRoot(hexToBytes(sess.rk), concatBytes(dh, ss));
      sess = {
        ...sess,
        rk: bytesToHex(rk),
        dhr: p.dh,
        past: [sess.dhr, ...(sess.past ?? [])].slice(0, 8),
        recv: { ck: bytesToHex(ck), n: 0 },
        send: undefined,
        myEk,
      };
    } else if (p.n < sess.recv.n) {
      return { ok: false, why: 'seen' };
    }
    const ahead = skipTo(sess, skipped, p.n);
    if (!ahead) {
      return { ok: false, why: 'refused' };
    }
    ({ sess, skipped } = ahead);
    if (!sess.recv) {
      return { ok: false, why: 'broken' };
    }
    const ck = hexToBytes(sess.recv.ck);
    const plaintext = aead(msgKey(ck), p.head).decrypt(p.body);
    sess = {
      ...sess,
      recv: { ck: bytesToHex(nextCk(ck)), n: p.n + 1 },
      ...(p.ek && idOf(p.ek) !== sess.answered ? { theirEk: bytesToHex(p.ek) } : {}),
    };
    s = remember({ ...s, skipped }, sess.id);
    return { ok: true, state: keep(s, sess), plaintext, session: sess.id };
  } catch {
    return { ok: false, why: 'broken' };
  }
};

/** a session exists that both of us can send on */
export const hasSession = (state: RatchetState): boolean => state.sessions.length > 0;
