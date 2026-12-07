/**
 * contacts: Steam-style organized friend book. Pinned favorites, friends,
 * saved addresses, custom groups, identities, and sites, with pending invites
 * surfaced at the top and quick actions per row.
 */

import { Clipped } from '@repo/ui/components/ui/clipped';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@repo/ui/components/ui/button';
import { Input } from '@repo/ui/components/ui/input';
import { Segmented, type SegmentedOption } from '@repo/ui/components/ui/segmented';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { ZidSeal } from '@repo/ui/components/ui/zid-seal';
import { cn } from '@repo/ui/lib/utils';
import { useStore } from '../../../state';
import { allContactsSelector, type Contact } from '../../../state/contacts';
import { ScreenHeader } from '../../../components/screen-header';
import { PopupPath, contactPath, threadPath } from '../paths';
import { sourceLine } from './seal';
import { looksLikeLink } from '../../../links/router';
import { scannedAddress } from '../send/scanned-address';
import { QrScanner } from '../../../shared/components/qr-scanner';
import { ChainRow, useAddressDraft } from './chain-row';
import { isRealAddress } from '../../../addresses/kind';
import { useMyRooms } from '../../../people/client';
import { dayAt } from '../../../utils/when';
import { identityLabel, useIdentity } from '../identity/use-identity';
import {
  contactSites,
  filterContacts,
  groupContactsIntoSections,
  pendingInvitesOf,
  type GroupByMode,
} from './organize';
import { IdentitiesSheet } from './identities-sheet';
import { OnlineStatusSheet, visibilityLabel } from './online-status-sheet';
import { useSendTo } from './use-send-to';
import { getOnlineVisibility, setOnlineVisibility } from '../../../state/find-friends';
import type { PresencePolicy } from '../../../state/contact-discovery';

/**
 * a contact's line under the name: whether friends on sites can find each
 * other (you hold each other's cards), or only an address is known. Said
 * calmly: address only is not a fault, it just cannot be found.
 */
export const contactStatus = (c: Contact): { line: string; warn?: boolean } =>
  c.zid && c.pairKa
    ? c.rel
      ? { line: sourceLine(c) ?? 'from a card · can be found' }
      : { line: 'from a card · send them yours' }
    : c.zid || c.card
      ? { line: 'from an older card · ask for their new one' }
      : { line: 'address only · ask for their card' };

const MODES: readonly SegmentedOption<GroupByMode>[] = [
  { value: 'people', label: 'people' },
  { value: 'groups', label: 'groups' },
  { value: 'identities', label: 'identities' },
  { value: 'sites', label: 'sites' },
];

/** add someone by address or link (kept exported for legacy callers) */
export const AddContactSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const navigate = useNavigate();
  const { addContact, addAddress } = useStore(s => s.contacts);
  const [name, setName] = useState('');
  const { address, setAddress, chain, pick, refused } = useAddressDraft();
  const [scanning, setScanning] = useState(false);
  const [scanRefused, setScanRefused] = useState<string>();
  const follow = (text: string, via: 'pasted' | 'scanned'): boolean => {
    if (!looksLikeLink(text)) {
      return false;
    }
    onClose();
    navigate(PopupPath.LINK, { state: { uri: text.trim(), via } });
    return true;
  };
  const save = async () => {
    if (scanRefused || refused || (address.trim() && !chain)) {
      return;
    }
    const contact = await addContact({ name: name.trim() });
    if (address.trim() && chain) {
      await addAddress(contact.id, { network: chain, address: address.trim() });
    }
    onClose();
    navigate(contactPath(contact.id));
  };
  return (
    <>
      <Sheet open={open && !scanning} onOpenChange={o => !o && onClose()} title='add someone'>
        <Button variant='secondary' onClick={() => setScanning(true)}>
          <span className='i-lucide-scan-line size-4' aria-hidden='true' />
          scan their card
        </Button>
        <form
          className='flex flex-col gap-3'
          onSubmit={e => {
            e.preventDefault();
            if (!follow(address, 'pasted')) {
              void save();
            }
          }}
        >
          <Input
            aria-label='address'
            placeholder='their card link, or an address'
            value={address}
            onChange={e => {
              setScanRefused(undefined);
              if (!follow(e.target.value, 'pasted')) {
                setAddress(e.target.value);
              }
            }}
            className='font-mono text-xs'
          />
          <Input
            aria-label='name'
            placeholder='name'
            value={name}
            onChange={e => setName(e.target.value)}
          />
          <ChainRow chain={chain} onPick={pick} />
          {(scanRefused ?? refused) && (
            <span className='text-[11px] text-warn'>{scanRefused ?? refused}</span>
          )}
          <Button type='submit' disabled={!name.trim() || !!refused || !!scanRefused}>
            save
          </Button>
        </form>
      </Sheet>
      {open && scanning && (
        <QrScanner
          title='scan their card'
          onScan={data => {
            setScanning(false);
            if (!follow(data, 'scanned')) {
              const scanned = scannedAddress(data);
              setScanRefused(scanned.refused);
              setAddress(scanned.address);
            }
          }}
          onClose={() => setScanning(false)}
        />
      )}
    </>
  );
};

