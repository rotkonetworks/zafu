/**
 * Cross-site identities & friend-discovery overview sheet, opened from the
 * contact book. Lets you see which friends belong to each of your identities,
 * switch personas, and control per-site "friends can find you here" grants.
 */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@repo/ui/components/ui/button';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { Toggle } from '@repo/ui/components/ui/toggle';
import { cn } from '@repo/ui/lib/utils';
import { useStore } from '../../../state';
import { allContactsSelector, normalizeSite } from '../../../state/contacts';
import { setZidIndex } from '../../../state/identity';
import { discoveryEnabled, setSiteFindsFriends, setSiteZidMode } from '../../../state/find-friends';
import { PopupPath } from '../paths';
import { useIdentity } from '../identity/use-identity';
import { hostOf, useSites } from '../identity/site-list';
import { allContactIdentities, contactSites } from './organize';

export const IdentitiesSheet = ({
  open,
  onClose,
  onFilterIdentity,
  onViewSites,
}: {
  open: boolean;
  onClose: () => void;
  onFilterIdentity: (gen: number) => void;
  onViewSites: () => void;
}) => {
  const navigate = useNavigate();
  const contacts = useStore(allContactsSelector);
  const { keyInfo, walletId, zidIndex, pins } = useIdentity();
  const { sites, reload } = useSites();
  const [discOn, setDiscOn] = useState(false);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [modes, setModes] = useState<Record<string, 'site' | 'cross-site'>>({});
  const seeded = keyInfo?.type === 'mnemonic';

  useEffect(() => {
    if (!open) {
      return;
    }
    reload();
    setToggled({});
    setModes({});
    void discoveryEnabled().then(setDiscOn);
  }, [open, reload]);

  const buckets = allContactIdentities(contacts, pins, zidIndex);

  const countForSite = (origin: string) => {
    const host = normalizeSite(origin);
    return contacts.filter(c => contactSites(c).some(s => s.site === host)).length;
  };

  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()} title='identities and sites'>
      <div className='flex flex-col gap-3'>
        <div className='flex flex-col gap-1.5'>
          <span className='text-xs text-fg-muted'>your identities</span>
          <div className='flex flex-col divide-y divide-border-soft border border-border-soft bg-elev-1'>
            {buckets.map(b => {
              const active = b.gen === zidIndex;
              return (
                <div key={b.gen} className='flex min-h-[48px] items-center gap-2 px-3 py-2'>
                  <button
                    type='button'
                    onClick={() => {
                      onFilterIdentity(b.gen);
                      onClose();
                    }}
                    className='flex min-w-0 grow flex-col gap-0.5 text-left hover:text-zigner-gold'
                  >
                    <span className='flex items-center gap-1.5 text-sm text-fg-high'>
                      <span className='truncate'>{b.label}</span>
                      {active && <span className='text-[10px] text-zigner-gold'>now</span>}
                    </span>
                    <span className='text-[11px] text-fg-muted'>
                      {b.count} {b.count === 1 ? 'friend' : 'friends'} · tap to filter
                    </span>
                  </button>
                  {seeded && !active && (
                    <button
                      type='button'
                      onClick={() => void setZidIndex(b.gen, walletId)}
                      className='shrink-0 border border-border-soft px-2 py-1 text-[11px] text-fg-muted hover:bg-elev-2 hover:text-fg-high'
                    >
                      use
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className='flex flex-col gap-1.5'>
          <span className='text-xs text-fg-muted'>sites · discovery &amp; cross-site identity</span>
          {sites.length > 0 ? (
            <div className='flex max-h-56 flex-col divide-y divide-border-soft overflow-y-auto border border-border-soft bg-elev-1'>
              {sites.map(s => {
                const checked = toggled[s.origin] ?? (discOn && s.pref.findFriends === true);
                const mode = modes[s.origin] ?? s.pref.mode;
                const host = hostOf(s.origin);
                const linked = countForSite(s.origin);
                return (
                  <div key={s.origin} className='flex min-h-[54px] items-center gap-2.5 px-3 py-2'>
                    <div className='flex min-w-0 grow flex-col gap-0.5'>
                      <span className='truncate text-sm text-fg-high'>{host}</span>
                      <span className='truncate text-[11px] text-fg-muted'>
                        {linked ? `${linked} linked · ` : ''}
                        {checked ? 'friends can find you' : 'discovery off'}
                      </span>
                    </div>
                    <button
                      type='button'
                      aria-label={`toggle cross-site identity for ${host}`}
                      onClick={() => {
                        const next = mode === 'cross-site' ? 'site' : 'cross-site';
                        setModes(prev => ({ ...prev, [s.origin]: next }));
                        void setSiteZidMode(s.origin, next).then(reload);
                      }}
                      className={cn(
                        'shrink-0 border px-2 py-1 text-[10px] transition-colors',
                        mode === 'cross-site'
                          ? 'border-warn/60 bg-warn/10 text-warn'
                          : 'border-border-soft bg-elev-2 text-fg-muted hover:text-fg-high',
                      )}
                    >
                      {mode === 'cross-site' ? 'cross-site' : 'per-site'}
                    </button>
                    <Toggle
                      checked={checked}
                      label={`friends can find you on ${host}`}
                      onChange={on => {
                        setToggled(prev => ({ ...prev, [s.origin]: on }));
                        if (on) {
                          setDiscOn(true);
                        }
                        void setSiteFindsFriends(s.origin, on).then(reload);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <span className='text-xs text-fg-muted'>
              no site knows you yet · each site gets its own unlinkable identity
            </span>
          )}
        </div>

        <div className='flex gap-2'>
          {sites.length > 0 && (
            <Button
              variant='secondary'
              className='flex-1'
              onClick={() => {
                onViewSites();
                onClose();
              }}
            >
              group by site
            </Button>
          )}
          <Button
            variant='secondary'
            className='flex-1'
            onClick={() => {
              onClose();
              navigate(PopupPath.IDENTITY_SITES);
            }}
          >
            all sites
          </Button>
        </div>
      </div>
    </Sheet>
  );
};
