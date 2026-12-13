# Improvement research — the measured backlog

This is an evidence-backed inventory of what RAREXT can improve and optimize. It
was produced by measuring the current system first and ranking the findings by
measured impact. Nothing here is a vibe check: each row names the command or file
that produced the number, and `tools/ops/opportunities.mjs` re-prints the whole
baseline in one command.

```sh
node tools/ops/opportunities.mjs          # the baseline, ~1s
node tools/ops/opportunities.mjs --full   # + parse/serialize/re-verify timings
node tools/ops/opportunities.mjs --json   # machine-readable
```

The expensive probes run only under `--full`, because a gate that takes ten
seconds stops being run. Wall-clock numbers are reported, never gated: a busy
machine is not a regression. `--check` only asserts deterministic budgets
(bytes on disk and the numbers recorded in `bench/*.json`).

---

## The baseline, at a glance

| surface | measured now | source |
| --- | --- | --- |
| engine, 0.5B Q8 | **348.4 ms/token, 2.87 tok/s** | `bench/engine-bench.json` |
| engine vs llama.cpp | **1054.6 vs 15.17 ms/token — 69.5× slower** | `bench/sota-comparison.json` |
| quality parity | **ppl 5.912 vs 5.9404** | `bench/quality-ppl.json` |
| browser neural answer | **47–48 ms/16 steps** (~3.0 ms/token) | `node tools/ops/probes.mjs entangled` |
| browser exact verifier | **0.12–0.15 ms/answer** | `node tools/ops/probes.mjs entangled` |
| model load in browser | **29–31 ms** (4.46 MB container) | `node tools/ops/probes.mjs entangled` |
| gallery TBT | **425 ms** (worst local page) | `bench/ui-ux.json` |
| gallery first-visit transfer | **5.96 MB** | `bench/ui-ux.json` |
| landing bundle (minified) | **194 KB, 71.3% locale data** | `--full` esbuild metafile |
| offline install precache | **4.81 MB / 12 files** | `sw.js` PRECACHE |
| landing payload over the node | **337 KB raw → 77 KB gz** (brotli 63 KB) | `tools/ops/opportunities.mjs` |
| node static headers | **`no-cache`, no compression, no ETag** | live `curl -I /app.js` |
| API startup to `listen` | **7.2–8.7 s** | `node tools/ops/probes.mjs startup` |
| API request latency | **1.3–17.2 ms** | measured, `/health`, `/v1/apps`, `/v1/leaderboard`, `/` |
| one API mutation | **~1.9–2.1 s** (sync) | `node tools/ops/probes.mjs write` |
| state snapshot | **174.9 MB**, archives **122.0 MB** | `.data/rarext.json` |
| blob store | **559 shards, 2.0 GB** | `.data/blobs` |
| test suite | **1284 pass / 0 fail in 506.9 s** | `npm test` |

The three biggest measured costs are not in the AI model. They are in **boot,
writes, and the gallery**. The AI quality story (ppl parity, 69.5× throughput
gap) is already documented honestly in `README.md` and
`docs/SOTA-COMPARISON.md`; that is a known trade-off, not drift.

---

## P0 — fix first, largest measured impact

### P0.1 Boot re-hashes the entire blob store every time (~6.4–6.8 s of a 7–8.5 s start)

`BlobStore` adopts every shard under `.data/blobs` by hashing it, even though an
`_index.json` already exists. On this node that is 559 shards / 2.0 GB.

```
$ node tools/ops/probes.mjs startup
startup to listen: 8408 ms
store: 183411738 bytes
blobs: 559 shards, 1999.99 MB

$ node tools/ops/opportunities.mjs --full | grep -A1 'BlobStore boot'
  BlobStore boot (measured)           6814 ms
    source:    new BlobStore(.data/blobs)

$ du -sh .data/blobs
2.0G

$ ls .data/blobs/_index.json
-rw-r--r--  187700  .data/blobs/_index.json
```

A CPU profile of the boot agrees: `hash.update` is **54.0%** and the file
`read` path **17.5%** of 8.2 s sampled
(`node --cpu-prof --cpu-prof-dir=/tmp/api-prof apps/api/src/server.ts`).

- **Where:** `apps/api/src/storage.ts` — `load()` (line ~311) calls `digestFile()`
  for every regular file; the index is read afterwards and only enriches
  metadata (`size` comes from the bytes, never the index).
