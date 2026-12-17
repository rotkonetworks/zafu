/**
 * Web Worker for rayon-based parallel Halo 2 proving (zcash).
 *
 * Runs inside the offscreen document. Initializes WASM with shared memory
 * and a rayon thread pool so halo2's MSM/FFT operations use all cores.
 * The proving key is built once (OnceLock) and stays cached.
 *
 * The key difference from penumbra's wasm-build-parallel.ts: the zcash WASM
 * is loaded from public/ via dynamic import (not webpack-bundled), so rayon's
 * workerHelpers.js can't resolve its nested Worker URLs via import.meta.url.
 * We patch the global Worker constructor to fix the URLs before init.
 */

// egress guard first: nothing may capture fetch or open a socket before it
import './net/egress-install-lite';
import { assessAmbientRayonIsolation, RAYON_ISOLATION_WARNING } from './perf/rayon-isolation';
import type { ProveRequest, ProverFn } from './shared/prove-guard';

type WasmModule = Record<string, any>;

// Regression guard: rayon needs SharedArrayBuffer + a cross-origin-isolated
// context. Nothing sets COOP/COEP in this repo - Chrome grants shared memory in
// extension offscreen/worker realms by policy today. If that policy ever
// changes, initThreadPool silently builds a single-thread pool (proving ~5x
// slower) with no error. This shouts at each pool init so the regression is
// loud, not silent. Non-fatal: the single-thread fallback still runs.
const assertRayonIsolation = (tag: string): void => {
  const isolation = assessAmbientRayonIsolation();
  if (!isolation.ok) {
    console.error(`${RAYON_ISOLATION_WARNING} (${tag}: ${isolation.reason})`);
  }
};

let wasmModule: WasmModule | null = null;
let initPromise: Promise<void> | null = null;

// Same blob the compute worker loads (public/zafu-wasm). They were separate
// directories holding byte-identical parallel builds - 6.3 MB shipped twice - // and the duplication is what let one copy sit stale for two days. One path,
// one truth; each realm still gets its own module instance and rayon pool.
const WASM_BASE = '/zafu-wasm';

// Standalone shielded-voting module (zcli crates/voting-wasm). Kept as a
// SEPARATE wasm instance and a SEPARATE rayon pool from the core module
// above - same reasoning as state/voting-wasm.ts: orchard/pczt/zcash_primitives
// must not co-version with the wallet scanner. Lazily initialized only when
// a voting proof request actually arrives, so the wallet's normal send/scan
// path never pays to load it.
let votingWasmModule: WasmModule | null = null;
let votingInitPromise: Promise<void> | null = null;
const VOTING_WASM_BASE = '/voting-wasm';

const initParallelWasm = async (): Promise<WasmModule> => {
  if (wasmModule) {
    return wasmModule;
  }
  if (initPromise) {
    await initPromise;
    return wasmModule!;
  }

  initPromise = (async () => {
    // patch Worker constructor so rayon's workerHelpers.js can spawn sub-workers.
    // the helpers do `new Worker(new URL('./workerHelpers.js', import.meta.url), { type: 'module' })`
    // but import.meta.url in the offscreen context resolves wrong.
    // we intercept and rewrite the URL to the correct absolute extension path.
    // note: chrome.runtime is NOT available in nested Workers - use self.location.origin instead.
    const OriginalWorker = globalThis.Worker;
    const extOrigin = self.location.origin + '/';
    globalThis.Worker = class PatchedWorker extends OriginalWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        let urlStr = url instanceof URL ? url.href : String(url);
        // rayon's workerHelpers.js uses import.meta.url which resolves wrong
        // in extension offscreen context. ensure all worker URLs are absolute
        // chrome-extension:// paths.
        if (!urlStr.startsWith(extOrigin) && !urlStr.startsWith('blob:')) {
          // strip leading slash, make absolute
          const relative = urlStr.startsWith('/') ? urlStr.slice(1) : urlStr;
          urlStr = extOrigin + relative;
          console.log('[zcash-build-parallel] patching worker URL →', urlStr);
        }
        super(urlStr, options);
      }
    };

    try {
      // @ts-expect-error dynamic import - parallel WASM build with rayon + shared memory
      const wasm = await import(/* webpackIgnore: true */ '/zafu-wasm/zafu_wasm.js');
      // let the JS glue create shared memory with its own initial/max settings
      await wasm.default({ module_or_path: `${WASM_BASE}/zafu_wasm_bg.wasm` });
      wasm.init();

      assertRayonIsolation('zafu-wasm prover');
      const numThreads = navigator.hardwareConcurrency || 4;
      await wasm.initThreadPool(numThreads);
      console.log(`[zcash-build-parallel] rayon: ${numThreads} threads`);

      wasmModule = wasm;
    } finally {
      // restore original Worker constructor
      globalThis.Worker = OriginalWorker;
    }
  })();

  try {
    await initPromise;
  } catch (e) {
    initPromise = null;
    throw e;
  }
  return wasmModule!;
};

