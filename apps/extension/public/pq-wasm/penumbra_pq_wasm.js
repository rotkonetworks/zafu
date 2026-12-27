/* @ts-self-types="./penumbra_pq_wasm.d.ts" */

/**
 * Deterministically derive a `penumbra-2` PQ wallet from a Zafu vault mnemonic / seed phrase.
 * @param {string} secret_material
 * @param {number} account_index
 * @returns {string}
 */
export function pq_derive_wallet(secret_material, account_index) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(
      secret_material,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.pq_derive_wallet(ptr0, len0, account_index);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}

/**
 * Encrypt a `WasmNoteDto` into a 512-byte padded `PqEncryptedMemo` hex blob for `POST /submit_tx`.
 * Set `self_note = true` to encrypt under the wallet's private `ivk` (for cross-device change/swap
 * recovery) or `false` to encrypt for a peer's `PqAddress`.
 * @param {string} seed_hex
 * @param {string} denom
 * @param {string} note_json
 * @param {boolean} self_note
 * @returns {string}
 */
export function pq_encrypt_note_memo(seed_hex, denom, note_json, self_note) {
  let deferred5_0;
  let deferred5_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(denom, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ret = wasm.pq_encrypt_note_memo(ptr0, len0, ptr1, len1, ptr2, len2, self_note);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}

/**
 * Initialize or derive a `penumbra-2` PQ wallet (`seed_hex` empty => random 32-byte seed).
 * @param {string} seed_hex
 * @returns {string}
 */
export function pq_init_wallet(seed_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.pq_init_wallet(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}

/**
 * Rebuild the note `pd` minted for a penumbra-1 migration withdrawal (consensus mint on the
 * migration channel), so the wallet can store and spend it. Mirrors the block driver exactly:
 * `rseed = BLAKE3-sponge("penumbra2-ibc-mint-rseed", "<channel>:<seq>:false:<amount>")`.
 * Fails unless the rebuilt commitment is a note to `receiver`.
 * @param {string} receiver
 * @param {string} denom
 * @param {bigint} amount
 * @param {bigint} seq
 * @param {bigint} position
 * @returns {string}
 */
export function pq_migration_note(receiver, denom, amount, seq, position) {
  let deferred4_0;
  let deferred4_1;
  try {
    const ptr0 = passStringToWasm0(receiver, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(denom, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.pq_migration_note(ptr0, len0, ptr1, len1, amount, seq, position);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}

/**
 * Prove a shielded `StakeDelegate` (liquid UM -> `udelegation_<validator>`) in browser WASM.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {string} validator_label
 * @param {bigint} amount
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_delegate(
  seed_hex,
  note_json,
  witness_hex,
  validator_label,
  amount,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(
      validator_label,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_delegate(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      amount,
      fee,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove `DexPositionClose` + `DexPositionWithdraw` + `DutchAuctionSchedule` helper bindings.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {string} output_asset
 * @param {bigint} amount
 * @param {bigint} min_output
 * @param {bigint} max_output
 * @param {bigint} start_height
 * @param {bigint} end_height
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_dutch_auction(
  seed_hex,
  note_json,
  witness_hex,
  output_asset,
  amount,
  min_output,
  max_output,
  start_height,
  end_height,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(output_asset, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_dutch_auction(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      amount,
      min_output,
      max_output,
      start_height,
      end_height,
      fee,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove `ExternalValueFlow::EscrowOpen` in browser WASM: spends a real shielded note
 * and mints a shielded `EscrowNFT` optionally pinned to a PolkaVM/zkVM `program_id`.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {bigint} amount
 * @param {string} party_b_pk_hex
 * @param {string} program_id_hex
 * @param {string} initial_state_hash_hex
 * @param {bigint} deadline_height
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_escrow_open(
  seed_hex,
  note_json,
  witness_hex,
  amount,
  party_b_pk_hex,
  program_id_hex,
  initial_state_hash_hex,
  deadline_height,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred9_0;
  let deferred9_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(party_b_pk_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(program_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(
      initial_state_hash_hex,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len5 = WASM_VECTOR_LEN;
    const ptr6 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len6 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_escrow_open(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      amount,
      ptr3,
      len3,
      ptr4,
      len4,
      ptr5,
      len5,
      deadline_height,
      fee,
      ptr6,
      len6,
      epoch,
      qrom,
    );
    var ptr8 = ret[0];
    var len8 = ret[1];
    if (ret[3]) {
      ptr8 = 0;
      len8 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred9_0 = ptr8;
    deferred9_1 = len8;
    return getStringFromWasm0(ptr8, len8);
  } finally {
    wasm.__wbindgen_free(deferred9_0, deferred9_1, 1);
  }
}

/**
 * Prove `ExternalValueFlow::EscrowRelease` (0% P2P cooperative release or mutual split) in WASM.
 * @param {string} seed_hex
 * @param {string} escrow_nft_note_json
 * @param {string} witness_hex
 * @param {string} escrow_id_hex
 * @param {string} asset_denom
 * @param {string} party_a_addr
 * @param {bigint} party_a_payout
 * @param {string} party_b_addr
 * @param {bigint} party_b_payout
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_escrow_release(
  seed_hex,
  escrow_nft_note_json,
  witness_hex,
  escrow_id_hex,
  asset_denom,
  party_a_addr,
  party_a_payout,
  party_b_addr,
  party_b_payout,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred10_0;
  let deferred10_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      escrow_nft_note_json,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(escrow_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(asset_denom, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(party_a_addr, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ptr6 = passStringToWasm0(party_b_addr, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len6 = WASM_VECTOR_LEN;
    const ptr7 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len7 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_escrow_release(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      ptr5,
      len5,
      party_a_payout,
      ptr6,
      len6,
      party_b_payout,
      ptr7,
      len7,
      epoch,
      qrom,
    );
    var ptr9 = ret[0];
    var len9 = ret[1];
    if (ret[3]) {
      ptr9 = 0;
      len9 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred10_0 = ptr9;
    deferred10_1 = len9;
    return getStringFromWasm0(ptr9, len9);
  } finally {
    wasm.__wbindgen_free(deferred10_0, deferred10_1, 1);
  }
}

/**
 * Prove `ExternalValueFlow::EscrowZkSettle` in WASM (zero counterparty cooperation; settles
 * strictly against an on-chain verified PolkaVM + Ligerito HVZK proof!).
 * @param {string} seed_hex
 * @param {string} escrow_id_hex
 * @param {string} asset_denom
 * @param {string} program_id_hex
 * @param {string} initial_state_hash_hex
 * @param {string} execution_trace_hash_hex
 * @param {string} verdict_proof_hash_hex
 * @param {string} party_a_addr
 * @param {bigint} party_a_payout
 * @param {string} party_b_addr
 * @param {bigint} party_b_payout
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_escrow_zk_settle(
  seed_hex,
  escrow_id_hex,
  asset_denom,
  program_id_hex,
  initial_state_hash_hex,
  execution_trace_hash_hex,
  verdict_proof_hash_hex,
  party_a_addr,
  party_a_payout,
  party_b_addr,
  party_b_payout,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred12_0;
  let deferred12_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(escrow_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(asset_denom, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(program_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(
      initial_state_hash_hex,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(
      execution_trace_hash_hex,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len5 = WASM_VECTOR_LEN;
    const ptr6 = passStringToWasm0(
      verdict_proof_hash_hex,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len6 = WASM_VECTOR_LEN;
    const ptr7 = passStringToWasm0(party_a_addr, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len7 = WASM_VECTOR_LEN;
    const ptr8 = passStringToWasm0(party_b_addr, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len8 = WASM_VECTOR_LEN;
    const ptr9 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len9 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_escrow_zk_settle(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      ptr5,
      len5,
      ptr6,
      len6,
      ptr7,
      len7,
      party_a_payout,
      ptr8,
      len8,
      party_b_payout,
      ptr9,
      len9,
      epoch,
      qrom,
    );
    var ptr11 = ret[0];
    var len11 = ret[1];
    if (ret[3]) {
      ptr11 = 0;
      len11 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred12_0 = ptr11;
    deferred12_1 = len11;
    return getStringFromWasm0(ptr11, len11);
  } finally {
    wasm.__wbindgen_free(deferred12_0, deferred12_1, 1);
  }
}

/**
 * Produce a real grinded Ligerito PoW proof for `faucet.penumbra.fi` in browser/Chromium WASM.
 * @param {string} seed_hex
 * @param {string} recipient
 * @param {bigint} round_index
 * @param {number} log_size
 * @param {number} num_queries
 * @param {number} grind_bits
 * @returns {string}
 */
export function pq_prove_faucet_pow(
  seed_hex,
  recipient,
  round_index,
  log_size,
  num_queries,
  grind_bits,
) {
  let deferred4_0;
  let deferred4_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(recipient, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_faucet_pow(
      ptr0,
      len0,
      ptr1,
      len1,
      round_index,
      log_size,
      num_queries,
      grind_bits,
    );
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}

/**
 * Prove a `pZEC` (Orchard) or `pBTC` (Taproot) validator FROST custody mint in browser WASM.
 * @param {string} seed_hex
 * @param {string} chain
 * @param {string} asset
 * @param {bigint} amount
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_frost_mint(seed_hex, chain, asset, amount, anchor_hex, epoch, qrom) {
  let deferred6_0;
  let deferred6_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(chain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(asset, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_frost_mint(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      amount,
      ptr3,
      len3,
      epoch,
      qrom,
    );
    var ptr5 = ret[0];
    var len5 = ret[1];
    if (ret[3]) {
      ptr5 = 0;
      len5 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred6_0 = ptr5;
    deferred6_1 = len5;
    return getStringFromWasm0(ptr5, len5);
  } finally {
    wasm.__wbindgen_free(deferred6_0, deferred6_1, 1);
  }
}

/**
 * Prove a zero-knowledge non-spending `GovernanceDelegatorVote` in browser WASM!
 * @param {string} seed_hex
 * @param {string} delegation_note_json
 * @param {string} witness_hex
 * @param {string} validator_label
 * @param {bigint} proposal_id
 * @param {number} vote_choice
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_gov_vote(
  seed_hex,
  delegation_note_json,
  witness_hex,
  validator_label,
  proposal_id,
  vote_choice,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      delegation_note_json,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(
      validator_label,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_gov_vote(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      proposal_id,
      vote_choice,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove an outbound ICS-20 IBC v1 withdrawal directly from a `penumbra-2` PQ note in browser WASM.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {string} channel_id
 * @param {string} destination_address
 * @param {bigint} amount
 * @param {bigint} fee
 * @param {bigint} timeout_height
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_ibc_withdraw(
  seed_hex,
  note_json,
  witness_hex,
  channel_id,
  destination_address,
  amount,
  fee,
  timeout_height,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred8_0;
  let deferred8_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(channel_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(
      destination_address,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_ibc_withdraw(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      amount,
      fee,
      timeout_height,
      ptr5,
      len5,
      epoch,
      qrom,
    );
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}

/**
 * Prove `ExternalValueFlow::LoanOfferCancel` in browser WASM: burns `LoanOfferNFT` and returns
 * locked lender principal.
 * @param {string} seed_hex
 * @param {string} nft_note_json
 * @param {string} witness_hex
 * @param {string} offer_id_hex
 * @param {string} asset_denom
 * @param {bigint} refund_amount
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_loan_offer_cancel(
  seed_hex,
  nft_note_json,
  witness_hex,
  offer_id_hex,
  asset_denom,
  refund_amount,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred8_0;
  let deferred8_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(nft_note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(offer_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(asset_denom, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_loan_offer_cancel(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      refund_amount,
      ptr5,
      len5,
      epoch,
      qrom,
    );
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}

/**
 * Prove `ExternalValueFlow::LoanOfferOpen` in browser WASM: spends real lender principal
 * and mints a shielded `LoanOfferNFT`.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {bigint} amount
 * @param {number} apr_bps
 * @param {number} max_leverage_bps
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_loan_offer_open(
  seed_hex,
  note_json,
  witness_hex,
  amount,
  apr_bps,
  max_leverage_bps,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred6_0;
  let deferred6_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_loan_offer_open(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      amount,
      apr_bps,
      max_leverage_bps,
      fee,
      ptr3,
      len3,
      epoch,
      qrom,
    );
    var ptr5 = ret[0];
    var len5 = ret[1];
    if (ret[3]) {
      ptr5 = 0;
      len5 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred6_0 = ptr5;
    deferred6_1 = len5;
    return getStringFromWasm0(ptr5, len5);
  } finally {
    wasm.__wbindgen_free(deferred6_0, deferred6_1, 1);
  }
}

/**
 * Prove opening 1..=64 concentrated DEX LP positions in ONE ~20ms Ligerito HVZK proof in WASM.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {string} quote_asset
 * @param {bigint} amount
 * @param {number} levels
 * @param {bigint} start_price_bps
 * @param {bigint} step_bps
 * @param {number} fee_bps
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_lp_ladder(
  seed_hex,
  note_json,
  witness_hex,
  quote_asset,
  amount,
  levels,
  start_price_bps,
  step_bps,
  fee_bps,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(quote_asset, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_lp_ladder(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      amount,
      levels,
      start_price_bps,
      step_bps,
      fee_bps,
      fee,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove a zero-knowledge non-spending `ExternalValueFlow::LqtVote` in browser WASM!
 * Proves ownership of a real shielded UM / delUM note at `anchor_hex` with an epoch-scoped
 * nullifier (zero spending, zero unbonding, zero fake power!).
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {string} validator_label
 * @param {bigint} epoch_index
 * @param {string} incentivized_asset_symbol
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_lqt_vote(
  seed_hex,
  note_json,
  witness_hex,
  validator_label,
  epoch_index,
  incentivized_asset_symbol,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred8_0;
  let deferred8_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(
      validator_label,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(
      incentivized_asset_symbol,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_lqt_vote(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      epoch_index,
      ptr4,
      len4,
      ptr5,
      len5,
      epoch,
      qrom,
    );
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}

/**
 * Prove `ExternalValueFlow::MarginPositionClose` in browser WASM: burns `MarginPosNFT` and
 * mints settled collateral payout back to the borrower's shielded wallet.
 * @param {string} seed_hex
 * @param {string} pos_nft_note_json
 * @param {string} witness_hex
 * @param {string} position_id_hex
 * @param {string} payout_asset_denom
 * @param {bigint} payout_amount
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_margin_close(
  seed_hex,
  pos_nft_note_json,
  witness_hex,
  position_id_hex,
  payout_asset_denom,
  payout_amount,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred8_0;
  let deferred8_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      pos_nft_note_json,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(
      position_id_hex,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(
      payout_asset_denom,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_margin_close(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      payout_amount,
      ptr5,
      len5,
      epoch,
      qrom,
    );
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}

/**
 * Prove `ExternalValueFlow::MarginPositionOpen` in browser WASM: spends real collateral note,
 * reserves real lender offer principal, and mints a shielded `MarginPosNFT`.
 * @param {string} seed_hex
 * @param {string} collateral_note_json
 * @param {string} witness_hex
 * @param {string} offer_id_hex
 * @param {bigint} collateral_amount
 * @param {string} borrow_asset_denom
 * @param {bigint} borrow_amount
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_margin_open(
  seed_hex,
  collateral_note_json,
  witness_hex,
  offer_id_hex,
  collateral_amount,
  borrow_asset_denom,
  borrow_amount,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred8_0;
  let deferred8_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      collateral_note_json,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(offer_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(
      borrow_asset_denom,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_margin_open(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      collateral_amount,
      ptr4,
      len4,
      borrow_amount,
      fee,
      ptr5,
      len5,
      epoch,
      qrom,
    );
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}

/**
 * Prove a `penumbra-1 -> penumbra-2` turnstile migration in browser WASM.
 * @param {string} seed_hex
 * @param {string} asset
 * @param {bigint} amount
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_migrate(seed_hex, asset, amount, anchor_hex, epoch, qrom) {
  let deferred5_0;
  let deferred5_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(asset, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_migrate(ptr0, len0, ptr1, len1, amount, ptr2, len2, epoch, qrom);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}

/**
 * Multi-input shielded send & auto-consolidation (`1..=8` notes spent in ONE Ligerito HVZK proof!).
 * Also returns 512-byte padded `encrypted_memos` for both recipient & change outputs so
 * Zafu's background viewing-key scanner discovers them automatically on any device!
 * @param {string} seed_hex
 * @param {string} notes_json_array
 * @param {string} witnesses_hex_array
 * @param {string} recipient_addr
 * @param {bigint} amount
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_multi_send(
  seed_hex,
  notes_json_array,
  witnesses_hex_array,
  recipient_addr,
  amount,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      notes_json_array,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(
      witnesses_hex_array,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(recipient_addr, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_multi_send(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      amount,
      fee,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove `DexPositionClose` (burn `lpnft_opened` -> mint `lpnft_closed`) in browser WASM.
 * @param {string} seed_hex
 * @param {string} opened_nft_json
 * @param {string} witness_hex
 * @param {string} position_id_hex
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_position_close(
  seed_hex,
  opened_nft_json,
  witness_hex,
  position_id_hex,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      opened_nft_json,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(
      position_id_hex,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_position_close(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove `DexPositionWithdraw` (burn `lpnft_closed` -> mint reserves `r1`, `r2` + `lpnft_withdrawn`) in browser WASM.
 * @param {string} seed_hex
 * @param {string} closed_nft_json
 * @param {string} witness_hex
 * @param {string} position_id_hex
 * @param {string} asset_1
 * @param {string} asset_2
 * @param {bigint} r1
 * @param {bigint} r2
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_position_withdraw(
  seed_hex,
  closed_nft_json,
  witness_hex,
  position_id_hex,
  asset_1,
  asset_2,
  r1,
  r2,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred9_0;
  let deferred9_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      closed_nft_json,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(
      position_id_hex,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(asset_1, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(asset_2, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ptr6 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len6 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_position_withdraw(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      ptr5,
      len5,
      r1,
      r2,
      ptr6,
      len6,
      epoch,
      qrom,
    );
    var ptr8 = ret[0];
    var len8 = ret[1];
    if (ret[3]) {
      ptr8 = 0;
      len8 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred9_0 = ptr8;
    deferred9_1 = len8;
    return getStringFromWasm0(ptr8, len8);
  } finally {
    wasm.__wbindgen_free(deferred9_0, deferred9_1, 1);
  }
}

/**
 * Prove a shielded `penumbra-2` send (ONE Ligerito HVZK proof + 272 B per-note WOTS+C) in WASM.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {string} to_addr
 * @param {bigint} amount
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_send(
  seed_hex,
  note_json,
  witness_hex,
  to_addr,
  amount,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(to_addr, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_send(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      amount,
      fee,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove a shielded `penumbra-2` DEX batch swap in browser WASM.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {string} to_asset
 * @param {bigint} amount
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_swap(
  seed_hex,
  note_json,
  witness_hex,
  to_asset,
  amount,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(to_asset, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_swap(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      amount,
      fee,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove `ExternalValueFlow::SyndicateSubscribe` in browser WASM: spends real shielded quote
 * asset into a Syndicate's keyless on-chain treasury and mints real shielded Syndicate shares!
 * @param {string} seed_hex
 * @param {string} quote_note_json
 * @param {string} witness_hex
 * @param {string} token_id
 * @param {string} share_symbol
 * @param {bigint} quote_amount
 * @param {bigint} share_amount
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_syndicate_subscribe(
  seed_hex,
  quote_note_json,
  witness_hex,
  token_id,
  share_symbol,
  quote_amount,
  share_amount,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred8_0;
  let deferred8_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      quote_note_json,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(token_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(share_symbol, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_syndicate_subscribe(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      quote_amount,
      share_amount,
      fee,
      ptr5,
      len5,
      epoch,
      qrom,
    );
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}

/**
 * Prove `StakeUndelegate` (`udelegation_<val>` -> `unbonding_<val>_<epoch>`) in browser WASM.
 * @param {string} seed_hex
 * @param {string} delegation_note_json
 * @param {string} witness_hex
 * @param {string} validator_label
 * @param {bigint} amount
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_undelegate(
  seed_hex,
  delegation_note_json,
  witness_hex,
  validator_label,
  amount,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred7_0;
  let deferred7_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(
      delegation_note_json,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(
      validator_label,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_undelegate(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      amount,
      ptr4,
      len4,
      epoch,
      qrom,
    );
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}

/**
 * Prove a `pZEC` or `pBTC` FROST bridge burn/withdrawal in browser WASM.
 * @param {string} seed_hex
 * @param {string} note_json
 * @param {string} witness_hex
 * @param {string} chain
 * @param {string} dest_hex
 * @param {bigint} amount
 * @param {bigint} fee
 * @param {string} anchor_hex
 * @param {bigint} epoch
 * @param {boolean} qrom
 * @returns {string}
 */
export function pq_prove_withdraw(
  seed_hex,
  note_json,
  witness_hex,
  chain,
  dest_hex,
  amount,
  fee,
  anchor_hex,
  epoch,
  qrom,
) {
  let deferred8_0;
  let deferred8_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(note_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(witness_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passStringToWasm0(chain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passStringToWasm0(dest_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len5 = WASM_VECTOR_LEN;
    const ret = wasm.pq_prove_withdraw(
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      amount,
      fee,
      ptr5,
      len5,
      epoch,
      qrom,
    );
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}

/**
 * Trial-decrypt an encrypted PQ memo from `GET /pq/notes?since=<pos>` using the wallet's `ivk`
 * and diversified addresses `0..8`. Verifies `note.commitment() == expected_commitment` AND
 * `sk.owns_address(&note.address)` before accepting!
 * @param {string} seed_hex
 * @param {string} memo_hex
 * @param {string} expected_commitment_hex
 * @param {bigint} position
 * @returns {string}
 */
export function pq_try_decrypt_note_memo(seed_hex, memo_hex, expected_commitment_hex, position) {
  let deferred5_0;
  let deferred5_1;
  try {
    const ptr0 = passStringToWasm0(seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(memo_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passStringToWasm0(
      expected_commitment_hex,
      wasm.__wbindgen_malloc,
      wasm.__wbindgen_realloc,
    );
    const len2 = WASM_VECTOR_LEN;
    const ret = wasm.pq_try_decrypt_note_memo(ptr0, len0, ptr1, len1, ptr2, len2, position);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}

/**
 * Standalone zero-trust independent verifier in browser WASM (zero witness / prover access!).
 * @param {string} tx_hex
 * @param {string} anchor_hex
 * @returns {string}
 */
export function pq_verify_tx_standalone(tx_hex, anchor_hex) {
  let deferred4_0;
  let deferred4_1;
  try {
    const ptr0 = passStringToWasm0(tx_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(anchor_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.pq_verify_tx_standalone(ptr0, len0, ptr1, len1);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function __wbg_get_imports() {
  const import0 = {
    __proto__: null,
    __wbg___wbindgen_is_function_1f9d30630b8b1d3d: function (arg0) {
      const ret = typeof arg0 === 'function';
      return ret;
    },
    __wbg___wbindgen_is_object_3c45d4f2dde4e749: function (arg0) {
      const val = arg0;
      const ret = typeof val === 'object' && val !== null;
      return ret;
    },
    __wbg___wbindgen_is_string_90b56bc79aad6f6c: function (arg0) {
      const ret = typeof arg0 === 'string';
      return ret;
    },
    __wbg___wbindgen_is_undefined_8865fb403f8fe9d8: function (arg0) {
      const ret = arg0 === undefined;
      return ret;
    },
    __wbg___wbindgen_throw_41e9ee4f547fc59a: function (arg0, arg1) {
      throw new Error(getStringFromWasm0(arg0, arg1));
    },
    __wbg_call_187d372bd5fdd4aa: function () {
      return handleError(function (arg0, arg1, arg2) {
        const ret = arg0.call(arg1, arg2);
        return ret;
      }, arguments);
    },
    __wbg_crypto_0a92367f02a93895: function (arg0) {
      const ret = arg0.crypto;
      return ret;
    },
    __wbg_getRandomValues_d3f1739dc62f980a: function () {
      return handleError(function (arg0, arg1) {
        arg0.getRandomValues(arg1);
      }, arguments);
    },
    __wbg_length_7f3c00c40364105e: function (arg0) {
      const ret = arg0.length;
      return ret;
    },
    __wbg_msCrypto_bcce18ddb1ca6c2d: function (arg0) {
      const ret = arg0.msCrypto;
      return ret;
    },
    __wbg_new_with_length_3da0ad195f6f63ba: function (arg0) {
      const ret = new Uint8Array(arg0 >>> 0);
      return ret;
    },
    __wbg_node_8ae12470cbc10fa7: function (arg0) {
      const ret = arg0.node;
      return ret;
    },
    __wbg_now_aa4ccb83129e9e55: function () {
      const ret = Date.now();
      return ret;
    },
    __wbg_process_c9cfbc1e2919260e: function (arg0) {
      const ret = arg0.process;
      return ret;
    },
    __wbg_prototypesetcall_bc27214492979395: function (arg0, arg1, arg2) {
      Uint8Array.prototype.set.call(getArrayU8FromWasm0(arg0, arg1), arg2);
    },
    __wbg_randomFillSync_143a36904a882f2a: function () {
      return handleError(function (arg0, arg1) {
        arg0.randomFillSync(arg1);
      }, arguments);
    },
    __wbg_require_def5a4782aa802ec: function () {
      return handleError(function () {
        const ret = module.require;
        return ret;
      }, arguments);
    },
    __wbg_static_accessor_GLOBAL_266715b9d96ba635: function () {
      const ret = typeof global === 'undefined' ? null : global;
      return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
    },
    __wbg_static_accessor_GLOBAL_THIS_10fb7dc1ae063179: function () {
      const ret = typeof globalThis === 'undefined' ? null : globalThis;
      return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
    },
    __wbg_static_accessor_SELF_0b583911f537483a: function () {
      const ret = typeof self === 'undefined' ? null : self;
      return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
    },
    __wbg_static_accessor_WINDOW_d7f903d1508cbdc4: function () {
      const ret = typeof window === 'undefined' ? null : window;
      return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
    },
    __wbg_subarray_002b94d5e13d1411: function (arg0, arg1, arg2) {
      const ret = arg0.subarray(arg1 >>> 0, arg2 >>> 0);
      return ret;
    },
    __wbg_versions_a8a74c7ca68bfe73: function (arg0) {
      const ret = arg0.versions;
      return ret;
    },
    __wbindgen_generic_0000000000000001: function (arg0, arg1) {
      // Cast intrinsic for `Ref(Slice(U8)) -> NamedExternref("Uint8Array")`.
      const ret = getArrayU8FromWasm0(arg0, arg1);
      return ret;
    },
    __wbindgen_generic_0000000000000002: function (arg0, arg1) {
      // Cast intrinsic for `Ref(String) -> Externref`.
      const ret = getStringFromWasm0(arg0, arg1);
      return ret;
    },
    __wbindgen_init_externref_table: function () {
      const table = wasm.__wbindgen_externrefs;
      const offset = table.grow(4);
      table.set(0, undefined);
      table.set(offset + 0, undefined);
      table.set(offset + 1, null);
      table.set(offset + 2, true);
      table.set(offset + 3, false);
    },
  };
  return {
    __proto__: null,
    './penumbra_pq_wasm_bg.js': import0,
  };
}

function addToExternrefTable0(obj) {
  const idx = wasm.__externref_table_alloc();
  wasm.__wbindgen_externrefs.set(idx, obj);
  return idx;
}

function getArrayU8FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

function getStringFromWasm0(ptr, len) {
  return decodeText(ptr >>> 0, len);
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
  if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
    cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
  }
  return cachedUint8ArrayMemory0;
}

function handleError(f, args) {
  try {
    return f.apply(this, args);
  } catch (e) {
    const idx = addToExternrefTable0(e);
    wasm.__wbindgen_exn_store(idx);
  }
}

function isLikeNone(x) {
  return x === undefined || x === null;
}

function passStringToWasm0(arg, malloc, realloc) {
  if (realloc === undefined) {
    const buf = cachedTextEncoder.encode(arg);
    const ptr = malloc(buf.length, 1) >>> 0;
    getUint8ArrayMemory0()
      .subarray(ptr, ptr + buf.length)
      .set(buf);
    WASM_VECTOR_LEN = buf.length;
    return ptr;
  }

  let len = arg.length;
  let ptr = malloc(len, 1) >>> 0;

  const mem = getUint8ArrayMemory0();

  let offset = 0;

  for (; offset < len; offset++) {
    const code = arg.charCodeAt(offset);
    if (code > 0x7f) break;
    mem[ptr + offset] = code;
  }
  if (offset !== len) {
    if (offset !== 0) {
      arg = arg.slice(offset);
    }
    ptr = realloc(ptr, len, (len = offset + arg.length * 3), 1) >>> 0;
    const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
    const ret = cachedTextEncoder.encodeInto(arg, view);

    offset += ret.written;
    ptr = realloc(ptr, len, offset, 1) >>> 0;
  }

  WASM_VECTOR_LEN = offset;
  return ptr;
}

function takeFromExternrefTable0(idx) {
  const value = wasm.__wbindgen_externrefs.get(idx);
  wasm.__externref_table_dealloc(idx);
  return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
  numBytesDecoded += len;
  if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
    cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
    cachedTextDecoder.decode();
    numBytesDecoded = len;
  }
  return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
  cachedTextEncoder.encodeInto = function (arg, view) {
    const buf = cachedTextEncoder.encode(arg);
    view.set(buf);
    return {
      read: arg.length,
      written: buf.length,
    };
  };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
  wasmInstance = instance;
  wasm = instance.exports;
  wasmModule = module;
  cachedUint8ArrayMemory0 = null;
  wasm.__wbindgen_start();
  return wasm;
}

async function __wbg_load(module, imports) {
  if (typeof Response === 'function' && module instanceof Response) {
    if (!module.ok) {
      throw new Error(
        `failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`,
      );
    }

    if (typeof WebAssembly.instantiateStreaming === 'function') {
      try {
        return await WebAssembly.instantiateStreaming(module, imports);
      } catch (e) {
        const validResponse = expectedResponseType(module.type);

        if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
          console.warn(
            '`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n',
            e,
          );
        } else {
          throw e;
        }
      }
    }

    const bytes = await module.arrayBuffer();
    return await WebAssembly.instantiate(bytes, imports);
  } else {
    const instance = await WebAssembly.instantiate(module, imports);

    if (instance instanceof WebAssembly.Instance) {
      return { instance, module };
    } else {
      return instance;
    }
  }

  function expectedResponseType(type) {
    switch (type) {
      case 'basic':
      case 'cors':
      case 'default':
        return true;
    }
    return false;
  }
}

function initSync(module) {
  if (wasm !== undefined) return wasm;

  if (module !== undefined) {
    if (Object.getPrototypeOf(module) === Object.prototype) {
      ({ module } = module);
    } else {
      console.warn('using deprecated parameters for `initSync()`; pass a single object instead');
    }
  }

  const imports = __wbg_get_imports();
  if (!(module instanceof WebAssembly.Module)) {
    module = new WebAssembly.Module(module);
  }
  const instance = new WebAssembly.Instance(module, imports);
  return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
  if (wasm !== undefined) return wasm;

  if (module_or_path !== undefined) {
    if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
      ({ module_or_path } = module_or_path);
    } else {
      console.warn(
        'using deprecated parameters for the initialization function; pass a single object instead',
      );
    }
  }

  if (module_or_path === undefined) {
    module_or_path = new URL('penumbra_pq_wasm_bg.wasm', import.meta.url);
  }
  const imports = __wbg_get_imports();

  if (
    typeof module_or_path === 'string' ||
    (typeof Request === 'function' && module_or_path instanceof Request) ||
    (typeof URL === 'function' && module_or_path instanceof URL)
  ) {
    module_or_path = fetch(module_or_path);
  }

  const { instance, module } = await __wbg_load(await module_or_path, imports);

  return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
