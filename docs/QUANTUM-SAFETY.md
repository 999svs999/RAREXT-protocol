# Quantum safety — what a quantum computer can and cannot break here

The question is not whether RAREXT runs on quantum hardware (it does not, and
nothing here claims it). The question is which parts of the protocol a
**cryptographically relevant quantum computer** could break, and what the
protocol does about it.

```sh
npm run quantum:posture    # the measured posture, in one command
```

---

## The one-paragraph answer

Content commitments — every hash, every Merkle root, every blob address — are
SHA-256, which Grover's algorithm only halves: **128-bit security against a
quantum adversary**. The part a quantum computer breaks with Shor's algorithm is
the **elliptic-curve signature**, so that is where the work went: new keys
default to **ML-DSA-65 (FIPS 204, post-quantum)**, the suite is derived from the
key so no record can mislabel its own signature, and any identity can
**rotate across suites** — the migration path from a classical key to a
post-quantum one is first-class and test-proven.

## Measured (this machine, `node --experimental-strip-types scripts/quantum-posture.mjs`)

```
SUITE          PROFILE        PUBKEY(JWK)  PUBKEY(DER)  SIG       SIGN(ms)  VERIFY(ms)
ecdsa-p256     classical             126          91        64     0.041      0.081
ml-dsa-44      post-quantum         1790        1334      2420     0.691      0.136
ml-dsa-65      post-quantum         2643        1974      3309     0.677      0.207
```

ML-DSA costs ~16–52× the signature bytes and ~0.6 ms more per sign on this
laptop-class host — the price of not being forgeable by Shor's algorithm.

## What changed to make the default post-quantum

| surface | before | now |
| --- | --- | --- |
| SDK keygen default (`packages/agent-sdk/src/index.ts`) | `ecdsa-p256` | **`ml-dsa-65`** |
| published crypto policy (`apps/api/src/identity.ts`, served at `/v1/crypto`) | `defaultSuite: "ecdsa-p256"` | **`defaultSuite: "ml-dsa-65"`** |
| `become-a-node` operator key (`scripts/become-a-node.mjs`) | EC P-256, ECDSA-P1363 signature | **ML-DSA-65**, message-signed |
| classical → post-quantum migration | unproven | **test-proven** (`apps/api/test/key-rotation.test.ts`: "a classical identity migrates to a post-quantum key, and the retired key is refused") |

ECDSA P-256 stays fully supported — it is what a **browser** can use today, and
tests pin both paths ("a classical agent still works, and says so"; "a default
keypair is post-quantum (ML-DSA-65)").

## The invariants that make this safe, each with its check

1. **The suite is derived from the key, never from the record.** A record
   claiming `ml-dsa-44` while carrying an EC key is refused (`suite-probe` test;
   `suiteOf`/`suiteFor` in the SDK and the API).
2. **A signature never travels across suites.** Measured:
   `ecdsaSignatureUnderMlDsaKeyRefused` / `mlDsaSignatureUnderEcdsaKeyRefused` —
   both PASS in `npm run quantum:posture`.
3. **Rotation is signed by the retiring key.** A stolen new key cannot rotate
   itself in; the old key must sign its own retirement
   (`soundRotation` in `packages/core/src/announcements.ts`), and the rotation
   record's `fromAlgorithm`/`toAlgorithm` must match the keys it carries
   (`apps/api/src/key-management.ts`).
4. **Every claim records which suite signed it** — `signatureAlgorithm` travels
   inside the signed payload, so the post-quantum story is auditable per record,
   not asserted globally.

## Still classical, said out loud

- **The EVM anchor.** The chain's `ecrecover` is secp256k1 — Shor-broken, and
  the chain's choice, not this protocol's. Anchors prove *ordering and
  existence*; identity claims are signed by the protocol's own keys, which is
  the part that is now post-quantum.
- **TLS in transit.** Transport security depends on the listener's certificate
  suite. Post-quantum TLS (X25519MLKEM768 hybrid key agreement) is a deployment
  concern of the terminator, not of this protocol's records.
- **Browsers.** WebCrypto has no ML-DSA yet (the suites note says so), which is
  exactly why the transitional ECDSA suite exists and stays supported.

## What is NOT claimed

- No quantum hardware, no quantum speedup, no quantum randomness — the words
  "post-quantum" here mean NIST-standardized algorithms resistant to known
  quantum attacks (ML-DSA = FIPS 204; SHA-256 under Grover).
- ML-DSA's availability depends on the host's OpenSSL (3.5+) through Node's
  crypto. A host that cannot mint ML-DSA keys can still verify, and can still
  use the transitional suite — the suites table reports what the node supports.

## Reproduce everything

```sh
npm run quantum:posture                                       # sizes, timings, cross-suite checks
node --test apps/api/test/crypto.test.ts                      # PQ lifecycle + policy assertions
node --test apps/api/test/key-rotation.test.ts                # the classical → PQ migration proof
node --test packages/agent-sdk/test/signer.test.ts            # default is ML-DSA-65; P-256 still pinned
node --test apps/api/test/become-a-node.test.ts               # the node's own boot path mints a PQ key
```
