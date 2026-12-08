# Bonsai transparent addresses

ZPQ-SHA2-160 0.2.0 is research code. It has no security proof and no outside review. Do not protect anything of value with it.

The experimental flag stays off unless a build sets it. This page is the hot-wallet half of a transparent Bonsai payment: the unified address, the receive check, and the signature counter. The airgap signer produces the 40-byte public key and the signature. This package does not implement the signature scheme.

## Address

Provisional ZIP 316 typecode `0x04` carries a format-0 receiver. The data is 33 bytes: scheme `0x01`, then SHA-256 of the 42-byte single-key body (`0x28 || public key || 0xba`). The hash has no personalization. `encodeBonsaiUnifiedAddress` uses the existing ZIP 316 container, with human-readable part `tu`, `tutest`, or `turegtest`. ZIP 316 defines no regtest part; `turegtest` is that prefix for regtest. A `zu` string is not a Bonsai address.

`bonsaiReceiverOf` returns those 33 bytes, including a scheme this wallet does not spend. It rejects a second PQ receiver, a P2PKH, P2SH, or Sapling receiver, and an unknown MUST-understand metadata item. Expiry items `0xE0` (4 bytes) and `0xE1` (8 bytes) stay. `bonsaiOutputPays` is true only for format 0 and this key's scheme and commitment.

The worked-example commitment is `28e3c0184c4c19c99ba71f135629cc9be25f4ecd0dc8429265e1c6e6cb70012e`.

## Counter

`signWithBonsaiBudget` writes the next count before it calls the signer. It rejects a ceiling outside `1..=2^20`, a count that is not a safe integer, and a count already at the ceiling, before it trusts the injected plan. Sign and restore share one queue in this process. A store whose record has disappeared must reject `read` with `BonsaiCounterLost` and must not return 0. Returning 0 would reuse a one-time index. `restoreBonsaiCount` writes an attested floor when the record is lost, and it never lowers a count that is still there. A value that was never stored is 0. A deleted store that returns 0 is indistinguishable from a new key, so a seed restore has to pass the last reserved count. Two processes are still a race.

## Comparison with Vizor

Compared with the public `bonsai` branch of `chainapsis/vizor-wallet` at `ce960822a2166d867febde555c75e5d3da6761c6`.

Vizor does better. It receives and spends on a regtest node that activates Bonsai outputs, keeps a recoverable ten-key window, stores an issued key before showing its address, and leaves that address on screen after a payment. Hardware accounts cannot issue Bonsai addresses. A SHA-2 assembly build of an older `zpq-sha2-160` revision was several times faster on one Apple machine, with identical checksums. The current Vizor build depends on `zpq-blake2-160` 0.4.0-rc.1 instead.

This package does better by staying on `zpq-sha2-160` 0.2.0, by using the draft's 33-byte receiver and `tu` prefix, and by refusing a lost counter instead of signing at zero. The address is a pure function of the public key, so there is no issued-address cache to go stale.

Adopted: the 33-byte receiver, the ZIP commitment vector, `turegtest`, and a restore that never decreases.

Not adopted, in order: a broadcast against a node that implements the draft (the available zakurad 1.8.9 binary has no PQ opcode); a ten-key window, which the outputs draft does not require; the SHA-2 `asm` feature until a checksum-identical run; Vizor's blake2 scheme and vault UI.
