/**
 * NU6.3 turnstile migration flow: orchard -> ironwood.
 *
 * One V6 transaction spends the wallet's full orchard balance to its OWN
 * ironwood address (derived from the UFVK inside the wasm - no recipient
 * input). Reuses the existing PCZT cold-sign machine end to end:
 * build -> CBOR-wrap -> animated UR frames -> zigner signs -> scan signed
 * PCZT -> extract -> broadcast.
 *
 * Feature-flagged: only reachable when IRONWOOD_MIGRATION is ON (see
 * config/feature-flags.ts). UX template = Zashi's proposeShielding prompt -
 * a banner on the zcash home surface whenever orchard balance > 0.
 */

import { Clipped } from '@repo/ui/components/ui/clipped';
import { OverlayPortal } from '../../../components/overlay-portal';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VaultUnlock } from '../../../state/keyring/types';
import { Button } from '@repo/ui/components/ui/button';
import { ScreenHeader } from '../../../components/screen-header';
import { PopupPath } from '../paths';
import { Sensitive } from '../../../components/sensitive';
import { AnimatedQrDisplay } from '../../../shared/components/animated-qr-display';
import { AnimatedQrScanner } from '../../../shared/components/animated-qr-scanner';
import {
  buildTurnstileMigrationInWorker,
  completeTurnstileMigrationInWorker,
  spawnNetworkWorker,
  stopBuildInWorker,
  type TurnstileMigrationUnsignedResult,
} from '../../../state/keyring/network-worker';
import { isBuildStopped } from '../../../workers/build-abort';
import { Sending, type SendingNote } from './send-ui';
import { STAGES, sendStage } from './send-stage';
import { isHeartbeat, phaseOf, useSendWatch, watchNote } from './send-watch';
import {
  parsePreludeSinglePcztResponse,
  unwrapCborSinglePczt,
  ZIGNER_PCZT_SIGNED_UR_TYPE,
} from './zcash-send-cbor-helpers';

const fmtZec = (zat: bigint): string =>
  (Number(zat) / 1e8).toFixed(8).replace(/0+$/, '').replace(/\.$/, '');

/** shape of the wasm PcztSummary the ironwood-aware signer confirms */
interface PcztSummary {
  orchard_actions: number;
  ironwood_actions: number;
  transparent_inputs: number;
  /** [label, zatoshis] pairs; label e.g. `ironwood:<43-byte-hex>` / `ironwood:shielded` */
  outputs: [string, number][];
  fee_zat?: number | null;
}

/**
 * Pull the ironwood migration destination + amount + fee from the PcztSummary
 * the cold signer will actually confirm (FIX-C item 3). Driving the review off
 * the summary - never off wallet-computed metadata that could disagree with
 * what gets signed - is the whole point: the destination and fee the user sees
 * are bound to the bytes the signer renders.
 */
function ironwoodDestinationFromSummary(summary: unknown): {
  destinationLabel: string | null;
  ironwoodZat: bigint | null;
  feeZat: bigint | null;
} {
  const s = summary as PcztSummary | null | undefined;
  if (!s || !Array.isArray(s.outputs)) {
    return { destinationLabel: null, ironwoodZat: null, feeZat: null };
  }
  let destinationLabel: string | null = null;
  let ironwoodZat: bigint | null = null;
  for (const entry of s.outputs) {
    if (!Array.isArray(entry) || entry.length < 2) {
      continue;
    }
    const [label, value] = entry;
    if (typeof label === 'string' && label.startsWith('ironwood:')) {
      destinationLabel = label.slice('ironwood:'.length);
      ironwoodZat = (ironwoodZat ?? 0n) + BigInt(Math.trunc(Number(value) || 0));
    }
  }
  const feeZat =
    s.fee_zat === null || s.fee_zat === undefined ? null : BigInt(Math.trunc(Number(s.fee_zat)));
  return { destinationLabel, ironwoodZat, feeZat };
}

/**
 * A fail-closed pre-activation error (worker's activation guard) means NU6.3
 * has not activated at the endpoint yet - migration is simply not available
 * yet, not a failure. Detect it so the flow can render a calm "available when
 * NU6.3 activates" state instead of an alarming "migration failed" screen.
 * Matches the two guard messages emitted in workers/zcash-worker.ts.
 */
