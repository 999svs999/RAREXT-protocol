# The next architecture — what measurement says so far

`docs/AI-CONTEXT-EXTENSION.md` ended by naming what winning the context axis
would actually take: a different memory law — retrieval capacity beyond d² and
exact aggregation registers. This document is the first measured work on that
design, in `tools/next-arch/register_experiment.py` with receipts in
`tools/next-arch/register-receipt.json` (seed 4242). Nothing here is shipped
or claimed as a model; it is the design evidence the next model will be built
on — the same way `bell_demo.py` measured what entanglement can and cannot do
before the rebuild existed.

## A. The capacity wall, measured

One linear-attention state `S = Σ kᵢvᵢᵀ` acting as an associative store:
store n (name → price) pairs, query with the *exact* stored key (the best
case — learned keys cannot beat it), ask whether the price vocabulary argmax
recovers the right row:

| store n | d=128 state | exact | d=512 state | exact |
| --- | --- | --- | --- | --- |
| 32 | 4,096 floats | 100% | 16,384 floats | 100% |
| 128 | 4,096 | 98.4% | 16,384 | 100% |
| 512 | 4,096 | 32.2% | 16,384 | 96.3% |
| 2,048 | 4,096 | 2.3% | 16,384 | 20.2% |
| 8,192 | 4,096 | 0.16% | 16,384 | 0.68% |

The collapse is not a tuning problem: a fixed d² state holds roughly d²
confident associations and interference grows with the store. 10k-row lookup
needs either a much larger key space, structured keys (the scorecard probe's
`-item N` names are sequential integers — a counter-based key, not a hash), or
an external addressable memory. Three designs, all now quantified.

## B. Exact aggregation: three designs, one law

Can a learned system maintain exact running min/max over the ledger grammar
at depths the deployed transformer cannot see at all? Three architectures,
composed over held-out streams (5 trials per depth; any single wrong update
poisons every later answer):

1. **Soft regression** — the network emits the 8 digits of the new extremes
   each row: **0/5 exact at every depth.** A soft map needs per-update
   perfection, and 0.999^10000 ≈ 0.
2. **Decision + exact select** — the network makes one *decision* per
   register (does the new price take the extreme?), and the mutation is an
   exact copy the harness performs. At 99.3% decision accuracy: **5/5 at 10
   rows, 3/5 at 100, 0/5 at 1000+.**
3. **Decision + exact select with digit-difference features** — the signed
   digit-wise differences make comparison nearly separable. At 99.6%: **5/5
   at 10 rows, 3/5 at 100, 0/5 at 1000+.**

The three runs measure one law:

> Exactness at depth D requires per-decision accuracy ≥ 1 − 1/D.

At 10,000 rows that is 99.99% — a bar gradient descent does not hand you, no
matter how clean the features. (For scale: the trained 2.1M transformer's
decision-equivalent accuracy on its *own* in-window tasks is what the floors
already gate.)

## The conclusion the measurements force

Unbounded-depth exactness cannot be bought with per-step neural accuracy. It
is bought by making the state mutation **verifiable**. A min/max comparison is
checkable in O(1); a lookup is checkable by recomputation; a register write is
checkable by its own invariant. The architecture that wins the axis is:

- **neural proposals** (where the model is good: parsing, disambiguation,
  generalization), feeding
- **verified exact primitives** (registers, addressed memory — the deployed
  exact tool's logic, promoted from an external tool into the model's own
  state), gated by
- **a verifier at the mutation boundary** — an incorrect proposal is caught
  where it happens, not after 10k rows of silent drift.

That is the deployed system's proof-carrying thesis, extended inward: not just
"the answer carries a proof" but "each state transition carries one." The
context axis stops being a window-size comparison and becomes a correctness-at-
depth comparison, where this design wins at any D and a hosted transformer
must quote its window.

## Step 1, executed: verifier-in-the-loop registers (2026-12-03)

`tools/next-arch/verifier_register.py` (receipts in
`verifier-receipt.json`) runs the same decision network three ways over
held-out streams (5 trials per depth):

| depth | plain | invariant-only verifier | full-check verifier |
| --- | --- | --- | --- |
| 10 | 5/5 | 5/5 | 5/5 |
| 100 | 3/5 | 3/5 | **5/5** |
| 1,000 | 0/5 | 1/5 | **5/5** |
| 10,000 | 0/5 | 0/5 | **5/5** |

The prediction held: with the verifier at the mutation boundary the registers
compose to the scorecard's 10,000-row probe depth exactly, at any depth, with
a decision network that is only 99.67% accurate. The table also measures the
boundary of the weaker design:

- the **invariant-only** check (monotonicity — the comparison is not
  recomputed) catches the dominant error class, 156 false-takes vs 25
  false-keeps in 55,530 min-decisions (86%), and extends composition to
  ~1,000 rows — but a wrong KEEP is information-theoretically invisible to
  the register alone (the price is gone), so 10k stays out of reach;
- the **full check** recomputes the O(1) comparison that is in hand at
  mutation time anyway, and is exact at every depth — for these primitives
  the verified primitive subsumes the learned decision, which is precisely
  the point: the learned layer belongs where it adds capability (parsing,
  routing, generalization), not where it must be perfect.

## Step 2, executed: the lookup memory, sized (2026-12-04)

`tools/next-arch/lookup_memory.py` (receipts in `lookup-receipt.json`)
measures exact retrieval of n (name → price) associations from one d×v state
for three key families, including the counter keys the scorecard probe's
`-item N` grammar suggests:

| d | n | random | binary ±1 | decimal one-hot |
| --- | --- | --- | --- | --- |
| 64 | 100 | 91.0% | 11.0% | 3.0% |
| 256 | 1,000 | 26.6% | 0.3% | 0.2% |
| 1,024 | 10,000 | 1.7% | 0.03% | 0.04% |
| 4,096 | 10,000 | 26.4% | 0.02% | 0.0% |
| **16,384** | **10,000** | **98.6%** | 0.01% | 0.05% |

The measured rule is the orthogonality bound, and it is not escapable by key
structure: **exact retrieval needs n near-orthogonal keys, so n ≤ d.** The
surprise is that structured keys are strictly *worse* — a counter's hamming-1
neighbors are themselves stored (`item 4230` sits next to `item 4231`), so
binary keys collide by construction; decimal digits collide worse.

The sizing rule for the new architecture follows: 10k-row lookup does not fit
any compressed state at practical d — the lookup memory **is an addressable
key-value table** (capacity = memory size, O(1) exact addressing), not a
compressed state. Combined with step 1: the grammar's two needs split into
(a) verified exact registers and (b) an addressable memory, both exact by
construction, with the neural layer doing what it is good at.

## What is next (in order)

3. A neural prefill/router trained to *propose* which primitive runs — the
   piece that makes this a model rather than a tool.
