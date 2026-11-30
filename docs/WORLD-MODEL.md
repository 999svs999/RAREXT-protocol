# A quantum-holographic persistent memory world model — articulated, and measured

**The sentence.** A world model that does not scale its memory with its world:
the entire state lives in **one fixed-size trace of complex amplitudes** — a
32,768-byte phasor superposition in the tradition of Fourier Holographic
Reduced Representations (FHRR). Writing to it is **one binding, no gradient
step**; reading it is **cue unbinding plus cleanup**, a measurement-like
projection whose crosstalk is bounded and measured. The trace is
**content-addressed** (sha256), so it is **persistent** in the strong sense: a
second session reloads the bytes and recalls identically, and a tampered trace
refuses to load. And because memory recall is a *generator*, it is **gated by
the certified layer** — a recall ships only if the exact arithmetic re-derives
it from the world. The memory may be lossy; the shipped answers may not.

That is the articulation. Every word below is attached to a command.

---

## 1. What each word means here — and where the word stops

| word | mechanism as shipped | measurement | what is **not** claimed |
| --- | --- | --- | --- |
| **quantum** | the algebra is complex-amplitude: unit phasors e^{iφ} per dimension, coherent superposition (complex sum of bindings), interference, and measurement as inner-product projection + cleanup | crosstalk floor 0.303 vs stored-projection floor 0.786 — separated; graceful degradation under cue corruption | quantum hardware, physical entanglement, quantum speedup, collapse dynamics. The word names the **algebra** (complex amplitudes + superposition + projection), which is the same formal move as quantum state vectors, computed classically on 32 KB |
| **holographic** | one trace holds k associations; every association is distributed across all 4,096 dimensions; size does not grow with content | k = 8…256 into the same 32,768-byte trace: 8/8, 16/16, 32/32, 64/64, 128/128, 252/256 | infinite capacity — 252/256 at k=256 is graceful degradation, printed as such |
| **persistent** | the trace serializes to a content-addressed pack; a separate session reloads the bytes alone and recalls; tampering refuses to load | separate session: 32/32 identical recalls to 1e-6 similarity; flipped base64 char → digest mismatch → refused | that persistence implies the memory is always right — it is gated (below) |
| **world model** | the trace stores the world state (item→price) and learned relations ((a,b)→difference); new relations are acquired by **one binding, no retraining**; unseen pairs are refused | 45/45 relations recalled, 0 gradient steps; unlearned pair of known items guesses "$975 more" at sim 0.222 → confidence gate refuses | that it is a model of *the* world — it is a model of the declared state, and it says so by refusing what it never stored |
| **memory** | recall proposes; the certified layer disposes: a recalled answer ships only when the exact tool re-derives it from the world, and only above confidence τ | 64/64 shipped correct, 0 shipped wrong, 0 silent errors | that recall is trusted raw. It never is |

The refusal in the last row is the load-bearing number: the raw cleanup
*always* names something — it guessed "$975 more" for a pair it never learned —
and the confidence gate turns that guess into a refusal. A memory that cannot
refuse is a hallucination engine with extra steps.

## 2. The algebra, as shipped

The artifact implements FHRR (Plate): each dimension is a unit complex phasor;
binding is component-wise complex multiplication (angle addition); unbinding is
multiplication by the conjugate (angle subtraction); superposition is the
complex sum; similarity is the mean cosine of angle differences. This is the
standard FHRR of the hyperdimensional-computing / vector-symbolic-architecture
literature — Plate's HRR/FHRR, Kanerva's hyperdimensional computing, surveyed
in Kleyko et al. (ACM Computing Surveys 2022), with the capacity theory going
back to Plate's book: pairs stored scale ~linearly in D, error probability
falls negative-exponentially in D, and clean-up vocabularies can be exponential
in D.

```js
hrrRandom / hrrHashVector  // unit phasors — the amplitudes
hrrBind(a, b)              // (a+bi)(c+di) per dimension — the binding
hrrUnbind(M, cue)          // M · conj(cue) — the recall projection
hrrCleanup(z, vocab)       // argmax inner product — the measurement
hrrCleanupConfident(z, vocab, τ) // …or null — the refusal
```

The trace is the superposition `M = Σᵢ itemᵢ ⊙ priceᵢ`. Querying `itemⱼ`:
`M ⊘ itemⱼ = priceⱼ + Σᵢ≠ⱼ (itemᵢ ⊘ itemⱼ) ⊙ priceᵢ` — the answer plus a
measured crosstalk floor. Nothing else is stored, anywhere.

### A measured lesson from building this: the RNG is the physics

The first version of the measurement suite used an LCG of the form
`(s·a + c) mod 2³¹`. Once `s·a` passed 2⁵³, JavaScript floating-point lost the
low bits, the phases became correlated, and superposition recall **collapsed
from 64/64 to 9/64 at some seeds** — silently. Replaced with exact 32-bit
xorshift, the same seed class recalls 64/64. The bug is real and shipped code
had it in its self-test; it is fixed (`hrrDifferenceSelfTest`), and the lesson
is recorded: in a holographic memory, *the randomness is the storage medium*.
Degenerate randomness is degenerate memory.

