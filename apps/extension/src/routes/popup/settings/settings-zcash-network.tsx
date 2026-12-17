import { useExperiment } from '../../../hooks/experiments';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from '../../../state';
import { useZcashChainCheck, useZcashWorkerSync } from '../../../hooks/zcash-sync';
import { selectEffectiveKeyInfo, selectEnabledNetworks } from '../../../state/keyring';
import { formatBlockMonth, rescanStartHeight } from '../../../utils/zcash-blocks';
import { rescanZcash } from '../../../services/zcash-resync';
import {
  RescanDateInput,
  dateOfBlock,
  rescanHeightOf,
  rescanHeightOk,
} from '../../../components/zcash/sync-status';
import {
  ZCASH_COMMUNITY_LIGHTWALLETD,
  ZCASH_MAINNET_ENDPOINTS,
  findPresetByUrl,
} from '../../../config/zcash-endpoints';
import { loadPersonalNodes, type PersonalZcashNode } from '../../../services/rotko-cloud/client';
import { CopyButton } from '@repo/ui/components/ui/copy-button';
import { measurePresetLatencies } from '../../../state/keyring/endpoint-latency';
import { nodeLabel } from '../../../state/keyring/node-info';
import { hostOf } from '../../../net/destination';
import { PopupPath } from '../paths';
import { Section, SettingsScreen } from './settings-screen';
import { NodeSheet } from './node-sheet';
import { Row } from '@repo/ui/components/ui/row';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { Button } from '@repo/ui/components/ui/button';
import { Clipped } from '@repo/ui/components/ui/clipped';
import { cn } from '@repo/ui/lib/utils';
import { useExplain, type ExplainId } from './settings-explain';
import { OptionsRow } from './sheet-options';
import { selectChosenZcashBackend } from '../../../state/networks';
import { ZCASH_BACKENDS, zcashNodeHint } from '../../../state/keyring/zcash-backend';
import type { ExplorerLinks } from '../../../state/privacy';
import { BUNDLED_SERVICE_CONFIG } from '../../../services/voting/bundled-config';
import { usePopupNav } from '../../../utils/navigate';

type Explain = (id: ExplainId) => { onExplain?: (label: string) => void };

/** why the chain is not verified, in words (fly-verify.ts ChainCheck reasons) */
const UNVERIFIED_REASON: Record<string, string> = {
  testnet: 'testnet · chain proofs are mainnet only',
  lightwalletd: "chain not verified · this node can't prove it",
  unreachable: "chain not verified · the node's proof didn't arrive",
  clock: "this computer's clock looks off",
};

/** the wallet's stored birthday (an external system, read once per wallet) */
const useBirthday = (vaultId: string | undefined) => {
  const [h, setH] = useState<number | null>(null);
  useEffect(() => {
    if (!vaultId) {
      return;
    }
    let live = true;
    const key = `zcashBirthday_${vaultId}`;
    void chrome.storage.local.get(key).then(r => {
      if (live) {
        setH(Number.isFinite(Number(r[key])) && r[key] != null ? Number(r[key]) : null);
      }
    });
    return () => {
      live = false;
    };
  }, [vaultId]);
  return [h, setH] as const;
};

const speedTest = async () =>
  new Map([...(await measurePresetLatencies())].map(([url, l]) => [url, l.rttMs]));

