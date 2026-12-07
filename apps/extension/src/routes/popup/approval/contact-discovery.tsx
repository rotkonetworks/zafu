/**
 * Private-contact-discovery consent popup.
 *
 * Opened by external apps via `zafu_request_contact_discovery`: the app asked
 * the USER to show it which friends are here (ReqDiscover.dc.html). The
 * answer is for THIS site only, and it says the one cost straight: friends
 * here will see you are online. The relay it uses is the wallet's own (the
 * app cannot choose it), listed under "everything zafu talks to".
 *
 * On approve/deny it reports the decision to the service worker over the
 * internal callback `zafu_contact_discovery_approval_result`; closing the
 * window without deciding is handled worker-side as a cancellation.
 */

import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApprovalScreen } from './approval-screen';
import { ApproveDeny } from './approve-deny';
import { DisplayOriginURL } from '../../../shared/components/display-origin-url';
import { OriginIcon, hostnameOf } from '../../../shared/components/origin-icon';
import { Mark } from '@repo/ui/components/ui/mark';
import { Clipped } from '@repo/ui/components/ui/clipped';
import { Segmented, type SegmentedOption } from '@repo/ui/components/ui/segmented';
import { useStore } from '../../../state';
import { allContactsSelector, isMutual } from '../../../state/contacts';
import { selectEffectiveKeyInfo } from '../../../state/keyring';
import { isDiscoverableOn, type PresencePolicy } from '../../../state/contact-discovery';
import { getSiteZidPref, setSiteVisibility, setSiteZidMode } from '../../../state/find-friends';
import type { OnlineVisibility } from '../../../state/identity';
import { allGroups } from '../contacts/organize';

// `new URL()` throws on a malformed string; the `app` query param is only
// truthiness-checked upstream, so parse defensively and fall back to the raw text.
const SafeOriginURL = ({ origin }: { origin: string }) => {
  let url: URL | undefined;
  try {
    url = new URL(origin);
  } catch {
    url = undefined;
  }
  return url ? <DisplayOriginURL url={url} /> : <span className='break-all'>{origin}</span>;
};

const MODE_OPTIONS: readonly SegmentedOption<'site' | 'cross-site'>[] = [
  { value: 'site', label: 'per-site' },
  { value: 'cross-site', label: 'cross-site' },
];

export const ContactDiscoveryApproval = () => {
  const [params] = useSearchParams();
  const origin = params.get('app') || '';
  const requestId = params.get('requestId') || '';
  // the site's own host, never its page title: a title is whatever the page says
  const host = origin ? hostnameOf(origin) : 'this site';
  const contacts = useStore(allContactsSelector);
  const walletId = useStore(selectEffectiveKeyInfo)?.id;
  const [mode, setMode] = useState<'site' | 'cross-site'>('site');
  const [visibility, setVisibility] = useState<OnlineVisibility>('friends');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const knownGroups = allGroups(contacts);

  useEffect(() => {
    if (!origin) {
      return;
    }
    void getSiteZidPref(origin).then(pref => {
      setMode(pref?.mode ?? 'site');
      if (pref?.visibility && pref.visibility !== 'off') {
        setVisibility(pref.visibility);
      }
      if (pref?.visibilityGroups?.length) {
        setSelectedGroups(pref.visibilityGroups);
      }
    });
  }, [origin]);

  const policy: PresencePolicy = {
    visibility,
    ...(visibility === 'groups' ? { groups: selectedGroups } : {}),
  };
  const discoverable = contacts.filter(
    c => isMutual(c, walletId) && isDiscoverableOn(c, origin, policy),
  ).length;
  const visOptions: SegmentedOption<OnlineVisibility>[] = [
    { value: 'pinned', label: 'pinned only' },
    ...(knownGroups.length ? [{ value: 'groups' as const, label: 'groups' }] : []),
    { value: 'friends', label: 'all friends' },
  ];

  const respond = async (approved: boolean) => {
    // Await before closing (see passkey.tsx): window.close() tears this popup
    // down synchronously and can race the send, dropping it unanswered.
    try {
      if (approved && origin) {
        await setSiteZidMode(origin, mode);
        await setSiteVisibility(
          origin,
          visibility,
          visibility === 'groups' ? selectedGroups : undefined,
        );
      }
      await chrome.runtime.sendMessage({
        type: 'zafu_contact_discovery_approval_result',
        requestId,
        result: { approved },
      });
    } catch {
      // service worker unreachable or reloaded - closing is all we can do
    }
    window.close();
  };

  return (
    <ApprovalScreen
      header={
        <header className='flex flex-col items-center justify-center gap-2 border-b border-border-soft px-4 py-4'>
          <div className='flex w-full items-center gap-2'>
            {!!origin && <OriginIcon origin={origin} size={32} />}
            <div className='flex min-w-0 flex-col'>
              <Clipped className='text-sm text-fg-high' label='site'>
                {host}
              </Clipped>
              {origin && (
                <Clipped className='text-xs text-fg-muted' label='site'>
                  <SafeOriginURL origin={origin} /> · find friends
                </Clipped>
              )}
            </div>
          </div>
          <Mark variant='seal' size={40} />
          <h1 className='text-title text-fg-high lowercase tracking-[-0.01em]'>
            show {host} which friends are here?
          </h1>
        </header>
      }
      footer={
        <ApproveDeny
          approve={() => respond(true)}
          deny={() => respond(false)}
          approveLabel='show friends'
        />
      }
    >
      <div className='w-full px-[30px]'>
        <div className='flex flex-col gap-3 text-xs text-fg-muted'>
          <div className='flex flex-col gap-1.5'>
            <span className='text-[11px] text-fg-muted'>who can see you online on {host}</span>
            <Segmented
              label='online visibility'
              value={visibility}
              onChange={setVisibility}
              options={visOptions}
            />
            {visibility === 'groups' && knownGroups.length > 0 && (
              <div className='flex flex-wrap gap-1.5 pt-0.5'>
                {knownGroups.map(g => {
                  const on = selectedGroups.includes(g);
                  return (
                    <button
                      key={g}
                      type='button'
                      onClick={() =>
                        setSelectedGroups(prev =>
                          prev.includes(g) ? prev.filter(x => x !== g) : [...prev, g],
                        )
                      }
                      className={`border px-2 py-0.5 text-[11px] ${
                        on
                          ? 'border-zigner-gold bg-zigner-gold/10 text-zigner-gold'
                          : 'border-border-soft bg-elev-1 text-fg-muted'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className='border border-border-soft bg-elev-1 px-3 py-2 text-fg'>
            {discoverable > 0
              ? `${discoverable} mutual ${discoverable === 1 ? 'friend' : 'friends'} can see you online here`
              : visibility === 'pinned'
                ? 'no pinned mutual friends yet'
                : visibility === 'groups'
                  ? 'pick a group with mutual friends'
                  : 'no mutual cards yet · exchange cards in contacts so friends can find you'}
          </div>
          <div className='flex flex-col gap-1.5'>
            <span className='text-[11px] text-fg-muted'>identity for {host}</span>
            <Segmented
              label='identity scope'
              value={mode}
              onChange={setMode}
              options={MODE_OPTIONS}
            />
          </div>
          <div className='flex flex-col gap-1.5'>
            <p>only selected friends who also use {host}</p>
            <p>never your whole contact list · relay sees 64 padded entries</p>
            <p>friends here will see you are online while this tab is open</p>
          </div>
        </div>
      </div>
    </ApprovalScreen>
  );
};
