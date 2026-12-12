import type { ReactNode } from 'react';
import { useStore } from '../../../state';
import { useDestinationsOn } from './use-stored';
import { usePopupNav } from '../../../utils/navigate';
import { PopupPath } from '../paths';
import { Section, SettingsScreen } from './settings-screen';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Row, RowGroup } from '@repo/ui/components/ui/row';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { networkNames } from './settings-status';
import { selectEnabledNetworks } from '../../../state/keyring';
import { useDisableNetwork, useEnableNetwork } from '../../../hooks/enable-network';
import { NETWORK_BLURB } from '../../../components/network-sheet';
import { getNetwork, getSubnetworks, getTopLevelNetworks } from '../../../config/networks';
import { useExperiment } from '../../../hooks/experiments';
import { useExplain, type ExplainId } from './settings-explain';
import { DiscoveryRelayRow, PeopleRelayRow, useDiscoveryOn } from './relay-rows';

type Explain = (id: ExplainId) => { onExplain?: (label: string) => void };
type NetworkRow = (p: { explainProps: Explain }) => ReactNode;

const TalksToRow: NetworkRow = () => {
  const navigate = usePopupNav();
  const on = useDestinationsOn();
  return (
    <Row
      type='value'
      label='everything zafu talks to'
      description='chain · people · swap and buy · voting'
      value={on === undefined ? undefined : `${on} on`}
      preload={PopupPath.SETTINGS_CONNECTIONS}
      onPress={() => navigate(PopupPath.SETTINGS_CONNECTIONS)}
    />
  );
};

const ContactedRow: NetworkRow = () => {
  const navigate = usePopupNav();
  return (
    <Row
      type='screen'
      label='what zafu contacted lately'
      description='kept on this computer only'
      preload={PopupPath.SETTINGS_CONTACTED}
      onPress={() => navigate(PopupPath.SETTINGS_CONTACTED)}
    />
  );
};

const PeopleRelay: NetworkRow = ({ explainProps }) => (
  <PeopleRelayRow {...explainProps('privacy.peopleRelay')} />
);

/** discovery's relay, while zid and discovery are on */
const DiscoveryRelay: NetworkRow = ({ explainProps }) => {
  const zid = useStore(s => s.privacy.settings.enableIdentity);
  const discovery = useDiscoveryOn();
  return zid && discovery ? (
    <DiscoveryRelayRow {...explainProps('privacy.contactDiscoveryRelay')} />
  ) : null;
};

const isTestnet = (n: string) => n.endsWith('-testnet');

/** the one place a network turns on or off; its node and chains live on its own screen */
const NetworkSwitches: NetworkRow = () => {
  const enabled = useStore(useShallow(selectEnabledNetworks));
  const disable = useDisableNetwork();
  const enable = useEnableNetwork();
  const [open, setOpen] = useState(false);
  const beta = useExperiment('hyperliquid');
  const { explainProps, sheet } = useExplain();
  return (
    <>
      {/* no-explain: opens the switches, and each of them explains itself */}
      <Row
        type='value'
        label='networks'
        description='a network that is off is never contacted'
        value={networkNames(enabled).join(' · ') || 'none on'}
        onPress={() => setOpen(true)}
      />
      <Sheet open={open} onOpenChange={setOpen} title='networks'>
        <RowGroup>
          {/* a network's own testnet sits right under it while it is on; its other
              subnetworks (penumbra's ibc chains) are destinations, not switches here */}
          {getTopLevelNetworks(beta, enabled).flatMap(n => [
            <Row
              key={n}
              type='toggle'
              label={getNetwork(n).name}
              description={NETWORK_BLURB[n]}
              checked={enabled.includes(n)}
              onChange={on => void (on ? enable(n) : disable(n))}
              {...explainProps(`network.${n}Enable` as ExplainId)}
            />,
            ...(enabled.includes(n) ? getSubnetworks(n).filter(isTestnet) : []).map(sub => (
              <Row
                key={sub}
                type='toggle'
                className='pl-8'
                label='testnet'
                description={NETWORK_BLURB[sub]}
                checked={enabled.includes(sub)}
                onChange={on => void (on ? enable(sub) : disable(sub))}
                {...explainProps(`network.${sub}Enable` as ExplainId)}
              />
            )),
          ])}
        </RowGroup>
      </Sheet>
      {sheet}
    </>
  );
};

/** a network's node, sync and chains, while it is on */
const NETWORK_SCREENS: readonly { id: string; path: PopupPath; description: string }[] = [
  {
    id: 'zcash',
    path: PopupPath.SETTINGS_ZCASH_NETWORK,
    description: 'node, what it learns, voting',
  },
  {
    id: 'penumbra',
    path: PopupPath.SETTINGS_PENUMBRA_NETWORK,
    description: 'node, ibc chains, sync while closed',
  },
];

const NetworkScreens: NetworkRow = () => {
  const navigate = usePopupNav();
  const enabled = useStore(useShallow(selectEnabledNetworks));
  return NETWORK_SCREENS.filter(n => enabled.includes(n.id)).map(n => (
    <Row
      key={n.id}
      type='screen'
      label={`${n.id} settings`}
      description={n.description}
      preload={n.path}
      onPress={() => navigate(n.path)}
    />
  ));
};

/**
 * The network screen, as data. "how zafu goes out" is the transport slot:
 * empty (and so not drawn) until "send over nym" (#84) adds its row there.
 */
const SECTIONS: readonly { title: string; rows: readonly NetworkRow[] }[] = [
  // untitled: the screen is already called networks
  { title: '', rows: [NetworkSwitches, NetworkScreens] },
  { title: 'how zafu goes out', rows: [] },
  { title: 'destinations', rows: [TalksToRow, ContactedRow, PeopleRelay, DiscoveryRelay] },
];

/** networks: which are on, and who sees you online (SetNetworks.dc.html) */
export const SettingsNetwork = () => {
  const { explainProps, sheet } = useExplain();
  return (
    <SettingsScreen title='networks' category='network' home backPath={PopupPath.SETTINGS}>
      <div className='flex flex-col gap-4'>
        {SECTIONS.filter(s => s.rows.length).map(s => (
          <Section key={s.title} title={s.title || undefined}>
            {s.rows.map((R, i) => (
              <R key={i} explainProps={explainProps} />
            ))}
          </Section>
        ))}
      </div>
      {sheet}
    </SettingsScreen>
  );
};