/**
 * How many rayon threads to spin up for voting proofs, capped for MEMORY SAFETY.
 *
 * Empirical basis (measured 2026-08-10, real K=14 delegation proof in headless
 * Chromium): the proof needs ~765 MB at 1 thread; each extra rayon worker
 * duplicates ~32 MB of per-thread proving-key state, so a 32-thread pool peaked
 * at ~1.76 GB - enough to OOM a low-RAM device. The speedup is SUB-LINEAR
 * (~4.7x at 32 threads on this small circuit), so past a handful of threads we
 * buy memory but almost no speed.
 *
 * Design: keep the estimated peak under a conservative slice of device RAM, with
 * a low absolute ceiling (diminishing returns) and a floor of 1. Every unknown
 * resolves TOWARD FEWER THREADS - navigator.deviceMemory is Chrome-only and
 * coarse (privacy-capped at 8 GB); if absent we assume a modest 4 GB, not an
 * optimistic large value. Worst case degrades to single-threaded, which the
 * caller's try/catch already handles.
 */
const votingProofThreads = (): number => {
  const cores = navigator.hardwareConcurrency || 4;
  const deviceMemGb = (navigator as { deviceMemory?: number }).deviceMemory || 4;
  const BASE_MB = 800; // 1-thread footprint, rounded up from ~765 MB measured
  const PER_THREAD_MB = 40; // per-extra-worker proving-key state, rounded up from ~32
  // Spend at most ~40% of device RAM on this pool; the rest is for the OS, the
  // browser, and the core wallet's own pool that shares this offscreen document.
  const budgetMb = deviceMemGb * 1024 * 0.4;
  const memCap = Math.max(1, Math.floor((budgetMb - BASE_MB) / PER_THREAD_MB) + 1);
  const CEILING = 6; // sub-linear scaling: beyond this buys memory, not speed
  return Math.max(1, Math.min(cores - 1, CEILING, memCap));
};

const initParallelVotingWasm = async (): Promise<WasmModule> => {
  if (votingWasmModule) {
    return votingWasmModule;
  }
  if (votingInitPromise) {
    await votingInitPromise;
    return votingWasmModule!;
  }

  votingInitPromise = (async () => {
    // Same Worker-URL patch as initParallelWasm above, applied around the
    // voting module's own init + initThreadPool call so its rayon pool's
    // sub-workers resolve against the extension origin too.
    const OriginalWorker = globalThis.Worker;
    const extOrigin = self.location.origin + '/';
    globalThis.Worker = class PatchedWorker extends OriginalWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        let urlStr = url instanceof URL ? url.href : String(url);
        if (!urlStr.startsWith(extOrigin) && !urlStr.startsWith('blob:')) {
          const relative = urlStr.startsWith('/') ? urlStr.slice(1) : urlStr;
          urlStr = extOrigin + relative;
          console.log('[zcash-build-parallel] patching voting worker URL →', urlStr);
        }
        super(urlStr, options);
      }
    };

    try {
      // @ts-expect-error dynamic import - parallel voting-wasm build with rayon + shared memory
      const wasm = await import(/* webpackIgnore: true */ '/voting-wasm/voting_wasm.js');
      await wasm.default({ module_or_path: `${VOTING_WASM_BASE}/voting_wasm_bg.wasm` });
      wasm.voting_wasm_init_panic_hook();

      // Own pool, independent of the core module's - same crossOriginIsolated
      // offscreen context, but a separate wasm instance/memory needs its own
      // initThreadPool call.
      assertRayonIsolation('voting-wasm prover');
      const numThreads = votingProofThreads();
      await wasm.initThreadPool(numThreads);
      console.log(
        `[zcash-build-parallel] voting-wasm rayon: ${numThreads} threads ` +
          `(cores=${navigator.hardwareConcurrency || '?'}, ` +
          `deviceMemory=${(navigator as { deviceMemory?: number }).deviceMemory ?? '?'}GB, ` +
          `memory-capped for OOM safety)`,
      );

      votingWasmModule = wasm;
    } finally {
      globalThis.Worker = OriginalWorker;
    }
  })();

  try {
    await votingInitPromise;
  } catch (e) {
    votingInitPromise = null;
    throw e;
  }
  return votingWasmModule!;
};

