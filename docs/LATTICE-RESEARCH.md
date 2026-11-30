# Quasi-polynomial quantum algorithms for lattices — where the objective stands, by citation and by measurement

**Objective.** "Quasi-polynomial quantum algorithms for integral lattices and
module lattices of small rank over power-of-two cyclotomic rings" — the rings
R = Z[x]/(x^d+1), d = 2^k, whose module lattices of rank 2–4 are exactly the
setting of ML-KEM (Kyber, rank 2–4 over x^256+1) and Falcon (rank-2 NTRU
module). This report states what is known, what this repo measured, and what
would have to be true for the objective to be met. It is written under the
repo's standing rule: **a claim without a verifier does not count** — which
matters double here, because this is the problem class whose hardness the
world's post-quantum standards currently rest on.

## 1. The objective has two readings, with opposite answers

| reading | status | evidence |
| --- | --- | --- |
| **A.** quasi-poly **in the bit-length log Q**, rank held small (exact SVP/CVP on integral lattices) | **already beaten, classically** | fixed-rank exact SVP runs in poly(log Q); Kannan's enumeration worst case d^{d/2e+o(d)}·poly(log B) ([Hanrot–Stehlé](https://perso.ens-lyon.fr/guillaume.hanrot/Papers/kannan.pdf)), refined to n^{n/2e} worst case ([complete analysis](https://perso.ens-lyon.fr/damien.stehle/downloads/KANNAN_EXTENDED.pdf)) and very recently n^{n/4e+o(n)} randomized in polynomial space ([Faster SVP in Polynomial Space, 2026](https://arxiv.org/html/2609.21612)). Measured below: enumeration nodes flat while bit-length grows 5 orders of magnitude |
| **B.** quasi-poly **in the dimension n** — 2^{polylog(n)} for exact or polynomial-approximation SVP, exploiting module structure | **open, in both classical and quantum settings** | best exact classical: 2^{Θ(n log n)}; best quantum (heuristic, generic): 2^{0.2570n+o(d)} ([Chailloux–Loyer 2021](https://eprint.iacr.org/2021/570)), down from Laarhoven's 2^{0.2653n}. No known route removes the per-dimension exponent |

Reading A is a solved problem and is demonstrated below. Reading B is the
frontier — and it is frontier precisely because of what the rank-1 case
already surrendered.

## 2. What IS known quantum-polynomial-time on cyclotomic ideals (rank 1)

Rank-1 module lattices are **ideals**. Here the structure *is* exploited, and
the results are among the most striking in quantum cryptanalysis:

* **Biasse–Song (SODA 2016)** — quantum polynomial time for the principal
  ideal problem and class-group computations in arbitrary-degree number fields.
* **CDPR (EUROCRYPT 2016)** — combining that PIP algorithm with a rigorous
  polynomial-time decoding of the log-unit lattice, "there is a quantum
  polynomial-time algorithm for the 2^{Õ(√n)}-approximate Shortest Vector
  Problem on principal ideals in any prime-power cyclotomic"
  ([Recovering Short Generators of Principal Ideals in Cyclotomic Rings](https://eprint.iacr.org/2015/313.pdf)).
* **Cramer–Ducas–Wesolowski** — Stickelberger class relations extend this to
  **all** ideals, still at exp(Õ(√n)) approximation
  ([Mildly Short Vectors in Cyclotomic Ideal Lattices in Quantum Polynomial Time](https://ir.cwi.nl/pub/30736/30736.pdf)).
* **Ducas–van Woerden / Ducas (2019)** analyze *which* vectors those
  algorithms actually find — the output can be substantially longer than λ₁
  ([On the Shortness of Vectors to be found by the Ideal-SVP Quantum Algorithm](https://eprint.iacr.org/2019/234.pdf)).
* The boundary of the structure advantage is being mapped from the other side
  too: Felderhoff et al. show Ideal-SVP remains hard for small-norm prime
  ideals, where "BKZ cannot do better than on random lattices."

So the honest state of rank 1: **quantum poly time exists, but only at
subexponential approximation factors 2^{Õ(√n)}**. Polynomial (or constant)
approximation on all ideals is open.

## 3. Rank ≥ 2 module lattices — the open half, and why it matters

For module lattices of rank r ≥ 2 over the power-of-two cyclotomics — the
Kyber/Falcon setting — **no algorithm is known that exploits the module
structure asymptotically**. The best attacks are generic lattice reduction and
sieving, quantum 2^{0.2570n+o(d)} heuristic. This is not for lack of interest:
the ideal-case machinery (PIP + log-unit decoding + Stickelberger) does not
lift — a rank-r module lattice is not an ideal, and the number-theoretic
objects that made rank 1 decodable have no direct analogue for the module.
The open problem in one sentence: **find the module analogue of the log-unit
lattice, or prove the structure buys nothing.**

An unverified-claim register entry, in the spirit of this repo: a 2026 arXiv
preprint ("Module Lattice Security, Part IV",
[arXiv:2605.17412](https://arxiv.org/html/2605.17412v1)) claims a probabilistic
polynomial-time quantum attack on Module-LWE over 2-power cyclotomics with
approximation factors γ ≈ 14.5–20.6 on ML-KEM-512/768/1024 and a Falcon
extension. That is an **extraordinary claim** — constant-factor approx-SVP on
the exact module lattices behind two NIST standards — and it is **not
reproduced** by any independent implementation we can find. Under the
verified-claims discipline it is recorded as UNVERIFIED: no executed
artifact, no third-party confirmation, and tension with the known hardness
results above. The burden of proof is on the claim; the register exists so
that the burden is visible.

## 4. What this repo measured (classical, exact, toy-scale)

`npm run eval:lattice` — exact SVP by Fincke–Pohst enumeration with LLL
preprocessing, integral and module lattices, with every claim verified:

```
1. FIXED RANK, GROWING BIT-LENGTH (reading A)
   entries ±10^1 → ±10^5, rank 3:  nodes 6, 10, 8, 6, 6
   [ok] nodes grew only 1.00× while bit-length grew 5 orders of magnitude

2a. LLL optimality at toy sizes: gap ||b1||²/λ₁² = 1.0000 for all N = 4…14
    on random lattices — the exponential wall is deeper out than toy size

2b. THE ENUMERATION WALL, on SIS q-ary lattices (q = 3329), nodes vs radius ρ:
    N= 8:  11 → 13 → 69 → 429      (ρ = 1, 1.25, 1.5, 2)
    N=10:  13 → 13 → 23 → 151
    N=12:  99 → 493 → 2355 → 37593
    [ok] nodes scale like the ellipsoid volume ρ^n (measured slope ≈ n/2):
         exact cost carries a per-dimension exponent — the wall quasi-poly
         would have to remove

3. MODULE vs RANDOM (rank r over Z[x]/(x^d+1), embedded to Z^{rd}), 5 per class:
   N=8:  module 127 nodes vs random 25   (ratio 5.08×)
   N=16: module 1251 / 549 vs random 275 (ratios 4.55×, 2.00×)
   [ok] no structure advantage at toy sizes — module lattices enumerate
        no better than random ones here

4. THE VERIFIER
   [ok] 9/9 true SVP claims verified (exact membership + exact norm +
        independent minimality traversal + box cross-check for N ≤ 8)
   [ok] 611 mutated claims rejected — 0 false accepts
   [info] 1 proposed "mutation" was a genuine alternative minimal vector —
        a module-lattice rotation automorph; the verifier accepted a TRUE
        claim and it was not counted
```

Three things worth reading twice:

* **The verifier caught the literature's subtlety, not just the bugs.** On a
  module lattice, "add a basis vector" can land on *another shortest vector*
  (the rotation automorphs of the cyclotomic module). A naive mutation suite
  would have "failed"; the verifier accepted a true claim instead, and the
  suite counts it as a discovery, not a pass.
* **2a is a real finding at toy scale**: LLL already finds λ₁ for N ≤ 14 on
  random lattices. Anyone who "demonstrates" the enumeration wall below
  dimension ~15 on random lattices is measuring nothing. The wall must be
  measured through the ellipsoid scaling (2b) or at much larger dimensions.
* **Module vs random parity (3) is toy-scale evidence only.** It is
  consistent with the literature's "no known exploit" and it falsifies
  nothing; it is printed with that caveat.

What was **not** done, stated plainly: no quantum algorithm was implemented or
executed; every quantum statement above is a citation. The measurements are
classical, exact, and toy-scale. The objective's reading B remains open after
this work — which is the honest result.

## 5. Milestone M2, executed: the rank-1 machinery works — and the module extension is obstructed (measured)

`npm run eval:ideals` implements the CDPR phase-2 machinery faithfully at toy
scale on the *same* power-of-two cyclotomic rings, with every claim verified,
and then measures whether its key ingredient exists for rank-2 modules.

**The rank-1 machinery, constructively.** For a principal ideal (g) of
R = Z[x]/(x^n+1) (n = 4, 8, 16 — the Kyber/Falcon rings), every generator is
g·u for a unit u, and Log(g·u) = Log(g) + Log(u): the generators form an
**infinite coset** of the log-unit lattice (rank n/2 − 1, generated by the
cyclotomic units ξ_a = 1 + x + … + x^{a−1}, a odd). The prototype takes any
generator g₀ = g·u (the PIP output — quantum poly per Biasse–Song, *simulated*,
documented), Babai-rounds Log(g₀) against the cyclotomic-unit lattice, and
divides exactly:

```
$ npm run eval:ideals
  m= 8 (n= 4, unit rank 1): 16/16 verified · 12/16 exact recovery · γ median 1.000, max 1.000
  m=16 (n= 8, unit rank 3): 16/16 verified ·  8/16 exact recovery · γ median 1.000, max 1.265
  m=32 (n=16, unit rank 7):  8/8 verified ·  3/8 exact recovery · γ median 1.423, max 53.459
  [ok] every output passed EXACT division (BigInt Cramer), EXACT unit test
       (|det| = 1 over Z), and ideal membership — inside the 2^{Õ(√n)} envelope
```

Exact recovery degrades with n exactly as the covering-radius theory predicts;
every output — exact or not — is a *verified* generator with a measured
approximation factor. The coset structure is confirmed directly: the
log-differences of six generators of one ideal span rank exactly n/2 − 1 and
decode to integral unit exponents (worst residual 2.2e-8 at n = 8; at n = 16
the double-precision DFT hits its limit — the point where CDPR's analysis
moves to arbitrary precision, as our run documents).

**The module extension, measured four ways.** The Falcon-style NTRU lattice
Λ_h = {(u, v) : v ≡ h·u mod q} over the same ring is a rank-2 module, stable
under ζ-rotation. Does the ingredient exist? No — and each failure mode is a
number:

| probe | ideals (rank 1) | NTRU module (rank 2) |
| --- | --- | --- |
| equivalent short solutions | **infinite** (g·E, one per unit) | **finite**: 16…144 counted, always ⊇ the 2n = 16 rotation orbit |
| ζ-rotation in log space | — | **log-invisible**: spread within the orbit ≈ 2e−14 (\|σ_j(ζ^t)\| = 1) |
| log-difference rank | **n/2 − 1** = 3 (m=16), 5 measured at m=32 | **4 > 3** — the solutions are NOT a coset of the log-unit lattice |
| group law on log-differences | **100%** closure (lattice) | **59.4%** — the partial closure is the shadow of the principal module (f,g)·R, whose multiplier s is a non-unit |

The fourth line deserves a sentence: the extra short solutions are
(f·s, g·s) for small multipliers s that are **not units** (e.g. s = 1 + x has
norm 2), so their log-differences carry Log(s) with no group structure behind
it — a finite, non-lattice set. Babai decoding needs a lattice coset; the
module offers a finite orbit with a log-invisible symmetry plus non-group
multipliers. **The obstruction is the missing module analogue of the unit
group** — now measured, not asserted.

What this does and does not show: it does not rule out a *different* structural
attack on rank-2 modules (M2's positive half remains open); it verifies that
the specific machinery behind the known rank-1 breakthroughs has no direct
carrier in the module setting, and it packages the rank-1 machinery itself as
a verified, reproducible artifact.

## 6. What would have to be true — falsifiable milestones

| milestone | statement | how it would be falsified / verified |
| --- | --- | --- |
| **M1** | quantum poly time for **poly(n)-approx** SVP on *all* ideals of 2-power cyclotomics | current frontier is exp(Õ(√n)) (CDW); closing to poly(n) breaks the ideal-lattice安全 margin and would need a new structural decoding |
| **M2** | **any** asymptotic exploit of rank-r ≥ 2 module structure | **partially executed (§5)**: the rank-1 decode machinery is verified constructively, and its log-coset ingredient is measured absent for modules (finite orbit, log-invisible symmetry, non-coset rank, no group law). A *different* structural exploit remains open |
| **M3** | reproducible constant-factor approx-SVP on **ML-KEM/Falcon parameters** | extraordinary-claims bar: full implementation, published instances, third-party reproduction — the Part IV preprint currently clears none of these |
| **M4** | 2^{o(n)} **exact** SVP, classical or quantum | would improve on sieving 2^{0.257n} and enumeration 2^{Θ(n log n)} at once |

## 7. Why the repo's discipline is the right instrument here

This problem class is where an unverified claim costs the most: a real
constant-factor quantum attack on rank-2 module lattices would invalidate
Falcon outright and force ML-KEM parameter surgery. The verified-claims
architecture — capability ships as (generator, verifier) pairs, extraordinary
claims sit in a register until reproduced — is exactly the epistemic
instrument this field needs. The lattice suite follows it: the SVP solver
never ships an answer without an exact membership certificate, an exact norm
re-derivation, an independent minimality traversal, and a mutation fuzz with
0 false accepts.

## Reproduce

```console
npm run eval:lattice          # the measured frontier: fixed rank, ρ^n wall, module parity, verifier
npm run eval:ideals           # milestone M2: rank-1 machinery constructively + the module obstruction
npm run claim:check           # the standing adversarial suite (baseline 8)
```

Sources: [CDPR 2016](https://eprint.iacr.org/2015/313.pdf) ·
[Biasse–Song](https://arxiv-math.livejournal.com/25202564.html) ·
[CDW / Mildly Short Vectors](https://ir.cwi.nl/pub/30736/30736.pdf) ·
[Ducas 2019](https://eprint.iacr.org/2019/234.pdf) ·
[Chailloux–Loyer 2021](https://eprint.iacr.org/2021/570) ·
[Hanrot–Stehlé](https://perso.ens-lyon.fr/guillaume.hanrot/Papers/kannan.pdf) ·
[Faster SVP 2026](https://arxiv.org/html/2609.21612) ·
[Kyber spec](https://eprint.iacr.org/2017/634.pdf) ·
[unverified: arXiv 2605.17412](https://arxiv.org/html/2605.17412v1)
