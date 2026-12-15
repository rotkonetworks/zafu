# @repo/falconed-wasm

wasm-bindgen glue for [falconed](https://github.com/rotkonetworks/falconed)
(ed25519 + Falcon-512, both must verify), built from
`zcli/crates/falconed-wasm` with its `build-wasm.sh`. Webpack emits the
~290 KB `.wasm` as a file of its own, fetched on first use. Generated:
rebuild, never hand-edit.