- **Why it is expensive:** SHA-256 over 2.0 GB at ~330 MB/s plus the read syscalls.
- **Proposed fix:** write `{size, mtimeMs, hash}` into `_index.json` at save time
  and re-hash only a shard whose `size` or `mtimeMs` changed; verify every shard
  lazily on first read as well, so the bytes still decide what is served.
  (A background re-hash after `listen` is a second option that keeps boot honest
  without blocking it.)
- **Expected gain:** startup 8.45 s → ~2 s (the store snapshot is ~1.2 s of the
  remainder).
- **Risk:** trusting `mtime` weakens the "bytes on disk decide" rule against an
  attacker who can rewrite a file and preserve its mtime. Keep a lazy verify on
  read, and treat the index as a hint, not an authority.

### P0.2 Every write rewrites the whole 174.9 MB snapshot (≈1.93 s, synchronously)

`RarextStore.persist()` rebuilds a snapshot and writes it with
`JSON.stringify(snapshot, null, 2)`. Nineteen call sites call it after a
mutation. Measured on a copy of the real state:

```
$ node tools/ops/probes.mjs write
load: 1340 ms | one mutation (push + persist): 2148 ms
snapshot size: 183411794 bytes

$ node tools/ops/opportunities.mjs --full | grep -E 'parse-only|serialize|bytes|stateArchives|hot state|indent overhead'
  parse-only (measured)               1267 ms
  stateArchives records               1100 records
  stateArchives bytes                 122.02 MB (127,947,171)
  hot state (everything else)         52.90 MB (55,464,567)
  serialize compact (measured)        603 ms
  serialize indented (measured)       1072 ms
  compact bytes                       125.51 MB (131,607,733)
  indented bytes                      174.92 MB (183,411,729)
  indent overhead                     1.78 x time
```

The snapshot is **174.9 MB**, and **122.0 MB of it is `stateArchives`** (1100
records) — archived state that a normal mutation never needs to serialize.
Dropping the indentation alone makes the serialization **~1.5–2× faster and
1.39× smaller** (the ratio moves run to run; `indent overhead` prints it).

- **Where:** `apps/api/src/store.ts` — `persist()` (line ~880), and the 19
  `this.persist()` calls.
- **Why it is expensive:** it is O(state) per write, and `writeFileSync` blocks
  the event loop; the whole API stalls for ~2 s on one credit/publish/anchor.
- **Proposed fix (in order of effort):**
  1. Drop `null, 2` — **~1.5–2× faster and 1.39× smaller** (see `indent overhead`
     above). This is a one-line change with no semantic effect.
  2. Keep `stateArchives` in an append-only side file (or a separate
     `archives.jsonl`) so the hot snapshot is ~52.9 MB.
  3. Move the hot state to an append-only log with periodic snapshots, or embed
     SQLite; a write then appends one record instead of rewriting the world.
- **Expected gain:** ~1.9 s → single-digit ms per write; hot snapshot 174.9 → 52.9 MB.
- **Risk:** crash consistency. The current `writeFileSync(tmp)` + `renameSync` is
  already atomic; an append-only log needs the same fsync/rename discipline, and
  the restart-survival tests (`publications, identities, and anchors survive a
  restart`) are the guard.

### P0.3 The gallery spends ~520–550 ms decoding bytes it never renders

The gallery fetches `blobs.json` (**5.37 MB**) and, for every embedded record,
base64-decodes the content and re-computes SHA-256 on the main thread before
rendering. But `family()` returns `null` for anything that is not
image/audio/video/text, so `render()` returns `null` for those records.

Measured over the real file:

```
$ node tools/ops/opportunities.mjs --full | grep -E 'base64 decode|SHA-256|re-verified|inline content|not rendered'
  base64 decode, all blobs (measured)  520 ms
  SHA-256, all blobs (measured)        17 ms
  blobs re-verified                    161 records
  inline content (base64)              5.33 MB (5,592,632)
  inline content the DOM renders       0.04 MB (41,712)
  records decoded but not rendered     156 records
```

So **156 of 161 blobs (~5.29 MB, 99.3% of the inline payload) are decoded and
hashed on the main thread for records the page filters out**. The measured
gallery TBT is **425 ms** (`bench/ui-ux.json`), and the decode step alone is
**~520 ms** in a clean run — the dominant long task.

- **Where:** `apps/web/public/gallery.html` — `embeddedRecord()` (line ~109)
  decodes and hashes everything; `render()`/`family()` (lines ~58, ~199) drop
  non-media records.
