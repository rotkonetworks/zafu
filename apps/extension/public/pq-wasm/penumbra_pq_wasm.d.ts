/* tslint:disable */
/* eslint-disable */

/**
 * Deterministically derive a `penumbra-2` PQ wallet from a Zafu vault mnemonic / seed phrase.
 */
export function pq_derive_wallet(secret_material: string, account_index: number): string;

/**
 * Encrypt a `WasmNoteDto` into a 512-byte padded `PqEncryptedMemo` hex blob for `POST /submit_tx`.
 * Set `self_note = true` to encrypt under the wallet's private `ivk` (for cross-device change/swap
 * recovery) or `false` to encrypt for a peer's `PqAddress`.
 */
export function pq_encrypt_note_memo(
  seed_hex: string,
  denom: string,
  note_json: string,
  self_note: boolean,
): string;

/**
 * Initialize or derive a `penumbra-2` PQ wallet (`seed_hex` empty => random 32-byte seed).
 */
export function pq_init_wallet(seed_hex: string): string;

/**
 * Rebuild the note `pd` minted for a penumbra-1 migration withdrawal (consensus mint on the
 * migration channel), so the wallet can store and spend it. Mirrors the block driver exactly:
 * `rseed = BLAKE3-sponge("penumbra2-ibc-mint-rseed", "<channel>:<seq>:false:<amount>")`.
 * Fails unless the rebuilt commitment is a note to `receiver`.
 */
export function pq_migration_note(
  receiver: string,
  denom: string,
  amount: bigint,
  seq: bigint,
  position: bigint,
): string;

/**
 * Prove a shielded `StakeDelegate` (liquid UM -> `udelegation_<validator>`) in browser WASM.
 */
