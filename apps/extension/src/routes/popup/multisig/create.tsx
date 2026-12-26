/**
 * FROST multisig creation is deprecated due to post-quantum security risks
 * during the Ironwood PQ upgrade. New wallets should use NU8 Bonsai PQ
 * transparent (`tu1...` / `tutest1...`) cold storage with Zigner instead.
 * Existing FROST wallets remain accessible from the shared wallets screen for
 * signing and migrating funds out.
 */

import { Button } from '@repo/ui/components/ui/button';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { SettingsScreen } from '../settings/settings-screen';
import { PopupPath } from '../paths';
import { useBackNav, usePopupNav } from '../../../utils/navigate';

export const MultisigCreate = () => {
  const goBack = useBackNav(PopupPath.MULTISIG);
  const navigate = usePopupNav();

  return (
    <SettingsScreen title='frost multisig deprecated' backPath={PopupPath.MULTISIG} onBack={goBack}>
      <div className='flex flex-col gap-4'>
        <StatusSlot tone='warn'>
          creating new frost multisig wallets is disabled due to post-quantum security risks during
          the ironwood pq upgrade. use nu8 bonsai pq transparent (tu1…) cold storage with zigner
          instead. existing frost wallets remain supported for migrating funds out.
        </StatusSlot>
        <Button
          variant='primary'
          className='w-full'
          onClick={() => navigate(PopupPath.RECEIVE)}
        >
          open pq transparent address
        </Button>
        <Button variant='secondary' className='w-full' onClick={goBack}>
          back to shared wallets
        </Button>
      </div>
    </SettingsScreen>
  );
};
