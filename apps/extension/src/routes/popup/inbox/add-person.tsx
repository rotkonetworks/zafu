/**
 * add a person (Cv2Show, Cv2Waiting, Cv2Answered): your card for the next
 * person, as a QR and a link, and what is true about it while you wait.
 * Nothing is made until the card leaves this screen: showing, copying or
 * sharing it makes one fresh relationship and keeps its card as a waiting
 * one (`?room=` opens one you made before). The card's room is read while
 * this is on screen.
 *
 * An answer never becomes the person by itself: each one that arrives is
 * shown with its seal, and the person chooses ("2 answers arrived") and
 * compares the seal before they are saved.
 */

import { Clipped } from '@repo/ui/components/ui/clipped';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@repo/ui/components/ui/button';
import { Input } from '@repo/ui/components/ui/input';
import { Segmented, type SegmentedOption } from '@repo/ui/components/ui/segmented';
import { cn } from '@repo/ui/lib/utils';
import { useStore } from '../../../state';
import { allContactsSelector, normalizeSite } from '../../../state/contacts';
import { QrCode } from '../../../components/qr-code';
import { cardRefOf, fromB64url } from '@repo/wallet/networks/zcash/card-v2';
import { ScreenHeader } from '../../../components/screen-header';
import {
  peopleAsk,
  peopleCall,
  useMyRooms,
  usePeopleSlot,
  useWatchRoom,
} from '../../../people/client';
import { useCardSync, useMyCards } from '../../../people/my-card';
import { pairSeal, readB64Card } from '../../../people/cards';
import type { CardAnswer, PeopleRoom } from '../../../people/vault';
import { requestEgressOptIn } from '../../../net/egress-opt-in';
import { refreshEgress } from '../../../net/egress';
import { setDestinationOptIn } from '../../../net/ledger';
import { PEOPLE_RELAY } from '../../../config/people-relay';
import { useNow } from '../../../hooks/use-now';
import { dayAt, hhmm } from '../../../utils/when';
import { SealCompare } from '../contacts/seal-compare';
import { looksLikeLink, toUri, toWebUri } from '../../../links/router';
import { ShareWays } from './share-ways';
import { WaitingCards } from './waiting-cards';
import { ChainRow, useAddressDraft } from '../contacts/chain-row';
import { allGroups, pendingInvitesOf } from '../contacts/organize';
import { PopupPath, contactPath, threadPath } from '../paths';

/** a card's two links: the zafu.pro one for anyone (and the QR, since a phone camera opens only https) */
/** their link (or raw address) pasted here opens the card or jumps to saving the address */
const TheirLink = ({ onAddress }: { onAddress: (addr: string) => void }) => {
  const navigate = useNavigate();
  const [uri, setUri] = useState('');
  const open = () => {
    const trimmed = uri.trim();
    if (!trimmed) {
      return;
    }
    if (looksLikeLink(trimmed)) {
      navigate(PopupPath.LINK, { state: { uri: trimmed } });
    } else {
      onAddress(trimmed);
    }
  };
  return (
    <form
      className='flex flex-col gap-1.5'
      onSubmit={e => {
        e.preventDefault();
        open();
      }}
    >
      <label htmlFor='their-link' className='text-xs text-fg-muted'>
        or paste their link or address
      </label>
      <div className='flex gap-1.5'>
        <Input
          id='their-link'
          placeholder='zafu.pro/c#… or address'
          value={uri}
          onChange={e => setUri(e.target.value)}
          className='grow font-mono text-xs'
        />
        <Button type='button' variant='secondary' disabled={!uri.trim()} onClick={open}>
          open
        </Button>
      </div>
      <span className='text-[11px] leading-relaxed text-fg-muted'>
        whoever opens the other&apos;s link first starts the chat · the relay sees your ip and when,
        never your words
      </span>
    </form>
  );
};

