import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { useStore } from '../../../state';
import { selectEffectiveKeyInfo } from '../../../state/keyring';
import { PopupPath } from '../paths';

/** dismissible backup reminder - dismissing hides it for this visit without
 *  marking the phrase backed up */
export const BackupNudge = ({
  onBackUp,
  onDismiss,
}: {
  onBackUp: () => void;
  onDismiss: () => void;
}) => (
  <StatusSlot tone='warn' icon='i-ph-warning' action={{ label: 'back up', onClick: onBackUp }}>
    <span className='flex items-center gap-2'>
      your recovery phrase isn&apos;t backed up yet
      <button
        type='button'
        onClick={onDismiss}
        title='not now'
        aria-label='not now'
        className='text-fg-dim transition-colors hover:text-fg-high'
      >
        <span className='i-ph-x size-3' />
      </button>
    </span>
  </StatusSlot>
);

/** shown on home and receive until the wallet's word check passes;
 *  dismissing hides it for this wallet while this screen stays open */
export const useBackupNudge = () => {
  const key = useStore(selectEffectiveKeyInfo);
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState<string>();

  if (key?.type !== 'mnemonic' || key.insensitive['backedUp'] === true || dismissed === key.id) {
    return null;
  }
  return (
    <BackupNudge
      onBackUp={() => navigate(`${PopupPath.SETTINGS_RECOVERY_PASSPHRASE}?id=${key.id}`)}
      onDismiss={() => setDismissed(key.id)}
    />
  );
};