function isPreActivationError(message: string | null): boolean {
  if (!message) {
    return false;
  }
  const m = message.toLowerCase();
  return (
    m.includes('nu6.3 is not active') ||
    m.includes('until nu6.3 activates') ||
    m.includes('refusing to build turnstile migration')
  );
}

type MigrateStep = 'review' | 'building' | 'sign' | 'scan' | 'broadcast' | 'complete' | 'error';

interface IronwoodMigrateProps {
  onClose: () => void;
  walletId: string;
  serverUrl: string;
  backend: 'zidecar' | 'lightwalletd';
  mainnet: boolean;
  accountIndex: number;
  /** UFVK for the PCZT cold-sign machine (cold/watch-only wallets) */
  ufvk?: string;
  orchardZat: bigint;
  /**
   * Hot (self-custody / mnemonic) wallet: the zcash worker signs the V6 tx
   * and broadcasts directly - no zigner QR round trip. When true,
   * `getVaultUnlock` MUST be provided.
   */
  isHotWallet?: boolean;
  /**
   * The sealed vault (behind the password gate) for the hot path; the zcash
   * worker opens it, never this page. Returns null if the user cancels auth.
   */
  getVaultUnlock?: () => Promise<VaultUnlock | null>;
}

/** Full-screen turnstile migration flow, reusing the send PCZT UI machine. */
export function IronwoodMigrate({
  onClose,
  walletId,
  serverUrl,
  backend,
  mainnet,
  accountIndex,
  ufvk,
  orchardZat,
  isHotWallet,
  getVaultUnlock,
}: IronwoodMigrateProps) {
  const [step, setStep] = useState<MigrateStep>('review');
  const [error, setError] = useState<string | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const unsignedRef = useRef<TurnstileMigrationUnsignedResult | null>(null);
  const [urFrames, setUrFrames] = useState<string[] | null>(null);
  const [progressSteps, setProgressSteps] = useState<
    { step: string; detail?: string; elapsedMs: number }[]
  >([]);

  // the build in the worker, stoppable under this key until it broadcasts
  const buildKeyRef = useRef<string | null>(null);
  const buildSinceRef = useRef(0);
  const [buildNote, setBuildNote] = useState<Exclude<SendingNote, 'slow' | 'rerouting'>>('leave');
  const watch = useSendWatch(progressSteps, buildSinceRef.current, step === 'building');

  /** stop the build; the worker says if it is already broadcasting */
  const stopBuild = useCallback(async (failed?: string) => {
    const key = buildKeyRef.current;
    if (!key) {
      return;
    }
    setBuildNote('stopping');
    const outcome = await stopBuildInWorker('zcash', key);
    if (outcome === 'committed') {
      setBuildNote('on-its-way');
      return;
    }
    buildKeyRef.current = null;
    setBuildNote('leave');
    if (failed) {
      setError(failed);
      setStep('error');
    } else {
      setStep('review');
    }
  }, []);

  // far past its phase's bound: end it calmly instead of spinning on
  useEffect(() => {
    if (watch !== 'timeout') {
      return;
    }
    const quietAt = progressSteps.findLast(p => !isHeartbeat(p.step))?.step;
    if (phaseOf(quietAt) === 'broadcast') {
      setError(
        'zafu did not hear back from the network · it may still arrive, so please look at home before trying again',
      );
      setStep('error');
      return;
    }
    void stopBuild('this took far longer than it should, so zafu stopped it · nothing was moved');
    // once per timeout
  }, [watch]);

  // mirror the zcash-send build screen: live progress from the worker
  useEffect(() => {
    if (step !== 'building' && step !== 'broadcast') {
      return;
    }
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        step: string;
        detail?: string;
        elapsedMs: number;
      };
      setProgressSteps(prev => [...prev, detail]);
    };
    window.addEventListener('zcash-send-progress', handler);
    return () => window.removeEventListener('zcash-send-progress', handler);
  }, [step]);

  const handleBuild = useCallback(async () => {
    // HOT (self-custody) wallet: the wasm builds + proves + SIGNS the V6 tx and
    // the worker broadcasts it directly. One worker call covers build -> sign ->
    // broadcast, so we stay on 'building' (which shows live worker progress)
    // and jump straight to 'complete' - no 'sign'/'scan' zigner steps.
    if (isHotWallet) {
      if (!getVaultUnlock) {
        setError('hot-wallet signing unavailable (missing key access)');
        setStep('error');
        return;
      }
      setError(null);
      setProgressSteps([]);
      // unlock behind the password gate BEFORE showing the building screen; a
      // cancelled/failed unlock returns to review without building.
      let vault: VaultUnlock | null;
      try {
        vault = await getVaultUnlock();
      } catch {
        setError('could not unlock wallet');
        setStep('error');
        return;
      }
      if (!vault) {
        // user cancelled the password prompt
        setStep('review');
        return;
      }
      const key = crypto.randomUUID();
      buildKeyRef.current = key;
      buildSinceRef.current = Date.now();
      setBuildNote('leave');
      setStep('building');
      try {
        await spawnNetworkWorker('zcash');
        const result = await buildTurnstileMigrationInWorker(
          'zcash',
          walletId,
          serverUrl,
          accountIndex,
          mainnet,
          ufvk,
          backend,
          vault,
          undefined,
          key,
        );
        // hot path resolves to { txid, fee } (tx already broadcast in-worker)
        if (!('txid' in result)) {
          throw new Error('hot migration did not return a txid');
        }
        setTxid(result.txid);
        setStep('complete');
      } catch (err) {
        if (isBuildStopped(err)) {
          // stopped: the stop already put the screen where it belongs
          return;
        }
        setError(
          err instanceof Error ? err.message : "zafu couldn't build the move · nothing was moved",
        );
        setStep('error');
      }
      return;
    }

    // COLD (zigner / watch-only) wallet: build an UNSIGNED PCZT and hand off to
    // the zigner QR cold-sign machine (unchanged).
    if (!ufvk) {
      setError('turnstile migration requires a zigner (cold-sign) or self-custody wallet');
      setStep('error');
      return;
    }
    const key = crypto.randomUUID();
    buildKeyRef.current = key;
    buildSinceRef.current = Date.now();
    setBuildNote('leave');
    setStep('building');
    setError(null);
    setProgressSteps([]);
    try {
      await spawnNetworkWorker('zcash');
      const result = await buildTurnstileMigrationInWorker(
        'zcash',
        walletId,
        serverUrl,
        accountIndex,
        mainnet,
        ufvk,
        backend,
        undefined,
        undefined,
        key,
      );
      // cold path resolves to the unsigned PCZT result (with UR frames)
      if ('txid' in result) {
        throw new Error('unexpected signed result on cold-sign path');
      }
      unsignedRef.current = result;
      setUrFrames(result.urFrames);
      setStep('sign');
    } catch (err) {
      if (isBuildStopped(err)) {
        return;
      }
      setError(
        err instanceof Error ? err.message : "zafu couldn't build the move · nothing was moved",
      );
      setStep('error');
    }
  }, [isHotWallet, getVaultUnlock, ufvk, walletId, serverUrl, accountIndex, mainnet, backend]);

  const handleSignedScanned = useCallback(
    async (envelopeBytes: Uint8Array) => {
      setStep('broadcast');
      try {
        // FIX-C item 1: the device emits ur:zigner-module whose decoded payload
        // is a CBOR {1: bytes} wrap (rust/signer module_response_to_ur ->
        // encode_pczt_to_cbor) OF the ironwood-aware signer's prelude response
        // envelope ([0x53][0x04][0x03] || digest || len || signed_pczt). The
        // scanner hands us the raw ur_decode_frames payload = the CBOR wrap, so
        // strip the CBOR {1: bytes} first, THEN parse the inner prelude envelope.
        const responseEnvelope = unwrapCborSinglePczt(envelopeBytes);
        const { signedPczt } = parsePreludeSinglePcztResponse(responseEnvelope);
        let pcztHex = '';
        for (let i = 0; i < signedPczt.length; i++) {
          pcztHex += signedPczt[i]!.toString(16).padStart(2, '0');
        }
        const result = await completeTurnstileMigrationInWorker(
          'zcash',
          walletId,
          serverUrl,
          pcztHex,
          // lets the worker mark the migrated orchard notes spent and record
          // the migration, exactly as the hot path does at broadcast
          unsignedRef.current?.coldSendId,
        );
        unsignedRef.current = null;
        setTxid(result.txid);
        setStep('complete');
      } catch (err) {
        unsignedRef.current = null;
        setError(
          err instanceof Error
            ? err.message
            : "the move didn't reach the network · please look at home before trying again",
        );
        setStep('error');
      }
    },
    [walletId, serverUrl],
  );

  // FIX-C item 3: destination, migrated amount, and fee shown on review are
  // driven from the PcztSummary the signer will actually confirm - NOT from the
  // wallet-computed fee/amount fields, which could disagree with the signed
  // bytes. Fall back to the worker's numbers only if the summary is absent
  // (e.g. an older blob that predates the structured summary).
  const summaryView = unsignedRef.current
    ? ironwoodDestinationFromSummary(unsignedRef.current.summary)
    : { destinationLabel: null, ironwoodZat: null, feeZat: null };
  const fee = summaryView.feeZat ?? (unsignedRef.current ? BigInt(unsignedRef.current.fee) : null);
  const amount =
    summaryView.ironwoodZat ?? (unsignedRef.current ? BigInt(unsignedRef.current.amount) : null);
  const destinationLabel = summaryView.destinationLabel;

  const renderContent = () => {
    switch (step) {
      case 'review':
        // Fully migrated: the legacy orchard pool is empty. Nothing to migrate -
        // confirm rather than offer a 0 ZEC transaction. (The home banner also
        // hides at 0, but the flow may already be open when the balance drains.)
        if (orchardZat <= 0n) {
          return (
            <div className='flex h-full min-h-0 flex-col'>
              <ScreenHeader title='move to ironwood' onBack={onClose} backPath={PopupPath.INDEX} />
              <div className='flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center'>
                <div className='flex h-16 w-16 items-center justify-center bg-green-500/20'>
                  <span className='i-ph-check h-8 w-8 text-green-400' />
                </div>
                <h2 className='text-lg'>fully migrated</h2>
                <p className='max-w-sm text-sm text-fg-muted leading-snug'>
                  your orchard balance is empty - everything has moved to ironwood. there is nothing
                  left to migrate.
                </p>
              </div>
              <div className='shrink-0 p-4'>
                <Button variant='primary' onClick={onClose} className='w-full'>
                  done
                </Button>
              </div>
            </div>
          );
        }
        return (
          <div className='flex h-full min-h-0 flex-col'>
            <ScreenHeader title='move to ironwood' onBack={onClose} backPath={PopupPath.INDEX} />

            <div className='flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pt-3'>
              <p className='text-xs text-fg-muted leading-snug'>
                orchard is closing. move your zec into ironwood, the new private pool.
              </p>

              <div className='text-center'>
                <Sensitive className='text-3xl tabular-nums text-fg-high'>
                  {fmtZec(orchardZat)}
                  <span className='ml-1.5 text-base text-zigner-gold'>zec</span>
                </Sensitive>
              </div>

              <div className='divide-y divide-border-soft border border-border-soft bg-elev-1'>
                <div className='flex items-center justify-between px-4 py-3 text-sm'>
                  <span className='text-fg-muted'>from</span>
                  <span>orchard · legacy</span>
                </div>
                <div className='flex items-center justify-between px-4 py-3 text-sm'>
                  <span className='text-fg-muted'>into</span>
                  <span>ironwood</span>
                </div>
                <div className='flex items-center justify-between px-4 py-3 text-sm'>
                  <span className='text-fg-muted'>fee</span>
                  <span className='text-fg-muted'>computed at build</span>
                </div>
              </div>

              {/* The privacy cost, stated before the user commits.
                  A turnstile migration moves value BETWEEN pools, so the amount
                  is a cleartext consensus field (valueBalance) - not shielded,
                  and it sweeps the full orchard balance in one go. */}
              <div className='flex items-start gap-2 border border-warn/40 bg-elev-1 p-3'>
                <span className='i-ph-warning mt-0.5 size-3.5 shrink-0 text-warn' />
                <p className='text-label text-warn leading-snug'>
                  ironwood pq upgrade risk: moving into ironwood may expose funds to loss during the
                  upcoming post-quantum upgrade. for cold storage, consider nu8 bonsai pq
                  transparent (tu1…) instead.
                </p>
              </div>

              <div className='flex items-start gap-2 border border-hanko/40 bg-elev-1 p-3'>
                <span className='i-ph-eye mt-0.5 size-3.5 shrink-0 text-hanko' />
                <p className='text-label text-fg-muted leading-snug'>
                  the amount moved is visible on the chain. who sent it and where it goes stay
                  private.
                </p>
              </div>

              <p className='text-label text-fg-dim leading-snug'>
                tip: moving in a few smaller steps makes the amounts harder to link
              </p>
            </div>

            <div className='flex shrink-0 gap-2 p-4'>
              <Button variant='secondary' onClick={onClose} className='flex-1'>
                later
              </Button>
              <Button variant='primary' onClick={() => void handleBuild()} className='flex-1'>
                move to ironwood
              </Button>
            </div>
          </div>
        );

      case 'building':
        return (
          <div className='flex h-full min-h-0 flex-col'>
            <Sending
              meta={<Sensitive>{fmtZec(orchardZat)} zec · orchard to ironwood</Sensitive>}
              stages={STAGES.zcash}
              steps={progressSteps}
              floor={0}
              since={buildSinceRef.current}
              hot={!!isHotWallet}
              note={buildNote !== 'leave' ? buildNote : watchNote(watch)}
              onStop={
                buildNote !== 'on-its-way' && sendStage(STAGES.zcash, progressSteps) < 3
                  ? () => void stopBuild()
                  : undefined
              }
              onClose={onClose}
            />
          </div>
        );

      case 'sign':
        return (
          <div className='flex flex-col gap-4 p-4'>
            <div className='flex items-center gap-2'>
              <button
                onClick={() => setStep('review')}
                className='text-fg-muted hover:text-fg-high transition-colors'
              >
                <span className='i-ph-arrow-left w-5 h-5' />
              </button>
              <h2 className='text-lg'>sign migration with zafu zigner</h2>
            </div>

            {amount !== null && fee !== null && (
              <div className='bg-elev-2 p-3 text-xs text-fg-muted flex flex-col gap-1'>
                <div className='flex justify-between'>
                  <span>migrate</span>
                  <span className='tabular-nums text-fg-high'>
                    <Sensitive>{fmtZec(amount)} ZEC</Sensitive>
                  </span>
                </div>
                <div className='flex justify-between'>
                  <span>network fee</span>
                  <span className='tabular-nums'>
                    <Sensitive>{fmtZec(fee)} ZEC</Sensitive>
                  </span>
                </div>
                <div className='flex justify-between'>
                  <span>ironwood destination</span>
                  <span className='font-mono text-fg-high'>
                    {destinationLabel ? (
                      <Clipped head={10} tail={8} label='address'>
                        {destinationLabel}
                      </Clipped>
                    ) : (
                      'your wallet'
                    )}
                  </span>
                </div>
                <div className='mt-1 flex items-center gap-1.5 text-label'>
                  <span className='i-ph-shield-check h-3.5 w-3.5 shrink-0' />
                  <span>confirmed on your zigner</span>
                </div>
              </div>
            )}

            <div className='flex flex-col items-center gap-4 py-2'>
              {urFrames && urFrames.length > 0 && (
                <AnimatedQrDisplay
                  urFrames={urFrames}
                  totalBytes={unsignedRef.current?.cborBytes}
                  size={220}
                  frameInterval={200}
                  title='scan with zafu zigner'
                  description='hold zigner camera steady; multi-frame transfer'
                />
              )}
              <div className='flex items-center justify-center gap-3 text-fg-muted'>
                <span className='flex items-center gap-1.5'>
                  <span className='i-ph-device-mobile h-4 w-4' />
                  <span className='text-xs'>open zigner</span>
                </span>
                <span className='i-ph-caret-right h-3 w-3 shrink-0' />
                <span className='flex items-center gap-1.5'>
                  <span className='i-ph-scan h-4 w-4' />
                  <span className='text-xs'>scan</span>
                </span>
                <span className='i-ph-caret-right h-3 w-3 shrink-0' />
                <span className='flex items-center gap-1.5'>
                  <span className='i-ph-check h-4 w-4' />
                  <span className='text-xs'>approve</span>
                </span>
              </div>
            </div>

            <Button variant='primary' onClick={() => setStep('scan')} className='w-full'>
              scan signature from zafu zigner
            </Button>
          </div>
        );

      case 'scan':
        return (
          <AnimatedQrScanner
            onComplete={bytes => {
              void handleSignedScanned(bytes);
            }}
            onError={err => {
              setError(err);
              setStep('error');
            }}
            onClose={() => setStep('sign')}
            title='scan signed PCZT'
            description='hold camera steady on the animated QR'
            urTypeFilter={ZIGNER_PCZT_SIGNED_UR_TYPE}
          />
        );

      case 'broadcast':
        return (
          <div className='flex flex-col items-center gap-4 p-8'>
            <div className='w-16 h-16 bg-primary/20 flex items-center justify-center animate-pulse'>
              <div className='w-8 h-8 border-2 border-zigner-gold border-t-transparent animate-spin' />
            </div>
            <h2 className='text-lg'>broadcasting migration</h2>
            <p className='text-center text-sm text-fg-muted'>broadcasting to the network</p>
          </div>
        );

      case 'complete':
        return (
          <div className='flex flex-col items-center gap-4 p-8'>
            <div className='w-16 h-16 bg-green-500/20 flex items-center justify-center'>
              <span className='i-ph-check w-8 h-8 text-green-400' />
            </div>
            <h2 className='text-lg'>migrated to ironwood</h2>
            <p className='text-center text-sm text-fg-muted'>
              your funds are now in the active ironwood pool. your balance updates once the
              transaction confirms, and you can keep spending normally.
            </p>
            {txid && <p className='break-all font-mono text-xs text-fg-muted'>{txid}</p>}
            <Button variant='primary' onClick={onClose} className='w-full mt-4'>
              done
            </Button>
          </div>
        );

      case 'error':
        // Pre-activation: the worker's fail-closed guard refused to build
        // because NU6.3 has not activated at this endpoint yet. This is not a
        // failure - migration simply is not available yet - so present it
        // calmly, without the red alarm styling, and without a "try again".
        if (isPreActivationError(error)) {
          return (
            <div className='flex flex-col items-center gap-4 p-8'>
              <div className='flex h-16 w-16 items-center justify-center bg-primary/15'>
                <span className='i-ph-clock h-8 w-8 text-zigner-gold' />
              </div>
              <h2 className='text-lg'>migration not available yet</h2>
              <p className='max-w-sm text-center text-sm text-fg-muted leading-snug'>
                orchard to ironwood migration becomes available once NU6.3 activates on the network.
                your orchard funds are safe in the meantime - nothing to do until then.
              </p>
              <Button variant='primary' onClick={onClose} className='mt-2 w-full'>
                got it
              </Button>
            </div>
          );
        }
        return (
          <div className='flex flex-col items-center gap-4 p-8'>
            <div className='w-16 h-16 bg-red-500/20 flex items-center justify-center'>
              <span className='i-ph-x w-8 h-8 text-red-400' />
            </div>
            <h2 className='text-lg'>the move didn't go through</h2>
            <p className='text-sm text-red-400 text-center'>
              {error ?? 'something went wrong in zafu · nothing was moved'}
            </p>
            <div className='flex gap-2 w-full mt-4'>
              <Button variant='secondary' onClick={onClose} className='flex-1'>
                close
              </Button>
              <Button variant='primary' onClick={() => setStep('review')} className='flex-1'>
                try again
              </Button>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  // Portaled to document.body: rendered inline, the layout root's
  // contain-layout + the scroll area's transform trap this overlay in a
  // lower stacking context, so no z-index can lift it above the bottom
  // tabs - the confirm buttons ended up hidden under the footer.
  return (
    <OverlayPortal>
      <div className='fixed inset-0 z-[60] overflow-y-auto bg-canvas'>{renderContent()}</div>
    </OverlayPortal>
  );
}
