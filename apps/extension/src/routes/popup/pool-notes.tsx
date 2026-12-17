/**
 * Per-pool Zcash notes view (NU6.3 dual-pool + transparent).
 *
 * Lists the active wallet's funds grouped by pool: Ironwood (active),
 * Orchard (legacy, migrate-only after NU6.3), and Transparent (public -
 * t-address UTXOs, not shielded notes). A pool toggle filters between them;
 * shielded sections show a subtotal + count header and one row per note
 * (value, block height, spent/unspent, change flag); the transparent section
 * lists UTXOs with a public framing and a shield affordance.
 *
 * The home balance card deep-links here (`?pool=ironwood|orchard|transparent`)
 * so the hero balance and this view are the same thing at two depths:
 * glance = hero + hover split, tap = the full per-pool list.
 *
 * Reachable only when IRONWOOD_MIGRATION is ON (see config/feature-flags.ts);
 * the router gates the route and the tools screen gates the entry. Before
 * activation this is still safe to open - it is read-only and never builds a
 * transaction (the transparent tab's shield action runs the same flow as
 * home's ShieldTransparent component).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Segmented } from '@repo/ui/components/ui/segmented';
import { Button } from '@repo/ui/components/ui/button';
import { Sheet } from '@repo/ui/components/ui/sheet';
import { Sensitive } from '../../components/sensitive';
import { ShieldTransparent } from '../../components/zcash/shield-transparent';
import { useStore } from '../../state';
import { selectEffectiveKeyInfo } from '../../state/keyring';
import { messagesSelector } from '../../state/messages';
import {
  selectActiveZcashWallet,
  selectZcashIsMainnet,
  selectZcashUnit,
} from '../../state/wallets';
import { activeZcashStoreId } from '../../state/pockets';
import { getNotesInWorker, type DecryptedNoteWithTxid } from '../../state/keyring/network-worker';
import { useZcashSyncStatus } from '../../hooks/zcash-sync';
import { useTransparentAddresses } from '../../hooks/use-transparent-addresses';
import { useTransparentBalance } from '../../hooks/zcash-transparent-balance';
import type { Utxo } from '../../state/keyring/zidecar-client';
import { SettingsScreen } from './settings/settings-screen';
import { PopupPath } from './paths';
import { cn } from '@repo/ui/lib/utils';
import { Clipped } from '@repo/ui/components/ui/clipped';
import { selectZcashEndpoint } from '../../state/networks';

/** Shielded pool a note lives in. Records persisted pre-ironwood default to orchard. */
type NotePool = 'orchard' | 'ironwood';

/** Pool of a note; absent `pool` (pre-ironwood records) means orchard. */
const poolOf = (note: DecryptedNoteWithTxid): NotePool => note.pool ?? 'orchard';

/**
 * Per-pool note lists, matching the contract Agent C mirrors for balances
 * (PoolBalances) in components/zcash/pool-balance-card.tsx.
 *
 * TODO(agent-b): once the data-model slice lands, replace `usePoolNotes`
 * below with Agent B's shared per-pool note selector/hook, e.g.
 *   import { selectPoolNotes, type PoolNotes } from '../../state/keyring';
 * Do NOT invent a parallel note path - the fallback here reads the SAME
 * worker source (getNotesInWorker) the rest of the wallet uses and simply
 * partitions by pool, so swapping in the selector is a drop-in.
 */
export interface PoolNotes {
  /** legacy Orchard pool notes (migrate-only after NU6.3 activation). */
  orchard: DecryptedNoteWithTxid[];
  /** active Ironwood pool notes. */
  ironwood: DecryptedNoteWithTxid[];
}

/**
 * Format zatoshi -> zec string. Mirrors the home / pool-balance-card
 * formatter: trim trailing zeros but keep at least four decimals so note
 * amounts read consistently ("0.0001" not "0").
 */
const fmtZec = (zat: bigint): string => {
  const whole = zat / 100_000_000n;
  const frac = zat % 100_000_000n;
  const fracStr = frac.toString().padStart(8, '0');
  const trimmed = fracStr.replace(/0+$/, '');
  const padded = trimmed.length < 4 ? fracStr.slice(0, 4) : trimmed;
  return `${whole}.${padded}`;
};

