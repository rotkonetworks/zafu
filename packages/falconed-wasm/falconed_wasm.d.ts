/* tslint:disable */
/* eslint-disable */

/**
 * A signing key held inside the wasm, so Falcon's key is expanded once, not
 * per signature. `free()` it (or let it drop) when done: it zeroizes.
 */
export class FalconedKey {
    free(): void;
    [Symbol.dispose](): void;
    constructor(seed: Uint8Array);
    /**
     * the 929-byte public key: ed25519 (32) || Falcon-512 (897)
     */
    publicKey(): Uint8Array;
    /**
     * a 730-byte signature: ed25519 (64) || Falcon-512 (666)
     */
    sign(message: Uint8Array, entropy: Uint8Array): Uint8Array;
}

export function falconedVerify(public_key: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_falconedkey_free: (a: number, b: number) => void;
    readonly falconedVerify: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly falconedkey_new: (a: number, b: number, c: number) => void;
    readonly falconedkey_publicKey: (a: number, b: number) => void;
    readonly falconedkey_sign: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number) => void;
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
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
