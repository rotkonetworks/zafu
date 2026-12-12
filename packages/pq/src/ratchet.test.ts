import { describe, expect, it } from 'vitest';
import { x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes } from '@noble/hashes/utils.js';
import {
  emptyRatchet,
  openLine,
  sealLine,
  SEAL_OVERHEAD,
  type RatchetDeps,
  type RatchetState,
  type RatchetStatics,
} from './ratchet';

const enc = new TextEncoder();
const dec = new TextDecoder();

/** a deterministic byte stream: frozen vectors, and runs that repeat */
const stream = (label: string) => {
  let i = 0;
  return (n: number) => {
    const out = new Uint8Array(n);
    for (let at = 0; at < n; at += 32) {
      out.set(sha256(enc.encode(`${label}:${i++}`)).slice(0, n - at), at);
    }
    return out;
  };
};

interface Side {
  st: RatchetStatics;
  s: RatchetState;
  deps: RatchetDeps;
}

const pair = (tag = 'p', t0 = 1_800_000_000) => {
  const r = stream(tag);
  const ka = [r(32), r(32)] as const;
  const root = r(32);
  const bind = enc.encode(`${tag}-identities`);
  const clock = { t: t0 };
  const side = (i: 0 | 1): Side => ({
    st: {
      root,
      myKa: ka[i],
      peerKa: x25519.getPublicKey(ka[1 - i]!),
      bind,
    },
    s: emptyRatchet(),
    deps: { rand: stream(`${tag}-${i}`), now: () => clock.t },
  });
  return { a: side(0), b: side(1), clock, r };
};

const seal = (x: Side, text: string) => {
  const out = sealLine(x.s, x.st, enc.encode(text), x.deps);
  x.s = out.state;
  return out.wire;
};
const open = (x: Side, wire: Uint8Array) => {
  const out = openLine(x.s, x.st, wire, x.deps.now());
  if (out.ok) {
    x.s = out.state;
    return dec.decode(out.plaintext);
  }
  return out.why;
};

