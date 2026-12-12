/**
 * Red-team tests for ratchet.ts. Each test in "findings" asserts a property the
 * module doc claims (or a caller needs) and FAILS while the bug is there. The
 * "held up" block are attacks that did not work; those pass.
 */
import { describe, expect, it } from 'vitest';
import { x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes } from '@noble/hashes/utils.js';
import {
  emptyRatchet,
  openLine,
  sealLine,
  type RatchetDeps,
  type RatchetState,
  type RatchetStatics,
} from './ratchet';

const enc = new TextEncoder();
const dec = new TextDecoder();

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

const pair = (tag = 'rt', t0 = 1_800_000_000) => {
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
const u32 = (n: number) => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n);
  return out;
};
const snapshot = (x: Side): Side => ({ ...x, s: JSON.parse(JSON.stringify(x.s)) as RatchetState });

describe('red team: findings, fixed', () => {
  it('F1 a restored device that re-reads an old handshake line still ends up with a working room', () => {
    const { a, b, clock } = pair('f1');
    const first = seal(a, 'hello');
    expect(open(b, first)).toBe('hello');
    expect(open(a, seal(b, 'r1'))).toBe('r1');
    expect(open(b, seal(a, 'a2'))).toBe('a2');
    clock.t += 3600;
    // b restores (its state starts at a floor), then the relay hands it the room's records
    b.s = emptyRatchet(clock.t);
    open(b, first);
    // whatever b did with it, the two must be able to talk again
    const fromB = [seal(b, 'back 1'), seal(b, 'back 2')];
    const got = fromB.map(w => open(a, w));
    const fromA = [seal(a, 'a3'), seal(a, 'a4')];
    const gotB = fromA.map(w => open(b, w));
    // a few more rounds: nothing ever recovers, no side starts a new handshake
    for (let i = 0; i < 3; i++) {
      got.push(open(a, seal(b, `b${i}`)));
      gotB.push(open(b, seal(a, `a${i}`)));
    }
    expect(got).toEqual(['back 1', 'back 2', 'b0', 'b1', 'b2']);
    expect(gotB).toEqual(['a3', 'a4', 'a0', 'a1', 'a2']);
  });

  it('F2 two handshakes a second apart lose nothing', () => {
    const { a, b, clock } = pair('f2');
    const fromA = [seal(a, 'a first'), seal(a, 'a second')];
    clock.t += 1;
    const fromB = seal(b, 'b first');
    expect(open(a, fromB)).toBe('b first');
    // identical bytes on every retry: these lines are gone for good
    expect(fromA.map(w => open(b, w))).toEqual(['a first', 'a second']);
  });

  it('F3 a session started with a fast clock does not lock out a later restore', () => {
    const { a, b, clock } = pair('f3');
    const t0 = clock.t;
    clock.t = t0 + 86_400; // a's clock is a day ahead when it starts the session
    expect(open(b, seal(a, 'hello'))).toBe('hello');
    expect(open(a, seal(b, 'reply'))).toBe('reply');
    clock.t = t0 + 600; // clock fixed, then a restores and starts again
    a.s = emptyRatchet(clock.t);
    expect(open(b, seal(a, 'after restore'))).toBe('after restore');
  });

  it('F4a more than MAX_SKIP lost lines in one chain do not kill the rest of the chain', () => {
    const { a, b } = pair('f4a');
    expect(open(b, seal(a, 'hello'))).toBe('hello');
    for (let i = 0; i < 1001; i++) {
      seal(a, 'dropped by the relay');
    }
    expect(open(b, seal(a, 'after the gap'))).toBe('after the gap');
  });

  it('F4b ... nor the session: the next chain still opens', () => {
    const { a, b } = pair('f4b');
    expect(open(b, seal(a, 'hello'))).toBe('hello');
    for (let i = 0; i < 1001; i++) {
      seal(a, 'dropped by the relay');
    }
    expect(open(a, seal(b, 'reply'))).toBe('reply');
    // a's new chain has pn = 1002; b cannot close the old chain and refuses, forever
    expect(open(b, seal(a, 'new chain'))).toBe('new chain');
  });

  it('F5 a crafted handshake with a low-order X25519 point does not throw out of openLine', () => {
    const { b, clock } = pair('f5');
    const dh = new Uint8Array(32);
    const init = u32(clock.t);
    const id = sha256(concatBytes(dh, init)).slice(0, 8);
    const wire = concatBytes(
      new Uint8Array([1]),
      id,
      dh,
      u32(0),
      u32(0),
      new Uint8Array([1]),
      init,
      new Uint8Array(16),
    );
    let out: unknown;
    expect(() => {
      out = openLine(b.s, b.st, wire, clock.t);
    }).not.toThrow();
    expect(out).toMatchObject({ ok: false });
  });

  it('F3b a handshake dated far ahead is refused, so it cannot pin the room', () => {
    const { a, b, clock } = pair('f3b');
    const real = clock.t;
    clock.t = 0xfffffff0;
    const ahead = seal(a, 'from the future');
    clock.t = real;
    expect(open(b, ahead)).toBe('refused');
  });

  it('F6 a malformed ML-KEM key from the peer does not make sealLine throw from then on', () => {
    const { a, b } = pair('f6');
    expect(open(b, seal(a, 'hello'))).toBe('hello');
    // a malicious b proposes a key whose coefficients are out of range
    b.s = {
      ...b.s,
      sessions: b.s.sessions.map(x => ({ ...x, myEk: { ek: 'ff'.repeat(1184), dk: '00' } })),
    };
    expect(open(a, seal(b, 'poison'))).toBe('poison');
    expect(() => seal(a, 'a can still send')).not.toThrow();
  });

  it('F7 a line whose key was let go reports lost, never seen', () => {
    const { a, b } = pair('f7');
    const w: Uint8Array[] = [];
    for (let i = 0; i <= 2000; i++) {
      w.push(seal(a, `${i}`));
    }
    expect(open(b, w[1000]!)).toBe('1000');
    expect(open(b, w[2000]!)).toBe('2000');
    // keys 0..998 were let go (the cap): never shown, and never taken for a re-read
    expect(open(b, w[0]!)).toBe('lost');
    expect(open(b, w[1999]!)).toBe('1999');
    expect(open(b, w[1000]!)).toBe('seen');
  });

  it('F8 starting a session takes a static private key, not only the room secret', () => {
    const { a, b } = pair('f8');
    // knows root, bind and public keys; holds neither side's X25519 or X-Wing private key
    const stranger: Side = {
      ...a,
      st: { ...a.st, myKa: new Uint8Array(32).fill(9) },
      s: emptyRatchet(),
    };
    const forged = open(b, seal(stranger, 'i am a'));
    // and the session is the stranger's: b's reply on it opens for the stranger, not for a
    const reply = seal(b, 'for a only');
    expect(open(a, reply)).toBe('for a only');
    expect(open(stranger, reply)).not.toBe('for a only');
    expect(forged).not.toBe('i am a');
  });

  it('F9 the long-lived relationship private key is never written into the ratchet state', () => {
    const { a, b } = pair('f9');
    expect(open(b, seal(a, 'hello'))).toBe('hello');
    expect(JSON.stringify(b.s)).not.toContain(bytesToHex(b.st.myKa));
  });

  it('F10 the key of a line that never arrives is let go after SKIP_TTL (forward secrecy)', () => {
    const { a, b, clock } = pair('f10');
    expect(open(b, seal(a, 'hello'))).toBe('hello');
    seal(a, 'withheld by the relay, recorded');
    expect(open(b, seal(a, 'next'))).toBe('next');
    for (let i = 0; i < 50; i++) {
      expect(open(a, seal(b, `b${i}`))).toBe(`b${i}`);
      expect(open(b, seal(a, `a${i}`))).toBe(`a${i}`);
    }
    expect(b.s.skipped).toHaveLength(1);
    clock.t += 10 * 24 * 3600;
    expect(open(b, seal(a, 'ten days on'))).toBe('ten days on');
    expect(b.s.skipped).toHaveLength(0);
  });

  it('F11 a clock that is not whole seconds does not split two handshakes at once', () => {
    const { a, b } = pair('f11');
    a.deps = { ...a.deps, now: () => 1_800_000_000.7 };
    b.deps = { ...b.deps, now: () => 1_800_000_000.9 };
    const fromA = seal(a, 'a first');
    const fromB = seal(b, 'b first');
    expect(open(b, fromA)).toBe('a first');
    expect(open(a, fromB)).toBe('b first');
  });

  it('F12 (inherent, no one-time prekeys) the first chain turns at the first answer', () => {
    const { a, b } = pair('f12');
    const out = openLine(b.s, b.st, seal(a, 'first'), a.deps.now());
    // the line that began the session says so: the caller answers at once
    expect(out).toMatchObject({ ok: true, started: true });
    if (out.ok) {
      b.s = out.state;
    }
    open(a, seal(b, 'answer'));
    const later = seal(a, 'after the answer');
    expect(open(b, later)).toBe('after the answer');
    // a later thief of b's long-lived keys (not of its ratchet state) reads the
    // first chain, which is the documented limit, but nothing after the answer
    const thief: Side = { ...b, s: emptyRatchet() };
    expect(open(thief, later)).toBe('unknown');
  });
});

