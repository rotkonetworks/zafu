import { Row } from '@repo/ui/components/ui/row';
import { useStore } from '../../../state';
import { usePopupNav } from '../../../utils/navigate';
import { PopupPath } from '../paths';
import { Section, SettingsScreen } from './settings-screen';
import { ApprovalsRow } from './settings-appearance';
import { selectConnectedSiteCount } from './settings-status';
import { useExplain } from './settings-explain';

/** sites: who is connected, what any site may ask, and where its requests open */
export const SettingsSites = () => {
  const navigate = usePopupNav();
  const { explainProps, sheet } = useExplain();
  return (
    <SettingsScreen title='sites' category='sites' home backPath={PopupPath.SETTINGS}>
      <Section>
        <Row
          type='value'
          label='connected sites'
          description='a site sees only what you approve'
          value={String(useStore(selectConnectedSiteCount))}
          preload={PopupPath.SETTINGS_CONNECTED_SITES}
          onPress={() => navigate(PopupPath.SETTINGS_CONNECTED_SITES)}
        />
        <Row
          type='screen'
          label='what sites may ask'
          description='ask, on or off for each kind of request'
          preload={PopupPath.SETTINGS_SITE_ASKS}
          onPress={() => navigate(PopupPath.SETTINGS_SITE_ASKS)}
        />
        <ApprovalsRow
          description='nobody else sees this'
          {...explainProps('appearance.approvals')}
        />
      </Section>
      {sheet}
    </SettingsScreen>
  );
};
