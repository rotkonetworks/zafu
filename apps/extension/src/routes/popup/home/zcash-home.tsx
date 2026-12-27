import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

import { useStore } from '../../../state';
import { selectZcashBackend, selectZcashEndpoint } from '../../../state/networks';
import { contactsSelector } from '../../../state/contacts';
import {
  selectEffectiveKeyInfo,
  keyRingSelector,
  selectPenumbraOnly,
} from '../../../state/keyring';
import { selectActiveZcashWallet, selectZcashIsMainnet } from '../../../state/wallets';
import { zcashViewKey } from '../../../state/zcash-view-key';
import { CAPS, walletKind } from '../../../signing/wallet-kind';
import {
  activeAccountIndex,
  activeZcashStoreId,
  activePocketBirthday,
  hotStoreBase,
} from '../../../state/pockets';
import { Sensitive } from '../../../components/sensitive';
import type { SyncNotice } from '../../../components/zcash/sync-status';
import { PopupPath } from '../paths';
import { useTransparentAddresses } from '../../../hooks/use-transparent-addresses';
import { useZcashSyncStatus } from '../../../hooks/zcash-sync';
import { useTransparentBalance } from '../../../hooks/zcash-transparent-balance';
import { newTip } from '../../../transparent/zcash-check';
import { ago } from '../../../transparent/chain-check';
import {
  acceptUnverifiedNodeInWorker,
  type HistoryEntry,
} from '../../../state/keyring/network-worker';
import {
  EMPTY_POOL_BALANCES,
  useWorkerValue,
  zcashBirthdayQuery,
  keepPocketFigure,
  zcashWorkerQuery,
} from '../../../hooks/zcash-pool-balances';
import { ShieldTransparent } from '../../../components/zcash/shield-transparent';
import { InFlightCard, PendingLine } from '../../../components/in-flight-card';
import { IRONWOOD_MIGRATION, nu63ActivationHeight } from '../../../config/feature-flags';
import { rescanStartHeight } from '../../../utils/zcash-blocks';
import { rescanZcash, retryZcashSync } from '../../../services/zcash-resync';
import { IronwoodMigrate } from '../send/ironwood-migrate';
import { usePasswordGate } from '../../../hooks/password-gate';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { StatusSlot } from '@repo/ui/components/ui/status-slot';
import { Button } from '@repo/ui/components/ui/button';
import { fmtZecHero } from './format';
import { ACTION_LABEL, CHAIN_NOTICE, chainNoticeOf, type ChainAction } from './chain-notice';
import { HistoryContent, AskHistorySheet } from './history';
import { HOME_LOOK, type HomeLook } from './look';
import { zcashNetworkOf } from '../../../config/networks';
import { SyncStrip } from '../../../components/wallet/sync-strip';
import { EmptyBox, HomeScreen } from './home-screen';
import {
  BalanceGroup,
  BalanceRow,
  LineActions,
  Tile,
} from '../../../components/wallet/balance-rows';
import type { BalanceView } from '../../../components/wallet/balance-hero';
import { SharedWallets } from './shared-wallets';
import { Row, RowGroup } from '@repo/ui/components/ui/row';
import { BuyInFlight } from '../../../components/buy-in-flight';
import { PaymentInFlight, usePaymentMoves } from '../../../components/payment-in-flight';
import { SwapInFlight } from '../../../components/swap-in-flight';
import { BUY_PRELOAD, openBuyPage } from '../../../buy/open';
import { LP_PRELOAD, openLpPage } from '../../../lp/open';
import { useExperiment } from '../../../hooks/experiments';
import { LpCard, LpWave } from '../../../components/lp-card';
import { PAY_APPS } from '../../../buy/apps';
import { Clipped } from '@repo/ui/components/ui/clipped';
import { shorten } from '@repo/ui/lib/utils';

const zec = (zat: bigint) => fmtZecHero(Number(zat) / 1e8);

const NO_PENDING: HistoryEntry[] = [];

/** BigInt() throws on a malformed amount string from an older record */
const zatOf = (s: string | undefined): bigint => {
  try {
    return BigInt(s ?? 0);
  } catch {
    return 0n;
  }
};

/** what an unconfirmed send is doing, in its own words */
const PENDING_VERB: Record<NonNullable<HistoryEntry['kind']>, string> = {
  send: 'sending',
  shield: 'shielding',
  migrate: 'moving to ironwood',
};

