/**
 * Zcash multi-output transaction approval: a site (poker escrow) asks to
 * send one or more outputs. Presentation only - what is approved, signed
 * and returned is the outputs the site sent, unchanged. Walks the same
 * review / sending / done / stopped steps as every other send, on the
 * shared send-ui primitives, with the site's monogram and host shown the
 * way every other approval shows them.
 */

import { estimateMultiSendFeeZat } from '../../../workers/ironwood-multi-send';
import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Sensitive } from '../../../components/sensitive';
import { OriginIcon, hostnameOf } from '../../../shared/components/origin-icon';
import { ApproveDeny } from './approve-deny';
import { ScreenHeader } from '../../../components/screen-header';
import {
  Main,
  Facts,
  Figure,
  PrivacyLine,
  Done,
  Sending,
  Stopped,
  isTransparentAddress,
  type Fact,
} from '../send/send-ui';
import { STAGES, type SendProgress } from '../send/send-stage';
import { RowGroup } from '@repo/ui/components/ui/row';
import { useStore } from '../../../state';
import { selectEffectiveKeyInfo, selectGetVaultUnlock } from '../../../state/keyring';
import { selectZcashIsMainnet } from '../../../state/wallets';
import { activeAccountIndex, activeZcashStoreId } from '../../../state/pockets';
import {
  buildMultiSendTxInWorker,
  buildSendTxInWorker,
  stopBuildInWorker,
} from '../../../state/keyring/network-worker';
import { isBuildStopped } from '../../../workers/build-abort';
import type { SendingNote } from '../send/send-ui';
import { Clipped } from '@repo/ui/components/ui/clipped';
import { selectZcashEndpoint } from '../../../state/networks';
import { useZcashWorkerSync } from '../../../hooks/zcash-sync';
import { isNotCaughtUp, syncProgress } from '../../../workers/caught-up';

interface Output {
  address: string;
  amount: number;
  memo?: string;
}

type Status =
  | { at: 'review' }
  | { at: 'signing'; since: number; steps: SendProgress[]; completed: number }
  | { at: 'done'; txids: string[] }
  | { at: 'error'; message: string; notCaughtUp?: boolean };

const fmtZec = (zat: number) => (zat / 1e8).toFixed(4);

/** this output's own progress, stripped of its "output N: " prefix so it
 * reads against send-stage's per-stage regexes like a single send does */
const outputSteps = (steps: readonly SendProgress[], index: number): SendProgress[] =>
  steps.reduce<SendProgress[]>((acc, s) => {
    const m = /^output (\d+):\s*(.*)$/.exec(s.step);
    if (!m) {
      acc.push(s);
    } else if (Number(m[1]) - 1 === index) {
      acc.push({ step: m[2]!, detail: s.detail });
    }
    return acc;
  }, []);