export function pq_prove_delegate(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  validator_label: string,
  amount: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `DexPositionClose` + `DexPositionWithdraw` + `DutchAuctionSchedule` helper bindings.
 */
export function pq_prove_dutch_auction(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  output_asset: string,
  amount: bigint,
  min_output: bigint,
  max_output: bigint,
  start_height: bigint,
  end_height: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `ExternalValueFlow::EscrowOpen` in browser WASM: spends a real shielded note
 * and mints a shielded `EscrowNFT` optionally pinned to a PolkaVM/zkVM `program_id`.
 */
export function pq_prove_escrow_open(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  amount: bigint,
  party_b_pk_hex: string,
  program_id_hex: string,
  initial_state_hash_hex: string,
  deadline_height: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `ExternalValueFlow::EscrowRelease` (0% P2P cooperative release or mutual split) in WASM.
 */
export function pq_prove_escrow_release(
  seed_hex: string,
  escrow_nft_note_json: string,
  witness_hex: string,
  escrow_id_hex: string,
  asset_denom: string,
  party_a_addr: string,
  party_a_payout: bigint,
  party_b_addr: string,
  party_b_payout: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `ExternalValueFlow::EscrowZkSettle` in WASM (zero counterparty cooperation; settles
 * strictly against an on-chain verified PolkaVM + Ligerito HVZK proof!).
 */
export function pq_prove_escrow_zk_settle(
  seed_hex: string,
  escrow_id_hex: string,
  asset_denom: string,
  program_id_hex: string,
  initial_state_hash_hex: string,
  execution_trace_hash_hex: string,
  verdict_proof_hash_hex: string,
  party_a_addr: string,
  party_a_payout: bigint,
  party_b_addr: string,
  party_b_payout: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Produce a real grinded Ligerito PoW proof for `faucet.penumbra.fi` in browser/Chromium WASM.
 */
export function pq_prove_faucet_pow(
  seed_hex: string,
  recipient: string,
  round_index: bigint,
  log_size: number,
  num_queries: number,
  grind_bits: number,
): string;

/**
 * Prove a `pZEC` (Orchard) or `pBTC` (Taproot) validator FROST custody mint in browser WASM.
 */
export function pq_prove_frost_mint(
  seed_hex: string,
  chain: string,
  asset: string,
  amount: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove a zero-knowledge non-spending `GovernanceDelegatorVote` in browser WASM!
 */
export function pq_prove_gov_vote(
  seed_hex: string,
  delegation_note_json: string,
  witness_hex: string,
  validator_label: string,
  proposal_id: bigint,
  vote_choice: number,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove an outbound ICS-20 IBC v1 withdrawal directly from a `penumbra-2` PQ note in browser WASM.
 */
export function pq_prove_ibc_withdraw(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  channel_id: string,
  destination_address: string,
  amount: bigint,
  fee: bigint,
  timeout_height: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `ExternalValueFlow::LoanOfferCancel` in browser WASM: burns `LoanOfferNFT` and returns
 * locked lender principal.
 */
export function pq_prove_loan_offer_cancel(
  seed_hex: string,
  nft_note_json: string,
  witness_hex: string,
  offer_id_hex: string,
  asset_denom: string,
  refund_amount: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `ExternalValueFlow::LoanOfferOpen` in browser WASM: spends real lender principal
 * and mints a shielded `LoanOfferNFT`.
 */
export function pq_prove_loan_offer_open(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  amount: bigint,
  apr_bps: number,
  max_leverage_bps: number,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove opening 1..=64 concentrated DEX LP positions in ONE ~20ms Ligerito HVZK proof in WASM.
 */
export function pq_prove_lp_ladder(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  quote_asset: string,
  amount: bigint,
  levels: number,
  start_price_bps: bigint,
  step_bps: bigint,
  fee_bps: number,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove a zero-knowledge non-spending `ExternalValueFlow::LqtVote` in browser WASM!
 * Proves ownership of a real shielded UM / delUM note at `anchor_hex` with an epoch-scoped
 * nullifier (zero spending, zero unbonding, zero fake power!).
 */
export function pq_prove_lqt_vote(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  validator_label: string,
  epoch_index: bigint,
  incentivized_asset_symbol: string,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `ExternalValueFlow::MarginPositionClose` in browser WASM: burns `MarginPosNFT` and
 * mints settled collateral payout back to the borrower's shielded wallet.
 */
export function pq_prove_margin_close(
  seed_hex: string,
  pos_nft_note_json: string,
  witness_hex: string,
  position_id_hex: string,
  payout_asset_denom: string,
  payout_amount: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `ExternalValueFlow::MarginPositionOpen` in browser WASM: spends real collateral note,
 * reserves real lender offer principal, and mints a shielded `MarginPosNFT`.
 */
export function pq_prove_margin_open(
  seed_hex: string,
  collateral_note_json: string,
  witness_hex: string,
  offer_id_hex: string,
  collateral_amount: bigint,
  borrow_asset_denom: string,
  borrow_amount: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove a `penumbra-1 -> penumbra-2` turnstile migration in browser WASM.
 */
export function pq_prove_migrate(
  seed_hex: string,
  asset: string,
  amount: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Multi-input shielded send & auto-consolidation (`1..=8` notes spent in ONE Ligerito HVZK proof!).
 * Also returns 512-byte padded `encrypted_memos` for both recipient & change outputs so
 * Zafu's background viewing-key scanner discovers them automatically on any device!
 */
export function pq_prove_multi_send(
  seed_hex: string,
  notes_json_array: string,
  witnesses_hex_array: string,
  recipient_addr: string,
  amount: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `DexPositionClose` (burn `lpnft_opened` -> mint `lpnft_closed`) in browser WASM.
 */
export function pq_prove_position_close(
  seed_hex: string,
  opened_nft_json: string,
  witness_hex: string,
  position_id_hex: string,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `DexPositionWithdraw` (burn `lpnft_closed` -> mint reserves `r1`, `r2` + `lpnft_withdrawn`) in browser WASM.
 */
export function pq_prove_position_withdraw(
  seed_hex: string,
  closed_nft_json: string,
  witness_hex: string,
  position_id_hex: string,
  asset_1: string,
  asset_2: string,
  r1: bigint,
  r2: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove a shielded `penumbra-2` send (ONE Ligerito HVZK proof + 272 B per-note WOTS+C) in WASM.
 */
export function pq_prove_send(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  to_addr: string,
  amount: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove a shielded `penumbra-2` DEX batch swap in browser WASM.
 */
export function pq_prove_swap(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  to_asset: string,
  amount: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `ExternalValueFlow::SyndicateSubscribe` in browser WASM: spends real shielded quote
 * asset into a Syndicate's keyless on-chain treasury and mints real shielded Syndicate shares!
 */
export function pq_prove_syndicate_subscribe(
  seed_hex: string,
  quote_note_json: string,
  witness_hex: string,
  token_id: string,
  share_symbol: string,
  quote_amount: bigint,
  share_amount: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove `StakeUndelegate` (`udelegation_<val>` -> `unbonding_<val>_<epoch>`) in browser WASM.
 */
export function pq_prove_undelegate(
  seed_hex: string,
  delegation_note_json: string,
  witness_hex: string,
  validator_label: string,
  amount: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Prove a `pZEC` or `pBTC` FROST bridge burn/withdrawal in browser WASM.
 */
export function pq_prove_withdraw(
  seed_hex: string,
  note_json: string,
  witness_hex: string,
  chain: string,
  dest_hex: string,
  amount: bigint,
  fee: bigint,
  anchor_hex: string,
  epoch: bigint,
  qrom: boolean,
): string;

/**
 * Trial-decrypt an encrypted PQ memo from `GET /pq/notes?since=<pos>` using the wallet's `ivk`
 * and diversified addresses `0..8`. Verifies `note.commitment() == expected_commitment` AND
 * `sk.owns_address(&note.address)` before accepting!
 */
export function pq_try_decrypt_note_memo(
  seed_hex: string,
  memo_hex: string,
  expected_commitment_hex: string,
  position: bigint,
): string;

/**
 * Standalone zero-trust independent verifier in browser WASM (zero witness / prover access!).
 */
export function pq_verify_tx_standalone(tx_hex: string, anchor_hex: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly pq_derive_wallet: (a: number, b: number, c: number) => [number, number, number, number];
  readonly pq_encrypt_note_memo: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
  ) => [number, number, number, number];
  readonly pq_init_wallet: (a: number, b: number) => [number, number, number, number];
  readonly pq_migration_note: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: bigint,
    f: bigint,
    g: bigint,
  ) => [number, number, number, number];
  readonly pq_prove_delegate: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: bigint,
    k: number,
    l: number,
    m: bigint,
    n: number,
  ) => [number, number, number, number];
  readonly pq_prove_dutch_auction: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: bigint,
    k: bigint,
    l: bigint,
    m: bigint,
    n: bigint,
    o: number,
    p: number,
    q: bigint,
    r: number,
  ) => [number, number, number, number];
  readonly pq_prove_escrow_open: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: bigint,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number,
    n: bigint,
    o: bigint,
    p: number,
    q: number,
    r: bigint,
    s: number,
  ) => [number, number, number, number];
  readonly pq_prove_escrow_release: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: bigint,
    n: number,
    o: number,
    p: bigint,
    q: number,
    r: number,
    s: bigint,
    t: number,
  ) => [number, number, number, number];
  readonly pq_prove_escrow_zk_settle: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number,
    n: number,
    o: number,
    p: number,
    q: bigint,
    r: number,
    s: number,
    t: bigint,
    u: number,
    v: number,
    w: bigint,
    x: number,
  ) => [number, number, number, number];
  readonly pq_prove_faucet_pow: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: bigint,
    f: number,
    g: number,
    h: number,
  ) => [number, number, number, number];
  readonly pq_prove_frost_mint: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: bigint,
    h: number,
    i: number,
    j: bigint,
    k: number,
  ) => [number, number, number, number];
  readonly pq_prove_gov_vote: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: number,
    k: number,
    l: number,
    m: bigint,
    n: number,
  ) => [number, number, number, number];
  readonly pq_prove_ibc_withdraw: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: bigint,
    l: bigint,
    m: bigint,
    n: number,
    o: number,
    p: bigint,
    q: number,
  ) => [number, number, number, number];
  readonly pq_prove_loan_offer_cancel: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: bigint,
    l: number,
    m: number,
    n: bigint,
    o: number,
  ) => [number, number, number, number];
  readonly pq_prove_loan_offer_open: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: bigint,
    h: number,
    i: number,
    j: bigint,
    k: number,
    l: number,
    m: bigint,
    n: number,
  ) => [number, number, number, number];
  readonly pq_prove_lp_ladder: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: number,
    k: bigint,
    l: bigint,
    m: number,
    n: bigint,
    o: number,
    p: number,
    q: bigint,
    r: number,
  ) => [number, number, number, number];
  readonly pq_prove_lqt_vote: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: number,
    k: number,
    l: number,
    m: number,
    n: bigint,
    o: number,
  ) => [number, number, number, number];
  readonly pq_prove_margin_close: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: bigint,
    l: number,
    m: number,
    n: bigint,
    o: number,
  ) => [number, number, number, number];
  readonly pq_prove_margin_open: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: number,
    k: number,
    l: bigint,
    m: bigint,
    n: number,
    o: number,
    p: bigint,
    q: number,
  ) => [number, number, number, number];
  readonly pq_prove_migrate: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: bigint,
    f: number,
    g: number,
    h: bigint,
    i: number,
  ) => [number, number, number, number];
  readonly pq_prove_multi_send: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: bigint,
    k: number,
    l: number,
    m: bigint,
    n: number,
  ) => [number, number, number, number];
  readonly pq_prove_position_close: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: bigint,
    l: number,
  ) => [number, number, number, number];
  readonly pq_prove_position_withdraw: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: bigint,
    n: bigint,
    o: number,
    p: number,
    q: bigint,
    r: number,
  ) => [number, number, number, number];
  readonly pq_prove_send: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: bigint,
    k: number,
    l: number,
    m: bigint,
    n: number,
  ) => [number, number, number, number];
  readonly pq_prove_swap: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: bigint,
    k: number,
    l: number,
    m: bigint,
    n: number,
  ) => [number, number, number, number];
  readonly pq_prove_syndicate_subscribe: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: bigint,
    l: bigint,
    m: bigint,
    n: number,
    o: number,
    p: bigint,
    q: number,
  ) => [number, number, number, number];
  readonly pq_prove_undelegate: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: bigint,
    j: number,
    k: number,
    l: bigint,
    m: number,
  ) => [number, number, number, number];
  readonly pq_prove_withdraw: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: bigint,
    l: bigint,
    m: number,
    n: number,
    o: bigint,
    p: number,
  ) => [number, number, number, number];
  readonly pq_try_decrypt_note_memo: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: bigint,
  ) => [number, number, number, number];
  readonly pq_verify_tx_standalone: (
    a: number,
    b: number,
    c: number,
    d: number,
  ) => [number, number, number, number];
  readonly __wbindgen_exn_store: (a: number) => void;
  readonly __externref_table_alloc: () => number;
  readonly __wbindgen_externrefs: WebAssembly.Table;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init(
  module_or_path?:
    | { module_or_path: InitInput | Promise<InitInput> }
    | InitInput
    | Promise<InitInput>,
): Promise<InitOutput>;