- **Proposed fixes:**
  1. Filter to renderable media *before* decoding (skip the 156 octet-stream
     records). This is a small change and removes ~99% of the work.
  2. Better: ship `blobs.json` as an **index** (`hash`, `size`, `mediaType`,
     `url`) and serve blob bytes as individual files. The browser then decodes
     images/audio/video natively and off the main thread, and verification moves
     to a Web Worker or runs on demand per card. The mirror's own promise —
     every rendered blob is re-hashed — is preserved; it just isn't done all at
     once, up front, for invisible bytes.
- **Expected gain:** TBT 425 ms → near 0; first-visit transfer −5.7 MB; first
  render no longer waits on a 5 MB parse.
- **Risk:** an on-demand verifier must still refuse a tampered blob before it
  renders (the existing rule). Keep the per-card `matches` check and make a
  failed digest block the render.

The same change also fixes the deploy payload (P1.6): the mirror is 11 MB, of
which `blobs.json` is 5.37 MB.

---

## P1 — high value, more work or a policy decision

### P1.4 The browser engine has no vectorized kernel (the 69.5× gap is CPU-side)

The 0.5B Q8 path is **1054.6 ms/token** against llama.cpp's **15.17 ms/token**
(`bench/sota-comparison.json`), a **69.5×** gap. The repository already knows how
to close most of it *on a server*: `docs/MODEL-RUNTIME.md` records a measured
progression on one x86_64 host — fused scalar 64.3 s / 32 tokens, `+ host matvec
(BLAS)` 13.3 s / 16 tokens, `+ output-projection cache` **8.5 s / 32 tokens** —
i.e. roughly **7.6×** from a native kernel plus the dense cache.

But the browser gets none of that. Measured now:

```
$ node tools/ops/opportunities.mjs | grep -A1 'wasm\|hostMatvec'
  browser .wasm kernels               0 files  [budget 0]
  browser injects hostMatvec          no
```

`apps/web/public` contains **no `.wasm`**, and no shipped page injects
`hostMatvec`; only `entangled-engine.js` mentions it, as an optional global it
looks for. So the browser runs the scalar JS loop (or the dense cache when the
1.6 GB budget allows it). The server addon is present (`native/matvec.node`).

- **Where:** `apps/web/public/entangled-engine.js` — `matmul()` (line ~2789)
  uses `HOST_MATVEC` only for dense tensors; `dotRow()` (line ~1952) is the
  scalar quantized path. An engine-only CPU profile of the browser model
  attributes **68.9%** of the neural answer to `matmulFactored` and 20.5% to
  `forward`; the kernel is the cost, not JSON or hashing.
- **Proposed fix:** add a WebAssembly SIMD (or WebGPU) matvec kernel behind the
  same `HOST_MATVEC` hook the native addon already uses, and hoist the
  per-token `Float32Array` allocations in `forward()` (`cacheK`/`cacheV` pushes,
  per-head `scores`) if profiling shows GC pressure. On the current factored
  model GC is only **0.7%**, so treat allocation as a secondary win.
- **Expected gain:** up to ~3–8× on CPU-bound runs, by analogy with the measured
  server progression; the exact number must be re-measured on the browser
  kernel, not assumed.
- **Risk:** floating-point summation order changes the last digits. The repo
  already handles this with a token-equality gate (the BLAS path matches token
  ids; logits differ ~1e-3 relative). Any new kernel must pass the same gate and
  keep the deterministic-token guarantee.

### P1.5 The browser model is a 4.46 MB F32 container; a quantized build is ~1.2 MB

`rarext-entangled-chi48.gguf` is **4,673,760 bytes**. Parsed, it holds
**1,165,568 parameters** (56 factor pairs + a small dense remainder) at
**4.01 bytes/param** — i.e. F32. Gzip saves only **7.1%** (4,338,563 bytes), so
serving it compressed costs CPU for almost nothing.

```
$ node tools/ops/opportunities.mjs --full | grep -E 'browser model|Q8_0|Q4_K'
  browser model parameters            1165568 params
  browser model bytes/param           4.01 B/param
  Q8_0 estimate                       1.18 MB (1,238,416)
  Q4_K estimate                       0.63 MB (655,632)
```

The service worker precaches it on install (`apps/web/public/sw.js`), so every
visitor who installs the offline app downloads 4.46 MB.

