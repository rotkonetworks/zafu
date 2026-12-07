/**
 * one contact (Contact.dc.html): their seal and name, pin, message and pay,
 * addresses, cross-site identities and handles, groups, notes, per-contact
 * discovery controls, seal verification, and merge.
 */

import { Clipped } from '@repo/ui/components/ui/clipped';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@repo/ui/components/ui/button';
import { CopyButton } from '@repo/ui/components/ui/copy-button';
import { Input } from '@repo/ui/components/ui/input';
import { Row, RowGroup } from '@repo/ui/components/ui/row';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { ZidSeal } from '@repo/ui/components/ui/zid-seal';
import { cn } from '@repo/ui/lib/utils';
import { useStore } from '../../../state';
import {
  allContactsSelector,
  isMutual,
  normalizeSite,
  type Contact,
  type ContactAddress,
} from '../../../state/contacts';
import { useShareCard } from '../../../hooks/use-share-card';
import { ScreenHeader } from '../../../components/screen-header';
import { PopupPath, contactPath, sealPath, threadPath } from '../paths';
import { shortAddress } from '../inbox/threads';
import { contactStatus } from '.';
import {
  addressLabel,
  effectiveNetwork,
  isRealAddress,
  type AddressChain,
} from '../../../addresses/kind';
import { ChainRow, useAddressDraft } from './chain-row';
import { uncheckedLine } from './seal';
import { peopleCall, useMyRooms } from '../../../people/client';
import { pairId } from '../../../people/protocol';
import { identityLabel, useIdentity } from '../identity/use-identity';
import { useSites } from '../identity/site-list';
import { contactSites, type LinkedSite } from './organize';
import { useSendTo } from './use-send-to';
import {
  AddSiteSheet,
  GroupsSheet,
  MergeContactSheet,
  PerSiteDiscoverySheet,
  SiteDetailSheet,
} from './contact-sheets';

type Open =
  | { kind: 'address'; address: ContactAddress }
  | { kind: 'site-detail'; entry: LinkedSite }
  | {
      kind:
        | 'add'
        | 'rename'
        | 'notes'
        | 'website'
        | 'groups'
        | 'add-site'
        | 'per-site-discovery'
        | 'merge'
        | 'seal'
        | 'remove';
    };

const TextSheet = ({
  title,
  placeholder,
  initial = '',
  action,
  allowEmpty = false,
  open,
  onClose,
  onSave,
}: {
  title: string;
  placeholder: string;
  initial?: string;
  action: string;
  allowEmpty?: boolean;
  open: boolean;
  onClose: () => void;
  /** resolves a refusal to show in place, or nothing when saved */
  onSave: (value: string) => Promise<string | void>;
}) => {
  const [value, setValue] = useState(initial);
  const [refusal, setRefusal] = useState<string>();
  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()} title={title}>
      <form
        className='flex flex-col gap-3'
        onSubmit={e => {
          e.preventDefault();
          void onSave(value.trim()).then(r => (r ? setRefusal(r) : onClose()));
        }}
      >
        <Input
          aria-label={placeholder}
          placeholder={placeholder}
          value={value}
          onChange={e => {
            setValue(e.target.value);
            setRefusal(undefined);
          }}
          autoFocus
        />
        {refusal && <span className='text-[11px] text-warn'>{refusal}</span>}
        <Button type='submit' disabled={!allowEmpty && !value.trim()}>
          {action}
        </Button>
      </form>
    </Sheet>
  );
};

