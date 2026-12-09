# Frontier comparison — raw run logs

These are the raw console outputs of

```console
node tools/rank/eval-frontier-head-to-head.mjs --n 40
```

run on **2026-12-08** and **2026-12-09**, kept because one measurement cited in
`docs/VERIFIED-INTELLIGENCE.md` is no longer repeatable today: the provider that
gave it ran out of credit later the same day.

The published receipt's `losses.history` is **re-derived from these logs** by
`tools/rank/frontier-run-log.mjs`, not merely kept inside the receipt. That is
the point: a ledger that lives only in the receipt can be rewritten with it,
while a ledger re-derived from committed logs cannot silently lose an earlier
successful measurement when a provider later runs out of credit. Each ledger
entry names the log it was read from.

| log | what it shows |
| --- | --- |
| `2026-12-08-run-a.log` | the first full run of the session: `agnes-3.0-pro` answered **40/40** of the composition tasks and, on the multimodal probe, answered the image — **HTTP 200, "A solid red square."** That is the rival-side evidence for the multimodal loss row. |
| `2026-12-08-run-b.log` | a later run the same day: the Agnes account's balance had gone negative (`insufficient_user_quota`, remaining **−$0.000484**), so that rival was **BLOCKED** — recorded as blocked, never as a rival that got the answers wrong. |
| `2026-12-08-run-c.log` | another run the same day, the same outcome for the Agnes endpoints — kept so the outage is visible as a repeated, dated fact rather than a single accident. |
| `2026-12-08-run-d.log` | the **published** run — the one behind the receipt on the page: `gpt-oss-120b` 40/40 answered, **31** semantic; `gpt-oss-20b` 40/40, **20**; `qwen3.8-27b` 38/40, **33** (two answers cut off, excluded from the denominator); every other endpoint blocked with the provider's own message. |
| `2026-12-09-run-e.log` | the next day's run, cut short by the provider's **organisation-wide daily token budget**. The provider's own accounting is in the log, line for line: `TPD window 200000/200000 used; waiting 255s for it to refill`. No rival finished, so this log contributes **no measurement** — it is kept as the dated evidence that the comparison was not repeatable that day. |

**The published run's numbers are backed by its own committed log.** The log
above and the receipt on the page agree row for row: 31, 20 and 33 semantic.
That is not a coincidence — the receipt's columns are re-derived from its raw
answers by a second implementation
(`tools/rank/independent-frontier-scorer.mjs`), and the log is the raw
console output of the same run. If either were edited, the other would stop
agreeing and the gate would fail.

## Reading a log

Every rival prints one line with its coverage and its five bars. The
denominator is printed with each score: it is the number of rows the rival
**answered**, never the number asked.

```console
  gpt-oss-120b (120B) @ groq             ok · answered 40/40 · exact 0/40 · semantic 30/40 · within1c 31/40 · named the item 15/15 · certified 0
  qwen3.8-27b (27B) @ groq               ok · answered 38/40 · exact 0/38 · semantic 33/38 · within1c 35/38 · named the item 15/15 · certified 0 · truncated 2 (excluded from the score, not counted as misses)
```

`answered 40/40` is the **coverage** — how many of the forty tasks the rival
actually answered. A rival that was blocked prints `BLOCKED (reason)` with
`answered 0/40`, so it is never confused with a rival that answered wrongly.
A rival that was cut off prints `truncated N`, and those rows are **not in
the denominator** — a harness-caused cut-off is never quietly counted as a
miss.

Logs written before the denominator was printed carry the bare numerator
(`semantic 30`); the parser accepts **both** formats, so an older log still
re-derives the ledger.

The three loss probes print one line each per rival, immediately below:

```console
  gpt-oss-120b (120B) @ groq               open-ended: 4/4 correct (this is where the rival beats RAREXT)
  gpt-oss-120b (120B) @ groq               context: held the prompt · named $10 = false
  gpt-oss-120b (120B) @ groq               multimodal: HTTP 400 ""
```

The loss probes get the **same** treatment as the win — the same ask, and a
truncated answer excluded from that probe's denominator rather than counted as
a miss. These are the axes RAREXT **loses**, so anything that made a rival's
answer smaller would make RAREXT look better on exactly the axis where the
rival is supposed to win.

A line the parser cannot read is **skipped, never guessed at**, and the parser
reports how many lines it read and how many it skipped.

## The harness's accounting is in the log

When a provider publishes a per-minute output budget, the runner says so in
the log rather than letting a rival look unreachable:

```console
  qwen3.8-27b (27B) @ groq — output budget 1000/min spent; waiting for the window to refill
```

Four different situations, four different fixes — and all four are visible:

| the provider says | what it means | what the runner does |
| --- | --- | --- |
| `Request too large … OTPM: Limit 1000, Requested 1024` | the ask does not fit the model's output budget | shrink the ask to fit; no amount of waiting helps |
| `Rate limit reached … OTPM: Limit 1000, Used 977` | the ask fits, but the model's output window is spent | wait for the window to refill; a wait is not a failure |
| `Rate limit reached … TPM: Limit 8000, Used 7704` | the organisation's per-minute window is spent | wait the provider's own stated time; a wait is not a failure |
| `Rate limit reached … TPD: Limit 200000, Used 199465` | the organisation's per-day window is spent | wait the provider's own stated time; a wait is not a failure |
| `finish_reason: length` | the answer was cut off | retry with more room; if it still truncates, report it and **exclude it from the score** rather than count it as a miss |
| *(nothing — the runner decides first)* | the tokens the model **produced** have filled the window | wait for the rolling window to drain before the next request |

The middle two rows were found the hard way, by a live run. Groq names
**three** windows, and the runner originally handled only the first. An
unrecognised window looked like a **failed request**: the runner spent its
attempt budget on a model that was merely waiting, and then wrote the whole
rival off as `BLOCKED` — even though it had already answered 35 of the 40
questions. That is a handicap in the direction that flatters RAREXT: a rival
that answered most of the questions was published as one that answered none.
So the runner now reads the window out of the provider's own message, waits
the provider's own stated time, and — if a row still cannot be made — records
that ROW as failed, not the rival. A rival that answered 35 of 40 is printed
as `partial (5 failed)`, never as `blocked`.

The last row is the one that is easy to get wrong in the *other* direction.
The runner originally **reserved the ask** against the output window
(`spent + ask` must fit), which is stricter than the provider's own
accounting — and it starved one rival to a task every 2.6 minutes.
**Measured against the provider**, the window is charged for what the model
actually produced:

```console
  request | HTTP | completion | provider
     0    | 200  |    372     | ok
     1    | 200  |    372     | ok
     2    | 200  |    372     | ok
     3    | 429  |     -      | OTPM: Limit 1000, Used 997
```

Three consecutive full-budget (1000-token) asks were admitted back to back
with no wait; the fourth was refused only because 997 output tokens had
actually been produced. The runner now waits only when the tokens *produced*
have reached the published budget — the measured rule, not the assumed one.
Over-pacing a rival is a handicap just as surely as under-pacing it.

**The DAILY window is different, and it was measured too.** The per-minute
output window charges for what the model produced; the organisation's
per-DAY window behaves like the "ask too large" case — it reserves. Measured
against the provider, with the free amount read from its own refusal
message:

```console
  t(s) | HTTP | used/limit | free | requested | hint
     0 | 429  | 199736/200000 | 264 |       473 | 1m30.288s
    21 | 429  | 199689/200000 | 311 |       811 | 3m36s
    41 | 429  | 199642/200000 | 358 |       622 | 1m54.048s
    61 | 429  | 199595/200000 | 405 |       582 | 1m16.464s
    81 | 429  | 199549/200000 | 451 |       811 | 2m35.519999999s
   102 | 429  | 199502/200000 | 498 |       811 | 2m15.216s
   122 | 429  | 199455/200000 | 545 |       576 | 13.392s
   143 | 200  |            - |    |         - | admitted
```

Two facts fall out of it, and both are why the 2026-12-09 run is a log with
no measurement in it:

- the daily budget **refills at about 141 tokens a minute** (47 tokens every
  20 s, measured above), and
- a full-budget (1024-token) ask is **admitted only once roughly 600 tokens
  are free** — so a full forty-task comparison against three rivals needs
  around 120 requests, which at that refill rate is **eight to fifteen
  hours** of waiting.

That is a provider budget, not a harness decision, and the runner waits the
provider's own stated time rather than shrinking the ask to fit: a smaller
ask would clip a rival's answer, and a clipped answer is a handicap on the
axis where the rival is supposed to win. So the run ends honestly — with the
provider's own words in the log and **no measurement recorded**, rather than
with a measurement taken under a smaller ask than the competitor class got.