/** save someone by wallet address, with optional group tag and site */
const SaveAddressPanel = ({ initialAddress = '' }: { initialAddress?: string }) => {
  const navigate = useNavigate();
  const contacts = useStore(allContactsSelector);
  const { addContact, addAddress } = useStore(s => s.contacts);
  const [name, setName] = useState('');
  const [group, setGroup] = useState('');
  const [site, setSite] = useState('');
  const { address, setAddress, chain, pick, refused } = useAddressDraft(initialAddress);
  const existingGroups = allGroups(contacts).slice(0, 6);

  const followLink = (text: string): boolean => {
    if (!looksLikeLink(text)) {
      return false;
    }
    navigate(PopupPath.LINK, { state: { uri: text.trim(), via: 'pasted' } });
    return true;
  };

  const save = async () => {
    if (refused || (address.trim() && !chain)) {
      return;
    }
    const cleanSite = normalizeSite(site);
    const contact = await addContact({
      name: name.trim(),
      ...(group.trim() ? { groups: [group.trim()] } : {}),
      ...(cleanSite ? { sites: [{ site: cleanSite, at: Date.now() }] } : {}),
    });
    if (address.trim() && chain) {
      await addAddress(contact.id, { network: chain, address: address.trim() });
    }
    navigate(contactPath(contact.id), { replace: true });
  };

  return (
    <form
      className='flex flex-col gap-3'
      onSubmit={e => {
        e.preventDefault();
        if (!followLink(address)) {
          void save();
        }
      }}
    >
      <Input
        aria-label='address'
        placeholder='wallet address (or paste a card link)'
        value={address}
        onChange={e => {
          if (!followLink(e.target.value)) {
            setAddress(e.target.value);
          }
        }}
        className='font-mono text-xs'
        autoFocus
      />
      <Input
        aria-label='name'
        placeholder='name'
        value={name}
        onChange={e => setName(e.target.value)}
      />
      <ChainRow chain={chain} onPick={pick} />
      <Input
        aria-label='group'
        placeholder='group tag (optional · poker, work...)'
        value={group}
        onChange={e => setGroup(e.target.value)}
      />
      {existingGroups.length > 0 && (
        <div className='-mt-1 flex flex-wrap gap-1.5'>
          {existingGroups.map(g => (
            <button
              key={g}
              type='button'
              onClick={() => setGroup(g)}
              className='border border-border-soft bg-elev-1 px-2 py-0.5 text-[11px] text-fg-muted hover:bg-elev-2 hover:text-fg-high'
            >
              {g}
            </button>
          ))}
        </div>
      )}
      <Input
        aria-label='site'
        placeholder='site where you know them (optional)'
        value={site}
        onChange={e => setSite(e.target.value)}
      />
      {refused && <span className='text-[11px] text-warn'>{refused}</span>}
      <Button type='submit' disabled={!name.trim() || !!refused || (!!address.trim() && !chain)}>
        save contact
      </Button>
    </form>
  );
};