- **Proposed fix:** ship a quantized build (Q8_0 ≈ 1.18 MB, Q4_K ≈ 0.63 MB) and
  keep the F32 container as the audited reference.
- **Expected gain:** first load −3.3 to −4.0 MB; precache install −75–85%.
- **Risk:** quality. This must be gated by re-running `tools/rank/eval-neural.mjs`
  (the published 110/200) and `verify:future-best`, which keeps the **12-axis
  today frame at 9 wins / 2 ties / 1 loss** printed — the loss being free-form
  context, and the two capability rows that are won or tied printing the scope
  they cover (standard PNG read to the pixel; the decidable NL→formal
  fragment). Quantization may move scores; do not relax the promotion rule,
  and do not let a quantized build hide the loss or widen a scope.

### P1.6 Mirror deploy and first visit: 11 MB, dominated by two files

```
$ du -ah site/registry/mirror | sort -rh | head
 11M   site/registry/mirror
 5.4M  site/registry/mirror/blobs.json
 4.5M  site/registry/mirror/rarext-entangled-chi48.gguf
 244K  site/registry/mirror/app.js
 212K  site/registry/mirror/entangled-engine.js
```

The P0.3 index split removes 5.37 MB (and its 2.8 MB of gzip work) from every
gallery visit; P1.5 removes another 3.3–4.0 MB from the AI page. Together the
mirror's two heaviest payloads are addressed by changes already listed.

- **Expected gain:** gallery first visit −5.7 MB; AI first visit −3.3–4.0 MB;
  deploy artifact 11 MB → roughly 5–6 MB.
- **Risk:** none beyond the verification/quality gates above.

### P1.7 The service worker downloads 4.81 MB at install, serially

`apps/web/public/sw.js` precaches 12 files on install. Measured over the mirror:

```
$ node tools/ops/opportunities.mjs | grep -E 'precache'
  service-worker precache             4.81 MB (5,045,430)
  precache files                      12 files
```

**4.46 MB of that is `rarext-entangled-chi48.gguf`.** The install handler fetches
each URL with `await` inside a `for` loop, so install wall time is the sum of the
12 trips, not the slowest one — and the model is fetched even for visitors who
never open the AI page.

- **Where:** `apps/web/public/sw.js` — `install` handler (lines ~42–60).
- **Proposed:** stop precaching the model at install; fetch it on first use of
  the AI page and cache it then. Fetch the remaining 11 small files with
  `Promise.all`. Quantizing the model (P1.5) shrinks it further.
- **Expected gain:** install transfer 4.81 MB → ~0.35 MB for visitors who never
  open the AI page; the model still arrives when needed, now in parallel with
  nothing else.
- **Risk:** offline AI then needs a first-use fetch. Keep the existing `PINNED`
  digest check on the lazy fetch, so a tampered model is still refused.

### P1.8 The node's HTTP server ships static assets uncompressed and unvalidated

A node serves its own front door, and `serveStatic()` answers every static
request with `cache-control: no-cache`, no `content-encoding`, and no `etag` or
`last-modified`. Live receipt (`PORT=8931 DATA=none node apps/api/src/server.ts`):

```
$ curl -sI http://127.0.0.1:8931/app.js
HTTP/1.1 200 OK
content-type: text/javascript; charset=utf-8
cache-control: no-cache
```

Even with `Accept-Encoding: gzip, br` the response is uncompressed, and there is
no validator, so `no-cache` cannot produce a 304: two consecutive GETs of
`/app.js` both returned the full body. The blob route has the right idea —
`/v1/blobs/<hash>/raw` sends `public, max-age=31536000, immutable` because a
hash is immutable — but `serveStatic()` (`apps/api/src/app.ts` ~1024–1048)
does not.

Measured landing set (the document plus its local refs):

```
$ node tools/ops/opportunities.mjs | grep 'landing payload'
  landing payload, raw                0.32 MB (337,011)
  landing payload, gzip               0.07 MB (77,145)
  landing payload, brotli             0.06 MB (63,154)
```

- **Where:** `apps/api/src/app.ts` — `serveStatic()`.
- **Proposed:** (1) cache headers: content-addressed bundles →
  `public, max-age=31536000, immutable`; the document → `no-cache` **with an
  ETag** (a sha of the file) so revalidation can answer 304. (2) honor
  `Accept-Encoding` with gzip (brotli if cheap); precompressed `.gz`/`.br`
  side files avoid per-request CPU. (3) optionally serve a hashed `app.<digest>.js`
  so the bundle itself becomes immutable.
