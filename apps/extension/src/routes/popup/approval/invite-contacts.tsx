/**
 * A site asks to invite people you pick (zafu_invite_contacts): an enclave
 * owner adding family. The invite goes into each one's private room, said as
 * from the site; the site learns how many, never who. Only people you share
 * a private room with can be picked: that room is how the invite travels.
 */

import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clipped } from '@repo/ui/components/ui/clipped';
import { useStore } from '../../../state';
import { allContactsSelector } from '../../../state/contacts';
import { selectEffectiveKeyInfo } from '../../../state/keyring';
import { reachablePeople } from '../../../people/protocol';
import { usePeople } from '../../../people/client';
import { OriginIcon, hostnameOf } from '../../../shared/components/origin-icon';
import { ContactChooser } from '../contacts/contact-chooser';
import { ApprovalScreen } from './approval-screen';
import { ApproveDeny } from './approve-deny';

export const InviteContactsApproval = () => {
  const [params] = useSearchParams();
  const origin = params.get('app') || '';
  const text = params.get('text') || '';
  const link = origin + (params.get('path') || '');
  const max = Number(params.get('max')) || 1;
  const requestId = params.get('requestId') || '';
  const host = origin ? hostnameOf(origin) : 'this site';

  const ids = reachablePeople(
    usePeople().rooms,
    useStore(s => selectEffectiveKeyInfo(s)?.id),
  );
  const reachable = useStore(allContactsSelector).filter(c => ids.has(c.id));
  const [chosen, setChosen] = useState(() => new Set<string>());

  // await before closing: window.close() can drop the send (see passkey.tsx)
  const answer = async (picked?: string[]) => {
    try {
      await chrome.runtime.sendMessage({
        type: 'zafu_invite_contacts_result',
        requestId,
        ids: picked,
      });
    } catch {
      // the service worker went away: closing is all that is left
    }
    window.close();
  };

  return (
    <ApprovalScreen
      header={
        <header className='flex flex-col gap-2 border-b border-border-soft px-4 py-4'>
          <div className='flex w-full items-center gap-2'>
            {!!origin && <OriginIcon origin={origin} size={32} />}
            <Clipped className='text-sm text-fg-high' label='site'>
              {host}
            </Clipped>
          </div>
          <h1 className='text-title text-fg-high lowercase tracking-[-0.01em]'>
            invite people from your contacts?
          </h1>
          <p className='break-words text-sm text-fg-high'>{text}</p>
          <Clipped className='text-xs text-fg-muted' label='link'>
            {link}
          </Clipped>
          <p className='text-xs text-fg-muted'>
            it goes to their private room, as from {host} · {host} learns only how many
          </p>
        </header>
      }
      footer={
        <ApproveDeny
          approve={chosen.size ? () => void answer([...chosen]) : undefined}
          deny={() => void answer()}
          approveLabel={chosen.size ? `invite ${chosen.size}` : 'invite'}
          denyLabel='not now'
        />
      }
    >
      <ContactChooser
        contacts={reachable}
        chosen={chosen}
        max={max}
        onChange={setChosen}
        none='no one to invite yet · people you share a private room with show here'
      />
    </ApprovalScreen>
  );
};
