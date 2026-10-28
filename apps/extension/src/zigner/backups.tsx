/**
 * What zigner hands over by animated QR, and the clock it reads back:
 *
 * - ur:zigner-kdbx: its TOTP accounts and passwords as a KeePass file under a
 *   password set on the phone. Saved as a download; KeePassXC opens it.
 * - ur:zigner-totp-vault: the sealed vault, useless without zigner's phrase.
 *   Saved as a download, so the backup lives off the phone.
 * - the clock: zigner is offline, so its TOTP codes drift with its clock.
 */

import { useEffect, useState } from 'react';
import { Button } from '@repo/ui/components/ui/button';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { QrCode } from '../components/qr-code';
import { AnimatedQrScanner } from '../shared/components/animated-qr-scanner';

const SAVE_AS: Record<string, { name: string; said: string }> = {
  'zigner-kdbx': {
    name: 'zigner.kdbx',
    said: 'keepass file saved · open it with keepassxc and the password you set on zigner',
  },
  'zigner-totp-vault': {
    name: 'zigner-vault.ztv',
    said: 'vault backup saved · only zigner with the same phrase opens it',
  },
};

/** the UR body as zigner wraps it: a CBOR byte string; anything else as is */
export const unwrapCborBytes = (b: Uint8Array): Uint8Array => {
  const h = b[0] ?? 0;
  const [len, skip] =
    h >= 0x40 && h <= 0x57
      ? [h - 0x40, 1]
      : h === 0x58
        ? [b[1] ?? -1, 2]
        : h === 0x59
          ? [((b[1] ?? 0) << 8) | (b[2] ?? 0), 3]
          : h === 0x5a
            ? [
                (((b[1] ?? 0) << 24) | ((b[2] ?? 0) << 16) | ((b[3] ?? 0) << 8) | (b[4] ?? 0)) >>>
                  0,
                5,
              ]
            : [-1, 0];
  return len === b.length - skip ? b.slice(skip) : b;
};

const download = (bytes: Uint8Array, name: string) => {
  const url = URL.createObjectURL(
    new Blob([Uint8Array.from(bytes)], { type: 'application/octet-stream' }),
  );
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const ClockQr = () => {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className='flex flex-col items-center gap-2'>
      <QrCode
        value={`zigner-time-v1:${now}`}
        size={200}
        label='this computer’s clock for zigner'
        ecLevel='M'
      />
      <span className='text-[13px] text-fg-muted'>
        zigner → totp → sync clock · {new Date(now * 1000).toISOString().slice(11, 19)} utc
      </span>
    </div>
  );
};

export const ZignerExchange = () => {
  const [mode, setMode] = useState<'clock' | 'receive'>();
  const [said, setSaid] = useState<string>();
  const [error, setError] = useState<string>();

  return (
    <div className='flex flex-col gap-3 border-t border-border-soft pt-4'>
      <h2 className='text-[11px] tracking-[0.06em] text-fg-muted'>totp and passwords on zigner</h2>
      <div className='flex gap-2'>
        <Button
          variant='secondary'
          className='flex-1'
          onClick={() => setMode(m => (m === 'clock' ? undefined : 'clock'))}
        >
          clock for zigner
        </Button>
        <Button
          variant='secondary'
          className='flex-1'
          onClick={() => {
            setSaid(undefined);
            setError(undefined);
            setMode('receive');
          }}
        >
          receive a backup
        </Button>
      </div>
      {mode === 'clock' && <ClockQr />}
      {mode === 'receive' && (
        <AnimatedQrScanner
          inline
          title='zigner backup'
          onComplete={(bytes, urType) => {
            setMode(undefined);
            const to = SAVE_AS[urType];
            if (!to) {
              setError(`that QR is a ${urType}, not a zigner backup`);
              return;
            }
            download(unwrapCborBytes(bytes), to.name);
            setSaid(to.said);
          }}
          onError={e => {
            setMode(undefined);
            setError(e);
          }}
          onClose={() => setMode(undefined)}
        />
      )}
      {said && (
        <StatusSlot tone='gold' icon='i-ph-check'>
          {said}
        </StatusSlot>
      )}
      {error && (
        <StatusSlot tone='danger' icon='i-ph-warning'>
          {error}
        </StatusSlot>
      )}
    </div>
  );
};