/** true when the note has been spent (worker sets `spent` and/or spent_by_txid). */
const isSpent = (note: DecryptedNoteWithTxid): boolean =>
  note.spent === true || (!!note.spent_by_txid && note.spent_by_txid.length > 0);

/**
 * Subtotal of UNSPENT note values in zatoshi.
 *
 * This summed every note including ones the very same view labels "spent", so
 * a wallet that had spent its whole orchard balance still showed
 * "orchard - 7 notes / 4.9000 ZEC" above a list where every row read spent - * and contradicted the hero balance that links here. A pool subtotal means
 * "what is in this pool", and a spent note is not.
 */
const subtotal = (notes: DecryptedNoteWithTxid[]): bigint =>
  notes.reduce((sum, n) => (isSpent(n) ? sum : sum + BigInt(n.value)), 0n);

/**
 * Fallback per-pool notes hook. Fetches the wallet's full note set from the
 * worker (the established path used by note-sync / history) and partitions it
 * by pool. Replace with Agent B's selector when it merges - see PoolNotes.
 */
function usePoolNotes(walletId: string | undefined): {
  notes: PoolNotes;
  loading: boolean;
  error: string | null;
  refetch: () => void;
} {
  const [notes, setNotes] = useState<PoolNotes>({ orchard: [], ironwood: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // re-fetch as sync advances so newly-scanned notes appear live
  const { workerSyncHeight } = useZcashSyncStatus();

  const load = useCallback(() => {
    if (!walletId) {
      setNotes({ orchard: [], ironwood: [] });
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    getNotesInWorker('zcash', walletId)
      .then(all => {
        const orchard: DecryptedNoteWithTxid[] = [];
        const ironwood: DecryptedNoteWithTxid[] = [];
        for (const note of all) {
          (poolOf(note) === 'ironwood' ? ironwood : orchard).push(note);
        }
        // newest first - most-recently-scanned notes at the top
        orchard.sort((a, b) => b.height - a.height);
        ironwood.sort((a, b) => b.height - a.height);
        setNotes({ orchard, ironwood });
      })
      .catch(e => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [walletId]);

  useEffect(() => {
    load();
  }, [load, workerSyncHeight]);

  return { notes, loading, error, refetch: load };
}

const useUnit = () => useStore(selectZcashUnit);

/** single note row: value, height, spent/unspent, change flag; press to read its memo. */
function NoteRow({ note, onOpen }: { note: DecryptedNoteWithTxid; onOpen: () => void }) {
  const unit = useUnit();
  const spent = isSpent(note);
  const change = note.is_change === true;

  return (
    <button
      type='button'
      onClick={onOpen}
      className='flex w-full items-center gap-3 border border-border-soft bg-elev-1 p-3 text-left transition-colors hover:bg-elev-2'
    >
      <div
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center',
          spent ? 'bg-elev-2' : 'bg-green-500/10',
        )}
      >
        <span
          className={cn(
            'h-4 w-4',
            spent ? 'i-ph-minus text-fg-muted' : 'i-ph-coins text-green-400',
          )}
        />
      </div>

      <div className='min-w-0 flex-1'>
        <div className='flex items-center justify-between gap-2'>
          <span className='font-mono text-sm tabular-nums text-fg-high'>
            <Sensitive>
              {fmtZec(BigInt(note.value))} {unit}
            </Sensitive>
          </span>
          <span
            className={cn(
              'shrink-0 px-1.5 py-0.5 text-label leading-none',
              spent ? 'bg-elev-2 text-fg-dim' : 'bg-green-500/10 text-green-400',
            )}
          >
            {spent ? 'spent' : 'unspent'}
          </span>
        </div>
        <div className='mt-0.5 flex items-center gap-2'>
          <span className='text-xs text-fg-muted'>
            {note.height > 0 ? `block ${note.height.toLocaleString()}` : 'unconfirmed'}
          </span>
          {change && (
            <span className='bg-elev-2 px-1.5 py-0.5 text-label leading-none text-fg-dim'>
              change
            </span>
          )}
        </div>
      </div>
      <span className='i-ph-caret-right size-3.5 shrink-0 text-fg-dim' aria-hidden='true' />
    </button>
  );
}

/** subtotal + count header for a pool section. */
function PoolHeader({ label, notes }: { label: string; notes: DecryptedNoteWithTxid[] }) {
  const unit = useUnit();
  const count = notes.length;
  return (
    <div className='flex items-baseline justify-between gap-2 px-0.5'>
      <span className='text-data text-fg-high lowercase'>
        {label} - {count} note{count === 1 ? '' : 's'}
      </span>
      <span className='font-mono text-xs tabular-nums text-fg-muted'>
        <Sensitive>
          {fmtZec(subtotal(notes))} {unit}
        </Sensitive>
      </span>
    </div>
  );
}

type PoolFilter = 'ironwood' | 'orchard' | 'transparent';

const isPoolFilter = (v: string | null): v is PoolFilter =>
  v === 'ironwood' || v === 'orchard' || v === 'transparent';

/** per-pool toggle metadata - labels consistent with the home hover-reveal */
const POOL_TABS: { key: PoolFilter; icon: string; badge?: string }[] = [
  { key: 'ironwood', icon: 'i-ph-shield-check' },
  { key: 'orchard', icon: 'i-ph-clock', badge: 'legacy' },
  { key: 'transparent', icon: 'i-ph-eye', badge: 'public' },
];

/** single transparent UTXO row: value, address, block height - public framing. */
function UtxoRow({ utxo }: { utxo: Utxo }) {
  const unit = useUnit();
  return (
    <div className='flex items-center gap-3 border border-border-soft bg-elev-1 p-3'>
      <div className='flex h-9 w-9 shrink-0 items-center justify-center bg-elev-2'>
        <span className='i-ph-eye h-4 w-4 text-fg-muted' />
      </div>
      <div className='min-w-0 flex-1'>
        <div className='flex items-center justify-between gap-2'>
          <span className='font-mono text-sm tabular-nums text-fg-high'>
            <Sensitive>
              {fmtZec(utxo.valueZat)} {unit}
            </Sensitive>
          </span>
          <span className='shrink-0 bg-elev-2 px-1.5 py-0.5 text-label leading-none text-fg-dim'>
            public
          </span>
        </div>
        <div className='mt-0.5 flex items-center gap-2'>
          <Clipped head={12} tail={6} label='address' className='font-mono text-xs text-fg-muted'>
            {utxo.address}
          </Clipped>
          <span className='text-xs text-fg-muted'>
            {utxo.height > 0 ? `block ${utxo.height.toLocaleString()}` : 'unconfirmed'}
          </span>
        </div>
      </div>
    </div>
  );
}

export const PoolNotesPage = () => {
  const selectedKeyInfo = useStore(selectEffectiveKeyInfo);
  const activeZcashWallet = useStore(selectActiveZcashWallet);
  const storeId = useStore(activeZcashStoreId);
  const { notes, loading, error, refetch } = usePoolNotes(storeId);

  // deep-link support: home's balance card links here with ?pool=...
  const [searchParams] = useSearchParams();
  const poolParam = searchParams.get('pool');
  // ironwood is the active pool - default the toggle to it
  const [filter, setFilter] = useState<PoolFilter>(
    isPoolFilter(poolParam) ? poolParam : 'ironwood',
  );

  // transparent pool: t-address UTXOs (public), same hooks as home
  const hasMnemonic = selectedKeyInfo?.type === 'mnemonic';
  const watchOnly = hasMnemonic ? undefined : activeZcashWallet;
  const isMainnet = useStore(selectZcashIsMainnet);
  const zidecarUrl = useStore(selectZcashEndpoint);

  const active = filter === 'ironwood' ? notes.ironwood : notes.orchard;
  const label = filter === 'ironwood' ? 'ironwood' : 'orchard';

  const emptyCopy = useMemo(() => {
    if (filter === 'ironwood') {
      return 'no ironwood notes yet';
    }
    // orchard empty reads as a win, not an error: nothing left to migrate
    return 'no orchard notes - fully migrated';
  }, [filter]);

  return (
    <SettingsScreen title='pool notes' backPath={PopupPath.INDEX}>
      <div className='flex min-h-0 flex-1 flex-col gap-3'>
        {/* pool toggle - ironwood (active), orchard (legacy), transparent (public) */}
        <Segmented
          label='pool'
          value={filter}
          onChange={setFilter}
          options={POOL_TABS.map(t => ({
            value: t.key,
            label: t.badge ? `${t.key} (${t.badge})` : t.key,
            icon: t.icon,
          }))}
        />

        {filter === 'transparent' ? (
          <TransparentSection
            hasMnemonic={hasMnemonic}
            watchOnly={watchOnly ?? undefined}
            isMainnet={isMainnet}
            zidecarUrl={zidecarUrl}
          />
        ) : (
          <ShieldedSection
            label={label}
            active={active}
            loading={loading}
            error={error}
            refetch={refetch}
            emptyCopy={emptyCopy}
            filter={filter}
          />
        )}
      </div>
    </SettingsScreen>
  );
};

/** transparent (public) tab: subtotal, shield affordance, UTXO list. Opening it is what checks. */
const TransparentSection = ({
  hasMnemonic,
  watchOnly,
  isMainnet,
  zidecarUrl,
}: {
  hasMnemonic?: boolean;
  watchOnly?: { label: string; mainnet: boolean; orchardFvk?: string; ufvk?: string; id?: string };
  isMainnet: boolean;
  zidecarUrl: string;
}) => {
  const unit = useUnit();
  const queryClient = useQueryClient();
  const { tAddresses, pqAddress, allTAddresses, lookBack, due } =
    useTransparentAddresses(isMainnet);
  const sweep = (ask: Parameters<typeof lookBack>[0]) => lookBack(ask, queryClient);
  const {
    last,
    checking,
    failed,
    check,
    lookBack: askOlder,
  } = useTransparentBalance(allTAddresses, due ? sweep : undefined);
  // once per open, as soon as the addresses and whether this check looks back are known
  const ready = allTAddresses.length > 0 && due !== undefined;
  useEffect(() => {
    if (ready) {
      check();
    }
  }, [ready]);
  const transparentZat = last?.zat ?? 0n;
  // the coins themselves are this session's only; a check from disk has just the sum
  const utxos = last?.utxos ?? [];
  const utxoLoading = checking || (!failed && !last?.utxos);
  // a check read back from disk keeps the sum and how many addresses held it, not the coins
  const count = last?.utxos
    ? `${utxos.length} utxo${utxos.length === 1 ? '' : 's'}`
    : last?.funded
      ? `on ${last.funded} address${last.funded === 1 ? '' : 'es'}`
      : '';
  return (
    <>
      <div className='flex items-baseline justify-between gap-2 px-0.5'>
        <span className='text-data text-fg-high lowercase'>
          transparent{count && ` - ${count}`}
        </span>
        <span className='font-mono text-xs tabular-nums text-fg-muted'>
          <Sensitive>
            {fmtZec(transparentZat)} {unit}
          </Sensitive>
        </span>
      </div>

      {/* shield affordance - the same flow as home's transparent row */}
      {transparentZat > 0n && (
        <ShieldTransparent
          transparentZat={transparentZat}
          utxoLoading={utxoLoading}
          hasMnemonic={hasMnemonic}
          watchOnly={watchOnly}
          tAddresses={tAddresses}
          pqAddress={pqAddress}
          funded={last?.funded}
          isMainnet={isMainnet}
          zidecarUrl={zidecarUrl}
        />
      )}

      <div className='flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto'>
        {utxoLoading && utxos.length === 0 ? (
          <div className='flex flex-col gap-2 animate-pulse'>
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className='flex items-center gap-3 bg-elev-1 p-3'>
                <div className='h-9 w-9 shrink-0 bg-elev-2/60' />
                <div className='flex-1 space-y-1.5'>
                  <div className='h-3 w-1/2 bg-elev-2/60' />
                  <div className='h-2 w-1/3 bg-elev-2/40' />
                </div>
              </div>
            ))}
          </div>
        ) : failed ? (
          <div className='flex flex-col items-center justify-center gap-3 py-12 text-center'>
            <p className='text-sm text-fg-muted lowercase'>
              the node didn't answer · nothing changed
            </p>
            <Button variant='quiet' size='sm' onClick={() => check()}>
              check again
            </Button>
          </div>
        ) : utxos.length === 0 ? (
          <div className='flex flex-col items-center justify-center gap-3 py-12 text-center'>
            <div className='bg-primary/10 p-4'>
              <span className='i-ph-shield-check h-8 w-8 text-zigner-gold' />
            </div>
            <p className='text-sm text-fg-muted lowercase'>no transparent funds - all shielded</p>
          </div>
        ) : (
          utxos.map(u => (
            <UtxoRow key={`${Array.from(u.txid).join('-')}:${u.outputIndex}`} utxo={u} />
          ))
        )}
      </div>

      {/* zafu asks only about addresses it handed out; a seed alone cannot say which those were */}
      {ready && (
        <div className='flex items-center justify-between gap-2 px-0.5'>
          <span className='text-xs text-fg-muted lowercase'>
            restored a seed? the node will see 20 addresses asked together
          </span>
          <Button
            variant='quiet'
            size='sm'
            disabled={checking}
            onClick={() =>
              // a node that did not answer shows as the failed check above
              void sweep(askOlder).catch(() => undefined)
            }
          >
            look back
          </Button>
        </div>
      )}
    </>
  );
};

