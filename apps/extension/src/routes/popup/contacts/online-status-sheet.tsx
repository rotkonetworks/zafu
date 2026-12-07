/**
 * Gradual online-visibility control (Steam-style status ladder):
 *   off (invisible) -> pinned only -> selected groups -> all mutual friends.
 * Used both wallet-wide (Contacts top bar) and per-site (Sites sheet).
 */

import { useState } from 'react';
import { Button } from '@repo/ui/components/ui/button';
import { Row, RowGroup } from '@repo/ui/components/ui/row';
import { Segmented, type SegmentedOption } from '@repo/ui/components/ui/segmented';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { useStore } from '../../../state';
import { allContactsSelector, isMutual } from '../../../state/contacts';
import { selectEffectiveKeyInfo } from '../../../state/keyring';
import { isDiscoverableOn, type PresencePolicy } from '../../../state/contact-discovery';
import type { OnlineVisibility } from '../../../state/identity';
import { allGroups } from './organize';

const TIERS: readonly SegmentedOption<OnlineVisibility>[] = [
  { value: 'off', label: 'invisible' },
  { value: 'pinned', label: 'pinned' },
  { value: 'groups', label: 'groups' },
  { value: 'friends', label: 'friends' },
];

const TIER_NOTE: Record<OnlineVisibility, string> = {
  off: 'nobody sees you online on any site · active beacons are withdrawn immediately',
  pinned: 'only pinned mutual friends can see you online',
  groups: 'only mutual friends in the groups below can see you online',
  friends: 'all mutual friends (except hidden ones) can see you online',
};

/** one-line label for the active visibility policy */
export const visibilityLabel = (policy?: PresencePolicy): string => {
  const v = policy?.visibility ?? 'friends';
  if (v === 'off') {
    return 'invisible';
  }
  if (v === 'pinned') {
    return 'online · pinned only';
  }
  if (v === 'groups') {
    return policy?.groups?.length ? `online · ${policy.groups.join(', ')}` : 'online · no groups';
  }
  return 'online · all friends';
};

export const OnlineStatusSheet = ({
  open,
  onClose,
  title = 'online visibility',
  scope = '',
  policy,
  hasOverride,
  onSave,
  onReset,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** site origin when configuring a per-site override, or empty for wallet-wide */
  scope?: string;
  policy: PresencePolicy;
  hasOverride?: boolean;
  onSave: (visibility: OnlineVisibility, groups?: string[]) => Promise<void>;
  onReset?: () => Promise<void>;
}) => {
  const contacts = useStore(allContactsSelector);
  const walletId = useStore(selectEffectiveKeyInfo)?.id;
  const [tier, setTier] = useState<OnlineVisibility>(policy.visibility);
  const [groups, setGroups] = useState<string[]>(() => [...(policy.groups ?? [])]);
  const knownGroups = allGroups(contacts);

  const draft: PresencePolicy = {
    visibility: tier,
    ...(tier === 'groups' ? { groups } : {}),
  };
  const mutuals = contacts.filter(c => isMutual(c, walletId));
  const visibleCount = mutuals.filter(c => isDiscoverableOn(c, scope, draft)).length;

  const toggleGroup = (tag: string) => {
    setGroups(prev => (prev.includes(tag) ? prev.filter(g => g !== tag) : [...prev, tag]));
  };

  return (
    <Sheet open={open} onOpenChange={o => !o && onClose()} title={title}>
      <div className='flex flex-col gap-3'>
        <Segmented label='online visibility' value={tier} onChange={setTier} options={TIERS} />
        <span className='text-xs text-fg-muted'>{TIER_NOTE[tier]}</span>

        {tier === 'groups' &&
          (knownGroups.length > 0 ? (
            <RowGroup className='max-h-48 overflow-y-auto'>
              {knownGroups.map(tag => (
                <Row
                  key={tag}
                  type='toggle'
                  label={tag}
                  checked={groups.includes(tag)}
                  onChange={() => toggleGroup(tag)}
                />
              ))}
            </RowGroup>
          ) : (
            <span className='text-xs text-warn'>
              no groups yet · add a group tag on a contact first
            </span>
          ))}

        <div className='border border-border-soft bg-elev-1 px-3 py-2 text-[11px] text-fg-muted'>
          {tier === 'off'
            ? 'no beacons sent · you see friends only when visible'
            : `${visibleCount} of ${mutuals.length} mutual ${mutuals.length === 1 ? 'friend' : 'friends'} can see you on allowed sites · relay always sees 64 padded entries`}
        </div>

        <div className='flex gap-2'>
          {hasOverride && onReset && (
            <Button
              variant='secondary'
              className='flex-1'
              onClick={() => void onReset().then(onClose)}
            >
              use default
            </Button>
          )}
          <Button
            className='flex-1'
            disabled={tier === 'groups' && groups.length === 0}
            onClick={() => void onSave(tier, tier === 'groups' ? groups : undefined).then(onClose)}
          >
            save
          </Button>
        </div>
      </div>
    </Sheet>
  );
};
