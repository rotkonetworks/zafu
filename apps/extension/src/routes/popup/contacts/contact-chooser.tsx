/**
 * The contact list a site's window picks from (zafu_pick_contacts,
 * zafu_invite_contacts): search, pinned first, up to `max` chosen. The page
 * never sees it; only what its window does with the choice.
 */

import { Clipped } from '@repo/ui/components/ui/clipped';
import { Input } from '@repo/ui/components/ui/input';
import { ZidSeal } from '@repo/ui/components/ui/zid-seal';
import { cn } from '@repo/ui/lib/utils';
import { useState } from 'react';
import type { Contact } from '../../../state/contacts';
import { byPinAndName, contactSites, filterContacts } from './organize';

/** `id` in or out of `chosen`, never past `max` */
export const toggleChosen = (chosen: Set<string>, id: string, max: number): Set<string> => {
  const next = new Set(chosen);
  if (next.has(id)) {
    next.delete(id);
  } else if (next.size < max) {
    next.add(id);
  }
  return next;
};

export const ContactChooser = ({
  contacts,
  chosen,
  max,
  onChange,
  none = 'no contacts yet',
}: {
  contacts: Contact[];
  chosen: Set<string>;
  max: number;
  onChange: (next: Set<string>) => void;
  /** said when there is no one to choose from */
  none?: string;
}) => {
  const [search, setSearch] = useState('');
  const filtered = filterContacts(contacts, { query: search }).sort(byPinAndName);

  return (
    <>
      <div className='px-4 py-2.5'>
        <Input
          aria-label='search contacts'
          placeholder='search name, group, site, address'
          value={search}
          onChange={e => setSearch(e.target.value)}
          autoFocus
        />
      </div>

      <div className='flex-1 overflow-y-auto px-4 pb-2'>
        {filtered.length === 0 ? (
          <div className='py-8 text-center text-xs text-fg-muted'>
            {contacts.length === 0 ? none : 'no matches'}
          </div>
        ) : (
          <div className='flex flex-col divide-y divide-border-soft border border-border-soft bg-elev-1'>
            {filtered.map(contact => {
              const isSelected = chosen.has(contact.id);
              const meta =
                contact.groups?.[0] ??
                contactSites(contact)[0]?.site ??
                (contact.addresses[0] ? contact.addresses[0].network : 'card');
              return (
                <button
                  key={contact.id}
                  type='button'
                  className={cn(
                    'flex min-h-[54px] w-full items-center gap-3 px-3 py-2 text-left transition-colors',
                    isSelected ? 'bg-zigner-gold/10' : 'hover:bg-elev-2',
                  )}
                  onClick={() => onChange(toggleChosen(chosen, contact.id, max))}
                >
                  <ZidSeal hex={contact.zid} size={28} />
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-center gap-1.5'>
                      <Clipped className='text-sm text-fg-high'>{contact.name}</Clipped>
                      {contact.favorite && (
                        <span
                          className='i-lucide-star size-3 shrink-0 text-zigner-gold'
                          aria-hidden='true'
                        />
                      )}
                    </div>
                    <div className='truncate text-[11px] text-fg-muted'>{meta}</div>
                  </div>
                  <div
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center border transition-colors',
                      isSelected
                        ? 'border-zigner-gold bg-zigner-gold text-zigner-gold-foreground'
                        : 'border-border-hard',
                    )}
                  >
                    {isSelected && <span className='i-lucide-check size-3.5' aria-hidden='true' />}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
};
