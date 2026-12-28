import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNoiseChannel, type ZidChannel } from '@zafu/zid';
import { zidSignaling, type MediaSignal } from './signaling';

/**
 * SDP and ICE over a real @zafu/zid Noise channel, through an in-memory relay
 * that records every frame it carries and can tamper with or replay them. The
 * relay's view is what these tests check: it must learn nothing from the SDP
 * and must not be able to alter, forge or replay a signal.
 */

const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

async function session() {
  const kp = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  // an Ed25519 pkcs8 key ends with its 32-byte seed
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
  return { pubkey: hex(pub), privkey: pkcs8.slice(-32), sign: () => Promise.resolve('00') };
}

type Session = Awaited<ReturnType<typeof session>>;

/** sessions sorted by pubkey: the lower one initiates the Noise handshake. */
async function sessions(n: number): Promise<Session[]> {
  const all = await Promise.all(Array.from({ length: n }, session));
  return all.sort((a, b) => (a.pubkey < b.pubkey ? -1 : 1));
}

/** what the relay does with a binary frame: pass it, change it, or send it twice. */
let intercept: (frame: Uint8Array) => Uint8Array[] = f => [f];
const wire: Uint8Array[] = [];

class RelaySocket {
  static all: RelaySocket[] = [];
  binaryType = 'arraybuffer';
  isOpen = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string) {
    RelaySocket.all.push(this);
    setTimeout(() => {
      this.isOpen = true;
      this.onopen?.();
    }, 0);
  }
  send(data: string | Uint8Array): void {
    if (typeof data === 'string') {
      return; // the routing announce
    }
    wire.push(data.slice());
    for (const frame of intercept(data.slice())) {
      for (const other of RelaySocket.all) {
        if (other !== this) {
          other.deliver(frame);
        }
      }
    }
  }
  /** a peer that has not opened yet gets the frame once it has, as a relay queues it. */
  deliver(frame: Uint8Array): void {
    setTimeout(() => {
      if (this.isOpen) {
        this.onmessage?.({ data: frame.slice().buffer });
      } else {
        this.deliver(frame);
      }
    }, 0);
  }
  close(): void {
    this.isOpen = false;
  }
}

async function pair(a: Session, b: Session): Promise<[ZidChannel, ZidChannel]> {
  const ca = createNoiseChannel(a, b.pubkey, 'ws://relay.test');
  const cb = createNoiseChannel(b, a.pubkey, 'ws://relay.test');
  return Promise.all([ca, cb]);
}

const settle = () =>
  new Promise<void>(r => {
    setTimeout(r, 20);
  });

const OFFER: MediaSignal = {
  t: '_sdp',
  d: {
    sdp: {
      type: 'offer',
      sdp: [
        'v=0',
        'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
        'a=fingerprint:sha-256 6B:8B:5D:EA:59:04:20:23:29:C8:87:1C:CC:87:32:BE',
        'a=ice-ufrag:EsAw',
        'm=video 9 UDP/TLS/RTP/SAVPF 96',
      ].join('\r\n'),
    },
  },
  s: { from: 'caller', n: 1 },
};
const ICE: MediaSignal = {
  t: '_ice',
  d: {
    candidate: {
      candidate: 'candidate:1 1 udp 2122260223 192.168.1.20 54321 typ host',
      sdpMid: '0',
    },
  },
  s: { from: 'caller', n: 2 },
};

describe('media signaling over a zid Noise channel, as the relay sees it', () => {
  afterEach(() => {
    RelaySocket.all = [];
    wire.length = 0;
    intercept = f => [f];
    vi.unstubAllGlobals();
  });

  it('carries SDP and ICE to the peer while the relay sees only ciphertext', async () => {
    vi.stubGlobal('WebSocket', RelaySocket);
    const [alice, bob] = await sessions(2);
    const [ca, cb] = await pair(alice!, bob!);
    const got: MediaSignal[] = [];
    zidSignaling(cb).onSignal(m => got.push(m));

    const before = wire.length;
    zidSignaling(ca).send(OFFER);
    zidSignaling(ca).send(ICE);
    await settle();

    expect(got).toEqual([OFFER, ICE]);
    const seen = wire.slice(before).map(f => new TextDecoder('latin1').decode(f));
    expect(seen).toHaveLength(2);
    for (const text of seen) {
      expect(text).not.toContain('v=0');
      expect(text).not.toContain('a=fingerprint');
      expect(text).not.toContain('6B:8B:5D');
      expect(text).not.toContain('candidate:');
      expect(text).not.toContain('192.168.1.20');
      expect(text).not.toContain('_sdp');
    }
  });

  it('drops a signal the relay altered, so it cannot swap the DTLS fingerprint', async () => {
    vi.stubGlobal('WebSocket', RelaySocket);
    const [alice, bob] = await sessions(2);
    const [ca, cb] = await pair(alice!, bob!);
    const got: MediaSignal[] = [];
    zidSignaling(cb).onSignal(m => got.push(m));

    intercept = f => {
      f[f.length - 20]! ^= 0x01;
      return [f];
    };
    zidSignaling(ca).send(OFFER);
    await settle();

    expect(got).toEqual([]);
  });

  it('delivers a replayed signal once at most', async () => {
    vi.stubGlobal('WebSocket', RelaySocket);
    const [alice, bob] = await sessions(2);
    const [ca, cb] = await pair(alice!, bob!);
    const got: MediaSignal[] = [];
    zidSignaling(cb).onSignal(m => got.push(m));

    intercept = f => [f, f];
    zidSignaling(ca).send(OFFER);
    await settle();

    expect(got).toEqual([OFFER]);
  });

  it('refuses a channel from anyone but the expected peer', async () => {
    vi.stubGlobal('WebSocket', RelaySocket);
    // bob (highest key) responds; he expects alice, mallory initiates instead
    const [alice, mallory, bob] = await sessions(3);
    const toBob = createNoiseChannel(mallory!, bob!.pubkey, 'ws://relay.test');
    const bobExpectsAlice = createNoiseChannel(bob!, alice!.pubkey, 'ws://relay.test');
    const bobResult = bobExpectsAlice.then(
      () => 'open',
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    void toBob.catch(() => undefined);

    expect(await bobResult).toMatch(/unexpected initiator|peer key mismatch/);
  });
});
