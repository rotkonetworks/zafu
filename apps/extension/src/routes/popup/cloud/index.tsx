/**
 * Rotko Cloud: deploy and control your Confidential Zcash TEE agent or
 * dedicated Zcash node (zakurad + zidecar) right inside Zafu.
 *
 * Strictly opt-in: nothing contacts api.rotko.net until the user connects and
 * approves the `'rotko-cloud'` egress destination.
 */

import { useEffect, useState } from 'react';
import { Button } from '@repo/ui/components/ui/button';
import { CopyButton } from '@repo/ui/components/ui/copy-button';
import { Input } from '@repo/ui/components/ui/input';
import { Row, RowGroup } from '@repo/ui/components/ui/row';
import { Segmented } from '@repo/ui/components/ui/segmented';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { useStore } from '../../../state';
import { keyRingSelector, selectEffectiveKeyInfo } from '../../../state/keyring';
import { getZidIndex, zidPreferenceFor } from '../../../state/identity';
import { requestEgressOptIn } from '../../../net/egress-opt-in';
import { ZCASH_COMMUNITY_LIGHTWALLETD } from '../../../config/zcash-endpoints';
import { PopupPath } from '../paths';
import { usePopupNav } from '../../../utils/navigate';
import {
  CLOUD_DEPLOY_TEMPLATES,
  ROTKO_CLOUD_EGRESS,
  ROTKO_CLOUD_ORIGIN,
  createCloudOrder,
  dripFaucet,
  enclaveUrlOf,
  fetchCloudAccount,
  fetchCloudVms,
  fetchFaucetStatus,
  fetchVmTeeStatus,
  getFaucetClaim,
  isZcashCloudVm,
  loadCloudSession,
  saveCloudSession,
  savePersonalNodes,
  settleCloudOrderOnCredit,
  signInRotkoCloud,
  vmPowerAction,
  vmSlugOf,
  type CloudAccount,
  type CloudDeployTemplate,
  type CloudFaucetClaim,
  type CloudFaucetStatus,
  type CloudOrder,
  type CloudSession,
  type CloudVm,
  type PersonalZcashNode,
  type TeeStatus,
} from '../../../services/rotko-cloud/client';

const shortAddr = (s?: string | null) =>
  !s ? '' : s.length <= 20 ? s : `${s.slice(0, 10)}...${s.slice(-8)}`;

const zecFromZat = (zatStr: string): string => {
  const n = Number(zatStr);
  return Number.isFinite(n) ? (n / 1e8).toFixed(8).replace(/\.?0+$/, '') : zatStr;
};

