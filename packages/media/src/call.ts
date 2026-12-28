/**
 * Opt-in P2P voice/video call primitive (framework-agnostic).
 *
 * Ported from the poker media layer. All reactive state is exposed as
 * `Readable<T>` (a getter that is also `.subscribe`-able), so it drops into
 * SolidJS as a signal, bridges to React via useSyncExternalStore, or is polled
 * from plain JS. No UI framework is imported.
 *
 * PRIVACY / OPT-IN. Media connects the two clients DIRECTLY (audio/video never
 * touches a server), which necessarily reveals each peer's IP to the other.
 * Therefore media is HARD opt-in: nothing calls getUserMedia and no
 * RTCPeerConnection is created until `acknowledge()`. Incoming SDP/ICE is
 * ignored until then, so a remote peer cannot force a connection (or a
 * candidate-gathering IP probe) before we consent. `revoke()` tears down and
 * re-arms the gate.
 *
 * ICE default: EMPTY iceServers (host candidates only) - no TURN (would relay
 * media through a server, defeating "media is direct"), no third-party STUN
 * (would hand a third party the reflexive IP). Connects on reachable networks;
 * may fail behind symmetric NAT - the privacy-first default. Pass your own
 * `iceServers` (e.g. a self-hosted STUN) to change this.
 */

import type { BlurMode, VideoBlur } from './blur-types';
import { createSignalGuard, type MediaSignal, type Signaling } from './signaling';
import { writable, type Readable } from './store';

export type MediaErrorStep = 'mic' | 'cam' | 'connect';
export type MediaErrorKind = 'denied' | 'busy' | 'notfound' | 'negotiation' | 'unknown';
export interface MediaError {
  step: MediaErrorStep;
  kind: MediaErrorKind;
  message: string;
}

export interface CallOptions {
  /** SDP/ICE transport. See Signaling / zidSignaling. */
  signaling: Signaling;
  /**
   * Perfect-negotiation role: exactly one side must be `polite`. A stable rule
   * both peers can compute independently is e.g. `myId < peerId`.
   */
  polite: boolean;
  /** ICE servers. Default [] (host candidates only, privacy-first). */
  iceServers?: RTCIceServer[];
  /** outgoing video constraints. Default 320x240 front camera. */
  video?: MediaTrackConstraints;
  /**
   * Background-blur pipeline factory (e.g. () => createVideoBlur()). Optional -
   * omit it and blur controls become no-ops (and the mediapipe dep is never
   * loaded). Injected so a consumer that does not want blur pays nothing.
   */
  blur?: () => VideoBlur;
}

export interface Call {
  localStream: Readable<MediaStream | null>;
  remoteStream: Readable<MediaStream | null>;
  /**
   * true while the peer is actually sending video. A peer that turned its
   * camera off still has a video track in remoteStream, muted, and a <video>
   * bound to it would hold the last frame.
   */
  remoteVideo: Readable<boolean>;
  micEnabled: Readable<boolean>;
  camEnabled: Readable<boolean>;
  connected: Readable<boolean>;
  /** last unrecovered error (tagged with the step to re-run), or null. */
  lastError: Readable<MediaError | null>;
  /** clear the error banner without retrying. */
  clearError: () => void;
  /** re-run the step that last failed. Idempotent; the "never get stuck" button. */
  retry: () => Promise<void>;
  /** true once the user consented to direct-P2P media + IP exposure. */
  acknowledged: Readable<boolean>;
  /** record consent; media stays inert until this is called. */
  acknowledge: () => void;
  /** withdraw consent: stop tracks, close the peer connection, re-arm the gate. */
  revoke: () => void;
  /** true when the peer offered but we have not opted in (drives a prompt). */
  incomingPending: Readable<boolean>;
  /** dismiss the incoming-media prompt without opting in. */
  dismissIncoming: () => void;
  /** outgoing-webcam background mode. */
  blurMode: Readable<BlurMode>;
  /** change the outgoing-webcam background mode (falls back to raw on failure). */
  setBlurMode: (m: BlurMode) => Promise<void>;
  /** background image for 'image' mode. */
  setBlurImage: (img: HTMLImageElement | ImageBitmap | null) => void;
  /** true if blur was requested but the model failed to init (sending raw). */
  blurUnavailable: Readable<boolean>;
  toggleMic: () => Promise<void>;
  toggleCam: () => Promise<void>;
  /**
   * How the media transport is protected, from getStats(): null before a
   * connection exists. `dtlsSrtp` is true once DTLS is connected and an SRTP
   * cipher is in use - the fingerprint DTLS checked came over the signaling
   * channel, so this is as authentic as that channel.
   */
  transportSecurity: () => Promise<TransportSecurity | null>;
  /** fully stop media and close the connection (also re-arms the gate). */
  cleanup: () => void;
}