/** the zcash node sheet: the user picks a node, never its kind - the node says what it is */
export const ZcashNodeSheet = ({
  open,
  onOpenChange,
  className,
  onExplain,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  className?: string;
  onExplain?: (label: string) => void;
}) => {
  const endpoint = useStore(s => s.networks.networks.zcash.endpoint) ?? '';
  const setEndpoint = useStore(s => s.networks.setNetworkEndpoint);
  const navigate = usePopupNav();
  const [personalNodes, setPersonalNodes] = useState<PersonalZcashNode[]>([]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let live = true;
    void loadPersonalNodes().then(nodes => {
      if (live) {
        setPersonalNodes(nodes);
      }
    });
    return () => {
      live = false;
    };
  }, [open]);

  const presets = [
    ...ZCASH_MAINNET_ENDPOINTS,
    ...personalNodes
      .filter(n => !ZCASH_MAINNET_ENDPOINTS.some(p => p.url === n.url))
      .map(n => ({
        id: `own-${n.id}`,
        label: n.label,
        url: n.url,
        region: 'community' as const,
        kind: n.kind === 'tee-zcash' ? 'your tee agent' : 'your node',
      })),
  ];

  const communityList = (
    <div className='flex max-h-44 flex-col gap-1.5 overflow-y-auto border-t border-border-soft pt-3'>
      <span className='text-[11px] tracking-[0.06em] text-fg-muted'>
        community zcash nodes (forums · native grpc)
      </span>
      <span className='text-xs leading-relaxed text-fg-muted'>
        browser extensions need grpc-web · use these as upstream inside your tee agent or zidecar
      </span>
      <div className='flex flex-col divide-y divide-border-soft border border-border-soft bg-elev-1'>
        {ZCASH_COMMUNITY_LIGHTWALLETD.map(n => (
          <div key={n.id} className='flex items-center justify-between gap-2 px-2.5 py-2'>
            <div className='flex min-w-0 flex-col'>
              <span className='truncate text-xs text-fg-high lowercase'>{n.label}</span>
              <span className='truncate font-mono text-[11px] text-fg-muted'>{n.url}</span>
            </div>
            <CopyButton text={n.url} label={`copy ${n.label}`} />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <NodeSheet
      open={open}
      onOpenChange={onOpenChange}
      className={className}
      title='zcash node'
      presets={presets}
      current={endpoint}
      egress='zcash-servers'
      measure={speedTest}
      onPick={url => setEndpoint('zcash', url)}
      ownHint={zcashNodeHint}
      onExplain={onExplain}
      custom={communityList}
      extra={
        <Row
          type='value'
          label='deploy your own node or agent'
          description='rotko cloud · pay in zec · optional'
          onExplain={onExplain}
          onPress={() => {
            onOpenChange(false);
            navigate(PopupPath.CLOUD);
          }}
        />
      }
    />
  );
};

/** memo decoys and the mempool watch are zidecar's own; a lightwalletd has neither */
const ZcashWireRows = ({ explainProps }: { explainProps: Explain }) => {
  const memo = useStore(s => s.networks.networks.zcash.memoSyncStrategy ?? 'private');
  const mempool = useStore(s => s.networks.networks.zcash.mempoolWatch ?? 'off');
  const zidecar = useStore(s => !!ZCASH_BACKENDS[selectChosenZcashBackend(s)].extras);
  const setMemo = useStore(s => s.networks.setMemoSyncStrategy);
  const setMempool = useStore(s => s.networks.setMempoolWatch);
  const needs = zidecar ? undefined : 'needs a zidecar node';
  return (
    <>
      <Row
        type='toggle'
        label='memo decoys'
        description={
          needs ??
          (memo === 'private'
            ? 'the node sees 3x the buckets, not which are yours'
            : 'the node sees only your buckets')
        }
        disabled={!zidecar}
        checked={memo === 'private'}
        onChange={v => void setMemo('zcash', v ? 'private' : 'fast')}
        {...explainProps('privacy.zcashMemoDecoys')}
      />
      <Row
        type='toggle'
        label="see payments before they're mined"
        description={needs ?? 'the node sees a check every 10 s'}
        disabled={!zidecar}
        checked={mempool === 'on'}
        onChange={v => void setMempool('zcash', v ? 'on' : 'off')}
        {...explainProps('privacy.zcashInstantPending')}
      />
    </>
  );
};

const EXPLORER_OPTIONS: readonly { value: ExplorerLinks; label: string; desc: string }[] = [
  { value: 'off', label: 'off', desc: 'nothing leaves zafu' },
  { value: 'copy', label: 'copy', desc: 'you choose where to paste it' },
  { value: 'open', label: 'open', desc: 'the explorer sees your ip and the transaction' },
];

/** what a transaction shows of its block explorer page: nothing, a link to copy, or one to open */
export const ExplorerLinksRow = ({ onExplain }: { onExplain?: (label: string) => void }) => {
  const value = useStore(s => s.privacy.settings.explorerLinks);
  const setSetting = useStore(s => s.privacy.setSetting);
  return (
    <OptionsRow
      label='explorer links'
      description='the explorer sees your ip and the txid you open'
      value={value}
      options={EXPLORER_OPTIONS}
      onPick={v => void setSetting('explorerLinks', v)}
      onExplain={onExplain}
    />
  );
};

/** the zcash switches that are plain booleans, as data */
const TOGGLES: readonly {
  key: 'zcashTransparentEachBlock' | 'enableTransactionHistory' | 'openZcashLinks';
  label: string;
  description: string;
  explainId: ExplainId;
}[] = [
  {
    key: 'zcashTransparentEachBlock',
    label: 'check transparent each block',
    description: 'the node sees these addresses checked together',
    explainId: 'privacy.zcashTransparentEachBlock',
  },
  {
    key: 'enableTransactionHistory',
    label: 'keep history on this computer',
    description: 'stays here · nobody else sees it',
    explainId: 'privacy.txHistory',
  },
  {
    key: 'openZcashLinks',
    label: 'open zcash: payment links',
    description: 'a page can fill a send · you review it',
    explainId: 'privacy.zcashLinks',
  },
];

const ToggleRow = ({ t, explainProps }: { t: (typeof TOGGLES)[number]; explainProps: Explain }) => {
  const checked = useStore(s => s.privacy.settings[t.key]);
  const setSetting = useStore(s => s.privacy.setSetting);
  return (
    <Row
      type='toggle'
      label={t.label}
      description={t.description}
      checked={checked}
      onChange={v => void setSetting(t.key, v)}
      {...explainProps(t.explainId)}
    />
  );
};

const toggle = (key: (typeof TOGGLES)[number]['key'], explainProps: Explain) => (
  <ToggleRow t={TOGGLES.find(t => t.key === key)!} explainProps={explainProps} />
);

/** zcash: what your zcash node learns (SetZcash.dc.html). off, it says where to turn it on. */
export const SettingsZcashNetwork = () => {
  const on = useStore(s => selectEnabledNetworks(s).includes('zcash'));
  return on ? <ZcashOn /> : <ZcashOff />;
};

/** history is every network's, so it stays reachable while zcash is off */
const ZcashOff = () => {
  const navigate = usePopupNav();
  const { explainProps, sheet } = useExplain();
  return (
    <SettingsScreen title='zcash' category='zcash' home backPath={PopupPath.SETTINGS_NETWORK}>
      <Section>
        <Row
          type='value'
          label='zcash is off'
          description='a network that is off is never contacted'
          value='turn on'
          preload={PopupPath.SETTINGS_DEVICES}
          onPress={() => navigate(PopupPath.SETTINGS_DEVICES)}
        />
        {toggle('enableTransactionHistory', explainProps)}
      </Section>
      {sheet}
    </SettingsScreen>
  );
};

/**
 * heights come from the zcash worker. this screen owns rescan: from a date
 * (starts from) or from the wallet's start; both run the same rescan service
 * as the home sync strip. the note database is shared, so either one resyncs
 * every wallet on this computer.
 */
const ZcashOn = () => {
  const vote = useExperiment('vote');
  const navigate = usePopupNav();
  const vaultId = useStore(selectEffectiveKeyInfo)?.id;
  const endpoint = useStore(s => s.networks.networks.zcash.endpoint);
  const preset = endpoint ? findPresetByUrl(endpoint) : undefined;
  // local progress only: opening this screen asks no node
  const { workerSyncHeight, workerChainHeight: tip, workerFailure: failure } = useZcashWorkerSync();
  const [birthday, setBirthday] = useBirthday(vaultId);
  const chain = useZcashChainCheck();
  const paused = chain?.status === 'failed';
  const node = chain?.node;

  const [params] = useSearchParams();
  const [sheet, setSheet] = useState<'start' | 'date' | 'node' | null>(() =>
    params.get('sheet') === 'node' ? 'node' : null,
  );
  const [date, setDate] = useState('');
  const [resyncing, setResyncing] = useState(false);
  const fromDate = rescanHeightOf(date);
  const { explainProps, sheet: explainSheet } = useExplain();
  // a row whose tap has nothing else to open shows its explanation
  const openExplain = (id: Parameters<typeof explainProps>[0], label: string) =>
    (explainProps(id) as { onExplain?: (l: string) => void }).onExplain?.(label);

  const rescan = async (h: number) => {
    setSheet(null);
    setResyncing(true);
    try {
      const height = await rescanZcash(h);
      if (height !== undefined) {
        setBirthday(height);
      }
    } catch (err) {
      console.error('[zcash] rescan failed:', err);
    } finally {
      setResyncing(false);
    }
  };

  const behind = tip && workerSyncHeight ? Math.max(0, tip - workerSyncHeight) : null;
  const syncing = resyncing || (behind != null && behind > 10);
  const pct =
    syncing && tip ? Math.min(100, Math.round((workerSyncHeight / tip) * 100)) : undefined;

  const status = resyncing
    ? 'reading the chain again'
    : paused
      ? "this server's chain didn't check out"
      : failure
        ? failure.message
        : !workerSyncHeight
          ? 'connecting'
          : syncing
            ? 'syncing'
            : 'up to date';

  return (
    <SettingsScreen title='zcash' category='zcash' home backPath={PopupPath.SETTINGS_NETWORK}>
      <div className='flex flex-col gap-4'>
        <Section title='node'>
          <div className='relative flex h-[58px] items-center gap-3 px-3.5'>
            <span
              className={cn(
                'size-2 shrink-0',
                failure || paused
                  ? 'bg-hanko'
                  : status === 'up to date'
                    ? 'bg-success'
                    : 'bg-zigner-gold',
              )}
            />
            <span className='flex min-w-0 grow flex-col gap-[3px]'>
              <Clipped className='text-sm text-fg-high'>{status}</Clipped>
              <Clipped className='text-[11px] text-fg-muted'>
                {[
                  workerSyncHeight > 0 && `block ${workerSyncHeight.toLocaleString()}`,
                  chain?.status === 'checked'
                    ? 'chain checked'
                    : chain?.reason === 'clock'
                      ? "this computer's clock looks off"
                      : 'chain not verified',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Clipped>
            </span>
            {pct != null && <span className='text-label text-fg-muted'>{pct}%</span>}
            {pct != null && (
              <span
                className='absolute bottom-0 left-0 h-0.5 bg-zigner-gold transition-[width]'
                style={{ width: `${pct}%` }}
              />
            )}
          </div>
          <Row
            type='value'
            label='node'
            description={[
              !preset && endpoint && 'your own node',
              chain?.status === 'checked'
                ? `chain checked against zcash's proof of work${chain.tip ? ` to block ${chain.tip.toLocaleString()}` : ''}`
                : chain?.status === 'failed'
                  ? "this server's chain didn't check out"
                  : (chain?.reason && UNVERIFIED_REASON[chain.reason]) || 'chain not verified',
            ]
              .filter(Boolean)
              .join(' · ')}
            value={preset?.label ?? ((endpoint && hostOf(endpoint)) || 'auto')}
            onPress={() => setSheet('node')}
            {...explainProps('network.zcashNode')}
          />
          {/* drawn before the node answers too, so nothing below moves when it does */}
          <Row
            type='value'
            label='server'
            description={
              node
                ? [node.fullNode && `on ${node.fullNode}`, node.codeUrl && 'tap to read its code']
                    .filter(Boolean)
                    .join(' · ')
                : 'asked on the next sync'
            }
            value={node ? nodeLabel(node) : '-'}
            onPress={() =>
              node?.codeUrl
                ? void chrome.tabs.create({ url: node.codeUrl })
                : openExplain('network.zcashServer', 'server')
            }
            {...explainProps('network.zcashServer')}
          />
          <Row
            type='value'
            label='connection'
            description={
              node?.protocol === 'HTTP/3'
                ? 'quic · every packet encrypted · forward secret'
                : node?.protocol
                  ? 'tls · forward secret'
                  : 'measured on the next sync'
            }
            value={node?.protocol ?? '-'}
            onPress={() => openExplain('network.zcashConnection', 'connection')}
            {...explainProps('network.zcashConnection')}
          />
          <Row
            type='value'
            label='starts from'
            description='the node sees where your sync starts'
            value={birthday != null ? formatBlockMonth(birthday) : 'auto'}
            onPress={() => {
              setDate(dateOfBlock(birthday ?? 0));
              setSheet('date');
            }}
            disabled={resyncing}
            {...explainProps('network.zcashStartsFrom')}
          />
          <Row
            type='screen'
            label='sync again from the start'
            description='for a missing payment or a wrong balance'
            onPress={() => setSheet('start')}
            disabled={resyncing}
          />
        </Section>

        <Section title='what the node learns'>
          <ZcashWireRows explainProps={explainProps} />
          {toggle('zcashTransparentEachBlock', explainProps)}
        </Section>

        <Section title='history and links'>
          {toggle('enableTransactionHistory', explainProps)}
          <ExplorerLinksRow {...explainProps('privacy.explorerLinks')} />
          {toggle('openZcashLinks', explainProps)}
          {vote && (
            <Row
              type='value'
              label='voting servers'
              description='they see your ip when you vote'
              value={String(BUNDLED_SERVICE_CONFIG.vote_servers.length)}
              preload={PopupPath.SETTINGS_VOTING}
              onPress={() => navigate(PopupPath.SETTINGS_VOTING)}
            />
          )}
        </Section>
      </div>

      <ZcashNodeSheet
        open={sheet === 'node'}
        onOpenChange={o => setSheet(o ? 'node' : null)}
        onExplain={explainProps('network.ownNode').onExplain}
      />

      <Sheet
        open={sheet === 'start'}
        onOpenChange={o => setSheet(o ? 'start' : null)}
        title='sync zcash again?'
      >
        <p className='text-[13px]/[1.6] text-fg'>
          this resyncs zcash for every wallet on this computer, each read again from its own start.
          your keys and your zec are not touched.
        </p>
        <span className='text-label text-fg-muted'>you can keep using zafu</span>
        <div className='flex gap-2 pt-1'>
          <Button variant='secondary' className='w-[110px]' onClick={() => setSheet(null)}>
            not now
          </Button>
          <Button className='flex-1' onClick={() => void rescan(rescanStartHeight(birthday))}>
            sync again
          </Button>
        </div>
      </Sheet>

      <Sheet
        open={sheet === 'date'}
        onOpenChange={o => setSheet(o ? 'date' : null)}
        title='sync again from a date'
      >
        <label className='flex h-12 items-center justify-between gap-3 border border-border-soft bg-elev-2 px-3.5 text-sm'>
          <span className='text-fg-muted'>starts from</span>
          <RescanDateInput value={date} onChange={setDate} />
        </label>
        {rescanHeightOk(fromDate) && (
          <p className='text-[13px]/[1.6] text-fg'>
            zafu forgets what it has found and reads again from block {fromDate.toLocaleString()}.
            anything received before that block is not found again.
          </p>
        )}
        <div className='flex gap-2 pt-1'>
          <Button variant='secondary' className='w-[110px]' onClick={() => setSheet(null)}>
            not now
          </Button>
          <Button
            variant='danger'
            className='flex-1'
            disabled={!rescanHeightOk(fromDate)}
            onClick={() => void rescan(fromDate)}
          >
            read again from {rescanHeightOk(fromDate) ? fromDate.toLocaleString() : 'a date'}
          </Button>
        </div>
      </Sheet>
      {explainSheet}
    </SettingsScreen>
  );
};