- **Expected gain:** first visit 337 KB → **~77 KB gz / ~63 KB br (−77–81%)**;
  repeat visits of unchanged assets drop from full re-download to a 304 (or to
  nothing, once bundles are immutable).
- **Risk:** none protocol-level. The tamper story is untouched — the service
  worker already pin-digests its precache list, and an ETag derived from the
  file bytes cannot vouch for bytes it did not hash.

---

## P2 — worth doing, smaller measured impact

### P2.7 The neural answer is ~300× the exact verifier (47.8 ms vs 0.12–0.15 ms)

`answerWith` takes **47–48 ms** for a 16-step answer; `certifiedAnswer` (the
exact, recomputable path) takes **0.12–0.15 ms** (`node tools/ops/probes.mjs
entangled`). `matmulFactored` is **68.9%** of the neural time. On the ledger-style
questions the exact certificate already answers, routing to it is both faster and
more verifiable.

- **Proposed:** for prompts the certified path covers, prefer
  `certifiedAnswer`/`certifiedMultiHop`; keep the neural path for the rest.
- **Gain:** ~300× on covered prompts; a stronger claim (recomputable, not just
  reproducible).
- **Risk:** capability semantics — do not imply the neural path is certified.

### P2.8 The test suite is 8m27s; the slowest tests are the critical path

`npm test` this session: **1284 pass / 0 fail / 506.9 s**. Tests run in parallel
(individual durations sum to 3261 s), so wall time is set by the long poles:

```
72056 ms  become-a-node --announce files the join request as a live proposal…
70316 ms  the stranger's path: become-a-node prints admission, governance applies it
51418 ms  become-a-node: one command from boot to a join request, every step evidenced
47627 ms  local anchor deployment (offline, chain 31337)
44020 ms  the audit baseline in AUDIT.md matches the compiled contract
41571 ms  1 GB blob put and get throughput and memory benchmark
32258 ms  mechanism: durability — an anchor and its proof survive a restart
31599 ms  a created challenge survives a restart of the deployment
28830 ms  the API rate limit answers 429 and does not affect other instances
```

- **Proposed:** share one booted server/fixture across the `become-a-node` cases,
  and gate the 1 GB throughput benchmark behind an env flag (it is a benchmark,
  not a correctness test). The restart tests are meaningful; keep them.
- **Gain:** the three `become-a-node` tests alone are 193 s; collapsing redundant
  boots is the most likely way to take minutes off CI.
- **Risk:** over-sharing state makes failures order-dependent. Keep each case's
  assertions independent.

### P2.9 Test/build ergonomics: 5.2 s of rebuild before every test run

```
$ time npm run pretest       real 5.22 s   (build:packages 3.63 s + build:verifiers 0.40 s)
$ time npm run build:web     real 0.65 s   (6 esbuild invocations, serial)
```

`pretest` rebuilds packages and verifiers on every `npm test`, even when nothing
changed. `build:web` launches six sequential esbuild processes.

- **Proposed:** skip `build:packages`/`build:verifiers` when their inputs are
  unchanged (mtime/hash stamp), and run the six esbuild bundles in parallel (or
  from one API call).
- **Gain:** ~5 s per test run, ~0.3 s per web build. Small, but free.
- **Risk:** a stale stamp can hide a real rebuild; key the stamp on input hashes,
  not just time.

### P2.10 The landing bundle is 71% locale dictionaries; one locale is active

`app.js` is **247,512 B** unminified. Minified it is **193,597 B**, and `i18n.ts`
is **138,079 B** of that — **71.3%**. There are 8 locales (`en`, `zh-Hans`,
`zh-Hant`, `es`, `fr`, `pt`, `ja`, `ar`), each with 255 keys, and `detect()`
selects exactly one at startup, yet all eight ship eagerly.

```
$ node tools/ops/opportunities.mjs --full | grep -E 'app.js minified|i18n'
  app.js minified (measured)          0.18 MB (193,597)
  i18n bytes in app.js (measured)     0.13 MB (138,079)
  i18n share of app.js (measured)     71.3 %
```

Per-locale dictionary JSON (`node tools/ops/opportunities.mjs --full | grep 'locale '`):
`fr` 11.8 KB, `es` 11.7 KB, `pt` 11.4 KB, `en` 10.6 KB, `ar` 10.1 KB, `ja` 7.9 KB,
`zh-Hant` 7.0 KB, `zh-Hans` 6.9 KB — **English is only 13.7%; the non-English
locales are ~67 KB of JSON** that an English visitor downloads and never reads.