const NO_KEY: SyncNotice = {
  tone: 'warn',
  text: "zafu can't read this wallet's viewing key, so it can't sync",
  meta: 'please scan your signer again',
};

/** zcash home: sync strip, hero balance, actions, in-flight, pools, activity */
export const ZcashContent = ({
  hasMnemonic,
  watchOnly,
  nudge,
}: {
  hasMnemonic?: boolean;
  watchOnly?: { label: string; mainnet: boolean; orchardFvk?: string; ufvk?: string; id?: string };
  nudge?: ReactNode;
}) => {
  const hasWallet = !!(hasMnemonic || watchOnly);
  const isMainnet = useStore(selectZcashIsMainnet);
  const look: HomeLook = HOME_LOOK[zcashNetworkOf(isMainnet)];
  const liquidity = useExperiment('liquidity');
  const zidecarUrl = useStore(selectZcashEndpoint);
  const zcashBackend = useStore(selectZcashBackend);
  const {
    chainTip,
    workerSyncHeight,
    failure: syncFailure,
    notesPreparing,
    chain,
  } = useZcashSyncStatus();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const selectedKeyInfo = useStore(selectEffectiveKeyInfo);
  const penumbraOnly = useStore(selectPenumbraOnly);
  // the turnstile migration is an ironwood build on the zigner QR: offered
  // only to a signer that reads it (not keystone, ledger, frost or a viewing key)
  const zcashWallet = useStore(selectActiveZcashWallet);
  const kind = selectedKeyInfo && walletKind(selectedKeyInfo, zcashWallet);
  // the active pocket's own worker store and zip32 account
  const storeId = useStore(activeZcashStoreId);
  // a hot wallet's birthday is kept apart per chain
  const storeBase = useStore(hotStoreBase);
  const pocketAccount = useStore(activeAccountIndex);
  // a pocket's own birthday (the chain tip when it was created); undefined
  // for account 0 or a pocket that recorded none, meaning "use the wallet's"
  const pocketBirthday = useStore(activePocketBirthday);
  const keyRing = useStore(keyRingSelector);
  const { requestAuth, PasswordModal } = usePasswordGate();
  // hooks stay above the no-wallet early return below
  const { findByAddress } = useStore(contactsSelector);
  const [shieldOpen, setShieldOpen] = useState(false);
  const [zecOpen, setZecOpen] = useState(false);

  // shielded balance from the worker, cached per pocket store and re-read on
  // sync progress and height changes. No figure yet is "loading" (`0n` is
  // both "no funds" and "not asked yet"; conflating them read as "your money
  // is gone"); a failed re-read keeps the figure it had. A pocket switch keeps
  // the last pocket's figure on screen, dimmed, until this pocket's lands
  // (the pocket sheet's intent preload usually has it cached already); a
  // wallet switch never shows the last wallet's.
  const balance = useWorkerValue(
    { ...zcashWorkerQuery.balance(storeId), placeholderData: keepPocketFigure(storeId) },
    workerSyncHeight,
  );
  const shieldedZat = balance.data ?? 0n;
  const balanceState = balance.data !== undefined ? 'ready' : balance.isError ? 'error' : 'loading';

  // wallet birthday - used to show progress relative to start, not block 0
  const birthdayQuery = zcashBirthdayQuery(
    hasWallet ? (storeBase ?? selectedKeyInfo?.id) : undefined,
  );
  const walletBirthday = useQuery(birthdayQuery).data ?? 0;

  // the transparent figure is the last check: asked on intent, never on a timer
  const { tAddresses, pqAddress, allTAddresses, lookBack, due } =
    useTransparentAddresses(isMainnet);
  const transparent = useTransparentBalance(
    allTAddresses,
    due ? ask => lookBack(ask, queryClient) : undefined,
  );
  const transparentZat = transparent.last?.zat ?? 0n;
  const tip = chainTip?.height ?? 0;
  const eachBlock = useStore(s => s.privacy.settings.zcashTransparentEachBlock);
  // opted in: each new tip the sync sees asks again, only while zafu is open
  const lastRead = transparent.last !== undefined;
  useEffect(() => {
    if (lastRead && newTip(eachBlock, tip, transparent.last)) {
      transparent.check(tip);
    }
  }, [lastRead, eachBlock, tip, allTAddresses.length]);

  // per-pool split (orchard legacy / ironwood active)
  const poolsQ = useWorkerValue(
    { ...zcashWorkerQuery.pools(storeId), placeholderData: keepPocketFigure(storeId) },
    workerSyncHeight,
  );
  const pools = poolsQ.data ?? EMPTY_POOL_BALANCES;

  // Sends broadcast but not confirmed. Their inputs are already deducted from
  // the figure (markNotesSpentLocally runs at broadcast); these lines say why.
  // Never another pocket's: these are not carried over a switch.
  const pendingSends =
    useWorkerValue(zcashWorkerQuery.pending(storeId), workerSyncHeight).data ?? NO_PENDING;
  // a payment's move is the payment's first step: its own card says where it stands
  const payMoves = usePaymentMoves();

  // the figures still show the pocket switched away from: dimmed, never current
  const held = balance.isPlaceholderData || poolsQ.isPlaceholderData;

  // NU6.3 turnstile migration flow (feature-flagged; see feature-flags.ts)
  const [showIronwoodMigrate, setShowIronwoodMigrate] = useState(false);
  // Height a rescan has been REQUESTED for but not yet confirmed. A rescan
  // deletes the note database, so it does not happen on one click.
  const [rescanConfirmHeight, setRescanConfirmHeight] = useState<number | null>(null);

  const rescan = (h: number) =>
    void rescanZcash(h)
      .then(height => {
        if (height !== undefined) {
          queryClient.setQueryData(birthdayQuery.queryKey, height);
          void queryClient.resetQueries({ queryKey: zcashWorkerQuery.balance(storeId).queryKey });
        }
      })
      .catch(err => console.error('[zcash] rescan failed:', err));

  // pending shielded change (our own unconfirmed sends, a pending migrate) is
  // held, not spendable, and not gone - so it counts in the figure
  const shieldedTotal = shieldedZat + pools.pendingTotal;
  const totalZat = shieldedTotal + transparentZat;

  if (!hasWallet) {
    return (
      <div className='flex flex-col items-center justify-center py-12 text-center'>
        {penumbraOnly ? (
          <div className='text-sm text-fg-muted'>this wallet is for penumbra only</div>
        ) : (
          <>
            <div className='text-sm text-fg-muted'>no zcash wallet</div>
            <div className='text-xs text-fg-muted mt-1'>
              create a wallet or import a viewing key from zigner
            </div>
          </>
        )}
      </div>
    );
  }

  // a cold wallet sync cannot start for (useZcashAutoSync) says so here, never a silent 0%
  const keyless =
    !hasMnemonic && kind !== 'ledger-transparent' && !!zcashWallet && !zcashViewKey(zcashWallet);

  const chainHeight = chainTip?.height ?? 0;
  // A pocket's own birthday is the scan floor once it has one: its notes
  // cannot predate its creation. Account 0 falls back to the wallet's.
  const effectiveBirthday = pocketBirthday ?? walletBirthday;
  const scanRange = Math.max(1, chainHeight - effectiveBirthday);
  const scanProgress = Math.max(0, workerSyncHeight - effectiveBirthday);
  const caughtUp = chainHeight > 0 && workerSyncHeight >= chainHeight;
  // Synced means every block up to the tip was scanned - that is what makes
  // the balance correct. Server-side proof status trails it and is not a
  // reason to read "syncing" forever. FLOOR, never round: 99.5% is not done.
  const allSynced = chainHeight > 0 && scanProgress >= scanRange;
  // workerSyncHeight at or below the start means nothing scanned yet; the
  // server's own pipeline says nothing about this wallet's balance.
  const overallPct = caughtUp ? 100 : Math.min(100, (scanProgress / scanRange) * 100);

  const balanceView: BalanceView =
    syncFailure?.kind === 'chainUnproven'
      ? 'paused'
      : held
        ? 'held'
        : balanceState === 'error' && totalZat === 0n
          ? 'error'
          : balanceState === 'loading' && totalZat === 0n
            ? 'loading'
            : allSynced
              ? 'ready'
              : totalZat === 0n
                ? 'unknown'
                : 'partial';

  const inFlight = pendingSends.filter(t => t.status === 'pending' && !payMoves.has(t.id));
  const failedSends = pendingSends.filter(t => t.status === 'failed');
  // never checked: keep the transparent row and its "check now" on screen rather
  // than calling the pocket empty, or coins paid to its address would have no
  // way to be found from here (nothing is asked until the person asks)
  const tUnchecked = transparent.last === null;
  const empty = totalZat === 0n && inFlight.length === 0 && balanceState === 'ready' && !tUnchecked;
  const reading = totalZat === 0n && balanceState === 'loading';

  // NU6.3 turnstile: eligible once the flag is on, activation has passed,
  // and legacy orchard funds remain
  const ironwoodLive =
    IRONWOOD_MIGRATION && (chainTip?.height ?? 0) >= nu63ActivationHeight(isMainnet);
  const ironwoodEligible =
    ironwoodLive && kind !== undefined && CAPS[kind].migrate && pools.orchard > 0n;

  // a signer that cannot spend legacy orchard says so instead of offering the move
  const orchardRefusal =
    ironwoodLive && pools.orchard > 0n && kind ? CAPS[kind].refuses?.orchard : undefined;

  // the node's chain: paused when its proof did not check out or stopped
  // coming, a quiet word when it is not verified or the clock is off
  const chainNotice = chainNoticeOf(syncFailure?.kind === 'chainUnproven', chain);
  const chainSlot = chainNotice && CHAIN_NOTICE[chainNotice];
  const chainActions: Record<ChainAction, () => void> = {
    choose: () => navigate(`${PopupPath.SETTINGS_NETWORKS}?network=zcash`),
    accept: () =>
      void acceptUnverifiedNodeInWorker(chain?.serverUrl ?? zidecarUrl, isMainnet).then(
        retryZcashSync,
      ),
  };
  const chainMessage = chainSlot && (
    <StatusSlot
      tone={chainSlot.tone}
      icon={chainSlot.icon}
      action={chainSlot.actions?.map(a => ({ label: ACTION_LABEL[a], onClick: chainActions[a] }))}
    >
      <span className='text-fg-high'>{chainSlot.lines[0]}</span>
      <span>{chainSlot.lines[1]}</span>
    </StatusSlot>
  );

  // one message at a time: the chain > ironwood move > orchard waits > backup
  // nudge > a chain that is only not verified
  const urgent = !chainSlot?.quiet && chainMessage;
  const messageSlot: ReactNode = urgent ? (
    urgent
  ) : orchardRefusal ? (
    <StatusSlot icon='i-ph-lock-simple'>
      <span className='text-fg-high'>
        {orchardRefusal.title} · <Sensitive className='tabular'>{zec(pools.orchard)}</Sensitive> zec
      </span>
    </StatusSlot>
  ) : ironwoodEligible ? (
    <StatusSlot
      tone='gold'
      icon='i-lucide-arrow-right-left'
      action={{ label: 'move to ironwood', onClick: () => setShowIronwoodMigrate(true) }}
    >
      <span className='text-fg-high'>
        orchard is closing · <Sensitive className='tabular'>{zec(pools.orchard)}</Sensitive> zec
      </span>
    </StatusSlot>
  ) : (
    (nudge ??
    chainMessage ?? (
      <StatusSlot
        tone='warn'
        icon='i-ph-warning'
        action={
          pqAddress
            ? {
                label: 'move to pq',
                onClick: () =>
                  navigate(PopupPath.SEND, {
                    state: { prefillRecipient: pqAddress, network: 'zcash' },
                  }),
              }
            : undefined
        }
      >
        <span className='text-fg-high'>ironwood pq upgrade risk</span>
        <span>
          {pqAddress
            ? 'nu8 bonsai pq transparent (tu1…) is available for cold storage.'
            : 're-scan zigner v0.20+ to set up pq transparent cold storage.'}
        </span>
      </StatusSlot>
    ))
  );

  // the pool rows deep-link to their notes; the route exists only with the flag
  const openPoolNotes = IRONWOOD_MIGRATION
    ? (pool: string) => () => navigate(`${PopupPath.POOL_NOTES}?pool=${pool}`)
    : () => undefined;

  const nameOf = (addr?: string) =>
    addr && (findByAddress(addr)?.contact.name ?? shorten(addr, 8, 4));

  return (
    <HomeScreen
      look={look}
      strip={
        <SyncStrip
          network='zcash'
          rebuilds
          synced={allSynced}
          failure={syncFailure?.kind === 'chainUnproven' ? null : syncFailure}
          notice={keyless ? NO_KEY : undefined}
          preparing={notesPreparing}
          percent={overallPct}
          connecting={chainHeight <= 0}
          currentHeight={workerSyncHeight}
          targetHeight={chainHeight}
          startBlock={effectiveBirthday}
          onRetry={retryZcashSync}
          onRescan={h => setRescanConfirmHeight(rescanStartHeight(h))}
        />
      }
      view={balanceView}
      amount={zec(totalZat)}
      spendable={totalZat > 0n}
      watermark={!empty}
    >
      {PasswordModal}
      <InFlightCard>
        {(inFlight.length > 0 || failedSends.length > 0) && (
          <>
            {inFlight.map(t => (
              <PendingLine
                key={t.id}
                tone='gold'
                icon='i-zafu-enso'
                title={
                  <>
                    {PENDING_VERB[t.kind ?? 'send']}{' '}
                    <Sensitive className='tabular'>
                      {zec(zatOf(t.recipientAmount ?? t.amount))}
                    </Sensitive>
                    {t.kind !== 'migrate' && t.recipient && ` to ${nameOf(t.recipient)}`}
                  </>
                }
                status='waiting for a block'
              />
            ))}
            {failedSends.length > 0 && (
              // the inputs were marked spent at broadcast and are held until
              // the chain is re-read; saying "your funds are back" would be a lie
              <PendingLine
                tone='danger'
                icon='i-ph-warning'
                title={
                  failedSends.length === 1
                    ? 'a payment was not mined in time'
                    : `${failedSends.length} payments were not mined in time`
                }
                status='its zec shows again once the chain is read'
                // never the chain tip: orchard activation (or the pocket's own
                // birthday) can never hide a note
                action={{
                  label: 'read again',
                  onClick: () =>
                    setRescanConfirmHeight(rescanStartHeight(effectiveBirthday || null)),
                }}
              />
            )}
          </>
        )}
      </InFlightCard>
      <BuyInFlight />
      <SwapInFlight />
      <PaymentInFlight />

      {messageSlot}

      {reading || balanceView === 'error' || balanceView === 'paused' ? null : empty ? (
        <EmptyBox look={look} />
      ) : (
        <BalanceGroup heading={look.heading} held={held}>
          <BalanceRow
            tile={<Tile tone='accent'>z</Tile>}
            label='shielded'
            tag={
              <span className='flex items-center gap-1 text-[11px] text-fg-muted'>
                <span className='i-lucide-shield size-[11px]' />
                private
              </span>
            }
            amount={zec(shieldedTotal)}
            onPress={() => setZecOpen(true)}
          />
          <BalanceRow
            tile={<Tile tone='warn'>t</Tile>}
            label='transparent'
            tag={
              <Clipped className='text-[11px] text-fg-muted'>
                <span className='text-warn'>public</span>
                {transparent.checking
                  ? ' · checking'
                  : transparent.failed
                    ? ' · no answer'
                    : transparent.last && ` · ${ago(transparent.last.at)}`}
              </Clipped>
            }
            amount={transparent.last ? zec(transparentZat) : undefined}
            onPress={openPoolNotes('transparent')}
            // check now stays beside a balance too: shield is not the only way to ask again
            action={
              <span className='flex shrink-0 items-center gap-1'>
                <LineActions
                  actions={[
                    {
                      icon: 'i-lucide-refresh-cw',
                      label: 'check now',
                      onPress: () => transparent.check(tip),
                      busy: transparent.checking,
                    },
                  ]}
                />
                {pqAddress && (
                  <Button
                    variant='secondary'
                    size='sm'
                    className='shrink-0 border-surface-border text-fg-high'
                    onClick={() =>
                      navigate(PopupPath.SEND, {
                        state: { sourcePool: 'pq', network: 'zcash' },
                      })
                    }
                  >
                    send pq
                  </Button>
                )}
                {transparentZat > 0n && (
                  <Button
                    variant='secondary'
                    size='sm'
                    className='shrink-0 border-surface-border text-network-accent'
                    onClick={() => {
                      setShieldOpen(true);
                      transparent.check(tip);
                    }}
                  >
                    shield
                  </Button>
                )}
              </span>
            }
          />
        </BalanceGroup>
      )}

      {hasMnemonic && look.swap && <LpCard storeId={storeId} />}

      <SharedWallets />

      <HistoryContent network='zcash' penumbraAccount={0} limit={3} />

      {/* the shield flow (hot one-tap or zigner QR) rises in a sheet - the
          transparent row never grows */}
      {/* the zec row: buying with cash first, then what moves zec */}
      <Sheet open={zecOpen} onOpenChange={setZecOpen} title={`${look.unit} · shielded`}>
        <RowGroup>
          {look.buy && (
            <Row
              type='screen'
              media={<Tile tone='accent'>+</Tile>}
              label='buy with cash'
              preload={BUY_PRELOAD}
              description={PAY_APPS.filter(a => !a.off)
                .map(a => a.name)
                .join(', ')}
              onPress={openBuyPage}
            />
          )}
          {look.swap && (
            <Row
              type='screen'
              label='swap'
              description='to or from another coin'
              onPress={() => navigate(PopupPath.SWAP)}
            />
          )}
          {hasMnemonic && look.swap && liquidity && (
            <Row
              type='screen'
              className='bg-zigner-gold/10'
              media={
                <span className='grid size-[30px] shrink-0 place-items-center border border-zigner-gold'>
                  <LpWave />
                </span>
              }
              label='provide liquidity'
              preload={LP_PRELOAD}
              description="thorchain's zec pool · earns swap fees"
              onPress={openLpPage}
            />
          )}
          {totalZat > 0n && (
            <Row type='screen' label='send' onPress={() => navigate(PopupPath.SEND)} />
          )}
          <Row type='screen' label='receive' onPress={() => navigate(PopupPath.RECEIVE)} />
          {IRONWOOD_MIGRATION && (
            <Row type='screen' label='notes' onPress={() => void openPoolNotes('ironwood')?.()} />
          )}
        </RowGroup>
      </Sheet>

      <Sheet open={shieldOpen} onOpenChange={setShieldOpen} title='shield'>
        <ShieldTransparent
          transparentZat={transparentZat}
          utxoLoading={transparent.checking}
          hasMnemonic={hasMnemonic}
          watchOnly={watchOnly}
          tAddresses={tAddresses}
          pqAddress={pqAddress}
          funded={transparent.last?.funded}
          isMainnet={isMainnet}
          zidecarUrl={zidecarUrl}
        />
      </Sheet>

      {/* the first payment: keep a history on this computer, or only the balance */}
      <AskHistorySheet hasFunds={totalZat > 0n} />

      {/* Rescan confirmation: it drops every scanned note and re-reads the
          chain from `height` upward, so the cost is stated before it runs. */}
      <Sheet
        open={rescanConfirmHeight !== null}
        onOpenChange={open => !open && setRescanConfirmHeight(null)}
        title='read the chain again?'
      >
        {rescanConfirmHeight !== null && (
          <div className='flex flex-col gap-3 text-xs leading-snug'>
            <p className='text-fg-muted'>
              zafu forgets what it has found and reads again from block{' '}
              <span className='tabular text-fg-high'>{rescanConfirmHeight.toLocaleString()}</span>.
              your balance reads zero until it finishes, and{' '}
              <span className='text-fg-high'>
                anything received before that block is not found again
              </span>
              .
            </p>
            <Button
              variant='danger'
              onClick={() => {
                const h = rescanConfirmHeight;
                setRescanConfirmHeight(null);
                rescan(h);
              }}
            >
              read again from {rescanConfirmHeight.toLocaleString()}
            </Button>
            <Button variant='secondary' onClick={() => setRescanConfirmHeight(null)}>
              not now
            </Button>
          </div>
        )}
      </Sheet>

      {ironwoodLive && showIronwoodMigrate && selectedKeyInfo && (
        <IronwoodMigrate
          onClose={() => setShowIronwoodMigrate(false)}
          walletId={storeId ?? selectedKeyInfo.id}
          serverUrl={zidecarUrl}
          backend={zcashBackend}
          mainnet={isMainnet}
          accountIndex={pocketAccount}
          ufvk={zcashViewKey(watchOnly)}
          orchardZat={pools.orchard > 0n ? pools.orchard : shieldedZat}
          isHotWallet={kind === 'hot'}
          getVaultUnlock={
            kind === 'hot'
              ? async () => {
                  // behind the password prompt, like shield and send; null on
                  // cancel returns the flow to review
                  const authorized = await requestAuth();
                  return authorized ? keyRing.getVaultUnlock(selectedKeyInfo.id) : null;
                }
              : undefined
          }
        />
      )}
    </HomeScreen>
  );
};