describe('pair-room session ratchet', () => {
  it('a handshake, then lines both ways over many round trips, with ML-KEM steps', () => {
    const { a, b } = pair();
    expect(open(b, seal(a, 'hello'))).toBe('hello');
    for (let i = 0; i < 6; i++) {
      expect(open(a, seal(b, `b${i}`))).toBe(`b${i}`);
      expect(open(b, seal(a, `a${i}`))).toBe(`a${i}`);
    }
    // the ML-KEM ratchet turned: keys proposed and answered on both sides
    const [sa] = a.s.sessions;
    const [sb] = b.s.sessions;
    expect(sa!.id).toBe(sb!.id);
    expect(a.s.sessions).toHaveLength(1);
    expect(sa!.answered ?? sb!.answered).toBeDefined();
  });

  it('every line of a chain carries its header: one surviving line is enough', () => {
    const { a, b } = pair();
    open(b, seal(a, 'start'));
    seal(b, 'lost-1');
    seal(b, 'lost-2');
    const last = seal(b, 'last');
    expect(open(a, last)).toBe('last');
    expect(open(b, seal(a, 'still here'))).toBe('still here');
  });

  it('out of order and lost lines open later; a re-read or a retry is seen, not shown twice', () => {
    const { a, b } = pair();
    const w = ['0', '1', '2', '3', '4'].map(x => seal(a, x));
    expect(open(b, w[0]!)).toBe('0');
    expect(open(b, w[3]!)).toBe('3');
    expect(open(b, w[1]!)).toBe('1');
    expect(open(b, w[3]!)).toBe('seen');
    expect(open(b, w[0]!)).toBe('seen');
    // a reply turns the chain; the old chain's missing lines still open, then are seen
    expect(open(a, seal(b, 'back'))).toBe('back');
    const w5 = seal(a, '5');
    expect(open(b, w5)).toBe('5');
    expect(open(b, w[2]!)).toBe('2');
    expect(open(b, w[4]!)).toBe('4');
    expect(open(b, w[4]!)).toBe('seen');
    expect(open(b, w5)).toBe('seen');
  });

  it('a changed byte anywhere is refused and changes nothing', () => {
    const { a, b } = pair();
    const w = seal(a, 'intact');
    for (const at of [0, 5, 20, 60, w.length - 1]) {
      const bad = w.slice();
      bad[at] = (bad[at]! + 1) % 256;
      const before = JSON.stringify(b.s);
      expect(open(b, bad)).not.toBe('intact');
      expect(JSON.stringify(b.s)).toBe(before);
    }
    expect(open(b, w)).toBe('intact');
  });

  it('someone without the static keys can neither open a line nor start a session', () => {
    const { a, b } = pair('x');
    const other = pair('y');
    const w = seal(a, 'for b only');
    expect(open(other.b, w)).not.toBe('for b only');
    // a session started by a stranger who knows only b's public keys
    const stranger = pair('x');
    stranger.a.st = {
      ...stranger.a.st,
      root: new Uint8Array(32),
      myKa: new Uint8Array(32).fill(9),
    };
    expect(open(b, seal(stranger.a, 'let me in'))).toBe('broken');
    expect(b.s.sessions).toHaveLength(0);
  });

  it('a replayed handshake is refused once a newer session exists', () => {
    const { a, b, clock } = pair();
    const first = seal(a, 'first');
    expect(open(b, first)).toBe('first');
    clock.t += 3600;
    // b restores: it starts again, newer
    const restored = { ...b, s: emptyRatchet(clock.t) };
    expect(open(a, seal(restored, 'after restore'))).toBe('after restore');
    // the old handshake, replayed to the restored side, does not take
    expect(open(restored, first)).toBe('stale');
    // and the same new handshake twice is seen, not a second session
    expect(restored.s.sessions).toHaveLength(1);
  });

  it('a restore: the restored side starts again and both move to the new session', () => {
    const { a, b, clock } = pair();
    open(b, seal(a, 'before'));
    open(a, seal(b, 'reply'));
    const unread = seal(a, 'sent while b was away');
    clock.t += 60;
    b.s = emptyRatchet(clock.t);
    expect(open(b, unread)).toBe('unknown');
    expect(open(a, seal(b, 'back again'))).toBe('back again');
    const next = seal(a, 'on the new one');
    expect(open(b, next)).toBe('on the new one');
    expect(a.s.sessions[0]!.id).toBe(b.s.sessions[0]!.id);
  });

  it('two handshakes at once: nothing is lost, and both keep talking', () => {
    const { a, b } = pair();
    const fromA = seal(a, 'a first');
    const fromB = seal(b, 'b first');
    expect(open(b, fromA)).toBe('a first');
    expect(open(a, fromB)).toBe('b first');
    const a2 = seal(a, 'a second');
    const b2 = seal(b, 'b second');
    expect(open(b, a2)).toBe('a second');
    expect(open(a, b2)).toBe('b second');
    for (let i = 0; i < 3; i++) {
      expect(open(b, seal(a, `a${i}`))).toBe(`a${i}`);
      expect(open(a, seal(b, `b${i}`))).toBe(`b${i}`);
    }
  });

  it('a fresh handshake on demand: both move to it, and the old one still opens', () => {
    const { a, b, clock } = pair();
    open(b, seal(a, 'one'));
    open(a, seal(b, 'two'));
    const old = seal(a, 'late on the old session');
    clock.t += 5;
    const out = sealLine(b.s, b.st, enc.encode('starting again'), b.deps, { fresh: true });
    b.s = out.state;
    expect(b.s.sessions).toHaveLength(2);
    expect(open(a, out.wire)).toBe('starting again');
    expect(a.s.sessions[0]!.id).toBe(out.session);
    expect(open(b, old)).toBe('late on the old session');
    expect(open(b, seal(a, 'on the new one'))).toBe('on the new one');
  });

  it('a line is never bigger than its text plus the header budget', () => {
    const { a, b } = pair();
    let most = 0;
    const text = 'x'.repeat(100);
    let w = seal(a, text);
    most = Math.max(most, w.length);
    for (let i = 0; i < 8; i++) {
      open(b, w);
      w = seal(b, text);
      most = Math.max(most, w.length);
      open(a, w);
      w = seal(a, text);
      most = Math.max(most, w.length);
    }
    expect(most).toBeLessThanOrEqual(SEAL_OVERHEAD + text.length);
  });

  it('frozen vector: the same keys, randomness and clock give the same lines', () => {
    const run = () => {
      const { a, b } = pair('vector');
      const lines = [seal(a, 'one')];
      open(b, lines[0]!);
      lines.push(seal(b, 'two'));
      open(a, lines[1]!);
      lines.push(seal(a, 'three'));
      return bytesToHex(sha256(concatBytes(...lines)));
    };
    expect(run()).toBe(run());
    expect(run()).toMatchInlineSnapshot(
      `"bccc0fb78d0cd6313d8279553141147a7626fad72a1411e60f88af07d0ee1903"`,
    );
  });
});