export interface TransportSecurity {
  dtlsState: string;
  tlsVersion?: string;
  dtlsCipher?: string;
  srtpCipher?: string;
  dtlsSrtp: boolean;
}

const DEFAULT_VIDEO: MediaTrackConstraints = { width: 320, height: 240, facingMode: 'user' };

export function createCall(options: CallOptions): Call {
  const { signaling, polite } = options;
  const iceServers = options.iceServers ?? [];
  const videoConstraints = options.video ?? DEFAULT_VIDEO;

  const [localStream, setLocalStream] = writable<MediaStream | null>(null);
  const remoteStreamsMap = new Map<string, MediaStream>();
  const PEER = 'peer';
  const [remoteStream, setRemoteStream] = writable<MediaStream | null>(null);
  const [micEnabled, setMicEnabled] = writable(false);
  const [camEnabled, setCamEnabled] = writable(false);
  const [connected, setConnected] = writable(false);
  const [remoteVideo, setRemoteVideo] = writable(false);
  const [acknowledged, setAcknowledged] = writable(false);
  const [incomingPending, setIncomingPending] = writable(false);
  const [blurMode, setBlurModeState] = writable<BlurMode>('off');
  const [blurUnavailable, setBlurUnavailable] = writable(false);
  const [lastError, setLastError] = writable<MediaError | null>(null);

  function classifyError(step: MediaErrorStep, e: unknown): MediaError {
    const name = (e as { name?: string })?.name ?? '';
    let kind: MediaErrorKind = 'unknown';
    let message: string;
    switch (name) {
      case 'NotAllowedError':
      case 'SecurityError':
        kind = 'denied';
        message =
          step === 'cam'
            ? 'Camera permission was blocked. Allow camera access, then retry.'
            : 'Microphone permission was blocked. Allow mic access, then retry.';
        break;
      case 'NotReadableError':
      case 'AbortError':
        kind = 'busy';
        message = `${step === 'cam' ? 'Camera' : 'Microphone'} is in use by another app or tab. Close it, then retry.`;
        break;
      case 'NotFoundError':
      case 'OverconstrainedError':
        kind = 'notfound';
        message =
          step === 'cam'
            ? 'No camera found. Connect one, then retry.'
            : 'No microphone found. Connect one, then retry.';
        break;
      default:
        message = `Could not start ${step === 'cam' ? 'camera' : step === 'mic' ? 'microphone' : 'the connection'}. Retry.`;
    }
    return { step, kind, message };
  }

  let pc: RTCPeerConnection | null = null;
  let makingOffer = false;
  let ignoreOffer = false;
  const blur = options.blur?.() ?? null;
  // The UNPROCESSED camera track, kept so we can revert to it / restart / stop.
  let rawCamTrack: MediaStreamTrack | null = null;
  let micTrack: MediaStreamTrack | null = null;
  // what the peer receives: the raw camera, the blurred canvas, or nothing
  // while the blur model loads (so the raw room never goes out by accident).
  let sentVideo: MediaStreamTrack | null = null;
  // one transceiver per kind, held so a muted or camera-off sender (track null)
  // is still found and refilled with replaceTrack instead of adding a second one.
  let txs: Partial<Record<'audio' | 'video', RTCRtpTransceiver>> = {};
  let sendStream = new MediaStream();
  // candidates that arrived before the remote description they belong to.
  let pendingIce: RTCIceCandidateInit[] = [];
  // signals are applied one at a time, in arrival order: perfect negotiation is
  // order-sensitive and the peer connection's own queue does not cover our awaits.
  let chain: Promise<void> = Promise.resolve();
  // an offer (and its candidates) that came before consent. Held, not applied,
  // so no IP leaks; replayed on acknowledge() so neither side is left waiting
  // on an offer the other dropped.
  let held: MediaSignal[] = [];
  const MAX_HELD = 64;

  const ownIds = new Set<string>();
  let ownId = '';
  let outN = 0;
  const guard = createSignalGuard(id => ownIds.has(id));

  function freshId(): void {
    ownId = Array.from(crypto.getRandomValues(new Uint8Array(12)), b =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    ownIds.add(ownId);
    outN = 0;
  }
  freshId();

  function send(msg: MediaSignal): void {
    signaling.send({ ...msg, s: { from: ownId, n: ++outN } });
  }

  function streamOf(tracks: MediaStreamTrack[]): MediaStream {
    // addTrack, not the constructor: some engines reject new MediaStream([track])
    const s = new MediaStream();
    tracks.forEach(t => s.addTrack(t));
    return s;
  }

  function publishLocal(): void {
    const tracks = [micTrack, sentVideo].filter((t): t is MediaStreamTrack => !!t);
    setLocalStream(tracks.length ? streamOf(tracks) : null);
  }

  function attachSender(conn: RTCPeerConnection, kind: 'audio' | 'video', track: MediaStreamTrack) {
    const sender = conn.addTrack(track, sendStream);
    const tx = conn.getTransceivers().find(t => t.sender === sender);
    if (tx) {
      txs[kind] = tx;
    }
  }

  function ensurePeerConnection(): RTCPeerConnection {
    if (pc) {
      return pc;
    }
    // each connection is its own signaling session, so a peer holding the old
    // one can tell a restart from a renegotiation
    freshId();
    const conn = new RTCPeerConnection({ iceServers });
    pc = conn;

    conn.onicecandidate = e => {
      if (pc === conn && e.candidate) {
        send({ t: '_ice', d: { candidate: e.candidate.toJSON() } });
      }
    };

    const refreshRemoteVideo = () => {
      if (pc === conn) {
        setRemoteVideo(
          conn
            .getReceivers()
            .some(r => r.track.kind === 'video' && !r.track.muted && r.track.readyState === 'live'),
        );
      }
    };

    conn.ontrack = e => {
      if (pc !== conn) {
        return;
      }
      e.track.onmute = refreshRemoteVideo;
      e.track.onunmute = refreshRemoteVideo;
      e.track.onended = refreshRemoteVideo;
      refreshRemoteVideo();
      // Rebuild the remote stream from ALL current receiver tracks with a fresh
      // MediaStream reference, so a later renegotiation (video added after an
      // audio-only call) actually re-binds the consumer's <video> element.
      const stream = streamOf(conn.getReceivers().map(r => r.track));
      remoteStreamsMap.set(PEER, stream);
      setRemoteStream(stream);
    };

    conn.onconnectionstatechange = () => {
      if (pc !== conn) {
        return;
      }
      const st = conn.connectionState;
      setConnected(st === 'connected');
      if (st === 'connected') {
        if (lastError()?.step === 'connect') {
          setLastError(null);
        }
      } else if (st === 'failed') {
        setLastError({
          step: 'connect',
          kind: 'negotiation',
          message: 'The direct connection failed (restrictive network). Retry to reconnect.',
        });
      }
    };

    // perfect negotiation
    conn.onnegotiationneeded = async () => {
      try {
        makingOffer = true;
        await conn.setLocalDescription();
        if (pc === conn) {
          send({ t: '_sdp', d: { sdp: conn.localDescription!.toJSON() } });
        }
      } catch {
        setLastError({
          step: 'connect',
          kind: 'negotiation',
          message: 'Could not negotiate the media connection. Retry.',
        });
      } finally {
        makingOffer = false;
      }
    };

    if (micTrack) {
      attachSender(conn, 'audio', micTrack);
    }
    if (sentVideo) {
      attachSender(conn, 'video', sentVideo);
    } else if (rawCamTrack) {
      // camera on, blur still loading: reserve the video line now so the
      // processed track slots in later with replaceTrack
      txs.video = conn.addTransceiver('video', { direction: 'sendrecv', streams: [sendStream] });
    }
    return conn;
  }

  /** forget the peer connection (the peer left or restarted); local tracks stay. */
  function dropPeer(): void {
    pc?.close();
    pc = null;
    txs = {};
    sendStream = new MediaStream();
    pendingIce = [];
    makingOffer = false;
    ignoreOffer = false;
    remoteStreamsMap.clear();
    setRemoteStream(null);
    setRemoteVideo(false);
    setConnected(false);
  }

  // Put `track` (or nothing) on the wire for `kind`. With a sender already in
  // place this is replaceTrack: no offer, no answer, no glare.
  async function setSending(kind: 'audio' | 'video', track: MediaStreamTrack | null) {
    if (kind === 'video') {
      sentVideo = track;
    }
    publishLocal();
    if (!pc) {
      if (track) {
        ensurePeerConnection();
      }
      return;
    }
    const tx = txs[kind];
    if (tx) {
      if (tx.sender.track !== track) {
        await tx.sender.replaceTrack(track);
      }
      // camera off also stops offering video, so the peer's track goes muted and
      // its picture can go away instead of freezing. That one renegotiates; a
      // blur toggle (track to track) never does.
      const direction = track || kind === 'audio' ? 'sendrecv' : 'recvonly';
      if (tx.direction !== direction && tx.direction !== 'stopped') {
        tx.direction = direction;
      }
    } else if (track) {
      attachSender(pc, kind, track);
    }
  }

  async function applyVideo(): Promise<void> {
    const raw = rawCamTrack;
    const mode = blurMode();
    if (!raw) {
      return;
    }
    if (!blur || mode === 'off') {
      await blur?.setMode('off');
      await setSending('video', raw);
      return;
    }
    try {
      await blur.setMode(mode, raw);
      // superseded while the model loaded (camera off, mode changed): leave it
      if (rawCamTrack !== raw || blurMode() !== mode) {
        return;
      }
      const out = blur.outputTrack();
      if (!out) {
        throw new Error('no processed track');
      }
      await setSending('video', out);
    } catch {
      if (rawCamTrack !== raw || blurMode() !== mode) {
        return;
      }
      setBlurUnavailable(true);
      await setSending('video', raw);
    }
  }

  async function applyBlurMode(mode: BlurMode) {
    setBlurModeState(mode);
    setBlurUnavailable(false);
    if (!blur || !camEnabled() || !rawCamTrack) {
      return; // remembered; applied when the cam turns on
    }
    await applyVideo();
  }

  let micBusy = false;
  let camBusy = false;

  async function enableMic() {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    const track = s.getAudioTracks()[0] ?? null;
    if (!acknowledged() || micTrack) {
      track?.stop(); // consent withdrawn (or a second enable won) during the prompt
      return;
    }
    micTrack = track;
    setMicEnabled(!!track);
    await setSending('audio', track);
    if (lastError()?.step === 'mic') {
      setLastError(null);
    }
  }

  async function disableMic() {
    const t = micTrack;
    micTrack = null;
    setMicEnabled(false);
    await setSending('audio', null);
    // stopped, not just disabled: a disabled track keeps the mic (and its
    // indicator) live after the user muted or hung up
    t?.stop();
  }

  async function toggleMic() {
    if (!acknowledged()) {
      console.warn('[zafu-media] mic toggle blocked: not acknowledged');
      return;
    }
    if (micBusy) {
      return;
    }
    micBusy = true;
    try {
      if (micEnabled()) {
        await disableMic();
        if (lastError()?.step === 'mic') {
          setLastError(null);
        }
      } else {
        await enableMic();
      }
    } catch (e) {
      setMicEnabled(!!micTrack);
      setLastError(classifyError('mic', e));
    } finally {
      micBusy = false;
    }
  }

  async function enableCam() {
    const s = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
    const track = s.getVideoTracks()[0] ?? null;
    if (!acknowledged() || rawCamTrack || !track) {
      track?.stop();
      return;
    }
    rawCamTrack = track;
    setCamEnabled(true);
    if (lastError()?.step === 'cam') {
      setLastError(null);
    }
    if (blur && blurMode() !== 'off') {
      // a pc that does not exist yet reserves the video line for the processed track
      await applyVideo();
    } else {
      await setSending('video', track);
    }
  }

  async function disableCam() {
    const t = rawCamTrack;
    rawCamTrack = null;
    setCamEnabled(false);
    await blur?.setMode('off').catch(() => {});
    await setSending('video', null);
    // stopping the track is what turns the camera light off
    t?.stop();
  }

  async function toggleCam() {
    if (!acknowledged()) {
      console.warn('[zafu-media] cam toggle blocked: not acknowledged');
      return;
    }
    if (camBusy) {
      return;
    }
    camBusy = true;
    try {
      if (camEnabled()) {
        await disableCam();
        if (lastError()?.step === 'cam') {
          setLastError(null);
        }
      } else {
        await enableCam();
      }
    } catch (e) {
      setCamEnabled(!!rawCamTrack);
      setLastError(classifyError('cam', e));
    } finally {
      camBusy = false;
    }
  }

  async function addIce(conn: RTCPeerConnection, candidate: RTCIceCandidateInit) {
    try {
      await conn.addIceCandidate(candidate);
    } catch (e) {
      if (!ignoreOffer) {
        console.warn('[zafu-media] ICE error:', e);
      }
    }
  }

  async function applySignal(msg: MediaSignal) {
    const verdict = guard.check(msg.s);
    if (verdict === 'reject') {
      return; // replayed, reflected, from a retired session, or unstamped
    }
    if (msg.t === '_bye') {
      dropPeer();
      return;
    }
    if (
      verdict === 'new-session' &&
      pc?.remoteDescription &&
      msg.t === '_sdp' &&
      msg.d.sdp.type === 'offer'
    ) {
      // the peer reloaded or hung up and called again: its old DTLS session is
      // gone, so start a fresh connection rather than renegotiate a dead one
      dropPeer();
    }
    if (msg.t === '_sdp') {
      const desc = msg.d.sdp;
      if (desc.type !== 'offer' && !pc) {
        return; // an answer to a connection we have since dropped
      }
      const conn = ensurePeerConnection();
      const offerCollision =
        desc.type === 'offer' && (makingOffer || conn.signalingState !== 'stable');
      ignoreOffer = !polite && offerCollision;
      if (ignoreOffer) {
        return;
      }
      if (desc.type === 'answer' && conn.signalingState !== 'have-local-offer') {
        return; // a late or duplicate answer; applying it would throw
      }
      if (offerCollision) {
        await conn.setLocalDescription({ type: 'rollback' });
      }
      await conn.setRemoteDescription(desc);
      const queued = pendingIce;
      pendingIce = [];
      for (const c of queued) {
        await addIce(conn, c);
      }
      if (desc.type === 'offer') {
        await conn.setLocalDescription();
        if (pc === conn) {
          send({ t: '_sdp', d: { sdp: conn.localDescription!.toJSON() } });
        }
      }
    } else if (!pc?.remoteDescription) {
      // ahead of its offer (or of the answer to ours): kept until that lands
      if (pendingIce.length < MAX_HELD) {
        pendingIce.push(msg.d.candidate);
      }
    } else {
      await addIce(pc, msg.d.candidate);
    }
  }

  function enqueue(msg: MediaSignal) {
    chain = chain
      .then(() => applySignal(msg))
      .catch(() => {
        if (!acknowledged()) {
          return; // torn down mid-negotiation; nothing to report
        }
        setLastError({
          step: 'connect',
          kind: 'negotiation',
          message: 'Could not negotiate the media connection. Retry.',
        });
      });
  }

  // Incoming signaling. Held until opt-in: a remote offer would otherwise
  // create a PC and start ICE gathering, leaking our IP before we consented.
  function handleSignal(msg: MediaSignal) {
    if (acknowledged()) {
      enqueue(msg);
      return;
    }
    if (msg.t === '_sdp' && msg.d.sdp?.type === 'offer') {
      held = [msg];
      setIncomingPending(true);
    } else if (msg.t === '_bye') {
      held = [];
      setIncomingPending(false);
    } else if (held.length && held.length < MAX_HELD) {
      held.push(msg);
    }
  }

  function teardown() {
    if (pc) {
      send({ t: '_bye', d: {} });
    }
    blur?.stop();
    rawCamTrack?.stop();
    rawCamTrack = null;
    micTrack?.stop();
    micTrack = null;
    sentVideo = null;
    setLocalStream(null);
    dropPeer();
    held = [];
    setMicEnabled(false);
    setCamEnabled(false);
    setBlurUnavailable(false);
    setLastError(null);
  }

  async function retry() {
    const err = lastError();
    if (!err) {
      return;
    }
    setLastError(null);
    try {
      if (err.step === 'mic') {
        await enableMic();
      } else if (err.step === 'cam') {
        await enableCam();
      } else if (micTrack || rawCamTrack) {
        // a fresh connection under a fresh session id; the peer sees the new
        // id on our offer and drops its dead connection too
        dropPeer();
        ensurePeerConnection();
      }
    } catch (e) {
      setLastError(classifyError(err.step, e));
    }
  }

  async function transportSecurity(): Promise<TransportSecurity | null> {
    if (!pc) {
      return null;
    }
    const stats = await pc.getStats();
    let found: TransportSecurity | null = null;
    stats.forEach((r: Record<string, unknown>) => {
      if (r['type'] !== 'transport' || found) {
        return;
      }
      const str = (k: string) => (typeof r[k] === 'string' ? r[k] : undefined);
      const dtlsState = str('dtlsState') ?? 'new';
      const srtpCipher = str('srtpCipher');
      found = {
        dtlsState,
        tlsVersion: str('tlsVersion'),
        dtlsCipher: str('dtlsCipher'),
        srtpCipher,
        dtlsSrtp: dtlsState === 'connected' && !!srtpCipher,
      };
    });
    return found;
  }

  const unsubscribe = signaling.onSignal(handleSignal);

  return {
    localStream,
    remoteStream,
    remoteVideo,
    micEnabled,
    camEnabled,
    connected,
    lastError,
    clearError: () => setLastError(null),
    retry,
    acknowledged,
    acknowledge: () => {
      setAcknowledged(true);
      setIncomingPending(false);
      const replay = held;
      held = [];
      replay.forEach(enqueue);
    },
    revoke: () => {
      teardown();
      setAcknowledged(false);
      setIncomingPending(false);
    },
    incomingPending,
    dismissIncoming: () => setIncomingPending(false),
    blurMode,
    setBlurMode: applyBlurMode,
    setBlurImage: img => blur?.setBackgroundImage(img),
    blurUnavailable,
    toggleMic,
    toggleCam,
    transportSecurity,
    cleanup: () => {
      unsubscribe();
      teardown();
      setAcknowledged(false);
      setIncomingPending(false);
    },
  };
}
