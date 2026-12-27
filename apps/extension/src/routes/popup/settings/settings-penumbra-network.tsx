import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Row, RowGroup } from '@repo/ui/components/ui/row';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { Button } from '@repo/ui/components/ui/button';
import { getCosmosChain, type CosmosChainId } from '@repo/wallet/networks/cosmos/chains';
import { useStore } from '../../../state';
import { selectEnabledNetworks, type NetworkType } from '../../../state/keyring';
import { useDisableNetwork, useEnableNetwork } from '../../../hooks/enable-network';
import { usePenumbraTotalIn } from '../../../hooks/penumbra-total-in';
import {
  getRegistryEndpoints,
  PENUMBRA_MAINNET_ENDPOINTS,
} from '../../../config/penumbra-endpoints';
import { getSubnetworks } from '../../../config/networks';
import { IS_BETA_BUILD } from '../../../config/feature-flags';
import { usePopupNav } from '../../../utils/navigate';
import { probeAllPenumbra } from '../../../state/keyring/penumbra-endpoint-latency';
import { hostOf } from '../../../net/destination';
import { getClearCacheStepLabel, type ClearCacheProgress } from '../../../message/services';
import { resyncPenumbraFromStart } from '../../../services/penumbra-resync';
import { PopupPath } from '../paths';
import { Section, SettingsScreen } from './settings-screen';
import { NodeSheet } from './node-sheet';
import { useExplain } from './settings-explain';
import { RpcPoolSheet } from './transparent-chain-endpoints';

// the bundled registry, resolved once per realm: no remote fetch, and a stable identity
const PRESETS = getRegistryEndpoints();
/** a penumbra ibc chain: a network zafu can turn on, with a cosmos chain config */
type Chain = Extract<CosmosChainId, NetworkType>;
const CHAINS = getSubnetworks('penumbra').filter((c): c is Chain => c !== 'penumbra2-testnet');
const TESTNET_ENDPOINT =
  PENUMBRA_MAINNET_ENDPOINTS.find(p => p.id === 'penumbra2-rotko')?.url ??
  'https://penumbra2.rotko.net';
const MAINNET_ENDPOINT =
  PENUMBRA_MAINNET_ENDPOINTS.find(p => p.isDefault)?.url ?? 'https://penumbra.rotko.net';

const speedTest = async () => {
  const results = await probeAllPenumbra(PRESETS);
  return new Map(PRESETS.map((p, i) => [p.url, results[i]?.ok ? results[i].latencyMs : null]));
};

const chainName = (id: Chain) => getCosmosChain(id).name.toLowerCase();

type Open = 'node' | 'ibc' | 'resync' | Chain | null;

const openFrom = (params: URLSearchParams): Open => {
  const chain = params.get('chain');
  return chain && CHAINS.includes(chain) ? chain : params.get('sheet') === 'node' ? 'node' : null;
};

/** one ibc chain: on or off, and the nodes it reads from */
const ChainSheet = ({ id, onClose }: { id: Chain; onClose: () => void }) => {
  const on = useStore(s => selectEnabledNetworks(s).includes(id));
  const [draftOn, setDraftOn] = useState(on);
  const disable = useDisableNetwork();
  const enable = useEnableNetwork();
  const gone = getCosmosChain(id).deprecation;
  const { explainProps, sheet } = useExplain();
  const changed = draftOn !== on;
  return (
    <RpcPoolSheet
      chainId={id}
      open
      onOpenChange={o => !o && onClose()}
      pending={changed}
      onCommit={async () => {
        if (changed) {
          await (draftOn ? enable(id) : disable(id));
        }
      }}
    >
      {gone && <StatusSlot tone='warn'>please move funds out by {gone.moveOutBy}</StatusSlot>}
      <RowGroup className='shrink-0'>
        <Row
          type='toggle'
          label={`use ${chainName(id)}`}
          checked={draftOn}
          onChange={setDraftOn}
          {...explainProps('network.ibcChainToggle')}
        />
      </RowGroup>
      {sheet}
    </RpcPoolSheet>
  );
};

