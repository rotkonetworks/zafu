# Bonsai transparent addresses

ZPQ-B2SB-160 (`zpq-blake2-160` on GitHub main, 0.4.0-rc.2) is research code. It has no security proof and no outside review. Do not protect anything of value with it. Main derives different signing secrets from the same inputs. A verifier that still checks crates.io 0.4.0-rc.1 will reject those signatures.

The experimental flag stays off unless a build sets it. This page is the hot-wallet half of a transparent Bonsai payment: the unified address, the receive check, the signature counter, and the airgap that carries the signature. The cold signer produces the 40-byte public key and the signature. This package does not implement the signature scheme.

## Address

Provisional ZIP 316 typecode `0x04` carries a format-0 receiver. The data is 33 bytes: scheme `0x01`, then SHA-256 of the 42-byte single-key body (`0x28 || public key || 0xba`). The hash has no personalization. `encodeBonsaiUnifiedAddress` uses the existing ZIP 316 container, with human-readable part `tu`, `tutest`, or `turegtest`. ZIP 316 defines no regtest part; `turegtest` is that prefix for regtest. A `zu` string is not a Bonsai address.

`bonsaiReceiverOf` returns those 33 bytes, including a scheme this wallet does not spend. It rejects a second PQ receiver, a P2PKH, P2SH, or Sapling receiver, and an unknown MUST-understand metadata item. Expiry items `0xE0` (4 bytes) and `0xE1` (8 bytes) stay. `bonsaiOutputPays` is true only for format 0 and this key's scheme and commitment.

The worked-example commitment is `28e3c0184c4c19c99ba71f135629cc9be25f4ecd0dc8429265e1c6e6cb70012e`.

## Airgap

The signature does not fit in one QR code. The signer shifts a BC-UR fountain, type `ur:zcash-pq-sig`, one part every few hundred milliseconds. This wallet reassembles those parts and unwraps the CBOR byte string back into the bare signatures (7812 bytes each, PQ-input order). Fragments are 200 bytes with 1.3× redundancy, the same fountain a signed PCZT uses. The animated display defaults to 300 ms per frame and stays inside 60–700 ms. One signature is 52 parts at that size.

## Counter

`signWithBonsaiBudget` writes the next count before it calls the signer. It rejects a ceiling outside `1..=2^20`, a count that is not a safe integer, and a count already at the ceiling, before it trusts the injected plan. Sign and restore share one queue in this process. A store whose record has disappeared must reject `read` with `BonsaiCounterLost` and must not return 0. Returning 0 would reuse a one-time index. `restoreBonsaiCount` writes an attested floor when the record is lost, and it never lowers a count that is still there. A value that was never stored is 0. A deleted store that returns 0 is indistinguishable from a new key, so a seed restore has to pass the last reserved count. Two processes are still a race.

## Comparison with Vizor

Compared with the public `bonsai` branch of `chainapsis/vizor-wallet` at `ce960822a2166d867febde555c75e5d3da6761c6`.

Vizor does better. It receives and spends on a regtest node that activates Bonsai outputs, keeps a recoverable ten-key window, stores an issued key before showing its address, and leaves that address on screen after a payment. Hardware accounts cannot issue Bonsai addresses.

This package does better by using the draft's 33-byte receiver and `tu` prefix, and by refusing a lost counter instead of signing at zero. The address is a pure function of the public key, so there is no issued-address cache to go stale. The airgap signer is ZPQ-B2SB-160. This package does not implement that signature.

Adopted: the 33-byte receiver, the ZIP commitment vector, `turegtest`, and a restore that never decreases.

Not adopted, in order: a broadcast from this package; a ten-key window, which the outputs draft does not require; Vizor's vault UI.