Every wait in the runner is also **bounded and logged**: a silent multi-minute
sleep is indistinguishable from a hang, and an earlier version sat in an
unbounded sleep for 37 minutes and looked like a stalled process. The bound
is on TIME, not on a count of waits — the provider asks for 1s on its
per-minute window and for 67s on its per-day one (both measured), so "twelve
waits" could mean twelve seconds or thirteen minutes. The cap bounds ONE
SLEEP, not the provider's requested wait: the provider's hint was measured at
up to 268s, and a runner that woke up early simply asked again, was refused
again, and burned its wait budget without ever reaching the provider's
deadline. A longer wait is therefore honoured in full, in visible chunks.

Each request gets a bounded wait budget (10 minutes). If the provider's own
deadline falls beyond what is left of that budget, the row fails immediately
with the provider's words rather than being written off as a rival that is
unreachable — and a rival that answered some rows is printed as
`partial (N failed)`, never as `blocked`.

A rival is never scored down and never marked unreachable because of the
harness's own accounting. The rules are pinned by
`tools/rank/test/frontier-budget.test.mjs` and
`tools/rank/test/frontier-scoring.test.mjs`.

## Re-derive the receipt's derived fields

A receipt holds a measurement (the rivals' raw answers) and a set of numbers
derived from it (the scores, the denominator, the status). The numbers are
what the page publishes, so they are re-derived from the raw text:

```console
$ node tools/rank/eval-frontier-head-to-head.mjs --rescore tools/rank/frontier-head-to-head.json
  openai/gpt-oss-120b.scored: (absent) → 40
  openai/gpt-oss-20b.scored: (absent) → 40
  qwen/qwen3.8-27b.scored: (absent) → 38
  …
```

This mode can **only add or correct a derived field** — `scored`,
`coverage`, `status`. It may **never** change a measured value: if the
re-derivation disagrees with what the receipt says, the receipt is
inconsistent and the mode refuses to write anything at all.

```console
$ node tools/rank/eval-frontier-head-to-head.mjs --rescore doctored.json
  [REFUSED] the receipt's measured values do not re-derive from its own rows:
    openai/gpt-oss-120b.semantic: receipt says 30, re-derivation says 31
  nothing was written — a receipt that disagrees with its own raw text is not a receipt to publish
```

It is how a receipt produced by an older version of the runner gets a field
the current one requires — without re-running a comparison the provider may
no longer allow, and without hand-editing anything. The rules are in
`tools/rank/frontier-rescore.mjs` and pinned by
`tools/rank/test/frontier-rescore.test.mjs`.

## Which run is this?

A page that prints a date invites the question *"is that the latest run?"* —
and the honest answer is sometimes **no**: a provider can run out of budget
the next day. So the receipt carries a **run index**, derived from the
committed logs themselves rather than typed by anyone:

```console
$ node -e 'console.log(JSON.stringify(require("./tools/rank/frontier-head-to-head.json").runIndex, null, 2))'
[
  { "source": "tools/rank/frontier-runs/2026-12-08-run-a.log", "at": "2026-12-08",
    "rarext": "40/40", "rivalsReached": 5, "rivalsNamed": 9,
    "scores": { "openai/gpt-oss-120b": "31/40", … }, "providerRefusals": 0 },
  …
  { "source": "tools/rank/frontier-runs/2026-12-09-run-e.log", "at": "2026-12-09",
    "rarext": "40/40", "rivalsReached": 0, "rivalsNamed": 0,
    "scores": {}, "providerRefusals": 50 }
]
```

Three things fall out of it, and the page prints all three:

- **how many runs of the identical prompts exist** — five, here;
- **how many of them reached a rival** — four; the fifth was cut short by the
  provider's own daily window before any rival answered;
- **that a run which reached nothing carries the provider's own words** — the
  `providerRefusals` count is the number of the provider's window messages
  in that log, and the test fails if a silent run is indexed at all.

The published run is identified by **what it measured**, not by its date:
four of the five committed runs share the same day, so the index carries each
run's rivals' scores as a signature, and the page matches the receipt's own
scores against it. A date alone would have been an assertion; the signature
is a measurement.

The rules are in `tools/rank/frontier-rescore.mjs` (`mergeRunIndex`) and
pinned by `tools/rank/test/frontier-run-index.test.mjs`.

## Re-derive the ledger

```console
npm run eval:frontier:ledger      # parse one log into structured rows
npm run eval:frontier:rescore     # re-score every rival from the receipt's raw text
npm run eval:frontier:rederive    # re-derive the receipt's derived fields from its own rows
npm run eval:frontier:pacing      # the pacing rules, pinned as tests
```
