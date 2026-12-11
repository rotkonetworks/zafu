/**
 * Contact picker popup - opened by external apps via zafu_pick_contacts.
 *
 * Shows the user's contacts (pinned first, searchable by name, group, site,
 * or address). User selects who to share. Returns app-scoped opaque handles
 * (SHA-256), anchored on the contact's ZID when known, never raw pubkeys.
 *
 * The page (untrusted) never sees contacts the user didn't select.
 */

import { Button } from '@repo/ui/components/ui/button';
import { useMemo, useState } from 'react';
import { useStore } from '../../state';
import { allContactsSelector, type Contact } from '../../state/contacts';
import { ContactChooser } from './contacts/contact-chooser';

/** compute app-scoped handle: SHA-256(pubkey:appOrigin:zid:contact:v1) */
async function computeHandle(pubkey: string, appOrigin: string): Promise<string> {
  const input = new TextEncoder().encode(`${pubkey}:${appOrigin}:zid:contact:v1`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return Array.from(hash)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/** stable identity anchor for a contact: their ZID first, else first address, else id */
export function contactPubkey(contact: Contact): string {
  if (contact.zid) {
    return contact.zid;
  }
  if (contact.addresses.length > 0) {
    return contact.addresses[0]!.address;
  }
  return contact.id;
}

export function ContactPicker() {
  const params = useMemo(() => {
    const search = new URLSearchParams(window.location.hash.split('?')[1] || '');
    return {
      app: search.get('app') || 'unknown',
      purpose: search.get('purpose') || 'pick contacts',
      max: parseInt(search.get('max') || '1', 10),
      requestId: search.get('requestId') || '',
    };
  }, []);

  const contacts = useStore(allContactsSelector);
  const [selected, setSelected] = useState(() => new Set<string>());

  const handleConfirm = async () => {
    const results: { handle: string; displayName: string }[] = [];
    for (const contact of contacts) {
      if (!selected.has(contact.id)) {
        continue;
      }
      const handle = await computeHandle(contactPubkey(contact), params.app);
      results.push({ handle, displayName: contact.name });
    }

    try {
      await chrome.runtime.sendMessage({
        type: 'zafu_pick_contacts_result',
        requestId: params.requestId,
        contacts: results,
      });
    } catch {
      // service worker unreachable or reloaded - closing is all we can do
    }

    window.close();
  };

  const handleCancel = async () => {
    try {
      await chrome.runtime.sendMessage({
        type: 'zafu_pick_contacts_result',
        requestId: params.requestId,
        contacts: [],
      });
    } catch {
      // service worker unreachable or reloaded - closing is all we can do
    }
    window.close();
  };

  return (
    <div className='flex h-full flex-col bg-canvas'>
      <div className='border-b border-border-soft px-4 pb-3 pt-4'>
        <div className='mb-1 text-xs uppercase tracking-wider text-fg-muted'>{params.app}</div>
        <div className='text-sm text-fg-high'>{params.purpose}</div>
        <div className='mt-1 text-xs text-fg-muted'>
          select up to {params.max} {params.max === 1 ? 'contact' : 'contacts'} · app sees opaque
          handles only
        </div>
      </div>

      <ContactChooser
        contacts={contacts}
        chosen={selected}
        max={params.max}
        onChange={setSelected}
      />

      <div className='flex gap-2 border-t border-border-soft px-4 py-3'>
        <Button variant='secondary' className='flex-1' onClick={() => void handleCancel()}>
          not now
        </Button>
        <Button
          className='flex-1'
          disabled={selected.size === 0}
          onClick={() => void handleConfirm()}
        >
          share {selected.size > 0 ? `(${selected.size})` : ''}
        </Button>
      </div>
    </div>
  );
}
