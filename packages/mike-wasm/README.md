# @repo/mike-wasm

wasm-bindgen glue for MIKE (ePrint 2026/2377, RigorousMIKE level I), built
from `zcli/crates/mike-wasm` with its `build-wasm.sh`. The glue lives here so
the service worker can import it statically. Webpack emits the 1.1 MB
`.wasm` as a file of its own, fetched only when the `pqContacts` experiment
is on and a contact needs it. Generated: rebuild, never hand-edit.
