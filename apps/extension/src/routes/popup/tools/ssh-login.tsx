/**
 * ssh login, approved on zigner: the `ssh2fa login` waiting on this computer,
 * as a QR for zigner, then zigner's answer back to it. The CLI made the keys
 * and loads the certificates; an answer only certifies those keys, so it is
 * worthless to anyone else who sees it.
 */

import { useEffect, useState } from 'react';
import { Button } from '@repo/ui/components/ui/button';
import { Row, RowGroup } from '@repo/ui/components/ui/row';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { QrCode } from '../../../components/qr-code';
import { QrScanner } from '../../../shared/components/qr-scanner';
import {
  approveLogin,
  hasSshBridge,
  humanTtl,
  isApproval,
  parseCertRequest,
  pendingLogins,
  requestSshBridge,
  type PendingLogin,
} from '../../../zigner/ssh-bridge';
import { SettingsScreen } from '../settings/settings-screen';
import { PopupPath } from '../paths';

type Step =
  | { kind: 'grant' }
  | { kind: 'list'; logins: PendingLogin[] }
  | { kind: 'show'; login: PendingLogin }
  | { kind: 'scan'; login: PendingLogin }
  | { kind: 'sending' }
  | { kind: 'done'; summary: string };

export const SshLoginPage = () => {
  const [step, setStep] = useState<Step>();
  const [error, setError] = useState<string>();

  const refresh = () => {
    setError(undefined);
    pendingLogins().then(
      logins =>
        setStep(
          logins.length === 1 ? { kind: 'show', login: logins[0]! } : { kind: 'list', logins },
        ),
      (e: unknown) => {
        setStep({ kind: 'list', logins: [] });
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  };

  useEffect(() => {
    void hasSshBridge().then(ok => (ok ? refresh() : setStep({ kind: 'grant' })));
  }, []);

  const send = (login: PendingLogin, line: string) => {
    if (!isApproval(line)) {
      setError("that isn't zigner's ssh approval");
      return;
    }
    setStep({ kind: 'sending' });
    approveLogin(login.id, line).then(
      summary => setStep({ kind: 'done', summary }),
      (e: unknown) => {
        setStep({ kind: 'show', login });
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  };

  return (
    <SettingsScreen title='ssh login' backPath={PopupPath.TOOLS}>
      <div className='flex flex-col items-center gap-4'>
        {step?.kind === 'grant' && (
          <>
            <span className='text-sm text-fg'>
              zafu talks to the <code>ssh2fa</code> program on this computer, never to a server.
              chrome asks once.
            </span>
            <Button
              className='w-full'
              onClick={() =>
                void requestSshBridge().then(ok => (ok ? refresh() : setError('not allowed')))
              }
            >
              allow
            </Button>
          </>
        )}

        {step?.kind === 'list' && (
          <>
            {step.logins.length === 0 ? (
              <span className='text-sm text-fg'>
                nothing waiting · run <code>ssh2fa login</code> in a terminal
              </span>
            ) : (
              <RowGroup>
                {step.logins.map(l => {
                  const r = parseCertRequest(l.request);
                  return (
                    <Row
                      key={l.id}
                      type='value'
                      label={r ? `${r.user} → ${r.origin}` : `login ${l.id}`}
                      value={r ? humanTtl(r.ttl) : undefined}
                      onPress={() => setStep({ kind: 'show', login: l })}
                    />
                  );
                })}
              </RowGroup>
            )}
            <Button variant='secondary' className='w-full' onClick={refresh}>
              check again
            </Button>
          </>
        )}

        {step?.kind === 'show' && (
          <Request login={step.login} onScan={() => setStep({ kind: 'scan', login: step.login })} />
        )}

        {step?.kind === 'scan' && (
          <QrScanner
            inline
            title="zigner's approval"
            onScan={line => send(step.login, line)}
            onError={setError}
            onClose={() => setStep({ kind: 'show', login: step.login })}
          />
        )}

        {step?.kind === 'sending' && <span className='text-sm text-fg'>sending to ssh2fa…</span>}

        {step?.kind === 'done' && (
          <>
            <StatusSlot tone='gold' icon='i-ph-check'>
              <span className='whitespace-pre-line'>{step.summary}</span>
            </StatusSlot>
            <span className='text-label text-fg-dim'>back in the terminal, ssh as usual</span>
          </>
        )}

        {error && (
          <StatusSlot tone='danger' icon='i-ph-warning'>
            {error}
          </StatusSlot>
        )}
      </div>
    </SettingsScreen>
  );
};

const Request = ({ login, onScan }: { login: PendingLogin; onScan: () => void }) => {
  const r = parseCertRequest(login.request);
  return (
    <>
      <QrCode value={login.request} size={260} label='ssh login request for zigner' ecLevel='M' />
      {r && (
        <span className='text-center text-[13px] text-fg-high'>
          {r.user} → {r.origin} as {r.principals.join(', ')} for {humanTtl(r.ttl)}
        </span>
      )}
      <span className='text-[13px] text-fg-muted'>
        scan this with zigner, check it, approve there
      </span>
      <Button className='w-full' onClick={onScan}>
        scan zigner's approval
      </Button>
    </>
  );
};
