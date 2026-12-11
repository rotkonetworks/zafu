import { useShallow } from 'zustand/react/shallow';
import { Row } from '@repo/ui/components/ui/row';
import { useStore } from '../../../state';
import { selectEnabledNetworks } from '../../../state/keyring';
import { DEFAULT_RELAY_URL } from '../../../config/multisig-relay';
import { relayHost } from '../../../config/people-relay';
import { IS_BETA_BUILD, LEDGER_TRANSPARENT_ENABLED } from '../../../config/feature-flags';
import { openPageInTab } from '../../../utils/popup-detection';
import { PagePath } from '../../page/paths';
import { usePopupNav } from '../../../utils/navigate';
import { PopupPath } from '../paths';
import { Section, SettingsScreen } from './settings-screen';
import { isZigner } from './settings-status';

/** the relays this computer's multisig wallets meet on */
const selectMultisigRelays = (s: Parameters<typeof selectEnabledNetworks>[0]) =>
  [
    ...new Set(
      (Array.isArray(s.wallets.zcashWallets) ? s.wallets.zcashWallets : [])
        .filter(w => w.multisig && !w.multisig.hidden)
        .map(w => relayHost(w.multisig?.relayUrl || DEFAULT_RELAY_URL)),
    ),
  ].join(', ');

/** wallets and the signers that hold their keys */
export const SettingsDevicesHome = () => {
  const navigate = usePopupNav();
  const keyInfos = useStore(s => s.keyRing.keyInfos);
  const enabled = useStore(useShallow(selectEnabledNetworks));
  const relays = useStore(selectMultisigRelays);
  const zcashOn = enabled.includes('zcash');
  const zigner = keyInfos.some(isZigner);
  const keystone = keyInfos.some(
    k => k.type === 'zigner-zafu' && k.insensitive['coldSignerType'] === 'keystone',
  );

  return (
    <SettingsScreen title='wallets' category='devices' home backPath={PopupPath.SETTINGS}>
      <div className='flex flex-col gap-4'>
        <Section title='wallets'>
          <Row
            type='value'
            label='wallets'
            description='names and labels stay on this computer'
            value={String(keyInfos.length)}
            preload={PopupPath.SETTINGS_WALLETS}
            onPress={() => navigate(PopupPath.SETTINGS_WALLETS)}
          />
        </Section>
        <Section title='signers'>
          <Row
            type='value'
            label='zigner'
            description='air-gapped · signs by qr'
            value={zigner ? 'paired' : 'not paired'}
            preload={PopupPath.SETTINGS_ZIGNER}
            onPress={() => navigate(PopupPath.SETTINGS_ZIGNER)}
          />
          {/* updates the paired zigner, so only with one; its update server is
              still a local dev stub, so only the beta build offers it */}
          {IS_BETA_BUILD && zigner && (
            <Row
              type='screen'
              label='zigner update'
              description='a signed module, checked here and on the zigner'
              preload={PopupPath.SETTINGS_OTA}
              onPress={() => navigate(PopupPath.SETTINGS_OTA)}
            />
          )}
          <Row
            type='value'
            label='keystone'
            description='air-gapped · signs by qr'
            value={keystone ? 'paired' : 'not paired'}
            preload={PopupPath.SETTINGS_CONNECT_DEVICE}
            onPress={() => navigate(PopupPath.SETTINGS_CONNECT_DEVICE)}
          />
          {zcashOn && LEDGER_TRANSPARENT_ENABLED && (
            <Row
              type='screen'
              label='ledger'
              description='beta · by usb, on this computer only'
              // webhid dies with the popup, so the ledger flow runs in a tab
              onPress={() => void openPageInTab(PagePath.CONNECT_LEDGER, true)}
            />
          )}
          {zcashOn && (
            <Row
              type='value'
              label='multisig'
              description='its relay sees sealed rounds and your ip'
              value={relays || 'none yet'}
              preload={PopupPath.MULTISIG}
              onPress={() => navigate(PopupPath.MULTISIG)}
            />
          )}
        </Section>
      </div>
    </SettingsScreen>
  );
};