export function ZcashSendApproval() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState<Status>({ at: 'review' });
  const [outputs, setOutputs] = useState<Output[]>([]);
  const resultSentRef = useRef(false);
  // the build in the worker, stoppable until its first broadcast
  const buildKeyRef = useRef<string | null>(null);
  const [note, setNote] = useState<Exclude<SendingNote, 'slow'>>('leave');
  const { workerSyncHeight, workerChainHeight } = useZcashWorkerSync();

  // closing this window cancels a build that has not broadcast: it is killed,
  // never left running for an app that is no longer waiting on it
  useEffect(() => {
    const onHide = () => {
      const key = buildKeyRef.current;
      if (key) {
        void stopBuildInWorker('zcash', key);
      }
    };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);

  const app = params.get('app') || '';
  const requestId = params.get('requestId') || '';

  const selectedKeyInfo = useStore(selectEffectiveKeyInfo);
  const getVaultUnlock = useStore(selectGetVaultUnlock);
  const zidecarUrl = useStore(selectZcashEndpoint);
  // the seed wallet's own chain (this is a mnemonic wallet), not that of whichever
  // zcashWallets entry is active - after a dapp DKG join that is the new multisig vault
  const mainnet = useStore(selectZcashIsMainnet);
  const storeId = useStore(activeZcashStoreId);
  const pocketAccount = useStore(activeAccountIndex);

  useEffect(() => {
    try {
      const parsed = JSON.parse(decodeURIComponent(params.get('outputsJson') || '[]')) as Output[];
      setOutputs(
        parsed.filter(
          o =>
            o.address &&
            typeof o.address === 'string' &&
            typeof o.amount === 'number' &&
            o.amount > 0 &&
            (o.memo === undefined || typeof o.memo === 'string'),
        ),
      );
    } catch {
      setOutputs([]);
    }
  }, []);

  useEffect(() => {
    if (status.at !== 'signing') {
      return;
    }
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { step: string; detail?: string };
      setStatus(cur => {
        if (cur.at !== 'signing') {
          return cur;
        }
        const steps = [...cur.steps, detail];
        const match = /^output (\d+): complete/i.exec(detail.step);
        return match ? { ...cur, steps, completed: Number(match[1]) } : { ...cur, steps };
      });
    };
    window.addEventListener('zcash-send-progress', handler);
    return () => window.removeEventListener('zcash-send-progress', handler);
  }, [status.at]);

  // zafu's own estimate for one ironwood transaction (NU6.3 on), never the
  // site's number: the worker prices the real fee when it builds
  const totalFeeZat = estimateMultiSendFeeZat(outputs.map(o => o.address));
  const totalOutputZat = outputs.reduce((s, o) => s + o.amount, 0);

  const sendResult = (result: unknown) => {
    if (resultSentRef.current) {
      return;
    }
    resultSentRef.current = true;
    void chrome.runtime.sendMessage({ type: 'zafu_zcash_send_result', requestId, result });
    setTimeout(() => window.close(), 500);
  };

  const deny = () => {
    sendResult({ success: false, denied: true });
  };

  const approve = async () => {
    if (!selectedKeyInfo) {
      setStatus({
        at: 'error',
        message: 'no wallet selected - open zafu and select a wallet first',
      });
      return;
    }
    if (selectedKeyInfo.type !== 'mnemonic') {
      setStatus({
        at: 'error',
        message:
          'multi-output send requires a mnemonic (hot) wallet - zigner/watch-only not supported',
      });
      return;
    }
    if (outputs.length === 0) {
      setStatus({ at: 'error', message: 'no valid outputs' });
      return;
    }

    setStatus({ at: 'signing', since: Date.now(), steps: [], completed: 0 });
    setNote('leave');
    const key = crypto.randomUUID();
    buildKeyRef.current = key;
    try {
      const vault = await getVaultUnlock(selectedKeyInfo.id);
      const workerOutputs = outputs.map(o => ({
        address: o.address.trim(),
        amount: String(o.amount),
        memo: o.memo,
      }));
      if (workerOutputs.length === 1) {
        // one output (an escrow deposit) goes through the wallet's own send,
        // which spends from the live pool - ironwood from NU6.3 on. Several
        // outputs go through the multi-output send: from NU6.3 on, one
        // ironwood transaction paying all of them.
        const [only] = workerOutputs;
        const single = await buildSendTxInWorker(
          'zcash',
          storeId ?? selectedKeyInfo.id,
          zidecarUrl,
          only!.address,
          only!.amount,
          only!.memo ?? '',
          pocketAccount,
          mainnet,
          vault,
          key,
        );
        if (!('txid' in single)) {
          throw new Error('the send was not signed');
        }
        buildKeyRef.current = null;
        setStatus({ at: 'done', txids: [single.txid] });
        sendResult({ success: true, txid: single.txid, txids: [single.txid], fees: [single.fee] });
        return;
      }
      const result = await buildMultiSendTxInWorker(
        'zcash',
        storeId ?? selectedKeyInfo.id,
        zidecarUrl,
        workerOutputs,
        pocketAccount,
        mainnet,
        vault,
        key,
      );
      buildKeyRef.current = null;
      setStatus({ at: 'done', txids: result.txids });
      // from NU6.3 on one ironwood transaction pays every output: name it
      // `txid` too, as the one-output send does
      sendResult({
        success: true,
        ...(result.txids.length === 1 ? { txid: result.txids[0] } : {}),
        txids: result.txids,
        fees: result.fees,
      });
    } catch (e: unknown) {
      buildKeyRef.current = null;
      if (isBuildStopped(e)) {
        // stopped here: back to the request, which can still be approved or denied
        setStatus({ at: 'review' });
        return;
      }
      setStatus({
        at: 'error',
        message: e instanceof Error ? e.message : String(e),
        notCaughtUp: isNotCaughtUp(e),
      });
    }
  };

  /** stop this send: nothing has left yet, or the worker says it is on its way */
  const stop = async () => {
    const key = buildKeyRef.current;
    if (!key) {
      return;
    }
    setNote('stopping');
    if ((await stopBuildInWorker('zcash', key)) === 'committed') {
      setNote('on-its-way');
    }
  };

  const host = hostnameOf(app);
  const sending = (
    <>
      send <Sensitive>{fmtZec(totalOutputZat)} zec</Sensitive>
      {outputs.length > 1 && ` across ${outputs.length} payments`} to {host}
    </>
  );

  if (status.at === 'signing') {
    const index = Math.min(status.completed, outputs.length - 1);
    // one transaction per output (before NU6.3) reports "output N: ..." steps
    const perOutput = status.steps.some(p => /^output \d+:/.test(p.step));
    return (
      <Sending
        meta={
          outputs.length === 1
            ? host
            : perOutput
              ? `payment ${index + 1}/${outputs.length}`
              : `${outputs.length} payments`
        }
        stages={STAGES.zcash}
        steps={outputSteps(status.steps, index)}
        floor={0}
        since={status.since}
        hot
        note={note}
        // stoppable only before the first payment is broadcast
        onStop={
          note !== 'on-its-way' &&
          status.completed === 0 &&
          !status.steps.some(p => p.step.includes('broadcasting'))
            ? () => void stop()
            : undefined
        }
        onClose={() => window.close()}
      />
    );
  }

  if (status.at === 'done') {
    return (
      <Done
        line={sending}
        txHash={status.txids[0]}
        note={status.txids.length > 1 && `${status.txids.length} transactions sent`}
        onDone={() => window.close()}
      />
    );
  }

  if (status.at === 'error') {
    return (
      <Stopped
        sending={sending}
        error={status.message}
        sync={status.notCaughtUp ? syncProgress(workerSyncHeight, workerChainHeight) : undefined}
        onCancel={deny}
        onRetry={() => setStatus({ at: 'review' })}
      />
    );
  }

  const rows: Fact[] =
    outputs.length === 1
      ? [
          [
            'to',
            <Clipped key='to' head={6} tail={5} label='address'>
              {outputs[0]!.address}
            </Clipped>,
          ],
          ...(outputs[0]!.memo ? ([['memo', outputs[0]!.memo]] as Fact[]) : []),
          ['network fee', <Sensitive key='fee'>~{fmtZec(totalFeeZat)} zec</Sensitive>],
        ]
      : [
          ['payments', `${outputs.length}`],
          ['network fee', <Sensitive key='fee'>~{fmtZec(totalFeeZat)} zec</Sensitive>],
        ];

  return (
    <div className='flex h-full min-h-0 flex-col bg-canvas'>
      <ScreenHeader title='review' backPath={false} meta='zcash' />
      <div className='flex shrink-0 items-center gap-2 border-b border-border-soft px-4 py-3'>
        <OriginIcon origin={app} size={28} />
        <Clipped className='text-sm text-fg-high' label='site'>
          {host}
        </Clipped>
      </div>
      <Main className='gap-[22px] pt-6'>
        <p className='text-xs text-fg-muted'>
          {host} is asking you to send this. once sent, it can&apos;t be undone.
        </p>
        <div className='flex flex-col items-center gap-1.5 pb-1 pt-2'>
          <span className='text-xs text-fg-muted'>you send</span>
          <Figure amount={fmtZec(totalOutputZat)} unit='zec' />
        </div>
        <Facts rows={rows} />
        {outputs.length > 1 && (
          <RowGroup>
            {outputs.map((o, i) => (
              <div key={i} className='flex flex-col gap-1 px-3.5 py-2.5'>
                <div className='flex items-center justify-between gap-2'>
                  <span className='flex items-center gap-1.5 text-xs text-fg-muted'>
                    payment {i + 1}
                    <span
                      className={
                        isTransparentAddress(o.address)
                          ? 'bg-warn/10 px-1 py-0.5 text-[10px] text-warn lowercase'
                          : 'bg-success/10 px-1 py-0.5 text-[10px] text-success lowercase'
                      }
                    >
                      {isTransparentAddress(o.address) ? 'transparent' : 'shielded'}
                    </span>
                  </span>
                  <span className='text-[13px] text-network-accent'>
                    <Sensitive>{fmtZec(o.amount)} zec</Sensitive>
                  </span>
                </div>
                <Clipped head={6} tail={5} label='address' className='text-[11px] text-fg-muted'>
                  {o.address}
                </Clipped>
                {o.memo && (
                  <p className='text-[11px] text-fg break-words whitespace-pre-wrap'>{o.memo}</p>
                )}
              </div>
            ))}
          </RowGroup>
        )}
        <PrivacyLine>
          {outputs.some(o => isTransparentAddress(o.address))
            ? 'transparent outputs are public · shielded ones stay private'
            : 'shielded · amount and memo stay private'}
        </PrivacyLine>
      </Main>
      <ApproveDeny approve={() => void approve()} deny={deny} approveLabel='send' wait={3} />
    </div>
  );
}