/** an address on any chain: read from the address, or picked in the chain row */
const AddAddressSheet = ({
  open,
  onClose,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (network: AddressChain, address: string) => Promise<unknown>;
}) => {
  const { address, setAddress, chain, pick, refused } = useAddressDraft();
  const ready = !!address.trim() && !!chain && !refused;
  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()} title='add an address'>
      <form
        className='flex flex-col gap-3'
        onSubmit={e => {
          e.preventDefault();
          if (ready) {
            void onSave(chain, address.trim()).then(onClose);
          }
        }}
      >
        <Input
          aria-label='address'
          placeholder='an address'
          value={address}
          onChange={e => setAddress(e.target.value)}
          className='font-mono text-xs'
          autoFocus
        />
        <ChainRow chain={chain} onPick={pick} />
        {refused && <span className='text-[11px] text-warn'>{refused}</span>}
        <Button type='submit' disabled={!ready}>
          add
        </Button>
      </form>
    </Sheet>
  );
};

const ContactView = ({ contact }: { contact: Contact }) => {
  const navigate = useNavigate();
  const sendTo = useSendTo();
  const shareCard = useShareCard();
  const allContacts = useStore(allContactsSelector);
  const { updateContact, toggleFavorite, addAddress, removeAddress, removeContact, mergeContacts } =
    useStore(s => s.contacts);
  const { walletId, pins } = useIdentity();
  const { sites: connectedSites } = useSites();
  const [open, setOpen] = useState<Open>();
  const [shareFailed, setShareFailed] = useState(false);
  const close = () => setOpen(undefined);
  const status = contactStatus(contact);
  const usable = contact.addresses.filter(isRealAddress).find(a => sendTo(a));
  const pay = sendTo(usable);
  const hasZcash = contact.addresses.some(a => effectiveNetwork(a) === 'zcash');
  const mutual = isMutual(contact, walletId);
  const linkedSites = contactSites(contact);
  const others = allContacts.filter(c => c.id !== contact.id);
  const discoverySites = connectedSites.filter(s => s.pref.findFriends === true);
  const blockedSites = new Set((contact.discoveryBlockedSites ?? []).map(normalizeSite));
  const allowedSiteCount = discoverySites.filter(
    s => !blockedSites.has(normalizeSite(s.origin)),
  ).length;

  return (
    <div className='flex flex-col gap-4 px-4 py-[18px]'>
      <div className='flex items-start gap-4'>
        <ZidSeal hex={contact.zid} size={66} />
        <span className='flex min-w-0 grow flex-col gap-1'>
          <div className='flex items-center gap-2'>
            <Clipped className='font-display text-[22px] text-fg-high'>{contact.name}</Clipped>
            <button
              type='button'
              aria-label={contact.favorite ? `unpin ${contact.name}` : `pin ${contact.name}`}
              onClick={() => void toggleFavorite(contact.id)}
              className={cn(
                'flex size-7 shrink-0 items-center justify-center border border-border-soft bg-elev-1 transition-colors hover:bg-elev-2',
                contact.favorite ? 'text-zigner-gold' : 'text-fg-dim hover:text-fg-high',
              )}
            >
              <span className='i-lucide-star size-3.5' aria-hidden='true' />
            </button>
          </div>
          <span className={`text-[11px] ${status.warn ? 'text-warn' : 'text-fg-muted'}`}>
            {status.line}
          </span>
          {(contact.rel || !!contact.groups?.length) && (
            <div className='mt-0.5 flex flex-wrap gap-1'>
              {contact.rel && (
                <span className='border border-border-soft bg-elev-1 px-1.5 py-0.5 text-[10px] text-fg-muted'>
                  id: {identityLabel(contact.rel.gen, pins)}
                </span>
              )}
              {(contact.groups ?? []).map(g => (
                <button
                  key={g}
                  type='button'
                  onClick={() => setOpen({ kind: 'groups' })}
                  className='border border-border-soft bg-elev-1 px-1.5 py-0.5 text-[10px] text-fg hover:bg-elev-2'
                >
                  {g}
                </button>
              ))}
            </div>
          )}
        </span>
      </div>

      {usable && (
        <div className='flex gap-2'>
          <Button
            variant='secondary'
            className='h-11 flex-1'
            onClick={() => navigate(threadPath(usable.address.toLowerCase()))}
          >
            message
          </Button>
          <Button className='h-11 flex-1' onClick={pay}>
            pay
          </Button>
        </div>
      )}
      {usable && uncheckedLine(contact) && (
        <button
          type='button'
          onClick={() => navigate(sealPath(contact.id))}
          className='-mt-2 flex items-center gap-1.5 self-start text-[11px] text-warn hover:underline'
        >
          {uncheckedLine(contact)} · check it before paying
        </button>
      )}

      <RowGroup>
        {contact.addresses.filter(isRealAddress).map(a => (
          <Row
            key={a.id}
            type='value'
            label={addressLabel(a) ?? ''}
            value={shortAddress(a.address)}
            onPress={() => setOpen({ kind: 'address', address: a })}
          />
        ))}
        <Row type='screen' label='add an address' onPress={() => setOpen({ kind: 'add' })} />
      </RowGroup>

      {/* saved by an older zafu under the wrong kind: shown apart, never paid */}
      {contact.addresses.some(a => !isRealAddress(a)) && (
        <span className='-mb-2 text-xs text-fg-muted'>not addresses</span>
      )}
      {contact.addresses.some(a => !isRealAddress(a)) && (
        <RowGroup>
          {contact.addresses
            .filter(a => !isRealAddress(a))
            .map(a => (
              <Row
                key={a.id}
                type='value'
                label={/^[0-9a-f]{64}$/i.test(a.address.trim()) ? 'a zafu identity' : 'unknown'}
                value={shortAddress(a.address)}
                onPress={() => setOpen({ kind: 'address', address: a })}
              />
            ))}
        </RowGroup>
      )}

      <div className='flex flex-col gap-1.5'>
        <span className='text-xs tracking-[0.04em] text-fg-muted'>sites and identities</span>
        <RowGroup>
          {contact.rel && (
            <Row
              type='value'
              label='your identity'
              value={identityLabel(contact.rel.gen, pins)}
              onPress={() => navigate(PopupPath.IDENTITY)}
            />
          )}
          {linkedSites.map(s => (
            <Row
              key={`${s.site}:${s.handle ?? ''}`}
              type='value'
              label={s.site}
              description={s.introduced ? 'introduced here' : undefined}
              value={s.name ?? (s.handle ? shortAddress(s.handle) : 'linked')}
              onPress={() => setOpen({ kind: 'site-detail', entry: s })}
            />
          ))}
          {contact.zcashme && (
            <Row
              type='value'
              label='zcash.me'
              value={contact.zcashme}
              onPress={() => setOpen({ kind: 'website' })}
            />
          )}
          <Row
            type='value'
            label='website'
            value={contact.website ? normalizeSite(contact.website) : 'none'}
            onPress={() => setOpen({ kind: 'website' })}
          />
          <Row
            type='screen'
            label='add a site or handle'
            onPress={() => setOpen({ kind: 'add-site' })}
          />
        </RowGroup>
      </div>

      <div className='flex flex-col gap-1.5'>
        <span className='text-xs tracking-[0.04em] text-fg-muted'>organization</span>
        <RowGroup>
          <Row
            type='toggle'
            label='pinned'
            description='keeps them at the top of contacts'
            checked={!!contact.favorite}
            onChange={() => void toggleFavorite(contact.id)}
          />
          <Row
            type='value'
            label='groups'
            value={contact.groups?.length ? contact.groups.join(', ') : 'none'}
            onPress={() => setOpen({ kind: 'groups' })}
          />
          <Row
            type='value'
            label='notes'
            value={
              contact.notes
                ? contact.notes.length > 22
                  ? `${contact.notes.slice(0, 22)}…`
                  : contact.notes
                : 'none'
            }
            onPress={() => setOpen({ kind: 'notes' })}
          />
          {mutual && (
            <Row
              type='toggle'
              label='can find you on sites'
              description='only on sites where you allow friend discovery'
              checked={!contact.discoveryHidden}
              onChange={on => void updateContact(contact.id, { discoveryHidden: !on })}
            />
          )}
          {mutual && !contact.discoveryHidden && discoverySites.length > 0 && (
            <Row
              type='value'
              label='discovery per site'
              value={
                allowedSiteCount === discoverySites.length
                  ? `all ${discoverySites.length}`
                  : `${allowedSiteCount} of ${discoverySites.length}`
              }
              onPress={() => setOpen({ kind: 'per-site-discovery' })}
            />
          )}
        </RowGroup>
      </div>

      <RowGroup>
        <Row type='screen' label='rename' onPress={() => setOpen({ kind: 'rename' })} />
        {contact.zid && (
          <Row
            type='screen'
            label={contact.sealChecked ? 'check seal again' : 'check the seal'}
            onPress={() =>
              contact.rel ? navigate(sealPath(contact.id)) : setOpen({ kind: 'seal' })
            }
          />
        )}
        {contact.rel && <ReceiptsRow contactId={contact.id} name={contact.name} />}
        {/* a v2 card of yours they hold: a fresh address goes to them as a signed update */}
        {contact.given && (
          <Row
            type='screen'
            label={`a new address for ${contact.name}`}
            onPress={() => void updateContact(contact.id, { addrGen: (contact.addrGen ?? 0) + 1 })}
          />
        )}
        {/* until each holds the other's card, neither side can be found */}
        {!contact.rel && shareCard && hasZcash && (
          <Row
            type='screen'
            label='send them your card'
            onPress={() => void shareCard(contact).then(ok => setShareFailed(!ok))}
          />
        )}
        {others.length > 0 && (
          <Row
            type='screen'
            label='merge with another contact'
            onPress={() => setOpen({ kind: 'merge' })}
          />
        )}
      </RowGroup>
      {shareFailed && (
        <StatusSlot tone='danger'>
          sorry, zafu could not make an address for this card. please unlock and try again.
        </StatusSlot>
      )}

      <Button variant='quiet' className='self-start' onClick={() => setOpen({ kind: 'remove' })}>
        remove {contact.name}
      </Button>

      {open?.kind === 'address' && (
        <Sheet
          open
          onOpenChange={o => !o && close()}
          title={addressLabel(open.address) ?? 'not an address'}
        >
          <span className='break-all font-mono text-xs text-fg-high'>{open.address.address}</span>
          <div className='flex gap-2'>
            <CopyButton
              text={open.address.address}
              label='copy'
              variant='secondary'
              size='md'
              className='flex-1'
            />
            {isRealAddress(open.address) && sendTo(open.address) && (
              <Button className='flex-1' onClick={sendTo(open.address)}>
                send
              </Button>
            )}
          </div>
          <Button
            variant='danger'
            onClick={() => void removeAddress(contact.id, open.address.id).then(close)}
          >
            remove this address
          </Button>
        </Sheet>
      )}
      <AddAddressSheet
        key={`add-${open?.kind === 'add'}`}
        open={open?.kind === 'add'}
        onClose={close}
        onSave={(network, address) => addAddress(contact.id, { network, address })}
      />
      <TextSheet
        key={`rename-${open?.kind === 'rename'}`}
        title='rename'
        placeholder='name'
        initial={contact.name}
        action='save'
        open={open?.kind === 'rename'}
        onClose={close}
        onSave={name => updateContact(contact.id, { name })}
      />
      <TextSheet
        key={`notes-${open?.kind === 'notes'}`}
        title='notes'
        placeholder='private note about them'
        initial={contact.notes ?? ''}
        action='save'
        allowEmpty
        open={open?.kind === 'notes'}
        onClose={close}
        onSave={notes => updateContact(contact.id, { notes })}
      />
      <TextSheet
        key={`website-${open?.kind === 'website'}`}
        title='website'
        placeholder='example.com'
        initial={contact.website ?? ''}
        action='save'
        allowEmpty
        open={open?.kind === 'website'}
        onClose={close}
        onSave={website => updateContact(contact.id, { website })}
      />
      <GroupsSheet
        key={`groups-${open?.kind === 'groups'}`}
        open={open?.kind === 'groups'}
        onClose={close}
        contact={contact}
        allContacts={allContacts}
        onSave={groups => updateContact(contact.id, { groups })}
      />
      <AddSiteSheet
        key={`add-site-${open?.kind === 'add-site'}`}
        open={open?.kind === 'add-site'}
        onClose={close}
        connectedSites={connectedSites}
        onSave={entry => updateContact(contact.id, { sites: [...(contact.sites ?? []), entry] })}
      />
      <SiteDetailSheet
        entry={open?.kind === 'site-detail' ? open.entry : undefined}
        onClose={close}
        onRemove={entry =>
          updateContact(contact.id, {
            sites: (contact.sites ?? []).filter(
              s =>
                !(
                  normalizeSite(s.site) === entry.site &&
                  (s.handle ?? '').toLowerCase() === (entry.handle ?? '').toLowerCase()
                ),
            ),
          })
        }
      />
      <PerSiteDiscoverySheet
        open={open?.kind === 'per-site-discovery'}
        onClose={close}
        contact={contact}
        enabledSites={discoverySites}
        onSave={discoveryBlockedSites => updateContact(contact.id, { discoveryBlockedSites })}
      />
      <MergeContactSheet
        key={`merge-${open?.kind === 'merge'}`}
        open={open?.kind === 'merge'}
        onClose={close}
        contact={contact}
        others={others}
        walletId={walletId}
        onMerge={async (keepId, dropId) => {
          await mergeContacts(keepId, dropId);
          if (keepId !== contact.id) {
            navigate(contactPath(keepId), { replace: true });
          }
        }}
      />
      <Sheet open={open?.kind === 'seal'} onOpenChange={o => !o && close()} title='their seal'>
        <div className='flex flex-col items-center gap-3 py-2'>
          <ZidSeal hex={contact.zid} size={96} />
          <span className='text-center text-xs text-fg-muted'>
            when you meet, it should match the seal on their screen
          </span>
        </div>
      </Sheet>
      <Sheet
        open={open?.kind === 'remove'}
        onOpenChange={o => !o && close()}
        title={`remove ${contact.name}?`}
      >
        <span className='text-xs text-fg-muted'>your messages with them stay in people</span>
        <div className='flex gap-2'>
          <Button variant='secondary' className='flex-1' onClick={close}>
            not now
          </Button>
          <Button
            variant='danger'
            className='flex-1'
            onClick={() =>
              void removeContact(contact.id).then(() =>
                navigate(PopupPath.CONTACTS, { replace: true }),
              )
            }
          >
            remove
          </Button>
        </div>
      </Sheet>
    </div>
  );
};

export function ContactPage() {
  const id = decodeURIComponent(useParams()['contactId'] ?? '');
  const contact = useStore(s =>
    (Array.isArray(s.contacts.contacts) ? s.contacts.contacts : []).find(c => c.id === id),
  );
  return (
    <div className='flex min-h-full flex-col'>
      <ScreenHeader title={contact?.name ?? 'contact'} backPath={PopupPath.CONTACTS} />
      {contact ? (
        <ContactView contact={contact} />
      ) : (
        <p className='px-4 py-6 text-[13px] text-fg-muted'>this contact is not here any more</p>
      )}
    </div>
  );
}

export default ContactPage;

/** read receipts with this one person: off until both of you turn them on (people/delivery) */
const ReceiptsRow = ({ contactId, name }: { contactId: string; name: string }) => {
  const room = useMyRooms().find(r => r.id === pairId(contactId) && r.joined);
  if (!room) {
    return null;
  }
  return (
    <Row
      type='toggle'
      label='read receipts'
      description={`${name} sees when you read, you see when they do · only while both of you have it on`}
      checked={!!room.pair?.receipts}
      onChange={on => void peopleCall('pair-receipts', { roomId: room.id, on })}
    />
  );
};
