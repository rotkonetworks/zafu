/**
 * Sheets for managing a contact's groups, cross-site identities, per-site
 * discovery opt-outs, and merging duplicate contacts.
 */

import { useState } from 'react';
import { Button } from '@repo/ui/components/ui/button';
import { CopyButton } from '@repo/ui/components/ui/copy-button';
import { Input } from '@repo/ui/components/ui/input';
import { Row, RowGroup } from '@repo/ui/components/ui/row';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { ZidSeal } from '@repo/ui/components/ui/zid-seal';
import {
  normalizeSite,
  pickMergeOrder,
  type Contact,
  type ContactSiteIdentity,
} from '../../../state/contacts';
import { hostOf, type SiteIdentity } from '../identity/site-list';
import { allGroups, contactSites, type LinkedSite } from './organize';

/** assign existing categories or create new ones for a contact */
export const GroupsSheet = ({
  open,
  onClose,
  contact,
  allContacts,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  contact: Contact;
  allContacts: readonly Contact[];
  onSave: (groups: string[]) => Promise<void>;
}) => {
  const [draft, setDraft] = useState('');
  const current = new Set(contact.groups ?? []);
  const known = [...new Set([...allGroups(allContacts), ...current])].sort((a, b) =>
    a.localeCompare(b),
  );

  const toggle = (tag: string) => {
    const next = new Set(current);
    if (next.has(tag)) {
      next.delete(tag);
    } else {
      next.add(tag);
    }
    void onSave([...next]);
  };

  const add = () => {
    const tag = draft.trim().toLowerCase();
    if (!tag) {
      return;
    }
    setDraft('');
    void onSave([...current, tag]);
  };

  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()} title='groups'>
      <form
        className='flex gap-2'
        onSubmit={e => {
          e.preventDefault();
          add();
        }}
      >
        <Input
          aria-label='new group'
          placeholder='new group (poker, work...)'
          value={draft}
          onChange={e => setDraft(e.target.value)}
          className='grow'
        />
        <Button type='submit' variant='secondary' disabled={!draft.trim()}>
          add
        </Button>
      </form>
      {known.length > 0 ? (
        <RowGroup className='max-h-60 overflow-y-auto'>
          {known.map(tag => (
            <Row
              key={tag}
              type='toggle'
              label={tag}
              checked={current.has(tag)}
              onChange={() => toggle(tag)}
            />
          ))}
        </RowGroup>
      ) : (
        <span className='text-xs text-fg-muted'>
          no groups yet · add one above to organize friends
        </span>
      )}
    </Sheet>
  );
};

/** add a site or handle where you know this contact */
export const AddSiteSheet = ({
  open,
  onClose,
  connectedSites,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  connectedSites: readonly SiteIdentity[];
  onSave: (entry: ContactSiteIdentity) => Promise<void>;
}) => {
  const [site, setSite] = useState('');
  const [handle, setHandle] = useState('');
  const [name, setName] = useState('');
  const hosts = [...new Set(connectedSites.map(s => hostOf(s.origin)))].slice(0, 6);
  const valid = !!normalizeSite(site);

  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()} title='add a site or handle'>
      {hosts.length > 0 && (
        <div className='flex flex-wrap gap-1.5'>
          {hosts.map(h => (
            <button
              key={h}
              type='button'
              onClick={() => setSite(h)}
              className='border border-border-soft bg-elev-1 px-2 py-1 text-[11px] text-fg-muted hover:bg-elev-2 hover:text-fg-high'
            >
              {h}
            </button>
          ))}
        </div>
      )}
      <form
        className='flex flex-col gap-3'
        onSubmit={e => {
          e.preventDefault();
          if (!valid) {
            return;
          }
          void onSave({
            site: normalizeSite(site),
            ...(handle.trim() ? { handle: handle.trim() } : {}),
            ...(name.trim() ? { name: name.trim() } : {}),
            at: Date.now(),
          }).then(onClose);
        }}
      >
        <Input
          aria-label='site'
          placeholder='site (poker.rotko.net, github.com...)'
          value={site}
          onChange={e => setSite(e.target.value)}
          autoFocus
        />
        <Input
          aria-label='handle'
          placeholder='handle or site key (optional)'
          value={handle}
          onChange={e => setHandle(e.target.value)}
          className='font-mono text-xs'
        />
        <Input
          aria-label='name on site'
          placeholder='name they use there (optional)'
          value={name}
          onChange={e => setName(e.target.value)}
        />
        <Button type='submit' disabled={!valid}>
          save
        </Button>
      </form>
    </Sheet>
  );
};