const rowSubtitle = (
  c: Contact,
  mode: GroupByMode,
  sectionId: string,
): { line: string; warn?: boolean } => {
  if (mode === 'sites' && sectionId.startsWith('site:') && sectionId !== 'site:direct') {
    const site = sectionId.slice('site:'.length);
    const match = contactSites(c).find(s => s.site === site);
    if (match) {
      const detail = [match.name, match.handle].filter(Boolean).join(' · ');
      if (detail) {
        return { line: match.introduced ? `${detail} · introduced` : detail };
      }
    }
  }
  const base = contactStatus(c);
  return c.discoveryHidden && c.rel && c.pairKa && c.zid
    ? { ...base, line: `${base.line} · hidden on sites` }
    : base;
};

const rowBadge = (
  c: Contact,
  mode: GroupByMode,
  pins: ReturnType<typeof useIdentity>['pins'],
): string | undefined => {
  if (mode !== 'identities' && c.rel && c.rel.gen > 0) {
    return identityLabel(c.rel.gen, pins);
  }
  if (mode === 'people' && c.groups?.length) {
    return c.groups[0];
  }
  return undefined;
};

export function ContactsPage() {
  const navigate = useNavigate();
  const contacts = useStore(allContactsSelector);
  const toggleFavorite = useStore(s => s.contacts.toggleFavorite);
  const { walletId, pins } = useIdentity();
  const sendTo = useSendTo();
  const rooms = useMyRooms();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<GroupByMode>('people');
  const [identityFilter, setIdentityFilter] = useState<number>();
  const [identitiesOpen, setIdentitiesOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [onlinePolicy, setOnlinePolicy] = useState<PresencePolicy>({ visibility: 'friends' });

  useEffect(() => {
    void getOnlineVisibility()
      .then(setOnlinePolicy)
      .catch(() => undefined);
  }, []);

  const openId = params.get('open');
  const addParam = params.get('add');
  useEffect(() => {
    if (openId) {
      navigate(contactPath(openId), { replace: true });
    } else if (addParam === '1') {
      setParams({}, { replace: true });
      navigate(`${PopupPath.INBOX_ADD}?from=contacts`);
    }
  }, [openId, addParam, params, navigate, setParams]);

  const pending = pendingInvitesOf(rooms);
  const filtered = filterContacts(contacts, { query, identityGen: identityFilter });
  const sections = groupContactsIntoSections(filtered, mode, { walletId, pins });
  const empty = contacts.length === 0;
  const hasFilter = !!query.trim() || identityFilter !== undefined;

  return (
    <div className='flex min-h-full flex-col'>
      <ScreenHeader
        title='contacts'
        backPath={PopupPath.INBOX}
        meta={
          <div className='flex items-center gap-1.5'>
            <button
              type='button'
              aria-label='identities and sites'
              onClick={() => setIdentitiesOpen(true)}
              className='flex h-8 items-center gap-1 border border-border-soft bg-elev-1 px-2 text-xs text-fg-muted hover:bg-elev-2 hover:text-fg-high'
            >
              <span className='i-lucide-globe size-3.5' aria-hidden='true' />
              sites
            </button>
            <button
              type='button'
              aria-label='add friend'
              data-preload={PopupPath.INBOX_ADD}
              onClick={() => navigate(`${PopupPath.INBOX_ADD}?from=contacts`)}
              className='h-8 border border-border-soft bg-elev-1 px-2.5 text-xs text-zigner-gold hover:bg-elev-2'
            >
              add
            </button>
          </div>
        }
      />

      <div className='flex flex-col gap-3 px-4 py-3.5'>
        <button
          type='button'
          aria-label='online visibility'
          onClick={() => setStatusOpen(true)}
          className='flex h-9 items-center gap-2.5 border border-border-soft bg-elev-1 px-3 text-left transition-colors hover:bg-elev-2'
        >
          <span
            className={cn(
              'size-2 shrink-0',
              onlinePolicy.visibility === 'off' ? 'bg-fg-dim' : 'bg-zigner-gold',
            )}
            aria-hidden='true'
          />
          <Clipped className='grow text-xs text-fg-high'>{visibilityLabel(onlinePolicy)}</Clipped>
          <span className='shrink-0 text-[11px] text-fg-muted'>visibility</span>
        </button>

        {(!empty || pending.length > 0) && (
          <Input
            aria-label='search contacts'
            placeholder='search name, tag, site, address'
            value={query}
            onChange={e => setQuery(e.target.value)}
            className='h-10'
          />
        )}

        {!empty && (
          <Segmented label='organize contacts' value={mode} onChange={setMode} options={MODES} />
        )}

        {identityFilter !== undefined && (
          <div className='flex items-center justify-between border border-border-soft bg-elev-1 px-3 py-1.5 text-xs'>
            <span className='text-fg-muted'>
              identity: <span className='text-fg-high'>{identityLabel(identityFilter, pins)}</span>
            </span>
            <button
              type='button'
              onClick={() => setIdentityFilter(undefined)}
              className='text-zigner-gold hover:underline'
            >
              clear
            </button>
          </div>
        )}

        {pending.length > 0 && !hasFilter && (
          <section className='flex flex-col gap-1.5'>
            <div className='flex items-baseline justify-between'>
              <h2 className='text-xs tracking-[0.04em] text-fg-muted'>
                pending · {pending.length}
              </h2>
              <button
                type='button'
                onClick={() => navigate(`${PopupPath.INBOX_ADD}?from=contacts&tab=pending`)}
                className='text-xs text-zigner-gold hover:underline'
              >
                manage
              </button>
            </div>
            <div className='flex flex-col divide-y divide-border-soft border border-border-soft bg-elev-1'>
              {pending.map(p =>
                p.kind === 'card' ? (
                  <button
                    key={p.roomId}
                    type='button'
                    disabled={p.cancelling}
                    onClick={() =>
                      navigate(
                        `${PopupPath.INBOX_ADD}?room=${encodeURIComponent(p.roomId)}&from=contacts`,
                      )
                    }
                    className='flex h-13 items-center gap-3 px-3 text-left transition-colors hover:bg-elev-2'
                  >
                    <span
                      className={cn(
                        'size-2 shrink-0',
                        p.cancelling
                          ? 'bg-warn'
                          : 'animate-pulse bg-zigner-gold motion-reduce:animate-none',
                      )}
                      aria-hidden='true'
                    />
                    <span className='flex min-w-0 grow flex-col gap-0.5'>
                      <Clipped className='text-[13px] text-fg-high'>{p.title}</Clipped>
                      <span className='text-[11px] text-fg-muted'>
                        {dayAt(p.at)} · {p.answers > 0 ? 'tap to review' : 'waiting'}
                      </span>
                    </span>
                    <span
                      className='i-lucide-chevron-right size-3.5 shrink-0 text-fg-dim'
                      aria-hidden='true'
                    />
                  </button>
                ) : (
                  <div key={p.roomId} className='flex h-13 items-center gap-3 px-3 text-left'>
                    <span
                      className='size-2 shrink-0 animate-pulse bg-zigner-gold motion-reduce:animate-none'
                      aria-hidden='true'
                    />
                    <span className='flex min-w-0 grow flex-col gap-0.5'>
                      <Clipped className='text-[13px] text-fg-high'>
                        {p.name} · {p.site}
                      </Clipped>
                      <span className='text-[11px] text-fg-muted'>
                        {dayAt(p.at)} · waiting for them to say yes
                      </span>
                    </span>
                  </div>
                ),
              )}
            </div>
          </section>
        )}

        {sections.length > 0 ? (
          <div className='flex flex-col gap-3.5'>
            {sections.map(section => (
              <section key={section.id} className='flex flex-col gap-1.5'>
                <h2 className='text-xs tracking-[0.04em] text-fg-muted'>
                  {section.title} · {section.contacts.length}
                </h2>
                <div className='flex flex-col divide-y divide-border-soft border border-border-soft bg-elev-1'>
                  {section.contacts.map(c => {
                    const status = rowSubtitle(c, mode, section.id);
                    const badge = rowBadge(c, mode, pins);
                    const usable = c.addresses.filter(isRealAddress).find(a => sendTo(a));
                    const pay = sendTo(usable);
                    return (
                      <div
                        key={`${section.id}:${c.id}`}
                        className='flex h-14 items-center gap-1.5 pr-1.5 transition-colors hover:bg-elev-2'
                      >
                        <button
                          type='button'
                          data-preload={contactPath(c.id)}
                          onClick={() => navigate(contactPath(c.id))}
                          className='flex h-full min-w-0 grow items-center gap-3 pl-3 text-left'
                        >
                          <ZidSeal hex={c.zid} size={c.zid ? 26 : 28} />
                          <span className='flex min-w-0 grow flex-col gap-[3px]'>
                            <span className='flex items-center gap-1.5'>
                              <Clipped className='text-sm text-fg-high'>{c.name}</Clipped>
                              {badge && (
                                <span className='shrink-0 border border-border-soft px-1 text-[10px] text-fg-muted'>
                                  {badge}
                                </span>
                              )}
                            </span>
                            <Clipped
                              className={`text-[11px] ${status.warn ? 'text-warn' : 'text-fg-muted'}`}
                            >
                              {status.line}
                            </Clipped>
                          </span>
                        </button>
                        <div className='flex shrink-0 items-center gap-0.5'>
                          <button
                            type='button'
                            aria-label={c.favorite ? `unpin ${c.name}` : `pin ${c.name}`}
                            onClick={() => void toggleFavorite(c.id)}
                            className={cn(
                              'flex size-7 items-center justify-center transition-colors hover:bg-elev-1',
                              c.favorite ? 'text-zigner-gold' : 'text-fg-dim hover:text-fg-high',
                            )}
                          >
                            <span className='i-lucide-star size-3.5' aria-hidden='true' />
                          </button>
                          {usable && (
                            <button
                              type='button'
                              aria-label={`message ${c.name}`}
                              onClick={() => navigate(threadPath(usable.address.toLowerCase()))}
                              className='flex size-7 items-center justify-center text-fg-dim transition-colors hover:bg-elev-1 hover:text-fg-high'
                            >
                              <span
                                className='i-lucide-message-square size-3.5'
                                aria-hidden='true'
                              />
                            </button>
                          )}
                          {pay && (
                            <button
                              type='button'
                              aria-label={`pay ${c.name}`}
                              onClick={pay}
                              className='flex size-7 items-center justify-center text-fg-dim transition-colors hover:bg-elev-1 hover:text-zigner-gold'
                            >
                              <span
                                className='i-lucide-arrow-up-right size-3.5'
                                aria-hidden='true'
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className='flex flex-col items-start gap-3 py-4'>
            <span className='text-[13px] text-fg-muted'>
              {empty ? 'no one saved yet' : 'no one matches'}
            </span>
            {empty ? (
              <div className='flex gap-2'>
                <Button size='sm' onClick={() => navigate(`${PopupPath.INBOX_ADD}?from=contacts`)}>
                  add a friend
                </Button>
                <Button
                  variant='secondary'
                  size='sm'
                  onClick={() => navigate(`${PopupPath.INBOX_ADD}?from=contacts&tab=address`)}
                >
                  save an address
                </Button>
              </div>
            ) : (
              hasFilter && (
                <Button
                  variant='secondary'
                  size='sm'
                  onClick={() => {
                    setQuery('');
                    setIdentityFilter(undefined);
                  }}
                >
                  clear filter
                </Button>
              )
            )}
          </div>
        )}
      </div>

      <IdentitiesSheet
        open={identitiesOpen}
        onClose={() => setIdentitiesOpen(false)}
        onFilterIdentity={gen => {
          setIdentityFilter(gen);
          setMode('people');
        }}
        onViewSites={() => {
          setIdentityFilter(undefined);
          setMode('sites');
        }}
      />
      <OnlineStatusSheet
        key={`status-${statusOpen}`}
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        policy={onlinePolicy}
        onSave={async (visibility, groups) => {
          await setOnlineVisibility(visibility, groups);
          setOnlinePolicy({ visibility, ...(groups?.length ? { groups } : {}) });
        }}
      />
    </div>
  );
}

export default ContactsPage;
