/**
 * NU8 Bonsai PQ transparent send flow (`pq -> pq`), supporting BOTH:
 * - Hot wallet (mnemonic sealed in vault; signed inside zcash-worker)
 * - Zigner cold storage (builds unsigned ZIP 374 PCZT v3, wraps in Zigner
 *   module envelope `[0x53][0x04][0x03]`, displays animated UR QR, scans
 *   Zigner's signed PCZT v3 response, verifies SHA-256 digest, combines/extracts
 *   v7 tx, and broadcasts).
 */

import { useState } from 'react';
import { Button } from '@repo/ui/components/ui/button';
import { Input } from '@repo/ui/components/ui/input';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { ScreenHeader } from '../../../components/screen-header';
import { AnimatedQrDisplay } from '../../../shared/components/animated-qr-display';
import { AnimatedQrScanner } from '../../../shared/components/animated-qr-scanner';
import { useStore } from '../../../state';
import { selectZcashEndpoint } from '../../../state/networks';
import { selectEffectiveKeyInfo, selectGetVaultUnlock } from '../../../state/keyring';
import { selectActiveZcashWallet } from '../../../state/wallets';
import {
  broadcastRawTxInWorker,
  buildPqToIronwoodPcztInWorker,
  buildPqToIronwoodSendInWorker,
  buildPqToPqPcztInWorker,
  buildPqToPqSendInWorker,
  combineAndExtractV7PcztInWorker,
} from '../../../state/keyring/network-worker';
import { usePasswordGate } from '../../../hooks/password-gate';
import { zcashAddressOf } from '../../../addresses/kind';
import {
  parsePreludeSinglePcztResponse,
  ZIGNER_PCZT_SIGNED_UR_TYPE,
} from './zcash-send-cbor-helpers';

const hexToBytes = (hex: string): Uint8Array => {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
};

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

const wrapZignerPcztV3Envelope = (pcztHex: string): Uint8Array => {
  const raw = hexToBytes(pcztHex);
  const out = new Uint8Array(3 + raw.length);
  out[0] = 0x53;
  out[1] = 0x04;
  out[2] = 0x03;
  out.set(raw, 3);
  return out;
};

type Step = 'form' | 'building' | 'sign' | 'scan' | 'done' | 'error';

