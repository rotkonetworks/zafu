import { storedList } from '@repo/storage-chrome/stored-list';
import { useState, useEffect, useCallback } from 'react';
import { useStore } from '../../../state';
import { signApprovalSelector } from '../../../state/sign-approval';
import { ApprovalScreen } from './approval-screen';
import { ApproveDeny } from './approve-deny';
import { DisplayOriginURL } from '../../../shared/components/display-origin-url';
import { OriginIcon, hostnameOf } from '../../../shared/components/origin-icon';
import { QrCode } from '../../../components/qr-code';
import { Mark } from '@repo/ui/components/ui/mark';
import { Button } from '@repo/ui/components/ui/button';
import { Input } from '@repo/ui/components/ui/input';
import { Segmented, type SegmentedOption } from '@repo/ui/components/ui/segmented';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { Clipped } from '@repo/ui/components/ui/clipped';
import { cn } from '@repo/ui/lib/utils';
import { UserChoice } from '@repo/storage-chrome/records';
import {
  signZid,
  signP256,
  resolveZid,
  getZidIndex,
  setZidIndex,
  type ZidSitePreference,
} from '../../../state/identity';
import { getSiteZidPref, setSiteZidMode } from '../../../state/find-friends';
import { selectEffectiveKeyInfo } from '../../../state/keyring';
import { hexToBytes } from '@noble/hashes/utils';
import { localExtStorage } from '@repo/storage-chrome/local';
import { QrScanner } from '../../../shared/components/qr-scanner';
import { exitApprovalSurface, usePopupNav } from '../../../utils/navigate';
import { useApprovalFixture } from './use-approval-fixture';
import { identityLabel, useIdentity } from '../identity/use-identity';

type SignStep = 'review' | 'password' | 'show-qr' | 'scan-qr' | 'signing';
type IdentityMode = 'site' | 'cross-site';

const MODE_OPTIONS: readonly SegmentedOption<IdentityMode>[] = [
  { value: 'site', label: 'per-site' },
  { value: 'cross-site', label: 'cross-site' },
];