export const CloudPage = () => {
  const navigate = usePopupNav();
  const keyInfo = useStore(selectEffectiveKeyInfo);
  const keyRing = useStore(keyRingSelector);
  const currentEndpoint = useStore(s => s.networks.networks.zcash.endpoint) ?? '';
  const setNetworkEndpoint = useStore(s => s.networks.setNetworkEndpoint);
  const isHot = keyInfo?.type === 'mnemonic';

  const [tab, setTab] = useState<'servers' | 'deploy'>('servers');
  const [session, setSession] = useState<CloudSession | null>(null);
  const [account, setAccount] = useState<CloudAccount | null>(null);
  const [vms, setVms] = useState<CloudVm[]>([]);
  const [faucet, setFaucet] = useState<CloudFaucetStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Selected server sheet state
  const [selectedVm, setSelectedVm] = useState<CloudVm | null>(null);
  const [teeStatus, setTeeStatus] = useState<TeeStatus | null>(null);
  const [vmBusy, setVmBusy] = useState('');
  const [vmNote, setVmNote] = useState('');
  const [dripClaim, setDripClaim] = useState<CloudFaucetClaim | null>(null);

  // Deploy flow sheet state
  const [deployTemplate, setDeployTemplate] = useState<CloudDeployTemplate | null>(null);
  const [hostname, setHostname] = useState('');
  const [order, setOrder] = useState<CloudOrder | null>(null);
  const [deployBusy, setDeployBusy] = useState(false);

  const syncPersonalNodes = async (list: CloudVm[]) => {
    const nodes: PersonalZcashNode[] = [];
    for (const vm of list) {
      const url = enclaveUrlOf(vm);
      if (vm.os === 'tee-zcash' && url) {
        nodes.push({
          id: vmSlugOf(vm),
          label: (vm.name || `tee ${vmSlugOf(vm)}`).toLowerCase(),
          url,
          network: 'mainnet',
          kind: 'tee-zcash',
        });
      }
    }
    await savePersonalNodes(nodes);
  };

  const refresh = async (s: CloudSession) => {
    setBusy(true);
    setError('');
    try {
      const [acct, list, f] = await Promise.all([
        fetchCloudAccount(s.token),
        fetchCloudVms(s.token),
        fetchFaucetStatus(s.token).catch(() => null),
      ]);
      setAccount(acct);
      const zcashVms = list.filter(isZcashCloudVm);
      setVms(zcashVms);
      setFaucet(f);
      await syncPersonalNodes(zcashVms);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'could not reach rotko cloud');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let live = true;
    void loadCloudSession().then(saved => {
      if (live && saved) {
        setSession(saved);
        void refresh(saved);
      }
    });
    return () => {
      live = false;
    };
  }, []);

  const connect = async () => {
    if (!isHot || !keyInfo) {
      setError('seed wallet needed to sign in here · open rotko.net in a tab instead');
      return;
    }
    setError('');
    if (!(await requestEgressOptIn(ROTKO_CLOUD_EGRESS))) {
      return;
    }
    setBusy(true);
    try {
      const [mnemonic, pref, zidIndex] = await Promise.all([
        keyRing.getMnemonic(keyInfo.id),
        zidPreferenceFor(ROTKO_CLOUD_ORIGIN),
        getZidIndex(),
      ]);
      const next = await signInRotkoCloud(mnemonic, { pref, zidIndex });
      await saveCloudSession(next);
      setSession(next);
      await refresh(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'could not sign in to rotko cloud');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await saveCloudSession(null);
    setSession(null);
    setAccount(null);
    setVms([]);
    setFaucet(null);
    setSelectedVm(null);
  };

  const openVm = async (vm: CloudVm) => {
    setSelectedVm(vm);
    setTeeStatus(null);
    setVmNote('');
    setDripClaim(null);
    if (session && vm.os === 'tee-zcash' && vm.status === 'running') {
      try {
        const st = await fetchVmTeeStatus(session.token, vmSlugOf(vm));
        setTeeStatus(st);
      } catch {
        setTeeStatus(null);
      }
    }
  };

  const runPower = async (action: 'start' | 'stop' | 'reboot') => {
    if (!session || !selectedVm) {
      return;
    }
    setVmBusy(action);
    setVmNote('');
    try {
      await vmPowerAction(session.token, vmSlugOf(selectedVm), action);
      setVmNote(`${action} requested`);
      await refresh(session);
    } catch (e) {
      setVmNote(e instanceof Error ? e.message : `could not ${action}`);
    } finally {
      setVmBusy('');
    }
  };

  const selectEnclaveAsNode = async (url: string) => {
    setVmBusy('node');
    try {
      await setNetworkEndpoint('zcash', url);
      setVmNote('zafu now uses this enclave as its zcash node');
    } catch (e) {
      setVmNote(e instanceof Error ? e.message : 'could not switch zcash node');
    } finally {
      setVmBusy('');
    }
  };

  const runDrip = async (vm: CloudVm) => {
    if (!session) {
      return;
    }
    setVmBusy('drip');
    setVmNote('');
    try {
      const res = await dripFaucet(session.token, { vmid: vmSlugOf(vm), amount: '1' });
      setDripClaim({
        id: res.id,
        status: res.status,
        amount: res.amount ?? '1',
        address: res.address,
      });
      // Poll once briefly after 4s so the user sees sent/txid if fast
      setTimeout(() => {
        void getFaucetClaim(session.token, res.id)
          .then(setDripClaim)
          .catch(() => undefined);
      }, 4000);
    } catch (e) {
      setVmNote(e instanceof Error ? e.message : 'could not drip testnet taz');
    } finally {
      setVmBusy('');
    }
  };

  const startOrder = async () => {
    if (!session || !deployTemplate) {
      return;
    }
    setDeployBusy(true);
    setError('');
    try {
      const created = await createCloudOrder(session.token, session.identity, deployTemplate, {
        hostname,
      });
      setOrder(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'could not create order');
    } finally {
      setDeployBusy(false);
    }
  };

  const payOrderFromCredit = async () => {
    if (!session || !order) {
      return;
    }
    setDeployBusy(true);
    setError('');
    try {
      await settleCloudOrderOnCredit(session.token, order.id);
      setOrder(null);
      setDeployTemplate(null);
      setTab('servers');
      await refresh(session);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'could not pay from cloud balance');
    } finally {
      setDeployBusy(false);
    }
  };

  const payOrderInZafu = (o: CloudOrder) => {
    const zec = zecFromZat(o.payment.amount);
    const uri = `zcash:${o.payment.destination}?amount=${zec}&message=${encodeURIComponent(`Rotko order ${o.id}`)}`;
    navigate(PopupPath.LINK, { state: { uri } });
  };

  const sendToAgent = (address: string) => {
    setSelectedVm(null);
    navigate(PopupPath.LINK, { state: { uri: `zcash:${address}` } });
  };

  return (
    <div className='flex flex-col gap-4 p-4'>
      <div className='flex items-center justify-between gap-2'>
        <div className='flex items-center gap-2'>
          <button
            type='button'
            aria-label='back'
            onClick={() => navigate(PopupPath.TOOLS)}
            className='grid size-8 place-items-center border border-border-soft bg-elev-1 text-fg-muted hover:bg-elev-2 hover:text-fg-high'
          >
            <span className='i-ph-arrow-left size-4' />
          </button>
          <h1 className='text-base text-fg-high lowercase'>agent &amp; nodes</h1>
        </div>
        {session && (
          <div className='flex items-center gap-1.5'>
            <button
              type='button'
              onClick={() => void refresh(session)}
              disabled={busy}
              className='border border-border-soft bg-elev-1 px-2 py-1 text-xs text-fg-muted hover:bg-elev-2 hover:text-fg-high disabled:opacity-50'
            >
              {busy ? 'loading' : 'refresh'}
            </button>
            <button
              type='button'
              onClick={() => void signOut()}
              className='border border-border-soft bg-elev-1 px-2 py-1 text-xs text-fg-muted hover:bg-elev-2 hover:text-fg-high'
            >
              disconnect
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className='border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger'>
          {error}
        </div>
      )}

      {!session ? (
        <div className='flex flex-col gap-3 border border-border-soft bg-elev-1 p-4'>
          <span className='text-sm text-fg-high lowercase'>
            deploy your own zcash node or tee agent
          </span>
          <p className='text-xs leading-relaxed text-fg-muted'>
            run a hardware-sealed zcash tee agent or your own zakurad + zidecar node on rotko cloud,
            paid in shielded zec, and point zafu at it in one tap.
          </p>
          <p className='text-xs leading-relaxed text-fg-dim'>
            rotko cloud sees your ip and your rotko.net wallet id · nothing is sent until you
            connect
          </p>
          <Button onClick={() => void connect()} loading={busy} disabled={!isHot}>
            connect with this wallet
          </Button>
          <Button
            variant='secondary'
            onClick={() =>
              window.open('https://rotko.net/deploy?kind=tee', '_blank', 'noopener,noreferrer')
            }
          >
            open rotko.net in browser
          </Button>
        </div>
      ) : (
        <>
          <div className='flex items-center justify-between border border-border-soft bg-elev-1 px-3 py-2 text-xs'>
            <span className='text-fg-muted'>cloud balance</span>
            <span className='font-mono text-fg-high'>
              ${(account?.available_usd ?? 0).toFixed(2)}
            </span>
          </div>

          <Segmented
            label='cloud view'
            value={tab}
            onChange={setTab}
            options={[
              { value: 'servers', label: `my servers (${vms.length})` },
              { value: 'deploy', label: 'deploy' },
            ]}
          />

          {tab === 'servers' ? (
            vms.length === 0 ? (
              <div className='flex flex-col gap-3 border border-border-soft bg-elev-1 p-4'>
                <span className='text-xs text-fg-muted'>
                  no zcash nodes or tee agents on this account yet
                </span>
                <Button onClick={() => setTab('deploy')}>deploy a tee agent or node</Button>
              </div>
            ) : (
              <RowGroup>
                {vms.map(vm => {
                  const url = enclaveUrlOf(vm);
                  const activeNode = !!url && currentEndpoint.replace(/\/$/, '') === url;
                  return (
                    <Row
                      key={vmSlugOf(vm)}
                      type='value'
                      label={(vm.name || vm.os || vm.app?.kind || vmSlugOf(vm)).toLowerCase()}
                      description={[
                        vm.os === 'tee-zcash' ? 'tee agent · sev-snp' : vm.app?.kind,
                        vm.status,
                        activeNode ? 'active zafu node' : undefined,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      onPress={() => void openVm(vm)}
                    />
                  );
                })}
              </RowGroup>
            )
          ) : (
            <div className='flex flex-col gap-4'>
              <RowGroup>
                {CLOUD_DEPLOY_TEMPLATES.map(t => (
                  <Row
                    key={t.kind}
                    type='value'
                    label={t.label}
                    description={`${t.desc} · ${t.vcpu} vcpu · ${t.ramGb} gb`}
                    onPress={() => {
                      setDeployTemplate(t);
                      setOrder(null);
                      setHostname('');
                    }}
                  />
                ))}
              </RowGroup>

              <div className='flex flex-col gap-1.5'>
                <span className='kicker'>community zcash nodes (zcash forums)</span>
                <p className='text-xs text-fg-muted'>
                  prefer a non-rotko upstream? copy any public node below into your tee agent or
                  zidecar settings
                </p>
                <div className='flex flex-col divide-y divide-border-soft border border-border-soft bg-elev-1'>
                  {ZCASH_COMMUNITY_LIGHTWALLETD.map(n => (
                    <div key={n.id} className='flex items-center justify-between gap-2 px-3 py-2'>
                      <div className='flex min-w-0 flex-col'>
                        <span className='truncate text-xs text-fg-high lowercase'>{n.label}</span>
                        <span className='truncate font-mono text-[11px] text-fg-muted'>
                          {n.url}
                        </span>
                      </div>
                      <CopyButton text={n.url} label={`copy ${n.label}`} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Server & TEE Enclave control sheet */}
      <Sheet
        open={!!selectedVm}
        onOpenChange={o => {
          if (!o) {
            setSelectedVm(null);
          }
        }}
        title={selectedVm ? (selectedVm.name || vmSlugOf(selectedVm)).toLowerCase() : ''}
      >
        {selectedVm && (
          <div className='flex flex-col gap-3'>
            <div className='flex items-center justify-between text-xs text-fg-muted'>
              <span>
                {selectedVm.os === 'tee-zcash' ? 'amd sev-snp enclave' : selectedVm.app?.kind}
              </span>
              <span className='font-mono text-fg-high'>{selectedVm.status}</span>
            </div>

            {selectedVm.os === 'tee-zcash' && enclaveUrlOf(selectedVm) && (
              <>
                {teeStatus?.reachable && (
                  <div className='flex flex-col gap-2 border border-border-soft bg-elev-1 p-3 text-xs'>
                    <div className='flex items-center justify-between'>
                      <span className='text-fg-muted'>enclave network</span>
                      <span className='font-mono text-fg-high'>
                        {teeStatus.network || 'mainnet'}
                      </span>
                    </div>
                    {teeStatus.zcash_address_mainnet && (
                      <div className='flex items-center justify-between gap-2'>
                        <span className='truncate font-mono text-[11px] text-fg-muted'>
                          u1: {shortAddr(teeStatus.zcash_address_mainnet)}
                        </span>
                        <div className='flex items-center gap-1'>
                          <CopyButton text={teeStatus.zcash_address_mainnet} label='copy mainnet' />
                          <button
                            type='button'
                            onClick={() => sendToAgent(teeStatus.zcash_address_mainnet!)}
                            className='border border-border-soft px-2 py-0.5 text-[11px] text-fg-high hover:bg-elev-2'
                          >
                            fund
                          </button>
                        </div>
                      </div>
                    )}
                    {teeStatus.zcash_address_testnet && (
                      <div className='flex items-center justify-between gap-2'>
                        <span className='truncate font-mono text-[11px] text-fg-muted'>
                          utest1: {shortAddr(teeStatus.zcash_address_testnet)}
                        </span>
                        <div className='flex items-center gap-1'>
                          <CopyButton text={teeStatus.zcash_address_testnet} label='copy testnet' />
                          <button
                            type='button'
                            onClick={() => sendToAgent(teeStatus.zcash_address_testnet!)}
                            className='border border-border-soft px-2 py-0.5 text-[11px] text-fg-high hover:bg-elev-2'
                          >
                            fund
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <Button
                  loading={vmBusy === 'node'}
                  onClick={() => {
                    const u = enclaveUrlOf(selectedVm);
                    if (u) {
                      void selectEnclaveAsNode(u);
                    }
                  }}
                >
                  {currentEndpoint.replace(/\/$/, '') === enclaveUrlOf(selectedVm)
                    ? 'active zafu zcash node'
                    : 'use as my zcash node'}
                </Button>

                {faucet?.mode === 'drip' ? (
                  <Button
                    variant='secondary'
                    loading={vmBusy === 'drip'}
                    onClick={() => void runDrip(selectedVm)}
                  >
                    drip 1 taz to enclave (testnet)
                  </Button>
                ) : (
                  <Button
                    variant='secondary'
                    onClick={() =>
                      window.open('https://taz.rotko.net', '_blank', 'noopener,noreferrer')
                    }
                  >
                    open testnet taz faucet
                  </Button>
                )}

                {dripClaim && (
                  <div className='border border-border-soft bg-elev-1 px-3 py-2 font-mono text-[11px] text-fg-muted'>
                    drip {dripClaim.status}
                    {dripClaim.txid ? ` · ${shortAddr(dripClaim.txid)}` : ''}
                  </div>
                )}

                <div className='flex gap-2'>
                  <Button
                    variant='secondary'
                    className='flex-1'
                    onClick={() =>
                      window.open(enclaveUrlOf(selectedVm), '_blank', 'noopener,noreferrer')
                    }
                  >
                    open agent panel
                  </Button>
                  <Button
                    variant='secondary'
                    className='flex-1'
                    onClick={() =>
                      window.open(
                        `${enclaveUrlOf(selectedVm)!}/#connect`,
                        '_blank',
                        'noopener,noreferrer',
                      )
                    }
                  >
                    node &amp; upstream
                  </Button>
                </div>
              </>
            )}

            <div className='flex gap-2'>
              <Button
                variant='secondary'
                className='flex-1'
                loading={vmBusy === 'start'}
                disabled={selectedVm.status === 'running'}
                onClick={() => void runPower('start')}
              >
                start
              </Button>
              <Button
                variant='secondary'
                className='flex-1'
                loading={vmBusy === 'reboot'}
                disabled={selectedVm.status !== 'running'}
                onClick={() => void runPower('reboot')}
              >
                reboot
              </Button>
              <Button
                variant='secondary'
                className='flex-1'
                loading={vmBusy === 'stop'}
                disabled={selectedVm.status !== 'running'}
                onClick={() => void runPower('stop')}
              >
                stop
              </Button>
            </div>

            {vmNote && <span className='text-xs text-fg-muted'>{vmNote}</span>}
          </div>
        )}
      </Sheet>

      {/* Deploy & Pay in ZEC sheet */}
      <Sheet
        open={!!deployTemplate}
        onOpenChange={o => {
          if (!o) {
            setDeployTemplate(null);
            setOrder(null);
          }
        }}
        title={deployTemplate ? `deploy ${deployTemplate.label}` : ''}
      >
        {deployTemplate && !order && (
          <div className='flex flex-col gap-3'>
            <p className='text-xs leading-relaxed text-fg-muted'>{deployTemplate.desc}</p>
            <div className='flex justify-between border border-border-soft bg-elev-1 px-3 py-2 text-xs'>
              <span className='text-fg-muted'>spec</span>
              <span className='font-mono text-fg-high'>
                {deployTemplate.vcpu} vcpu · {deployTemplate.ramGb} gb · {deployTemplate.diskGb} gb
              </span>
            </div>
            <Input
              value={hostname}
              onChange={e => setHostname(e.target.value)}
              placeholder='optional name (e.g. my-zcash-node)'
              className='font-mono text-xs'
            />
            <Button onClick={() => void startOrder()} loading={deployBusy}>
              quote &amp; deploy in zec
            </Button>
          </div>
        )}

        {order && (
          <div className='flex flex-col gap-3'>
            <div className='flex justify-between border border-border-soft bg-elev-1 px-3 py-2 text-xs'>
              <span className='text-fg-muted'>first month</span>
              <span className='font-mono text-fg-high'>
                {zecFromZat(order.payment.amount)} zec (${order.price_usd_month.toFixed(2)})
              </span>
            </div>
            {(account?.available_usd ?? 0) >= order.price_usd_month && (
              <Button onClick={() => void payOrderFromCredit()} loading={deployBusy}>
                pay ${order.price_usd_month.toFixed(2)} from cloud balance
              </Button>
            )}
            <Button
              variant={
                (account?.available_usd ?? 0) >= order.price_usd_month ? 'secondary' : 'primary'
              }
              onClick={() => payOrderInZafu(order)}
            >
              pay from zafu wallet
            </Button>
            <div className='flex items-center justify-between gap-2 border border-border-soft bg-elev-1 px-3 py-2'>
              <span className='truncate font-mono text-[11px] text-fg-muted'>
                {shortAddr(order.payment.destination)}
              </span>
              <CopyButton text={order.payment.destination} label='copy payment address' />
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