describe('red team: held up (these pass)', () => {
  it('ML-KEM turns once per round trip: the responder proposes, the starter answers', () => {
    const { a, b } = pair('h0');
    const kinds: number[] = [];
    let w = seal(a, 'hello');
    kinds.push(w[49]!);
    for (let i = 0; i < 4; i++) {
      open(b, w);
      w = seal(b, `b${i}`);
      kinds.push(w[49]!);
      const ek = bytesToHex(w.slice(50, 50 + 1184));
      open(a, w);
      w = seal(a, `a${i}`);
      kinds.push(w[49]!);
      // a fresh key every round, and every starter chain after the first answers one
      expect(b.s.sessions[0]!.myEk!.ek).toBe(ek);
    }
    expect(kinds).toEqual([1, 2, 3, 2, 3, 2, 3, 2, 3]);
    open(b, w);
    expect(b.s.sessions[0]!.myEk).toBeUndefined();
  });

  it('a stolen state stops opening lines after one step each way (classical healing)', () => {
    const { a, b } = pair('h1');
    open(b, seal(a, 'hello'));
    open(a, seal(b, 'r1'));
    open(b, seal(a, 'a2'));
    const thief = snapshot(b);
    // the chain in flight is readable with the stolen state, as expected
    const same = seal(a, 'same chain');
    expect(open(thief, same)).toBe('same chain');
    expect(open(b, same)).toBe('same chain');
    // b sends with a fresh key the thief never saw; a's next chain is closed to the thief
    expect(open(a, seal(b, 'r2'))).toBe('r2');
    const healed = seal(a, 'healed');
    expect(open(thief, healed)).not.toBe('healed');
    expect(open(b, healed)).toBe('healed');
    // and the other side: a's stolen state after b steps
    const thiefA = snapshot(a);
    const b3 = seal(b, 'r3');
    expect(open(thiefA, b3)).toBe('r3');
    open(a, b3);
    open(b, seal(a, 'a4'));
    expect(open(thiefA, seal(b, 'r4'))).not.toBe('r4');
  });

  it('every changed byte and every truncation: no throw, no state change', () => {
    const { a, b } = pair('h2');
    const init = seal(a, 'hello');
    open(b, init);
    const ek = seal(b, 'ek line');
    open(a, ek);
    const ct = seal(a, 'ct line');
    for (const [to, w] of [
      [snapshot(b), seal(a, 'init line 2')],
      [snapshot(a), seal(b, 'ek line 2')],
      [snapshot(b), ct],
    ] as const) {
      const before = JSON.stringify(to.s);
      for (let at = 0; at < w.length; at += at < 60 ? 1 : 37) {
        const bad = w.slice();
        bad[at] = (bad[at]! + 0x80) % 256;
        const out = openLine(to.s, to.st, bad, to.deps.now());
        expect(out.ok).toBe(false);
      }
      for (let len = 0; len < w.length; len += len < 80 ? 1 : 53) {
        expect(openLine(to.s, to.st, w.slice(0, len), to.deps.now()).ok).toBe(false);
      }
      expect(JSON.stringify(to.s)).toBe(before);
    }
  });

  it('a line reflected to its own sender does not open, before or after a restore', () => {
    const { a, b } = pair('h3');
    const first = seal(a, 'hello');
    expect(open(a, first)).toBe('broken');
    open(b, first);
    open(a, seal(b, 'r1'));
    const later = seal(a, 'a2');
    expect(open(a, later)).toBe('refused');
    const restored = { ...a, s: emptyRatchet() };
    expect(open(restored, first)).toBe('broken');
    expect(open(restored, later)).toBe('unknown');
  });

  it('a skipped key from one session opens nothing on another', () => {
    const { a, b } = pair('h4');
    const a0 = seal(a, 'a0');
    const a1 = seal(a, 'a1');
    const b0 = seal(b, 'b0');
    open(b, a1); // a0 is now a skipped key in a's session at b
    open(b, b0);
    open(a, b0);
    const other = b.s.sessions.find(x => x.id !== bytesToHex(a0.slice(1, 9)))!;
    const moved = a0.slice();
    moved.set(Uint8Array.from(other.id.match(/../g)!.map(h => parseInt(h, 16))), 1);
    expect(open(b, moved)).not.toBe('a0');
    expect(open(b, a0)).toBe('a0');
  });

  it('replays of old lines, in or out of the remembered chains, change nothing', () => {
    const { a, b } = pair('h5');
    const first = seal(a, 'hello');
    open(b, first);
    expect(open(b, first)).toBe('seen');
    const old: Uint8Array[] = [first];
    for (let i = 0; i < 12; i++) {
      const fromB = seal(b, `b${i}`);
      open(a, fromB);
      const fromA = seal(a, `a${i}`);
      open(b, fromA);
      old.push(fromA);
    }
    const before = JSON.stringify(b.s);
    for (const w of old) {
      expect(['seen', 'lost', 'broken', 'refused', 'stale']).toContain(open(b, w));
    }
    expect(JSON.stringify(b.s)).toBe(before);
  });

  it('a stranger with public keys only, and a wrong room secret, starts nothing', () => {
    const { a, b } = pair('h6');
    const stranger: Side = { ...a, st: { ...a.st, root: new Uint8Array(32) }, s: emptyRatchet() };
    expect(open(b, seal(stranger, 'x'))).toBe('broken');
    expect(b.s.sessions).toHaveLength(0);
  });

  it('an old handshake replayed without a restore never becomes the session in use', () => {
    const { a, b, clock } = pair('h7');
    const first = seal(a, 'hello');
    open(b, first);
    clock.t += 10;
    // 40 restores of a: more than the remembered ids
    for (let i = 0; i < 40; i++) {
      clock.t += 10;
      a.s = emptyRatchet();
      expect(open(b, seal(a, `again ${i}`))).toBe(`again ${i}`);
    }
    const before = JSON.stringify(b.s);
    expect(open(b, first)).toBe('stale');
    expect(JSON.stringify(b.s)).toBe(before);
  });
});