/** inspect or remove a single site identity on a contact */
export const SiteDetailSheet = ({
  entry,
  onClose,
  onRemove,
}: {
  entry?: LinkedSite;
  onClose: () => void;
  onRemove: (entry: LinkedSite) => Promise<void>;
}) => (
  <Sheet open={!!entry} onOpenChange={o => !o && onClose()} title={entry?.site ?? 'site'}>
    {entry && (
      <div className='flex flex-col gap-3'>
        {entry.name && <span className='text-sm text-fg-high'>known as {entry.name}</span>}
        {entry.handle && (
          <span className='break-all font-mono text-xs text-fg-muted'>{entry.handle}</span>
        )}
        {entry.introduced && (
          <span className='text-[11px] text-fg-muted'>
            introduced by this site · kept so the site can list them as a friend
          </span>
        )}
        <div className='flex gap-2'>
          {entry.handle && (
            <CopyButton
              text={entry.handle}
              label='copy handle'
              variant='secondary'
              size='md'
              className='flex-1'
            />
          )}
          {!entry.introduced && (
            <Button
              variant='danger'
              className='flex-1'
              onClick={() => void onRemove(entry).then(onClose)}
            >
              remove
            </Button>
          )}
        </div>
      </div>
    )}
  </Sheet>
);

/** per-site friend discovery opt-out for a specific mutual contact */
export const PerSiteDiscoverySheet = ({
  open,
  onClose,
  contact,
  enabledSites,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  contact: Contact;
  enabledSites: readonly SiteIdentity[];
  onSave: (blocked: string[]) => Promise<void>;
}) => {
  const blocked = new Set((contact.discoveryBlockedSites ?? []).map(normalizeSite));
  const toggle = (origin: string, allow: boolean) => {
    const host = normalizeSite(origin);
    const next = new Set(blocked);
    if (allow) {
      next.delete(host);
    } else {
      next.add(host);
    }
    void onSave([...next]);
  };
  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()} title='discovery per site'>
      <span className='text-xs text-fg-muted'>
        choose which sites {contact.name} can find you on
      </span>
      <RowGroup className='max-h-60 overflow-y-auto'>
        {enabledSites.map(s => {
          const host = hostOf(s.origin);
          const allowed = !blocked.has(normalizeSite(s.origin));
          return (
            <Row
              key={s.origin}
              type='toggle'
              label={host}
              description={allowed ? 'can find each other here' : 'hidden from each other here'}
              checked={allowed}
              onChange={on => toggle(s.origin, on)}
            />
          );
        })}
      </RowGroup>
    </Sheet>
  );
};

/** merge another contact into this one, combining addresses, sites, groups, and notes */
export const MergeContactSheet = ({
  open,
  onClose,
  contact,
  others,
  walletId,
  onMerge,
}: {
  open: boolean;
  onClose: () => void;
  contact: Contact;
  others: readonly Contact[];
  walletId?: string;
  onMerge: (keepId: string, dropId: string) => Promise<void>;
}) => {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Contact>();
  const q = query.trim().toLowerCase();
  const candidates = others.filter(c => !q || c.name.toLowerCase().includes(q));
  const order = picked ? pickMergeOrder(contact, picked, walletId) : undefined;
  const reset = () => {
    setPicked(undefined);
    setQuery('');
    onClose();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={o => !o && reset()}
      title={order ? `merge into ${order.keep.name}?` : 'merge with another contact'}
    >
      {order ? (
        <div className='flex flex-col gap-3'>
          <span className='text-xs text-fg-muted'>
            combines addresses, sites, groups, and notes from {order.drop.name} into{' '}
            {order.keep.name}.
          </span>
          <div className='flex flex-col border border-border-soft bg-elev-1 text-xs'>
            <span className='border-b border-border-soft px-3 py-2 text-fg-high'>
              addresses · {order.keep.addresses.length} + {order.drop.addresses.length}
            </span>
            <span className='px-3 py-2 text-fg-muted'>
              sites · {contactSites(order.keep).length} + {contactSites(order.drop).length}
            </span>
          </div>
          {order.bothMutual && (
            <StatusSlot tone='warn'>
              both contacts hold cards · merging keeps {order.keep.name}&apos;s card and chat room
            </StatusSlot>
          )}
          <div className='flex gap-2'>
            <Button variant='secondary' className='flex-1' onClick={() => setPicked(undefined)}>
              not now
            </Button>
            <Button
              className='flex-1'
              onClick={() => void onMerge(order.keep.id, order.drop.id).then(reset)}
            >
              merge
            </Button>
          </div>
        </div>
      ) : (
        <div className='flex flex-col gap-3'>
          <span className='text-xs text-fg-muted'>
            pick a duplicate or separate site entry for {contact.name}
          </span>
          {others.length > 4 && (
            <Input
              aria-label='search contact to merge'
              placeholder='search'
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          )}
          <RowGroup className='max-h-64 overflow-y-auto'>
            {candidates.map(c => (
              <Row
                key={c.id}
                type='screen'
                media={<ZidSeal hex={c.zid} size={24} />}
                label={c.name}
                description={
                  contactSites(c)[0]?.site ??
                  `${c.addresses.length} ${c.addresses.length === 1 ? 'address' : 'addresses'}`
                }
                onPress={() => setPicked(c)}
              />
            ))}
          </RowGroup>
        </div>
      )}
    </Sheet>
  );
};