/** shielded (ironwood / orchard) tab: header + refresh + note list. */
const ShieldedSection = ({
  label,
  active,
  loading,
  error,
  refetch,
  emptyCopy,
  filter,
}: {
  label: string;
  active: DecryptedNoteWithTxid[];
  loading: boolean;
  error: string | null;
  refetch: () => void;
  emptyCopy: string;
  filter: PoolFilter;
}) => {
  const messages = useStore(messagesSelector);
  const memoByTxId = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of messages.getByNetwork('zcash')) {
      if (m.content) {
        map.set(m.txId, m.content);
      }
    }
    return map;
  }, [messages]);
  const [openNote, setOpenNote] = useState<DecryptedNoteWithTxid | null>(null);
  const openMemo = openNote ? memoByTxId.get(openNote.txid) : undefined;

  return (
    <>
      <div className='flex items-center justify-between gap-2'>
        <PoolHeader label={label} notes={active} />
        <button
          type='button'
          onClick={refetch}
          disabled={loading}
          className='shrink-0 p-1.5 text-fg-muted transition-colors hover:bg-elev-1 hover:text-fg-high disabled:opacity-50'
          title='refresh'
        >
          <span className={cn('i-ph-arrows-clockwise h-4 w-4', loading && 'animate-spin')} />
        </button>
      </div>

      <div className='flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto'>
        {loading && active.length === 0 ? (
          // skeleton of note-row geometry - same rhythm as real rows, no spinner
          <div className='flex flex-col gap-2 animate-pulse'>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className='flex items-center gap-3 bg-elev-1 p-3'>
                <div className='h-9 w-9 shrink-0 bg-elev-2/60' />
                <div className='flex-1 space-y-1.5'>
                  <div className='h-3 w-1/2 bg-elev-2/60' />
                  <div className='h-2 w-1/3 bg-elev-2/40' />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className='flex flex-col items-center justify-center gap-3 py-12 text-center'>
            <p className='text-sm text-red-400'>notes didn't load · please try again</p>
            <button
              type='button'
              onClick={refetch}
              className='text-xs text-zigner-gold hover:underline'
            >
              try again
            </button>
          </div>
        ) : active.length === 0 ? (
          <div className='flex flex-col items-center justify-center gap-3 py-12 text-center'>
            <div className='bg-primary/10 p-4'>
              <span
                className={cn(
                  'h-8 w-8 text-zigner-gold',
                  filter === 'ironwood' ? 'i-ph-shield-check' : 'i-ph-check',
                )}
              />
            </div>
            <p className='text-sm text-fg-muted lowercase'>{emptyCopy}</p>
          </div>
        ) : (
          active.map(note => (
            <NoteRow
              key={`${note.txid}:${note.position}:${note.nullifier}`}
              note={note}
              onOpen={() => setOpenNote(note)}
            />
          ))
        )}
      </div>

      <Sheet open={openNote !== null} onOpenChange={o => !o && setOpenNote(null)} title='memo'>
        <p className='text-xs text-fg-muted whitespace-pre-wrap break-words'>
          {openMemo || 'no memo on this device'}
        </p>
      </Sheet>
    </>
  );
};

export default PoolNotesPage;