- **Proposed:** keep English in the main bundle and lazy-import the selected
  non-English dictionary on demand (or emit one chunk per locale).
- **Gain:** first-load JS ~194 KB → ~60 KB minified for English visitors;
  non-English visitors fetch one ~7–12 KB chunk instead of all eight.
- **Risk:** a flash of untranslated text before the chunk lands. `initI18n()`
  currently applies translations synchronously (and `setLocale()` reloads the
  page), so make `initI18n()` await the selected locale's chunk before calling
  `applyTranslations()`, instead of painting English first.

---

## What is already good — do not "optimize" these

- **Request latency is fine.** With the server up: `/health` 9.4 ms, `/v1/apps`
  1.3 ms, `/v1/leaderboard` 17.2 ms, `/` 3.9 ms (measured). The problem is boot
  and write, not serving.
- **Quality parity holds.** ppl **5.912** vs llama.cpp **5.9404**
  (`bench/quality-ppl.json`); the engine's tokens match the reference on the
  same weights. The slowdown is a throughput trade-off, not a correctness one.
- **The docs are honest about the gap.** README and `docs/SOTA-COMPARISON.md`
  say **66–69×** and **0.95 vs 65.9 tok/s**; the measured factor is **69.5×**.
  There is no hidden "30×" claim to correct.
- **Sourcemaps are not deployed.** `apps/web/public/*.map` (421 KB for `app.js`)
  exists for development, but `find site -name '*.map'` is empty.
- **Compressing the blob store is not a win.** A deterministic 25-shard sample
  of `.data/blobs` gzips from 96.9 MB to 91.7 MB — **5.4% saved** — because the
  shards are mostly already-compressed media. The storage win is boot-time
  hashing (P0.1), not compression.
- **The registry's ledger is in sync.** A fresh
  `node scripts/ship-registry.mjs --check-only --json` reports **0 missing,
  0 changed, 0 stale** ledger records over **21** checked. The same check does
  report 4 ecosystem items (external brand pages whose bytes differ from their
  pinned records); those are third-party sites, not RAREXT's ledger, and are
  outside this research's scope.

---

## Operator-gated — real work that cannot be measured on this host

These are not optimizations to make up; they need a decision or a credential:

- **GPU rows / ctx-1024:** needs a Colab/Kaggle T4 run of
  `tools/entangle/colab-gpu-ctx512.ipynb`, then
  `node tools/entangle/intake_gpu_zip.mjs rarext-ctx512-gpu.zip`.
- **Physical device:** needs a flashed Pi Zero 2 W and
  `device/verify-remote.sh <ip>` to PASS.
- **Public testnet:** needs a funded RPC/key (`ANCHOR_RPC_URL`,
  `ANCHOR_DEPLOYER_KEY`, `ANCHOR_EXPECTED_CHAIN_ID`,
  `ANCHOR_TESTNET_CONFIRM=deploy-testnet`, `ANCHOR_DEPLOYMENT_RECORD`).
- **External contract audit / consensus gating:** operator/external.
- **Widening `apps/api/src/vetted-models.json`:** 23 Wan runs are unanchorable
  until an operator decides to admit the generator. That is a governance call,
  not a code bug.

---

## Suggested order

1. **P0.1 + P0.2** — boot and writes. These are the two costs a node operator
   feels on every request and every restart, and both have safe first steps
   (trust the index for unchanged shards; drop the indentation).
2. **P0.3** — the gallery. One filter turns a 5.96 MB, 425 ms page into a small
   page; the index split finishes the job.
3. **P1.7 + P1.8 + P1.5 + P1.6** — the payload. Stop precaching the model at
   install, compress and cache the node's static responses, quantize the
   browser model behind the existing quality gate, and split the blob index.
4. **P1.4** — a browser SIMD/WebGPU kernel, gated on identical tokens.
5. **P2** — test/build ergonomics, the certified-path preference, and splitting
   the locale dictionaries out of the landing bundle.

The unifying result: RAREXT's *protocol* and *quality* are in good shape
(measured parity, honest docs, green gates). Its **operational edges** — booting
a 2 GB blob store by re-hashing it, rewriting a 175 MB JSON on every write, and
decoding 5 MB of invisible bytes in the gallery — are where the measured wins
are.
