/**
 * Penumbra 2 Post-Quantum Testnet (`penumbra2-testnet`) interactive wallet inside Zafu Beta.
 *
 * Uses the embedded 568 KB `pq-wasm` bundle (`penumbra-pq-wasm`) for client-side Ligerito HVZK
 * + per-note 272 B BLAKE3 WOTS+C proving and zero-trust standalone verification against a live
 * `pd pq-devnet` or `pd pq-node` Simplex BFT + ZODA + QMDB + 5-of-7 FROST cluster.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

interface PqStatusDto {
  height: number;
  view: number;
  epoch: number;
  validators: number;
  frost_threshold: number;
  zoda_k: number;
  zoda_n: number;
  anchor_root: string;
  state_root: string;
  last_zoda_root: string;
  note_count: number;
  active_nullifiers: number;
  pruned_nullifiers: number;
  last_block_ms: number;
  slot_ms?: number;
  nullified_slots?: number;
  qmdb_log_bytes?: number;
  pending_withdrawals: {
    index: number;
    chain_tag: string;
    amount: number;
  }[];
}

interface LocalPqNote {
  denom: string;
  amount: number;
  position: number;
  note_hex: string;
  spent?: boolean;
}

interface PqWasmApi {
  default: (wasmUrl?: string) => Promise<unknown>;
  pq_init_wallet: (seedHex: string) => string;
  pq_prove_migrate: (
    seedHex: string,
    asset: string,
    amount: bigint,
    anchorHex: string,
    epoch: bigint,
    qrom: boolean,
  ) => string;
  pq_prove_frost_mint: (
    seedHex: string,
    chain: string,
    asset: string,
    amount: bigint,
    anchorHex: string,
    epoch: bigint,
    qrom: boolean,
  ) => string;
  pq_prove_send: (
    seedHex: string,
    noteJson: string,
    witnessHex: string,
    toAddr: string,
    amount: bigint,
    fee: bigint,
    anchorHex: string,
    epoch: bigint,
    qrom: boolean,
  ) => string;
  pq_prove_swap: (
    seedHex: string,
    noteJson: string,
    witnessHex: string,
    toAsset: string,
    amount: bigint,
    fee: bigint,
    anchorHex: string,
    epoch: bigint,
    qrom: boolean,
  ) => string;
  pq_prove_withdraw: (
    seedHex: string,
    noteJson: string,
    witnessHex: string,
    chain: string,
    destHex: string,
    amount: bigint,
    fee: bigint,
    anchorHex: string,
    epoch: bigint,
    qrom: boolean,
  ) => string;
  pq_verify_tx_standalone: (txHex: string, anchorHex: string) => string;
}

type ActionTab = 'migrate' | 'mint' | 'send' | 'swap' | 'withdraw';

const KEY_RPC = 'zafu_penumbra2_rpc';
const KEY_SEED = 'zafu_penumbra2_seed';
const KEY_NOTES = 'zafu_penumbra2_notes';
const DEFAULT_RPC = 'https://pq.penumbra2.rotko.net';

const readStore = async <T,>(key: string, fallback: T): Promise<T> => {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get(key);
      return (res[key] as T | undefined) ?? fallback;
    }
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeStore = async (key: string, value: unknown): Promise<void> => {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [key]: value });
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
};

export const Penumbra2TestnetPage = () => {
  const navigate = useNavigate();
  const [rpcUrl, setRpcUrl] = useState(DEFAULT_RPC);
  const [status, setStatus] = useState<PqStatusDto | null>(null);
  const [rpcErr, setRpcErr] = useState<string | null>(null);
  const [wasmReady, setWasmReady] = useState(false);
  const [wasmErr, setWasmErr] = useState<string | null>(null);
  const wasmRef = useRef<PqWasmApi | null>(null);

  const [seedHex, setSeedHex] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState<LocalPqNote[]>([]);
  const [qrom, setQrom] = useState(false);
  const [tab, setTab] = useState<ActionTab>('migrate');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [amount, setAmount] = useState('100000');
  const [chain, setChain] = useState<'zcash-orchard' | 'bitcoin-taproot'>('zcash-orchard');
  const [sendTo, setSendTo] = useState('');
  const [sendAsset, setSendAsset] = useState('upenumbra');

  // Load persisted settings + 568 KB pq-wasm (MV3 CSP-safe via chrome.runtime.getURL)
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      const [savedRpc, savedSeed, savedNotes] = await Promise.all([
        readStore<string>(KEY_RPC, DEFAULT_RPC),
        readStore<string>(KEY_SEED, ''),
        readStore<LocalPqNote[]>(KEY_NOTES, []),
      ]);
      if (cancelled) return;
      setRpcUrl(savedRpc);
      setNotes(savedNotes);

      try {
        const jsUrl =
          typeof chrome !== 'undefined' && chrome.runtime?.getURL
            ? chrome.runtime.getURL('pq-wasm/penumbra_pq_wasm.js')
            : '/pq-wasm/penumbra_pq_wasm.js';
        const wasmUrl =
          typeof chrome !== 'undefined' && chrome.runtime?.getURL
            ? chrome.runtime.getURL('pq-wasm/penumbra_pq_wasm_bg.wasm')
            : '/pq-wasm/penumbra_pq_wasm_bg.wasm';
        const mod = (await import(/* webpackIgnore: true */ jsUrl)) as PqWasmApi;
        await mod.default(wasmUrl);
        if (cancelled) return;
        wasmRef.current = mod;
        const wallet = JSON.parse(mod.pq_init_wallet(savedSeed)) as {
          seed_hex: string;
          address: string;
        };
        setSeedHex(wallet.seed_hex);
        setAddress(wallet.address);
        setSendTo(wallet.address);
        await writeStore(KEY_SEED, wallet.seed_hex);
        setWasmReady(true);
      } catch (e) {
        if (!cancelled) {
          setWasmErr(e instanceof Error ? e.message : String(e));
        }
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const pollStatus = useCallback(async () => {
    try {
      const res = await fetch(`${rpcUrl.replace(/\/$/, '')}/status`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatus((await res.json()) as PqStatusDto);
      setRpcErr(null);
    } catch (e) {
      setRpcErr(e instanceof Error ? e.message : String(e));
    }
  }, [rpcUrl]);

  useEffect(() => {
    void pollStatus();
    const id = window.setInterval(() => void pollStatus(), 2500);
    return () => window.clearInterval(id);
  }, [pollStatus]);

  const balances = useMemo(() => {
    const out: Record<string, number> = { upenumbra: 0, pZEC: 0, pBTC: 0 };
    for (const n of notes) {
      if (!n.spent) out[n.denom] = (out[n.denom] ?? 0) + n.amount;
    }
    return out;
  }, [notes]);

  const persistNotes = (next: LocalPqNote[]) => {
    setNotes(next);
    void writeStore(KEY_NOTES, next);
  };

  const runAction = async () => {
    const wasm = wasmRef.current;
    if (!wasm || !status) return;
    setBusy(true);
    setMsg(null);
    const base = rpcUrl.replace(/\/$/, '');
    try {
      const amt = Number(amount);
      let txHex = '';
      let anchor = status.anchor_root;
      let proveMs = 0;
      let proofBytes = 0;
      let spentPos: number | null = null;
      let newNote: LocalPqNote | null = null;
      let changeOffset = 0;

      if (tab === 'migrate') {
        const r = JSON.parse(
          wasm.pq_prove_migrate(
            seedHex,
            'upenumbra',
            BigInt(amt),
            anchor,
            BigInt(status.epoch),
            qrom,
          ),
        ) as { tx_hex: string; prove_ms: number; proof_bytes: number; note: LocalPqNote };
        txHex = r.tx_hex;
        proveMs = r.prove_ms;
        proofBytes = r.proof_bytes;
        newNote = r.note;
      } else if (tab === 'mint') {
        const asset = chain === 'zcash-orchard' ? 'pZEC' : 'pBTC';
        const r = JSON.parse(
          wasm.pq_prove_frost_mint(
            seedHex,
            chain,
            asset,
            BigInt(amt),
            anchor,
            BigInt(status.epoch),
            qrom,
          ),
        ) as { tx_hex: string; prove_ms: number; proof_bytes: number; note: LocalPqNote };
        txHex = r.tx_hex;
        proveMs = r.prove_ms;
        proofBytes = r.proof_bytes;
        newNote = r.note;
      } else {
        const denom =
          tab === 'withdraw' ? (chain === 'zcash-orchard' ? 'pZEC' : 'pBTC') : sendAsset;
        const fee = 10;
        const spendNote = notes.find(n => !n.spent && n.denom === denom && n.amount >= amt + fee);
        if (!spendNote) {
          throw new Error(`No unspent ${denom} note >= ${amt + fee} (migrate or mint first)`);
        }
        const witRes = await fetch(`${base}/witness/${spendNote.position}`);
        if (!witRes.ok) throw new Error(`Witness fetch failed (${witRes.status})`);
        const wit = (await witRes.json()) as {
          anchor_root: string;
          epoch: number;
          path_hex: string;
        };
        anchor = wit.anchor_root;
        spentPos = spendNote.position;

        if (tab === 'send') {
          const r = JSON.parse(
            wasm.pq_prove_send(
              seedHex,
              JSON.stringify(spendNote),
              wit.path_hex,
              sendTo || address,
              BigInt(amt),
              BigInt(fee),
              wit.anchor_root,
              BigInt(wit.epoch),
              qrom,
            ),
          ) as {
            tx_hex: string;
            prove_ms: number;
            proof_bytes: number;
            change_note: LocalPqNote | null;
          };
          txHex = r.tx_hex;
          proveMs = r.prove_ms;
          proofBytes = r.proof_bytes;
          newNote = r.change_note;
          changeOffset = 1;
        } else if (tab === 'swap') {
          const toAsset = denom === 'upenumbra' ? 'pZEC' : 'upenumbra';
          const r = JSON.parse(
            wasm.pq_prove_swap(
              seedHex,
              JSON.stringify(spendNote),
              wit.path_hex,
              toAsset,
              BigInt(amt),
              BigInt(fee),
              wit.anchor_root,
              BigInt(wit.epoch),
              qrom,
            ),
          ) as {
            tx_hex: string;
            prove_ms: number;
            proof_bytes: number;
            change_note: LocalPqNote | null;
          };
          txHex = r.tx_hex;
          proveMs = r.prove_ms;
          proofBytes = r.proof_bytes;
          newNote = r.change_note;
        } else {
          const dest = '1111111111111111111111111111111111111111111111111111111111111111';
          const r = JSON.parse(
            wasm.pq_prove_withdraw(
              seedHex,
              JSON.stringify(spendNote),
              wit.path_hex,
              chain,
              dest,
              BigInt(amt),
              BigInt(fee),
              wit.anchor_root,
              BigInt(wit.epoch),
              qrom,
            ),
          ) as {
            tx_hex: string;
            prove_ms: number;
            proof_bytes: number;
            change_note: LocalPqNote | null;
          };
          txHex = r.tx_hex;
          proveMs = r.prove_ms;
          proofBytes = r.proof_bytes;
          newNote = r.change_note;
        }
      }

      // Independent zero-trust WASM verify inside Zafu before broadcast
      const ver = JSON.parse(wasm.pq_verify_tx_standalone(txHex, anchor)) as {
        ok: boolean;
        verify_ms: number;
        error?: string;
      };
      if (!ver.ok) throw new Error(`Self-verify failed: ${ver.error ?? 'invalid'}`);

      const sub = await fetch(`${base}/submit_tx`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tx_hex: txHex }),
      });
      const out = (await sub.json()) as {
        ok: boolean;
        height: number;
        first_output_pos: number;
        block_ms: number;
        error?: string;
      };
      if (!out.ok) throw new Error(out.error ?? 'Rejected by Simplex consensus');

      const nextNotes = notes.map(n => (n.position === spentPos ? { ...n, spent: true } : n));
      if (newNote) {
        nextNotes.push({ ...newNote, position: out.first_output_pos + changeOffset });
      }
      persistNotes(nextNotes);
      setMsg(
        `OK H#${out.height} · prove=${proveMs.toFixed(0)}ms · verify=${ver.verify_ms.toFixed(0)}ms · ${(proofBytes / 1024).toFixed(1)}KB · block=${out.block_ms.toFixed(1)}ms`,
      );
      await pollStatus();
    } catch (e) {
      setMsg(`Error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className='flex flex-col gap-3 p-4 text-fg-high'>
      <div className='flex items-center justify-between'>
        <button
          type='button'
          onClick={() => navigate(-1)}
          className='text-xs text-fg-muted hover:text-fg-high'
        >
          ← back
        </button>
        <span className='font-mono text-[11px] text-teal-400'>penumbra2-testnet</span>
      </div>

      {/* RPC input */}
      <div className='flex gap-2'>
        <input
          value={rpcUrl}
          onChange={e => {
            setRpcUrl(e.target.value);
            void writeStore(KEY_RPC, e.target.value);
          }}
          className='min-w-0 flex-1 border border-surface-border bg-elev-1 px-2 py-1 font-mono text-[11px]'
        />
        <button
          type='button'
          onClick={() => void pollStatus()}
          className='border border-surface-border px-2 py-1 text-[11px]'
        >
          sync
        </button>
      </div>

      {/* Live Simplex / ZODA / Tachyon status */}
      <div className='border border-surface-border bg-elev-1 p-2.5 font-mono text-[11px]'>
        {status ? (
          <div className='flex flex-col gap-1'>
            <div>
              H#{status.height} · V{status.view} · Ep{status.epoch} · {status.validators} vals (
              {status.frost_threshold}-of-{status.validators} FROST)
            </div>
            <div className='text-fg-muted'>
              ZODA {status.zoda_k}/{status.zoda_n} · nf={status.active_nullifiers}/pruned=
              {status.pruned_nullifiers} · QMDB {status.qmdb_log_bytes ?? 0}B
            </div>
          </div>
        ) : (
          <div className='text-fg-muted'>{rpcErr ?? 'connecting to pd pq-node…'}</div>
        )}
      </div>

      {/* PQ Address & Balances */}
      <div className='border border-surface-border bg-elev-1 p-2.5'>
        <div className='flex items-center justify-between text-[11px] text-fg-muted'>
          <span>pq address ({wasmReady ? '568KB wasm ready' : (wasmErr ?? 'loading…')})</span>
          <label className='flex items-center gap-1'>
            <input type='checkbox' checked={qrom} onChange={e => setQrom(e.target.checked)} />
            <span>qrom</span>
          </label>
        </div>
        <div className='mt-1 break-all font-mono text-[10px] text-teal-400'>
          {address || 'deriving…'}
        </div>
        <div className='mt-2 grid grid-cols-3 gap-2 font-mono text-xs'>
          <div>UM: {balances['upenumbra']}</div>
          <div>pZEC: {balances['pZEC']}</div>
          <div>pBTC: {balances['pBTC']}</div>
        </div>
      </div>

      {/* Action tabs */}
      <div className='flex flex-wrap gap-1'>
        {(['migrate', 'mint', 'send', 'swap', 'withdraw'] as ActionTab[]).map(t => (
          <button
            key={t}
            type='button'
            onClick={() => setTab(t)}
            className={`border px-2 py-1 text-[11px] ${
              tab === t
                ? 'border-teal-400 bg-teal-400/20 text-teal-300'
                : 'border-surface-border text-fg-muted'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className='flex flex-col gap-2 border border-surface-border bg-elev-1 p-2.5'>
        {(tab === 'mint' || tab === 'withdraw') && (
          <select
            value={chain}
            onChange={e => setChain(e.target.value as 'zcash-orchard' | 'bitcoin-taproot')}
            className='border border-surface-border bg-bg-base px-2 py-1 font-mono text-xs'
          >
            <option value='zcash-orchard'>zcash-orchard (pZEC)</option>
            <option value='bitcoin-taproot'>bitcoin-taproot (pBTC)</option>
          </select>
        )}
        {(tab === 'send' || tab === 'swap') && (
          <select
            value={sendAsset}
            onChange={e => setSendAsset(e.target.value)}
            className='border border-surface-border bg-bg-base px-2 py-1 font-mono text-xs'
          >
            <option value='upenumbra'>upenumbra</option>
            <option value='pZEC'>pZEC</option>
            <option value='pBTC'>pBTC</option>
          </select>
        )}
        {tab === 'send' && (
          <input
            value={sendTo}
            onChange={e => setSendTo(e.target.value)}
            placeholder='penumbra2_...'
            className='border border-surface-border bg-bg-base px-2 py-1 font-mono text-[10px]'
          />
        )}
        <input
          value={amount}
          onChange={e => setAmount(e.target.value)}
          placeholder='amount'
          className='border border-surface-border bg-bg-base px-2 py-1 font-mono text-xs'
        />
        <button
          type='button'
          disabled={busy || !wasmReady || !status}
          onClick={() => void runAction()}
          className='bg-teal-400 py-1.5 text-xs font-semibold text-neutral-950 disabled:opacity-50'
        >
          {busy ? 'proving ligerito hvzk…' : `prove & submit (${tab})`}
        </button>
        {msg && <div className='break-all font-mono text-[10px] text-teal-300'>{msg}</div>}
      </div>
    </div>
  );
};