self.addEventListener('message', ({ data }: { data: ProveRequest }) => {
  void executeBuild(data).then(
    result => self.postMessage({ data: result }),
    error => self.postMessage({ error: { message: String(error) } }),
  );
});

// voting fns route to the standalone voting-wasm module + pool; everything
// else routes to the core zafu-wasm module + pool. Keeps the wallet's normal
// send/scan path from ever loading the voting module.
const VOTING_FNS = new Set<ProverFn>([
  'build_delegation_pczt',
  'finalize_delegation',
  'cast_vote_hot_wire',
]);

async function executeBuild(req: ProveRequest): Promise<unknown> {
  const wasm = VOTING_FNS.has(req.fn) ? await initParallelVotingWasm() : await initParallelWasm();
  const a = req.args;

  const start = performance.now();
  let result: unknown;

  switch (req.fn) {
    case 'build_unsigned':
      result = wasm['build_unsigned_transaction'](
        a[0],
        a[1],
        a[2],
        BigInt(a[3] as string),
        BigInt(a[4] as string),
        a[5],
        a[6],
        a[7],
        a[8],
        a[9] ?? null,
        a[10] ?? null, // branch_id_hex (live consensus branch id; null -> WASM NU6.2 fallback)
      );
      break;

    case 'build_unsigned_pczt':
      // a[7] is target_height (number), not account_index
      result = wasm['build_unsigned_pczt'](
        a[0],
        a[1],
        a[2],
        BigInt(a[3] as string),
        BigInt(a[4] as string),
        a[5],
        a[6],
        a[7],
        a[8],
        a[9] ?? null,
      );
      break;

    case 'build_turnstile_migration_pczt':
      // NU6.3 turnstile (FIX-A signature): (ufvk, orchard_notes_json, fee,
      // orchard_anchor_hex, orchard_merkle_paths_json, account_index,
      // target_height, expected_branch_id, mainnet, memo_hex?) - a[2] is the fee
      // (stringified bigint over postMessage); a[7] is the fail-closed branch id.
      if (typeof wasm['build_turnstile_migration_pczt'] !== 'function') {
        throw new Error('ironwood turnstile not supported by this wasm build');
      }
      result = wasm['build_turnstile_migration_pczt'](
        a[0],
        a[1],
        BigInt(a[2] as string),
        a[3],
        a[4],
        a[5],
        a[6],
        a[7],
        a[8],
        a[9] ?? null,
      );
      break;

    case 'build_ironwood_send_pczt':
      // NU6.3 general IRONWOOD send, hot and cold alike: built from the UFVK,
      // returns { pczt_hex (redacted), retained_pczt_hex, summary, ... }; the
      // zcash worker or the cold signer signs. Signature:
      // (ufvk_str, ironwood_notes_json, recipient, amount, fee,
      //  ironwood_anchor_hex, ironwood_merkle_paths_json, account_index,
      //  target_height, expected_branch_id, mainnet, memo_hex?). a[3]/a[4] are
      // the amount/fee (stringified bigint over postMessage); a[9] is the
      // fail-closed expected branch id (number).
      if (typeof wasm['build_ironwood_send_pczt'] !== 'function') {
        throw new Error('ironwood cold send not supported by this wasm build');
      }
      result = wasm['build_ironwood_send_pczt'](
        a[0],
        a[1],
        a[2],
        BigInt(a[3] as string),
        BigInt(a[4] as string),
        a[5],
        a[6],
        a[7],
        a[8],
        a[9],
        a[10],
        a[11] ?? null,
      );
      break;

    case 'build_ironwood_send_pczt_multi':
      // NU6.3 ironwood send paying SEVERAL outputs in one tx (a site's
      // multi-output send). Same result as build_ironwood_send_pczt.
      // Signature: (ufvk_str, ironwood_notes_json, outputs_json, fee,
      //  ironwood_anchor_hex, ironwood_merkle_paths_json, account_index,
      //  target_height, expected_branch_id, mainnet, expiry_delta?), with
      // outputs_json = [{address, amount, memo_hex?}]. a[3] is the fee
      // (stringified bigint over postMessage); a[8] the fail-closed branch id.
      if (typeof wasm['build_ironwood_send_pczt_multi'] !== 'function') {
        throw new Error(
          'this wasm build predates the multi-recipient ironwood send - rebuild the wasm ' +
            '(see packages/zcash-wasm/BUILD_PROVENANCE.md)',
        );
      }
      result = wasm['build_ironwood_send_pczt_multi'](
        a[0],
        a[1],
        a[2],
        BigInt(a[3] as string),
        a[4],
        a[5],
        a[6],
        a[7],
        a[8],
        a[9],
        a[10] ?? null,
      );
      break;

    case 'build_unsigned_shielding':
      result = wasm['build_unsigned_shielding_transaction'](
        a[0],
        a[1],
        BigInt(a[2] as string),
        BigInt(a[3] as string),
        a[4],
        a[5],
        a[6] ?? null, // branch_id_hex (live consensus branch id; null -> WASM NU6.2 fallback)
      );
      break;

    case 'build_unsigned_shielding_ironwood':
      // Cold/watch-only transparent -> IRONWOOD shielding (NU6.3+). Unlike the
      // orchard unsigned builder it takes the transparent pubkey_hex (a[1]) and
      // the numeric expected_branch_id (a[6]); the carrier in the returned
      // unsigned_tx_hex is a serialized PCZT, which complete_shielding_transaction
      // sniffs and routes to complete_shielding_pczt. Feature-detected.
      if (typeof wasm['build_unsigned_shielding_transaction_ironwood'] !== 'function') {
        throw new Error(
          'this wasm build predates ironwood cold shielding - rebuild the wasm ' +
            '(see packages/zcash-wasm/BUILD_PROVENANCE.md)',
        );
      }
      result = wasm['build_unsigned_shielding_transaction_ironwood'](
        a[0], // utxos_json
        a[1], // pubkey_hex (33-byte compressed, owns every UTXO)
        a[2], // recipient
        BigInt(a[3] as string),
        BigInt(a[4] as string),
        a[5], // target_height
        a[6], // expected_branch_id (number)
        a[7], // mainnet
        a[8] ?? null, // memo_hex
        a[9] ?? null, // ovk_from_ufvk: a Ledger account's UFVK, so the app can review the output
      );
      break;

    case 'build_pq_shielding_pczt':
      // Cold (Zigner) NU8 PQ transparent -> IRONWOOD shielding (ZIP 374 PCZT v3).
      if (typeof wasm['build_pq_shielding_pczt'] !== 'function') {
        throw new Error(
          'this wasm build predates post-quantum cold shielding - rebuild the wasm ' +
            '(see packages/zcash-wasm/BUILD_PROVENANCE.md)',
        );
      }
      result = wasm['build_pq_shielding_pczt'](
        a[0], // bonsai_pubkey_hex (40-byte hex)
        a[1], // utxos_json
        a[2], // recipient_address
        a[3], // target_height
        a[4], // expected_branch_id (number)
        a[5], // mainnet
        a[6] ?? null, // memo_hex
      );
      break;

    case 'build_delegation_pczt':
      // (fvk_hex, seed_fingerprint_hex, account_index, hotkey_pubkey_hex,
      //  notes_json, round_params_json, consensus_branch_id, round_name,
      //  network, bundle_index) - see voting-wasm/src/voting_delegation.rs.
      result = wasm['build_delegation_pczt'](
        a[0],
        a[1],
        a[2],
        a[3],
        a[4],
        a[5],
        a[6],
        a[7],
        a[8],
        a[9],
      );
      break;

    case 'finalize_delegation':
      // (delegation_context_json, merkle_witnesses_json, imt_proofs_json,
      //  spend_auth_sig_hex, sighash_hex) - runs the real ZKP #1 proof (K=12).
      result = wasm['finalize_delegation'](a[0], a[1], a[2], a[3], a[4]);
      break;

    case 'cast_vote_hot_wire':
      // (hotkey_secret_hex, round_params_json, delegation_state_json,
      //  van_witness_json, vote_json, network) - runs ZKP #2.
      result = wasm['cast_vote_hot_wire'](a[0], a[1], a[2], a[3], a[4], a[5]);
      break;

    default:
      throw new Error(`unknown build function: ${req.fn}`);
  }

  const elapsed = ((performance.now() - start) / 1000).toFixed(1);
  console.log(`[zcash-build-parallel] ${req.fn} done in ${elapsed}s`);
  return result;
}