/** pending invites: outbound waiting cards + pending site introductions */
const PendingPanel = ({
  rooms,
  onShareCard,
}: {
  rooms: readonly PeopleRoom[];
  onShareCard: () => void;
}) => {
  const pending = pendingInvitesOf(rooms);
  const connects = pending.filter(
    (p): p is Extract<typeof p, { kind: 'connect' }> => p.kind === 'connect',
  );
  if (!pending.length) {
    return (
      <div className='flex flex-col items-start gap-3 py-4'>
        <span className='text-[13px] text-fg-muted'>no pending invites right now</span>
        <Button variant='secondary' size='sm' onClick={onShareCard}>
          share your card
        </Button>
      </div>
    );
  }
  return (
    <div className='flex flex-col gap-4'>
      <WaitingCards />
      {connects.length > 0 && (
        <section className='flex flex-col gap-1.5'>
          <h2 className='text-xs tracking-[0.04em] text-fg-muted'>site introductions</h2>
          <div className='flex flex-col divide-y divide-border-soft border border-border-soft bg-elev-1'>
            {connects.map(c => (
              <div key={c.roomId} className='flex h-14 items-center gap-3 px-3'>
                <span
                  className='size-2 shrink-0 animate-pulse bg-zigner-gold motion-reduce:animate-none'
                  aria-hidden='true'
                />
                <span className='flex min-w-0 grow flex-col gap-0.5'>
                  <Clipped className='text-[13px] text-fg-high'>
                    {c.name} · {c.site}
                  </Clipped>
                  <span className='text-[11px] text-fg-muted'>
                    {dayAt(c.at)} · waiting for them to say yes
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

type AddTab = 'card' | 'address' | 'pending';

export const cardUrl = (b64: string) => toWebUri({ kind: 'contact', card: b64 });
export const cardZafuUri = (b64: string) => toUri({ kind: 'contact', card: b64 });

type Fresh = Awaited<ReturnType<ReturnType<typeof useMyCards>['fresh']>>;

const Cue = ({
  live,
  text,
  meta,
  tone,
}: {
  live?: boolean;
  text: string;
  meta?: React.ReactNode;
  tone?: 'warn';
}) => (
  <div className='flex h-9 shrink-0 items-center gap-2.5 border border-border-soft px-3.5'>
    <span
      className={cn(
        'size-2 shrink-0',
        tone === 'warn' ? 'bg-warn' : 'bg-zigner-gold',
        live && 'animate-pulse motion-reduce:animate-none',
      )}
      aria-hidden='true'
    />
    <Clipped className='grow text-xs text-fg'>{text}</Clipped>
    {meta && <span className='shrink-0 text-[11px] text-fg-muted'>{meta}</span>}
  </div>
);

/** what the relay is doing for this card, honestly */
const RelayCue = ({ onAllow }: { onAllow: () => void }) => {
  const slot = usePeopleSlot();
  const turnOn = () => void setDestinationOptIn(PEOPLE_RELAY, 'allowed').then(refreshEgress);
  return slot === 'needs-opt-in' ? (
    <Cue
      tone='warn'
      text='no one can answer until the relay is allowed'
      meta={
        <button type='button' onClick={onAllow} className='text-zigner-gold hover:underline'>
          allow
        </button>
      }
    />
  ) : slot === 'blocked' ? (
    <Cue
      tone='warn'
      text='the relay is off'
      meta={
        <button type='button' onClick={turnOn} className='text-zigner-gold hover:underline'>
          turn on
        </button>
      }
    />
  ) : slot === 'unreachable' || slot === 'offline' ? (
    <Cue tone='warn' text='the relay is not answering' />
  ) : slot === 'checked' ? (
    <Cue text='relay connected' />
  ) : (
    <Cue live text='reaching the relay' />
  );
};

/** the answer you chose is saved: what you call them, then the chat */
const Answered = ({
  contactId,
  at,
  checked,
}: {
  contactId: string;
  at?: number;
  checked?: number;
}) => {
  const navigate = useNavigate();
  const contact = useStore(s =>
    (Array.isArray(s.contacts.contacts) ? s.contacts.contacts : []).find(c => c.id === contactId),
  );
  const updateContact = useStore(s => s.contacts.updateContact);
  const [name, setName] = useState('');
  const address = contact?.addresses.find(a => a.network === 'zcash')?.address;
  return (
    <form
      className='flex flex-col gap-3'
      onSubmit={e => {
        e.preventDefault();
        if (contact && address) {
          void updateContact(contact.id, { name: name.trim() || contact.name }).then(() =>
            navigate(threadPath(address.toLowerCase()), { replace: true }),
          );
        }
      }}
    >
      <Cue text='your card was saved' meta={at ? hhmm(at) : undefined} />
      {!checked && (
        <Cue tone='warn' text='seal not checked · their name and address are their word' />
      )}
      <Input
        aria-label='you call them'
        placeholder={contact?.name && contact.name !== 'someone' ? contact.name : 'you call them'}
        value={name}
        onChange={e => setName(e.target.value)}
        autoFocus
      />
      <Button type='submit' disabled={!address || (!name.trim() && contact?.name === 'someone')}>
        open the chat
      </Button>
    </form>
  );
};

/** one answer, as its row in "2 answers arrived" */
const AnswerRow = ({ a, onPick }: { a: CardAnswer; onPick: () => void }) => {
  const c = readB64Card(a.b64);
  return (
    <button
      type='button'
      onClick={onPick}
      className='flex h-14 items-center gap-3 border-b border-border-soft px-3.5 text-left last:border-0 hover:bg-elev-2'
    >
      <span className='flex min-w-0 grow flex-col gap-0.5'>
        <Clipped className='text-[13px] text-fg-high'>{c?.name || 'someone'}</Clipped>
        <span className='text-[11px] text-fg-muted'>
          {a.via === 'memo' ? 'by memo' : a.sealed ? 'sealed' : 'not sealed'} · {hhmm(a.at)}
        </span>
      </span>
      <span className='i-lucide-chevron-right size-4 shrink-0 text-fg-dim' aria-hidden='true' />
    </button>
  );
};

/**
 * Answers arrived (Cv2Arrived): choose the one who is the person, then
 * compare the seal with them before they are saved. Anyone with the link
 * can answer, so none is taken by itself.
 */
const Arrived = ({ room }: { room: PeopleRoom }) => {
  const [pick, setPick] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mine = readB64Card(room.card?.bytes);
  const list = (room.card?.answers ?? []).flatMap(a => {
    const card = readB64Card(a.b64);
    return card ? [{ a, card }] : [];
  });
  const chosen = list.length === 1 ? list[0] : list.find(x => x.card.key === pick);
  const many = list.length > 1 ? `${list.length} answers arrived` : 'an answer arrived';
  const run = (op: 'card-choose' | 'card-dismiss', checked?: boolean) => {
    if (!chosen) {
      return;
    }
    setBusy(true);
    setFailed(false);
    void peopleCall(op, { roomId: room.id, key: chosen.card.key, checked })
      .then(
        () => setPick(undefined),
        () => setFailed(true),
      )
      .finally(() => setBusy(false));
  };

  if (!chosen) {
    return (
      <div className='flex flex-col gap-3'>
        <Cue text={many} />
        <span className='text-xs text-fg-muted'>
          only one is the person you gave your card to. their seal says which.
        </span>
        <div className='flex flex-col border border-border-soft'>
          {list.map(x => (
            <AnswerRow key={x.card.key} a={x.a} onPick={() => setPick(x.card.key)} />
          ))}
        </div>
      </div>
    );
  }
  const name = chosen.card.name || 'them';
  return (
    <div className='flex flex-col gap-3'>
      <Cue text={many} meta={hhmm(chosen.a.at)} />
      {chosen.a.via !== 'memo' && !chosen.a.sealed && (
        <Cue
          tone='warn'
          text='not sealed · an older zafu sent it, others with the link could read it'
        />
      )}
      <span className='font-display text-lg text-fg-high'>is this {name}</span>
      <SealCompare seal={mine ? pairSeal(mine.key, chosen.card.key) : undefined} />
      <span className='text-center text-xs text-fg-muted'>
        {chosen.card.name ? `${chosen.card.name} sees` : 'they see'} the same seal and words · read
        them out, or hold the screens side by side
      </span>
      {failed && <Cue tone='warn' text='sorry, that did not go through. please try again.' />}
      <div className='flex gap-2'>
        <Button
          variant='secondary'
          className='flex-1'
          disabled={busy}
          onClick={() => run('card-dismiss')}
        >
          they don&apos;t match
        </Button>
        <Button className='flex-1' disabled={busy} onClick={() => run('card-choose', true)}>
          the words match
        </Button>
      </div>
      <div className='flex justify-between text-[11px]'>
        {list.length > 1 ? (
          <button
            type='button'
            className='text-fg-muted hover:text-fg-high'
            onClick={() => setPick(undefined)}
          >
            back to the answers
          </button>
        ) : (
          <span />
        )}
        <button
          type='button'
          disabled={busy}
          className='text-fg-muted hover:text-fg-high'
          onClick={() => run('card-choose', false)}
        >
          check later · chat now
        </button>
      </div>
    </div>
  );
};

export function AddPersonPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const cards = useMyCards();
  const [fresh, setFresh] = useState<Fresh>();
  const roomId = params.get('room') ?? undefined;
  const fromContacts = params.get('from') === 'contacts';
  const backPath = fromContacts ? PopupPath.CONTACTS : PopupPath.INBOX;
  const initialTab = params.get('tab');
  const [tab, setTab] = useState<AddTab>(
    initialTab === 'address' || initialTab === 'pending' ? initialTab : 'card',
  );
  const [prefillAddress, setPrefillAddress] = useState('');
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState<'card' | 'relay'>();
  const now = useNow(30_000);
  const rooms = useMyRooms();
  const room = rooms.find(r => r.id === roomId);
  const card = room?.card;
  const pendingCount = pendingInvitesOf(rooms).length;
  useWatchRoom(card?.state === 'waiting' ? roomId : undefined);
  useCardSync();

  /** keep the card as a waiting one; the relay is asked for here */
  const open = (c: Fresh): Promise<string | undefined> =>
    peopleAsk<{ id: string }>('card-open', {
      card: c.b64,
      contactId: c.contactId,
      gen: c.rel.gen,
      j: c.rel.j,
    }).then(
      r => {
        // the room is in the url: a reload or a second mount never makes another
        setParams({ room: r.id }, { replace: true });
        return r.id;
      },
      () => {
        setFailed('relay');
        return undefined;
      },
    );

  /** the card, made the first time it leaves this screen; one per visit */
  const make = async (): Promise<{ id: string; b64: string } | undefined> => {
    if (roomId) {
      const b64 = card?.bytes ?? fresh?.b64;
      return b64 ? { id: roomId, b64 } : undefined;
    }
    if (making || !cards.ready) {
      return undefined;
    }
    setMaking(true);
    setFailed(undefined);
    try {
      const c = fresh ?? (await cards.fresh());
      setFresh(c);
      const id = await open(c);
      return id ? { id, b64: c.b64 } : undefined;
    } catch {
      setFailed('card');
      return undefined;
    } finally {
      setMaking(false);
    }
  };

  // nothing to share until zafu keeps and watches the card's room
  const bytes = roomId ? (card?.bytes ?? fresh?.b64) : undefined;
  const link = bytes ? cardUrl(bytes) : undefined;
  // the QR carries a short reference (the card waits in its room); links carry the whole card
  const qrLink = bytes ? cardUrl(cardRefOf(fromB64url(bytes)) ?? bytes) : undefined;
  const mark = (id: string, what: 'copied' | 'shared') =>
    void peopleCall('card-mark', { roomId: id, what }).catch(() => undefined);
  /** the card's link in one form, made and marked copied on the way */
  const copied = (form: (b64: string) => string) => async () => {
    const c = await make();
    if (c) {
      mark(c.id, 'copied');
    }
    return c && form(c.b64);
  };
  const share = async () => {
    const c = await make();
    if (c) {
      await navigator.share({ url: cardUrl(c.b64) }).then(
        () => mark(c.id, 'shared'),
        () => undefined,
      );
    }
  };
  const allow = () => void requestEgressOptIn(PEOPLE_RELAY);
  const waitedMin = card
    ? Math.max(0, Math.floor((now - (card.copied ?? card.shared ?? card.shown)) / 60_000))
    : 0;
  const waiting = !card || card.state === 'waiting';
  const arrived = card?.state === 'waiting' && !!card.answers?.length;
  const activeTab: AddTab = roomId ? 'card' : tab;
  const tabOptions: SegmentedOption<AddTab>[] = [
    { value: 'card', label: 'card' },
    { value: 'address', label: 'address' },
    { value: 'pending', label: 'pending', meta: pendingCount || undefined },
  ];

  return (
    <div className='flex min-h-full flex-col'>
      <ScreenHeader
        title={fromContacts ? 'add a friend' : 'start a chat'}
        backPath={backPath}
        meta={
          <span className='text-[11px] text-fg-muted'>
            {activeTab === 'card' ? 'your card' : activeTab}
          </span>
        }
      />
      <main className='flex grow flex-col gap-3 px-4 pb-3 pt-3.5'>
        {!roomId && (
          <Segmented
            label='add friend method'
            value={activeTab}
            onChange={setTab}
            options={tabOptions}
          />
        )}
        {activeTab === 'address' ? (
          <SaveAddressPanel key={prefillAddress} initialAddress={prefillAddress} />
        ) : activeTab === 'pending' ? (
          <PendingPanel rooms={rooms} onShareCard={() => setTab('card')} />
        ) : (
          <>
            {cards.cannot ? (
              <Cue
                tone='warn'
                text='cards need a wallet whose recovery phrase is on this computer'
              />
            ) : arrived && room ? (
              <Arrived room={room} />
            ) : (
              waiting && (
                <>
                  <div className='flex size-[190px] items-center justify-center self-center border border-border-hard bg-[#f6f2e8] p-2.5'>
                    {qrLink ? (
                      <QrCode value={qrLink} size={168} label='your card' ecLevel='L' />
                    ) : (
                      <Button
                        variant='secondary'
                        disabled={making || !cards.ready}
                        onClick={() => void make()}
                      >
                        show your card
                      </Button>
                    )}
                  </div>
                  <ShareWays
                    disabled={making || !cards.ready}
                    ways={[
                      {
                        name: 'for zafu',
                        meta: 'works offline · they paste it into zafu',
                        text: copied(cardZafuUri),
                      },
                      {
                        name: 'for anyone',
                        meta: 'opens zafu.pro, which sees a visit, never the card',
                        text: copied(cardUrl),
                      },
                    ]}
                  />
                  {typeof navigator.share === 'function' && (
                    <Button
                      variant='secondary'
                      disabled={making || !cards.ready}
                      onClick={() => void share()}
                    >
                      <span className='i-lucide-share size-4' aria-hidden='true' />
                      share
                    </Button>
                  )}
                </>
              )
            )}
            {!cards.cannot && !arrived && (
              <TheirLink
                onAddress={addr => {
                  setPrefillAddress(addr);
                  setTab('address');
                }}
              />
            )}
            {cards.cannot || arrived ? null : failed === 'card' ? (
              <Cue
                tone='warn'
                text='sorry, zafu could not make your card. please unlock and try again.'
              />
            ) : failed === 'relay' ? (
              <Cue
                tone='warn'
                text='no one can answer until the relay is allowed'
                meta={
                  <button
                    type='button'
                    onClick={() => void make()}
                    className='text-zigner-gold hover:underline'
                  >
                    allow
                  </button>
                }
              />
            ) : card?.state === 'answered' ? (
              <Answered contactId={card.contactId} at={card.at} checked={card.checked} />
            ) : card?.state === 'cancelled' || card?.state === 'cancelling' ? (
              <Cue tone='warn' text='this card was cancelled' />
            ) : card && (card.copied || card.shared) ? (
              <div className='flex flex-col gap-1'>
                <Cue live text='waiting for an answer' meta={`${waitedMin} min`} />
                <Cue
                  text={
                    card.shared && card.shared > (card.copied ?? 0) ? 'link shared' : 'link copied'
                  }
                  meta={hhmm(Math.max(card.copied ?? 0, card.shared ?? 0))}
                />
                <RelayCue onAllow={allow} />
              </div>
            ) : (
              <Cue
                text={
                  link
                    ? 'ready for the next person'
                    : making
                      ? 'making your card'
                      : 'made when you show, copy or share it'
                }
              />
            )}
          </>
        )}
      </main>
      <footer className='flex shrink-0 gap-2 border-t border-border-soft px-4 pb-4 pt-3'>
        <Button
          variant='secondary'
          className='flex-1'
          onClick={() => navigate(PopupPath.INBOX_SCAN)}
        >
          scan theirs
        </Button>
        <Button
          variant='secondary'
          className='flex-1'
          onClick={() => navigate(backPath, { replace: true })}
        >
          done
        </Button>
      </footer>
    </div>
  );
}

export default AddPersonPage;
