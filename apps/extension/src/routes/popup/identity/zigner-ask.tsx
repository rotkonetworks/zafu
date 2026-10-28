/**
 * One zigner round for a password: zafu's request as a QR (site, login,
 * length, version, and a one-time key), then zigner's answer, which only
 * that key opens. zigner derives with the same scheme as a hot zafu, so the
 * password is the one this screen would make from the same phrase.
 */

import { useState } from 'react';
import { buildPassRequest, openPassResponse, type PassAnswer, type PassQuery } from '@zafu/zid';
import { Button } from '@repo/ui/components/ui/button';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { QrCode } from '../../../components/qr-code';
import { QrScanner } from '../../../shared/components/qr-scanner';

export const ZignerAsk = ({
  query,
  onAnswer,
}: {
  query: PassQuery;
  onAnswer: (a: PassAnswer) => void;
}) => {
  // one request per sheet: its secret lives only here and dies with it
  const [req] = useState(() => buildPassRequest(query));
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string>();

  const read = (line: string) => {
    try {
      onAnswer(openPassResponse(req, line));
      req.secret.fill(0);
    } catch (e) {
      setScanning(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className='flex flex-col items-center gap-3'>
      {scanning ? (
        <QrScanner
          inline
          title="zigner's answer"
          onScan={read}
          onError={setError}
          onClose={() => setScanning(false)}
        />
      ) : (
        <>
          <QrCode value={req.text} size={240} label='password request for zigner' ecLevel='M' />
          <span className='text-[13px] text-fg-high'>
            {query.site}
            {query.login ? ` · ${query.login}` : ''} · {query.length} · version {query.rotation + 1}
          </span>
          <span className='text-[13px] text-fg-muted'>scan with zigner, check the site, send</span>
          <Button className='w-full' onClick={() => setScanning(true)}>
            scan zigner's answer
          </Button>
        </>
      )}
      {error && (
        <StatusSlot tone='danger' icon='i-ph-warning'>
          {error}
        </StatusSlot>
      )}
    </div>
  );
};