export function PqTransparentSend({
  onClose,
  accountIndex,
  mainnet,
  prefillRecipient,
  prefillAmount,
}: {
  onClose: () => void;
  accountIndex: number;
  mainnet: boolean;
  prefillRecipient?: string;
  prefillAmount?: string;
}) {
  const serverUrl = useStore(selectZcashEndpoint);
  const keyInfo = useStore(selectEffectiveKeyInfo);
  const activeWallet = useStore(selectActiveZcashWallet);
  const getVaultUnlock = useStore(selectGetVaultUnlock);
  const { requestAuth, PasswordModal } = usePasswordGate();

  const [recipient, setRecipient] = useState(prefillRecipient ?? '');
  const [amount, setAmount] = useState(prefillAmount ?? '');
  const [memo, setMemo] = useState('');
  const [step, setStep] = useState<Step>('form');
  const [error, setError] = useState<string | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const [retainedPcztHex, setRetainedPcztHex] = useState<string | null>(null);
  const [envelopeHex, setEnvelopeHex] = useState<string | null>(null);

  const isColdZigner = keyInfo?.type !== 'mnemonic';
  const parsedDest = zcashAddressOf(recipient);
  const isPqDest = parsedDest?.pq === true && parsedDest.mainnet === mainnet;
  const isShieldedDest = parsedDest?.pool === 'shielded' && parsedDest.mainnet === mainnet;
  const validDest = isPqDest || isShieldedDest;

  const parseAmountZat = (): bigint | null => {
    const trimmed = amount.trim();
    if (!trimmed) {
      return null;
    }
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n <= 0) {
      return null;
    }
    return BigInt(Math.round(n * 1e8));
  };

  const handleSubmit = async () => {
    setError(null);
    const zat = parseAmountZat();
    if (!validDest) {
      setError(
        mainnet
          ? 'enter a valid mainnet pq transparent (tu1…) or shielded (u1…) address'
          : 'enter a valid testnet pq transparent (tutest1…) or shielded (utest1…) address',
      );
      return;
    }
    if (!zat || zat <= 0n) {
      setError('enter a positive amount in zec');
      return;
    }
    try {
      if (isColdZigner) {
        const pkHex = activeWallet?.bonsaiPubkey;
        if (!pkHex) {
          setError('re-scan your updated zigner (v0.20+) to export your bonsai pq public key');
          return;
        }
        setStep('building');
        const pair = isShieldedDest
          ? await buildPqToIronwoodPcztInWorker({
              bonsaiPublicKeyHex: pkHex,
              serverUrl,
              recipientAddress: recipient.trim(),
              amountZat: String(zat),
              memo: memo.trim() || undefined,
              mainnet,
            })
          : await buildPqToPqPcztInWorker({
              bonsaiPublicKeyHex: pkHex,
              serverUrl,
              recipientPqAddress: recipient.trim(),
              amountZat: String(zat),
              mainnet,
            });
        setRetainedPcztHex(pair.retained_pczt_hex);
        const env = wrapZignerPcztV3Envelope(pair.pczt_hex);
        setEnvelopeHex(bytesToHex(env));
        setStep('sign');
        return;
      }

      if (!keyInfo) {
        setError('no active wallet');
        return;
      }
      const ok = await requestAuth();
      if (!ok) {
        return;
      }
      const vault = await getVaultUnlock(keyInfo.id);
      setStep('building');
      const built = isShieldedDest
        ? await buildPqToIronwoodSendInWorker({
            vault,
            accountIndex,
            serverUrl,
            recipientAddress: recipient.trim(),
            amountZat: String(zat),
            memo: memo.trim() || undefined,
            mainnet,
          })
        : await buildPqToPqSendInWorker({
            vault,
            accountIndex,
            serverUrl,
            recipientPqAddress: recipient.trim(),
            amountZat: String(zat),
            mainnet,
          });
      const br = await broadcastRawTxInWorker(serverUrl, built.tx_hex);
      setTxid(br.txid || built.txid);
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStep('error');
    }
  };

  const handleScannedSignedPczt = async (bytes: Uint8Array) => {
    try {
      if (!retainedPcztHex) {
        throw new Error('missing retained pczt v3');
      }
      setStep('building');
      const { signedPczt, digest } = parsePreludeSinglePcztResponse(bytes);
      const copy = new Uint8Array(signedPczt);
      const actualDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', copy));
      if (actualDigest.length !== digest.length || actualDigest.some((b, i) => b !== digest[i])) {
        throw new Error('signed pczt v3 integrity digest mismatch');
      }
      const { tx_hex } = await combineAndExtractV7PcztInWorker(
        retainedPcztHex,
        bytesToHex(signedPczt),
      );
      const br = await broadcastRawTxInWorker(serverUrl, tx_hex);
      setTxid(br.txid || 'broadcast');
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStep('error');
    }
  };

  return (
    <div className='flex h-full flex-col'>
      {PasswordModal}
      <ScreenHeader title='send · pq transparent' onBack={onClose} />
      <div className='flex flex-1 flex-col gap-4 p-4'>
        {step === 'form' && (
          <>
            <StatusSlot icon='i-lucide-shield-check'>
              <span className='text-fg-high'>nu8 bonsai pq transparent</span>
              <span>
                {isColdZigner
                  ? 'cold-storage mode: zigner signs this pczt v3 offline.'
                  : 'send to pq transparent (tu1…) or shielded ironwood (u1…).'}
              </span>
            </StatusSlot>
            <label className='flex flex-col gap-1 text-xs text-fg-muted'>
              recipient ({mainnet ? 'tu1… or u1…' : 'tutest1… or utest1…'})
              <Input
                value={recipient}
                onChange={e => setRecipient(e.target.value)}
                placeholder={mainnet ? 'tu1… or u1…' : 'tutest1… or utest1…'}
              />
            </label>
            <label className='flex flex-col gap-1 text-xs text-fg-muted'>
              amount (zec)
              <Input
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder='0.01'
                inputMode='decimal'
              />
            </label>
            {isShieldedDest && (
              <label className='flex flex-col gap-1 text-xs text-fg-muted'>
                memo (optional, shielded recipient)
                <Input
                  value={memo}
                  onChange={e => setMemo(e.target.value)}
                  placeholder='optional encrypted memo'
                />
              </label>
            )}
            {error && <StatusSlot tone='danger'>{error}</StatusSlot>}
            <Button
              variant='primary'
              className='mt-auto w-full'
              onClick={() => void handleSubmit()}
            >
              {isColdZigner
                ? 'build pczt v3 for zigner'
                : isShieldedDest
                  ? 'send pq → ironwood'
                  : 'send pq transparent'}
            </Button>
          </>
        )}

        {step === 'building' && (
          <div className='flex flex-1 items-center justify-center text-sm text-fg-muted'>
            building v7 pq transaction…
          </div>
        )}

        {step === 'sign' && envelopeHex && (
          <div className='flex flex-1 flex-col gap-3'>
            <p className='text-xs text-fg-muted'>
              scan this animated ur qr with zigner (v0.20+) to sign with your bonsai pq cold-storage
              key:
            </p>
            <AnimatedQrDisplay data={hexToBytes(envelopeHex)} urType='zigner-module' />
            <Button variant='primary' className='mt-auto w-full' onClick={() => setStep('scan')}>
              scan signed response
            </Button>
          </div>
        )}

        {step === 'scan' && (
          <AnimatedQrScanner
            inline
            urTypeFilter={ZIGNER_PCZT_SIGNED_UR_TYPE}
            onComplete={bytes => void handleScannedSignedPczt(bytes)}
            onClose={() => setStep('sign')}
          />
        )}

        {step === 'done' && (
          <div className='flex flex-1 flex-col gap-4'>
            <StatusSlot icon='i-ph-check-circle'>
              <span className='text-fg-high'>sent</span>
              <span className='break-all font-mono text-xs'>{txid}</span>
            </StatusSlot>
            <Button variant='primary' className='mt-auto w-full' onClick={onClose}>
              done
            </Button>
          </div>
        )}

        {step === 'error' && (
          <div className='flex flex-1 flex-col gap-4'>
            <StatusSlot tone='danger'>{error ?? 'transaction failed'}</StatusSlot>
            <Button variant='secondary' className='mt-auto w-full' onClick={() => setStep('form')}>
              try again
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