export const SignApproval = () => {
  const navigate = usePopupNav();
  const {
    origin,
    title,
    challengeHex,
    statement,
    algorithm,
    isAirgap,
    zidPubkey,
    setChoice,
    sendResponse,
  } = useStore(signApprovalSelector);
  const keyInfo = useStore(selectEffectiveKeyInfo);
  const getMnemonic = useStore(s => s.keyRing.getMnemonic);
  const checkPassword = useStore(s => s.keyRing.checkPassword);
  const acceptRequest = useStore(s => s.signApproval.acceptRequest);
  const { walletId, zidIndex, pins } = useIdentity();

  useApprovalFixture(!!origin, () => {
    void acceptRequest({
      origin: 'https://zk.poker',
      title: 'zk.poker',
      challengeHex: 'deadbeef'.repeat(4),
      algorithm: 'ed25519',
    });
  });

  const [step, setStep] = useState<SignStep>('review');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [previewAddress, setPreviewAddress] = useState<string | null>(null);
  const [storedPref, setStoredPref] = useState<ZidSitePreference | undefined>();
  const [mode, setMode] = useState<IdentityMode>('site');
  const [pickedGen, setPickedGen] = useState<number>();

  const activeGen = pickedGen ?? zidIndex;
  const knownGens = [...new Set([0, zidIndex, ...pins.map(p => p.index)])].sort((a, b) => a - b);
  const effectivePref: ZidSitePreference = {
    mode,
    rotation: storedPref?.rotation ?? 0,
    identity: storedPref?.identity ?? 'default',
    ...(storedPref?.findFriends !== undefined ? { findFriends: storedPref.findFriends } : {}),
  };
  const modeChanged = (storedPref?.mode ?? 'site') !== mode;
  const personaLabel = identityLabel(activeGen, pins);
  const signingMode = mode === 'cross-site' ? 'cross-site' : `site #${effectivePref.rotation}`;

  // load stored site preference once per origin
  useEffect(() => {
    if (!origin) {
      return;
    }
    void getSiteZidPref(origin).then(resolved => {
      setStoredPref(resolved);
      setMode(resolved?.mode ?? 'site');
    });
  }, [origin]);

  // live preview address for the selected mode and persona generation
  useEffect(() => {
    if (!origin) {
      return;
    }
    let cancelled = false;
    void (async () => {
      if (isAirgap) {
        if (!cancelled) {
          setPreviewAddress(zidPubkey ? 'zid' + zidPubkey.slice(0, 16) : null);
        }
        return;
      }

      if (keyInfo) {
        try {
          const mnemonic = await getMnemonic(keyInfo.id);
          const gen = pickedGen ?? (await getZidIndex());
          const zid = resolveZid(mnemonic, origin, effectivePref, gen);
          if (!cancelled) {
            setPreviewAddress(zid.address);
          }
          return;
        } catch {
          // wallet locked - fall back to share log only when preference has not changed
        }
      }

      if (modeChanged) {
        if (!cancelled) {
          setPreviewAddress(null);
        }
        return;
      }
      const log = await localExtStorage.get('zidShareLog');
      const entries = storedList<NonNullable<typeof log>[number]>(log).filter(
        r => r.sharedWith === origin,
      );
      const latest = entries[entries.length - 1];
      if (!cancelled) {
        setPreviewAddress(latest ? 'zid' + latest.publicKey.slice(0, 16) : null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    keyInfo,
    origin,
    isAirgap,
    zidPubkey,
    mode,
    effectivePref.rotation,
    effectivePref.identity,
    pickedGen,
    modeChanged,
    getMnemonic,
  ]);

  const persistChoice = useCallback(async () => {
    if (!origin) {
      return;
    }
    if (modeChanged || !storedPref) {
      await setSiteZidMode(origin, mode);
    }
    if (pickedGen !== undefined && pickedGen !== zidIndex && walletId) {
      await setZidIndex(pickedGen, walletId);
    }
  }, [origin, modeChanged, storedPref, mode, pickedGen, zidIndex, walletId]);

  // mnemonic: sign after password verification
  const signWithMnemonic = useCallback(async () => {
    if (!keyInfo || !challengeHex || !origin) {
      return;
    }
    setStep('signing');

    try {
      await persistChoice();
      const mnemonic = await getMnemonic(keyInfo.id);
      const challenge = hexToBytes(challengeHex);
      const gen = pickedGen ?? (await getZidIndex());
      const result =
        algorithm === 'es256'
          ? signP256(mnemonic, origin, challenge, effectivePref, gen)
          : signZid(mnemonic, origin, challenge, effectivePref, gen);

      // share log is written by the service worker (sign-request.ts) after popup closes
      setChoice(UserChoice.Approved);
      sendResponse(result);
    } catch (e) {
      console.error('identity signing failed:', e);
      setChoice(UserChoice.Denied);
      sendResponse();
    }
    exitApprovalSurface(navigate);
  }, [
    keyInfo,
    challengeHex,
    origin,
    algorithm,
    effectivePref,
    pickedGen,
    persistChoice,
    getMnemonic,
    setChoice,
    sendResponse,
    navigate,
  ]);

  const handlePasswordSubmit = useCallback(async () => {
    setPasswordError('');
    const valid = await checkPassword(password);
    if (!valid) {
      setPasswordError("that doesn't match · please try again, slowly");
      return;
    }
    await signWithMnemonic();
  }, [password, checkPassword, signWithMnemonic]);

  // zigner: handle scanned QR response
  const handleZidResponse = useCallback(
    (raw: string) => {
      try {
        const resp = JSON.parse(raw);
        if (resp.type !== 'zid-resp' || !resp.signature || !resp.publicKey) {
          throw new Error("zafu couldn't read that answer · please scan again");
        }

        void persistChoice().finally(() => {
          setChoice(UserChoice.Approved);
          sendResponse({ signature: resp.signature, publicKey: resp.publicKey });
          exitApprovalSurface(navigate);
        });
      } catch {
        // invalid QR, keep scanning
      }
    },
    [persistChoice, setChoice, sendResponse, navigate],
  );

  const approve = () => {
    if (isAirgap) {
      setStep('show-qr');
    } else {
      setStep('password');
    }
  };

  const deny = () => {
    setChoice(UserChoice.Denied);
    sendResponse();
    exitApprovalSurface(navigate);
  };

  if (!origin) {
    return null;
  }

  const host = hostnameOf(origin);

  // build challenge QR data for zigner
  const challengeQr = isAirgap
    ? JSON.stringify({
        type: 'zid-sign',
        v: 1,
        challenge: challengeHex,
        identity: effectivePref.identity,
        mode: effectivePref.mode,
        origin,
        rotation: effectivePref.rotation,
        algorithm: algorithm ?? 'ed25519',
        statement: statement ?? '',
      })
    : '';

  return (
    <ApprovalScreen
      header={
        <header className='flex flex-col items-center justify-center gap-2 border-b border-border-soft px-4 py-4'>
          {origin && (
            <div className='flex w-full items-center gap-2'>
              <OriginIcon origin={origin} size={32} />
              <div className='flex min-w-0 flex-col'>
                {title && <Clipped className='text-sm text-fg-high'>{title}</Clipped>}
                <Clipped className='text-xs text-fg-muted' label='site'>
                  <DisplayOriginURL url={new URL(origin)} />
                </Clipped>
              </div>
            </div>
          )}
          {step === 'review' && <Mark variant='seal' size={40} />}
          <h1 className='text-title text-fg-high lowercase tracking-[-0.01em]'>
            {step === 'show-qr'
              ? 'sign with zigner'
              : step === 'scan-qr'
                ? 'scan response'
                : step === 'password'
                  ? 'enter password'
                  : `sign in to ${host}`}
          </h1>
        </header>
      }
      footer={
        step === 'review' ? (
          <ApproveDeny
            approve={approve}
            deny={deny}
            approveLabel={mode === 'cross-site' && modeChanged ? 'upgrade & sign in' : 'sign in'}
            denyLabel='not now'
          />
        ) : undefined
      }
    >
      {/* review step */}
      {step === 'review' && (
        <div className='w-full px-[30px]'>
          <div className='flex flex-col gap-3'>
            {statement && (
              <div className='border border-border-soft p-3 text-xs text-fg'>{statement}</div>
            )}
            {challengeHex && (
              <div className='border border-border-soft p-3'>
                <p className='kicker mb-1'>challenge</p>
                <Clipped head={16} tail={8} label='challenge' className='tabular text-xs text-fg'>
                  {challengeHex}
                </Clipped>
              </div>
            )}
            <div className='flex flex-col gap-1.5'>
              <span className='text-[11px] text-fg-muted'>identity for {host}</span>
              <Segmented
                label='identity scope'
                value={mode}
                onChange={setMode}
                options={MODE_OPTIONS}
              />
            </div>

            {!isAirgap && knownGens.length > 1 && (
              <div className='flex flex-wrap gap-1.5'>
                {knownGens.map(g => (
                  <button
                    key={g}
                    type='button'
                    onClick={() => setPickedGen(g)}
                    className={cn(
                      'border px-2 py-1 text-[11px] transition-colors',
                      activeGen === g
                        ? 'border-zigner-gold bg-zigner-gold/10 text-zigner-gold'
                        : 'border-border-soft bg-elev-1 text-fg-muted hover:text-fg-high',
                    )}
                  >
                    {identityLabel(g, pins)}
                  </button>
                ))}
              </div>
            )}

            <div className='border border-border-soft bg-elev-1 p-3'>
              <p className='kicker mb-1'>
                as {personaLabel} ({signingMode}){isAirgap ? ' - zigner' : ''}
              </p>
              <p className='tabular break-all text-xs text-fg-high'>
                {previewAddress ?? 'derived on sign-in'}
              </p>
            </div>

            {mode === 'cross-site' ? (
              <StatusSlot tone='warn'>
                other cross-site apps in {personaLabel} can tell this is the same identity.
              </StatusSlot>
            ) : (
              <p className='text-xs text-fg-muted'>
                {host} gets its own unlinkable key and learns nothing about your other sites.
              </p>
            )}
            {!isAirgap && (
              <p className='text-xs text-fg-muted'>
                while zafu is unlocked, it signs in here again without asking for 30 days · turn it
                off under identity, in this site&apos;s permissions
              </p>
            )}
          </div>
        </div>
      )}

      {/* password step (mnemonic only) */}
      {step === 'password' && (
        <div className='flex w-full flex-col gap-4 px-[30px]'>
          <Input
            type='password'
            autoFocus
            value={password}
            onChange={e => setPassword(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                void handlePasswordSubmit();
              }
            }}
            placeholder='password'
            variant={passwordError ? 'error' : 'default'}
          />
          {passwordError && <p className='text-xs text-hanko-light'>{passwordError}</p>}
          <div className='flex gap-3'>
            <Button
              variant='secondary'
              className='flex-1'
              onClick={() => {
                setStep('review');
                setPassword('');
                setPasswordError('');
              }}
            >
              back
            </Button>
            <Button
              variant='primary'
              className='flex-1'
              onClick={() => void handlePasswordSubmit()}
            >
              sign
            </Button>
          </div>
        </div>
      )}

      {/* signing spinner */}
      {step === 'signing' && (
        <div className='flex flex-col items-center justify-center gap-3 py-12'>
          <span className='i-ph-circle-notch h-8 w-8 animate-spin text-fg-muted' />
          <p className='text-sm text-fg-muted'>signing...</p>
        </div>
      )}

      {/* show QR step (zigner only) */}
      {step === 'show-qr' && (
        <div className='flex w-full flex-col items-center gap-4 px-[30px]'>
          <QrCode value={challengeQr} size={240} label='zigner sign-challenge QR' />
          <Button variant='primary' className='w-full' onClick={() => setStep('scan-qr')}>
            scan signed response
          </Button>
          <Button variant='quiet' size='sm' onClick={() => setStep('review')}>
            back
          </Button>
        </div>
      )}

      {/* scan QR step (zigner only) */}
      {step === 'scan-qr' && (
        <div className='w-full px-[30px]'>
          <QrScanner
            inline
            title='scan zigner response'
            description='point at the signed response QR on your zigner device'
            onScan={handleZidResponse}
            onClose={() => setStep('show-qr')}
          />
        </div>
      )}
    </ApprovalScreen>
  );
};