/** penumbra network screen (SetPenumbraNet.dc.html): node, ibc chains, turn off */
export const SettingsPenumbraNetwork = () => {
  const navigate = usePopupNav();
  const [params] = useSearchParams();
  const [open, setOpen] = useState<Open>(() => openFrom(params));
  const enabled = useStore(selectEnabledNetworks);
  const endpoint = useStore(s => s.networks.networks.penumbra.endpoint) ?? '';
  const isTestnet =
    endpoint.includes('penumbra2.rotko.net') || endpoint.includes('127.0.0.1:18080');
  const setEndpoint = useStore(s => s.networks.setNetworkEndpoint);
  const { totalIn, setTotalIn } = usePenumbraTotalIn();
  const keepSyncing = useStore(s => s.privacy.settings.keepPenumbraSyncing);
  const checkDeposits = useStore(s => s.privacy.settings.enableTransparentBalances);
  const setSetting = useStore(s => s.privacy.setSetting);
  const { explainProps, sheet: explainSheet } = useExplain();
  const [resyncing, setResyncing] = useState(false);
  const [progress, setProgress] = useState<ClearCacheProgress | null>(null);

  useEffect(() => {
    const handler = (message: unknown) => {
      if (
        typeof message === 'object' &&
        message !== null &&
        (message as { type?: string }).type === 'ClearCacheProgress'
      ) {
        setProgress(message as ClearCacheProgress);
      }
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, []);

  const resync = async () => {
    setOpen(null);
    setResyncing(true);
    try {
      await resyncPenumbraFromStart();
    } catch (err) {
      console.error('[penumbra] resync failed:', err);
      setResyncing(false);
    }
  };

  const progressPercent =
    progress && progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0;

  const chainsOn = CHAINS.filter(c => enabled.includes(c));
  const sheet = (o: Open) => (next: boolean) => setOpen(next ? o : null);

  return (
    <SettingsScreen title='penumbra' category='network' backPath={PopupPath.SETTINGS_NETWORK}>
      <div className='flex flex-col gap-4'>
        {resyncing && (
          <StatusSlot tone='gold' progress={progress ? progressPercent : undefined}>
            <span>{progress ? getClearCacheStepLabel(progress.step) : 'starting over...'}</span>
          </StatusSlot>
        )}
        <RowGroup>
          {IS_BETA_BUILD && (
            <Row
              type='toggle'
              label='penumbra testnet'
              description='connect to penumbra 2 simplex testnet (penumbra2.rotko.net)'
              checked={isTestnet}
              onChange={on =>
                void setEndpoint('penumbra', on ? TESTNET_ENDPOINT : MAINNET_ENDPOINT)
              }
              {...explainProps('network.penumbraTestnet')}
            />
          )}
          {IS_BETA_BUILD && (
            <Row
              type='screen'
              label='penumbra 2 pq testnet wallet'
              description='embedded ligerito hvzk + wots+c testnet wallet'
              onPress={() => navigate(PopupPath.PENUMBRA2_TESTNET)}
            />
          )}
          <Row
            type='value'
            label='node'
            description='it sees your ip and what you sync'
            value={hostOf(endpoint) ?? 'auto'}
            onPress={() => setOpen('node')}
            {...explainProps('network.penumbraNode')}
          />
          <Row
            type='value'
            label='ibc chains'
            description='a chain is contacted only once it is on'
            value={
              chainsOn.length === 0
                ? 'off'
                : chainsOn.length > 2
                  ? `${chainsOn.length} on`
                  : `${chainsOn.map(chainName).join(', ')} on`
            }
            onPress={() => setOpen('ibc')}
            {...explainProps('network.ibcChains')}
          />
          <Row
            type='value'
            label='total in'
            value={totalIn}
            onPress={() => void setTotalIn(totalIn === 'usd' ? 'um' : 'usd')}
            {...explainProps('network.totalIn')}
          />
          <Row
            type='toggle'
            label='keep syncing when closed'
            description='the node sees zafu reading while closed'
            checked={keepSyncing}
            onChange={v => void setSetting('keepPenumbraSyncing', v)}
            {...explainProps('network.keepSyncingClosed')}
          />
          <Row
            type='toggle'
            label='check deposit addresses'
            description='each chain asked sees the addresses checked, from your ip'
            checked={checkDeposits}
            onChange={v => void setSetting('enableTransparentBalances', v)}
            {...explainProps('privacy.transparentBalances')}
          />
        </RowGroup>
        <Section title='if something looks wrong'>
          <Row
            type='value'
            label='sync again from the start'
            description='for a missing payment or a wrong balance'
            onPress={() => setOpen('resync')}
            disabled={resyncing}
            {...explainProps('network.penumbraResync')}
          />
        </Section>
      </div>

      <NodeSheet
        open={open === 'node'}
        onOpenChange={sheet('node')}
        title='penumbra node'
        presets={PRESETS}
        current={endpoint}
        egress='penumbra-servers'
        measure={speedTest}
        onPick={url => setEndpoint('penumbra', url)}
        onExplain={explainProps('network.ownNode').onExplain}
      />

      <Sheet open={open === 'ibc'} onOpenChange={sheet('ibc')} title='ibc chains'>
        <RowGroup>
          {CHAINS.map(c => (
            <Row
              key={c}
              type='value'
              label={chainName(c)}
              value={enabled.includes(c) ? 'on' : 'off'}
              onPress={() => setOpen(c)}
              {...explainProps('network.ibcChainToggle')}
            />
          ))}
        </RowGroup>
      </Sheet>

      {open && CHAINS.includes(open) && <ChainSheet id={open} onClose={() => setOpen('ibc')} />}

      <Sheet open={open === 'resync'} onOpenChange={sheet('resync')} title='sync penumbra again?'>
        <p className='text-[13px]/[1.6] text-fg'>
          this resyncs penumbra for every wallet on this computer, each read again from its own
          start. your keys and your funds are not touched.
        </p>
        <span className='text-label text-fg-muted'>zafu reloads once the sync is cleared</span>
        <div className='flex gap-2 pt-1'>
          <Button variant='secondary' className='w-[110px]' onClick={() => setOpen(null)}>
            not now
          </Button>
          <Button className='flex-1' onClick={() => void resync()}>
            sync again
          </Button>
        </div>
      </Sheet>
      {explainSheet}
    </SettingsScreen>
  );
};