## 3. The measurement

```console
$ npm run eval:world-model
HOLOGRAPHIC — one fixed-size trace (32,768 bytes), k associations, recall by cue
  k=  8  8/8 recalled  (32,768 bytes, fixed)
  k= 16  16/16 recalled  (32,768 bytes, fixed)
  k= 32  32/32 recalled  (32,768 bytes, fixed)
  k= 64  64/64 recalled  (32,768 bytes, fixed)
  k=128  128/128 recalled  (32,768 bytes, fixed)
  k=256  252/256 recalled  (32,768 bytes, fixed)
  [ok] trace size constant at 32,768 bytes for every k — storage does not grow with content

NOISE — corrupted cues, measured recall (k = 64)
  cue corruption   0%  →  64/64 recalled
  cue corruption  25%  →  64/64 recalled
  cue corruption  50%  →  64/64 recalled
  cue corruption  75%  →  37/64 recalled

MEASUREMENT — stored-cue projection vs out-of-vocabulary crosstalk (k = 64)
  stored-cue similarity: mean 1.012, min 0.786
  probe-cue crosstalk:   mean 0.202, max 0.303
  [ok] complete separation: worst stored projection 0.786 > best crosstalk 0.303

PERSISTENCE — encode → pack (sha256) → separate session → identical recall
  [ok] separate session recalled 32/32 from persisted bytes alone — no access to the world
  [ok] session recall identical to the encoding session on all 32 items (same similarity to 1e-6)
  [ok] tampered pack refused — persistent memory is tamper-evident

VERIFIER GATE — recall proposes, the certified layer disposes (k = 64)
  memory alone: 64/64 recalled exactly (a lossy retrieval layer)
  gated system: 64/64 shipped correct, 0/64 refused, 0 shipped wrong
  [ok] 0 silent errors — wrong or unconfident recalls become refusals, never shipped answers

INSTANT ACQUISITION — a relation learned is a relation recallable
  40 relations encoded, 32,768 bytes (fixed): 40/40 recalled
  5 NEW relations learned AFTER encoding (one binding each, no retraining): 5/5 recalled
  [ok] instant acquisition: 45 relations in one 32,768-byte trace, 0 gradient steps
  unlearned pair of KNOWN items: raw cleanup guesses "$975 more" at sim 0.222
  [ok] confidence gate refuses the unlearned pair (sim 0.222 < τ = 0.5) — the memory does not guess

DETERMINISM — same seed, same bytes
  [ok] same seed → identical trace (sha256 abfc87c56dec24a7…)
  [ok] different seed → different trace (determinism is not a fixed point)
```

The 50%-corruption result is worth reading twice: a cue that is **half garbage**
still recalls 64/64. The information is not stored *in* the cue; it is stored
*everywhere* in the trace — that is what "holographic" buys, and it is why the
persistence story is credible: the trace survives partial damage the way the
probe-cue crosstalk survives being asked nonsense.

## 4. Why this is the future shape of memory, not a curiosity

The current answer to memory is a KV cache: size grows with context, lives in
RAM next to a hosted model, cannot be audited, and forgets on eviction. The
shape above has the opposite properties, and each one is measured:

| axis | KV cache / hosted context | this world model |
| --- | --- | --- |
| size | grows with context | **fixed 32 KB** regardless of content |
| persistence | RAM, evictable | **content-addressed bytes**, reloadable by any session |
| integrity | none | **sha256 pack digest**, tamper refuses to load |
| writing | gradient steps or cache fills | **one binding**, instant, no retraining |
| reading | attention over everything | **cue → projection → cleanup**, bounded crosstalk |
| failure mode | silent hallucination | **refusal** below confidence τ, certified re-derivation above it |
| audit | can't check what the model "remembers" | recall is re-checked against the world before shipping |

And the composition rule is the same one the rest of the artifact follows:
**the memory is a (generator, verifier) pair.** The trace generates; the pack
digest, the confidence threshold and the certified arithmetic verify. A
capability without its verifier does not ship — memory included.

## 5. Limits, printed

* D = 4096 holds ~256 exact associations; beyond that, degradation is graceful
  but real (252/256). Capacity scales with D — the trace is 32 KB because D is
  4096, and growing D is a one-line constant with a linear byte cost.
* The world model stores what it was given. It does not infer beyond its
  bindings, and it refuses to pretend otherwise.
* The quantum mapping is algebraic, not physical. No quantum hardware, no
  entanglement, no speedup claim — and none is needed for the properties above
  to hold.

## Reproduce

```console
npm run eval:world-model     # every number above, exit 0
npm run verify:future-best   # the memory check inside the future frame
npm run verify:asi-claim     # the claim boundary this composes into
```
