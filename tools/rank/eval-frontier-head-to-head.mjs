#!/usr/bin/env node
/**
 * eval-frontier-head-to-head.mjs — RAREXT against LIVE frontier models, on the
 * SAME composition tasks that certify it.
 *
 * The scorecard compares RAREXT to a 100-system registry on twelve axes, but
 * almost every axis is structural (offline, determinism, cost, footprint). The
 * one axis that needs a live rival — capability — was measured against a
 * SINGLE hosted endpoint (agnes-3.0-pro) on the FLAT suite only. RAREXT's
 * strongest capability — certified multi-hop composition across forty plans —
 * had never been put in front of a frontier model at all.
 *
 * This script closes that gap. It asks the identical prompts to:
 *
 *   rarext.certified — the deployed certified path (answerExact ??
 *                     certifiedMultiHop ?? certifiedExtended), with a
 *                     certificate that an independent verifier re-checks
 *   rarext.neural   — the chi=48 weights alone, free decoding (the honest
 *                     model-only number)
 *   frontier models — live, via OpenAI-compatible endpoints, at whatever
 *                     temperature the provider allows (temperature 0 where
 *                     accepted)
 *
 * and scores FOUR bars, because they are different claims:
 *
 *   exact      — byte-identical to the answer contract
 *                (`The price is $432 delivered.`)
 *   semantic   — the correct number appears in the answer (what a user asked
 *                for); thousand separators are formatting, not a wrong answer
 *   within1c   — the correct number appears within ONE CENT. This bar exists
 *                so that a rounding-convention difference (the page discounts
 *                the mean, a rival discounts each price and then averages —
 *                a real 1-cent rule difference) is reported as what it is
 *                instead of being hidden inside a strict matcher
 *   itemNamed  — the answer names the item the question selected, where the
 *                plan selects an item. A rival that answers "grey cap"
 *                instead of "$10.80" did not answer the price question; this
 *                bar reports that honestly INSTEAD of crediting it as a price
 *
 * AND a fifth bar that only RAREXT can be scored on:
 *
 *   certified  — the answer carries a proof an INDEPENDENT verifier (written
 *                from the spec, no shared code with the page) accepts. A
 *                frontier answer can be right and still be unprovable: nobody
 *                can re-derive the arithmetic from the answer alone. For the
 *                rivals this bar is MEASURED, not asserted: the rival's raw
 *                answer is handed to the same independent verifier and
 *                rejected.
 *
 * The three named LOSSES are measured here too, against the same rivals, so
 * the comparison is not one-sided:
 *
 *   open-ended — does the rival answer a knowledge/reasoning question RAREXT
 *                refuses? (RAREXT's loss, and it stays a loss)
 *   context    — does the rival hold a 700+-token prompt? (RAREXT's model-alone
 *                loss at 512 tokens; its deployed grammar path is unbounded)
 *   multimodal — does the rival accept an image? (RAREXT has no tower)
 *
 * HONESTY RULES BUILT INTO THIS SCRIPT:
 *
 *   1. A rival that cannot be reached is RECORDED as blocked, with the HTTP
 *      status and the provider's own message, and it is never replaced by a
 *      proxy and never counted as a zero-scoring rival.
 *   2. Every score is reported with its COVERAGE (answered / asked), because a
 *      rate-limited rival is not a rival that got the answers wrong.
 *   3. The raw answers are kept in the receipt, so the scoring rule can be
 *      audited by a reader who disagrees with it.
 *
 * Credentials: --base/--key, else NVIDIA_BASE_URL/NVIDIA_API_KEY, else the same
 * keys from ~/.hermes/.env (GROQ_API_KEY, OPENROUTER_API_KEY, GEMINI_API_KEY).
 *
 *   node tools/rank/eval-frontier-head-to-head.mjs --n 40
 *   node tools/rank/eval-frontier-head-to-head.mjs --n 40 --models openai/gpt-oss-120b
 *
 * Writes tools/rank/frontier-head-to-head.json.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compositionTasks, COMPOSITION_PLAN_COUNT } from "./composition-tasks.mjs";
import { independentVerifyMultiHop } from "./independent-multihop-verifier.mjs";
import { PROVIDERS, CATALOG } from "./frontier-catalog.mjs";
import { parseDuration, outputBudgetWait, parseRateWindow, MAX_WAIT_MS } from "./frontier-pacing.mjs";
import { readRunLogs } from "./frontier-run-log.mjs";
import * as RULES from "./frontier-rules.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const N = Number(arg("n", 40));
const MODEL_FILTER = String(arg("models", "") || "").split(",").map((s) => s.trim()).filter(Boolean);
const OUT = arg("out", "tools/rank/frontier-head-to-head.json");
const outPath = isAbsolute(OUT) ? OUT : resolve(REPO, OUT);
const CONCURRENCY = Math.max(1, Number(arg("concurrency", 1)));
// The output ceiling.
//
// It must be big enough that a rival's answer is not cut off mid-sentence: an
// answer the harness truncated is not a rival that got the question wrong, and
// scoring it as one would flatter RAREXT. But it must ALSO fit inside the
// model's own per-minute output budget — a model with a 1000-token/minute
// ceiling refuses a 1024-token request outright. So the ask is per-model: the
// default, capped by the model's published budget when it has one. An answer
// that still truncates is retried with more room (never past the budget), and
// if it still truncates it is reported as INCOMPLETE — not scored as a miss.
const MAX_TOKENS = Number(arg("max-tokens", 1024));

/** Read a KEY=VALUE file without a shell, keeping the caller's env first. */
function envFromFile(name) {
  const p = join(homedir(), ".hermes", ".env");
  if (!existsSync(p)) return "";
  const line = readFileSync(p, "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
}
const secret = (name) => process.env[name] || envFromFile(name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── the rival catalog ───────────────────────────────────────────────────────
// The catalog itself lives in `frontier-catalog.mjs`, ONE file, because the
// runner asks these models and the log parser reads the lines they printed —
// two copies of the list would drift and the ledger would key on a name that
// no longer exists.
//
// Every rival names the endpoint it is actually reached at, so the receipt
// cannot claim a comparison that did not happen. Models whose provider key is
// absent are NOT listed as rivals at all (there is no endpoint to reach).
const nvidiaBase = (arg("base", process.env.NVIDIA_BASE_URL || envFromFile("NVIDIA_BASE_URL")) || "").replace(/\/+$/, "");

const rivals = [];
for (const entry of CATALOG) {
  if (MODEL_FILTER.length && !MODEL_FILTER.includes(entry.id)) continue;
  const provider = PROVIDERS[entry.provider];
  const key = secret(provider.key);
  if (!key) continue;
  const base = entry.provider === "agnes" ? nvidiaBase : provider.base;
  if (!base) continue;
  rivals.push({
    ...entry,
    base,
    key,
    providerName: provider.name,
    // a daily free-tier cap cannot be waited out inside a run
    failFastOn: entry.provider === "openrouter" ? /free-models-per-day|free_daily_limit|daily limit/i : null,
    attempts: entry.provider === "gemini" ? 4 : 5,
    // the most the runner will ever ask for. A model's own per-minute output
    // budget may be lower, and the runner shrinks to fit it — but it never
    // asks for more than this, so a runaway retry cannot hammer a provider.
    maxTokensCeiling: Math.max(MAX_TOKENS, 2048),
    maxTokens: MAX_TOKENS,
    // a model's published per-minute OUTPUT budget, when it has one: the ask
    // must fit inside it, and the runner paces the spend against it.
    otpmLimit: entry.otpmLimit ?? null,
    // the rolling window of output tokens the model actually PRODUCED — the
    // number the provider counts against its budget
    otpmSpend: [],
  });
}
if (rivals.length === 0 && !arg("rescore", null)) {
  console.error("no rival endpoint: need --base/--key, or one of GROQ_API_KEY / NVIDIA_BASE_URL+NVIDIA_API_KEY / OPENROUTER_API_KEY / GEMINI_API_KEY in ~/.hermes/.env");
  process.exit(2);
}

// ── scoring ─────────────────────────────────────────────────────────────────
// The rules live in `frontier-rules.mjs`, because two things need them: the
// live comparison below, and the re-scoring of a receipt. Two copies of the
// rules would be two measuring sticks — the receipt could pass its own
// re-derivation while disagreeing with the run that produced it.
//
// Formatting is not a wrong answer, so the answer is NORMALIZED before
// matching: thousand separators (comma, space, narrow no-break space), LaTeX
// grouping ("29{,}706") and LaTeX spacing macros are formatting. Only the
// digits are compared. A rival that writes "$4 549.20" or "$29{,}706" gave
// the right number and is scored as right — refusing to read it would flatter
// RAREXT, which is the one direction this script must never err in.
const { goldValue, normalizeText, numbersIn, semanticOk, within1Cent, namesItem } = RULES;

// ── re-scoring a receipt ─────────────────────────────────────────────────────
// The re-derivation itself lives in `frontier-rescore.mjs`, so it can be
// TESTED without executing a live forty-task comparison. It imports the SAME
// rules as the runner below, so the receipt and the run that produced it
// cannot disagree about what a score means.
const { rescoreReceipt, mergeLossLedger, mergeRunIndex } = await import("./frontier-rescore.mjs");

// ── re-score a receipt: derive the derived fields, refuse to touch the rest ──
const RESCORE_IN = arg("rescore", null);
if (RESCORE_IN) {
  const file = isAbsolute(RESCORE_IN) ? RESCORE_IN : resolve(REPO, RESCORE_IN);
  const receipt = JSON.parse(readFileSync(file, "utf8"));
  console.log(`RE-SCORING ${RESCORE_IN} — deriving the receipt's derived fields from its own raw rows`);
  const { receipt: rescored, changes, refusals } = rescoreReceipt(receipt);
  if (refusals.length) {
    console.error("  [REFUSED] the receipt's measured values do not re-derive from its own rows:");
    for (const r of refusals) console.error(`    ${r}`);
    console.error("  nothing was written — a receipt that disagrees with its own raw text is not a receipt to publish");
    process.exit(1);
  }
  // and the loss ledger is re-derived from the committed raw run logs, which
  // are the durable evidence — a provider that ran out of credit later does
  // not erase the measurement it gave while it was reachable.
  const ledger = mergeLossLedger(receipt, null, join(REPO, "tools", "rank", "frontier-runs"));
  for (const probe of ["openEnded", "context", "multimodal"]) {
    const before = (receipt.losses?.history?.[probe] ?? []).length;
    const after = ledger[probe].length;
    if (before !== after) changes.push(`losses.history.${probe}: ${before} → ${after} entries (re-derived from the committed logs)`);
  }
  rescored.losses = { ...(rescored.losses ?? {}), history: ledger };
  // and the run index: how many committed runs of these prompts exist, how
  // many of them reached a rival, and — for a run that reached none — that
  // the provider's own words are in its log. This closes the "is the
  // published comparison the latest run?" question with the evidence rather
  // than with an assertion.
  const index = mergeRunIndex(join(REPO, "tools", "rank", "frontier-runs"));
  const beforeIndex = receipt.runIndex ?? [];
  if (JSON.stringify(beforeIndex) !== JSON.stringify(index)) {
    changes.push(`runIndex: refreshed from the committed logs — ${index.length} run(s) indexed, ${index.filter((e) => e.rivalsReached > 0).length} of them reached a rival`);
  }
  rescored.runIndex = index;
  if (changes.length === 0) {
    console.log("  [ok] every field already re-derives — nothing to write");
  } else {
    for (const c of changes) console.log(`  ${c}`);
    writeFileSync(outPath, `${JSON.stringify(rescored, null, 2)}\n`);
    console.log(`  written to ${OUT}`);
  }
  process.exit(0);
}

// ── the tasks: the SAME ones the composition suite certifies ────────────────
const tasks = compositionTasks(N);

// ── the deployed RAREXT path ────────────────────────────────────────────────
const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const loaded = await m.loadEntangledModel({ engineSource, weightsBytes });
const route = (prompt) => m.certifiedAnswer(prompt) ?? m.certifiedMultiHop(prompt) ?? m.certifiedExtended(prompt);

// ── asking a rival ──────────────────────────────────────────────────────────
/**
 * A terminal failure.
 *
 * The SCOPE says what the failure is about, and it matters:
 *
 *   "rival" — the endpoint itself is gone: credentials rejected, the account
 *     out of credit, the model not served here. Every remaining row is
 *     unreachable too, so the rival is BLOCKED and the reason is published.
 *
 *   "row" — this ONE request could not be made: the provider was refusing
 *     for a while and the attempt budget ran out. The rival is still
 *     reachable — it may have answered the other thirty-nine questions. It
 *     is NOT blocked; the row is an error, and the coverage says so.
 *
 * Getting this wrong flatters RAREXT: publishing a rival that answered 35 of
 * 40 as one that answered none makes RAREXT's certified 40/40 look better
 * than the measurement supports.
 */
class Terminal extends Error {
  constructor(reason, evidence, scope = "rival") { super(reason); this.reason = reason; this.evidence = evidence; this.scope = scope; }
}

const classify = (status, body) => {
  if (status === 402) return { terminal: true, reason: "insufficient-credits" };
  if (status === 401 || status === 403) return { terminal: true, reason: "credentials-rejected" };
  if (status === 404) return { terminal: true, reason: "model-not-at-this-endpoint" };
  if (status === 429) {
    if (/free-models-per-day|free_daily_limit|daily limit/i.test(body)) return { terminal: true, reason: "provider-daily-free-cap" };
    if (/1 request every \d+ minutes|requests per day|quota exceeded/i.test(body)) return { terminal: true, reason: "provider-quota-exhausted" };
    return { terminal: false, reason: "rate-limited" };
  }
  return { terminal: false, reason: `http-${status}` };
};

const RATE_HEADERS = ["x-ratelimit-remaining-tokens", "x-ratelimit-reset-tokens", "x-ratelimit-limit-tokens", "x-ratelimit-remaining-requests", "retry-after"];

/**
 * The ask a model gets, given its per-minute output budget.
 *
 * A model with a 1000-token/minute budget refuses a 1024-token request
 * outright, so the ask must fit inside the budget. The provider RESERVES the
 * ask against the window, so the runner asks for the FULL published budget
 * and paces the rest against what the model actually produced — which means
 * the model gets the most room the provider allows, and the run takes longer,
 * rather than the answer being cut off and reported as a gap.
 *
 * The full budget (not a fraction of it) is deliberate: the provider counts
 * the ASK against the window, so asking for less does not buy more answers
 * per minute — it only buys shorter answers. Asking for 1000 against a 1000
 * budget gives one full-length answer per window; asking for 600 gives one
 * clipped answer per window.
 */
const askFor = (rival, maxTokens) => {
  const cap = Number.isFinite(Number(rival.otpmLimit)) && Number(rival.otpmLimit) > 0
    ? Number(rival.otpmLimit)
    : rival.maxTokensCeiling;
  return Math.min(maxTokens, cap);
};

/**
 * One request against a rival. Retries transient failures with a backoff,
 * respects Retry-After, and refuses to invent an answer when the provider
 * fails: a failure is an ERROR, never a wrong answer.
 */
async function ask(rival, prompt, { maxTokens = MAX_TOKENS } = {}) {
  let lastError = "no attempt";
  let lastStatus = 0;
  // The ask must fit inside the model's published per-minute output budget
  // from the very first request, or the provider refuses it outright.
  let budget = askFor(rival, maxTokens);
  rival.maxTokens = budget;
  // The attempt budget covers FAILURES, not budget adjustments: a model that
  // says "your request is larger than my output budget" — or whose answer was
  // cut off — must not be counted against the retries it gets to answer.
  // Window waits get their own, larger bound, so a slow-but-reachable model
  // is never written off as unreachable.
  let failures = 0;
  let waits = 0;
  let waitedMs = 0;
  // A window wait is bounded by TIME, not by a count of waits. A count is the
  // wrong unit: the provider asks for 1s on its per-minute window and for
  // 67s on its per-day one (both measured), so "twelve waits" could mean
  // twelve seconds or thirteen minutes. The bound is the time one request may
  // spend waiting for a provider window to refill.
  const maxWaitMs = 600000;
  for (let attempt = 0; failures < rival.attempts && waitedMs <= maxWaitMs; attempt += 1) {
    try {
      const res = await fetch(`${rival.base}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${rival.key}` },
        body: JSON.stringify({
          model: rival.id,
          messages: [{ role: "user", content: prompt }],
          temperature: 0,
          max_tokens: budget,
          ...(rival.params ?? {}),
        }),
        signal: AbortSignal.timeout(180000),
      });
      const headers = Object.fromEntries(RATE_HEADERS.filter((h) => res.headers.get(h)).map((h) => [h, res.headers.get(h)]));
      if (res.ok) {
        const body = await res.json();
        const text = body.choices?.[0]?.message?.content ?? "";
        const finishReason = body.choices?.[0]?.finish_reason ?? null;
        // An answer cut off at the token ceiling is INCOMPLETE, not wrong.
        // It is retried with more room; if the provider will not give more, the
        // row is reported as truncated and excluded from the score — scoring a
        // clipped answer as a miss would flatter RAREXT.
        if (finishReason === "length" && budget < rival.maxTokensCeiling) {
          // Grow the ask — but NEVER past the model's own per-minute output
          // budget: a larger ask there is refused outright, which would turn a
          // truncation into a block.
          const grown = askFor(rival, budget * 2);
          if (grown > budget) {
            budget = grown;
            rival.maxTokens = grown;
            lastError = `answer truncated at ${grown} tokens`;
            console.log(`  ${rival.label} — answer truncated; asking for ${grown} tokens`);
            await sleep(300);
            continue;
          }
        }
        return {
          text: String(text),
          error: null,
          status: res.status,
          usage: body.usage ?? null,
          finishReason,
          headers,
        };
      }
      const raw = await res.text();
      lastError = `HTTP ${res.status}: ${raw.slice(0, 200)}`;
      lastStatus = res.status;
      const verdict = classify(res.status, raw);
      if (rival.failFastOn && rival.failFastOn.test(raw)) {
        throw new Terminal("provider-daily-free-cap", lastError);
      }
      // Two different provider complaints, and they need opposite fixes:
      //
      //   "Request too large ... Limit 1000"  — the ASK does not fit the
      //     model's per-minute output budget. No amount of waiting helps; the
      //     fix is to ask for fewer tokens.
      //
      //   "Rate limit reached ... Limit 1000, Used 977"  — the ask fits, but
      //     the minute's budget is already spent. The fix is to WAIT for the
      //     window to refill.
      //
      // Conflating them would either shrink an ask that was already fine or
      // wait on a request that could never succeed.
      const otpmLimit = /on output tokens per minute \(OTPM\): Limit (\d+)/i.exec(raw);
      if (/request too large/i.test(raw) && otpmLimit) {
        const perMinute = Number(otpmLimit[1]);
        if (Number.isFinite(perMinute) && perMinute > 0) {
          rival.otpmLimit = perMinute;
          const reduced = askFor(rival, budget);
          if (reduced < budget) {
            budget = reduced;
            rival.maxTokens = reduced;
            lastError = `output budget ${perMinute}/min — asking for ${reduced} tokens`;
            console.log(`  ${rival.label} — output budget ${perMinute}/min; asking for ${reduced} tokens`);
            await sleep(500);
            continue;
          }
        }
      }
      if (/rate limit reached/i.test(raw) && otpmLimit) {
        // The window is spent: wait for it to refill, and remember the limit
        // so the runner paces BEFORE the next request instead of after. This
        // is NOT a failure — the model is reachable, its minute is full — so
        // it does not consume the attempt budget.
        const perMinute = Number(otpmLimit[1]);
        rival.otpmLimit = perMinute;
        waits += 1;
        lastError = `output budget ${perMinute}/min is spent — waiting for the window to refill`;
        console.log(`  ${rival.label} — output budget ${perMinute}/min spent; waiting for the window to refill`);
        if (waitedMs + 61000 > maxWaitMs) {
          throw new Terminal(
            "window-wait-budget-exceeded",
            `output budget ${perMinute}/min is spent and this request has ${Math.ceil((maxWaitMs - waitedMs) / 1000)}s of wait budget left`,
            "row",
          );
        }
        waitedMs += await waitFor(rival, 61000, `output budget ${perMinute}/min is spent`);
        // the window has refilled: forget what was counted against it
        rival.otpmSpend = [];
        continue;
      }
      // ANY provider window — not just the per-minute OUTPUT one — is a
      // WAIT, not a failure. Groq names three of them (measured against the
      // live provider):
      //
      //   ... on output tokens per minute (OTPM): Limit 1000, Used 997, ...
      //   ... on tokens per minute (TPM): Limit 8000, Used 7704, ...
      //   ... on tokens per day (TPD): Limit 200000, Used 199465, ...
      //
      // All three arrive as HTTP 429 with the provider's own "Please try
      // again in X" and a `retry-after` header. Only the first was handled,
      // and an unhandled window looked like a FAILED REQUEST: the runner
      // spent its attempt budget on a model that was merely waiting and then
      // wrote the whole rival off as blocked — even though it had already
      // answered 35 of the 40 questions. Publishing a rival that answered
      // most of them as one that answered none flatters RAREXT, which is the
      // one direction this script must never err in.
      const window = parseRateWindow(raw, headers);
      if (window) {
        waits += 1;
        rival.lastHeaders = headers;
        if (window.kind === "OTPM") {
          rival.otpmLimit = window.limit;
          rival.otpmSpend = [];
        }
        const waitMs = Number.isFinite(window.retryAfterMs) ? window.retryAfterMs : 1000;
        lastError = `${window.kind} window ${window.used}/${window.limit} used — waiting for it to refill`;
        console.log(`  ${rival.label} — ${window.kind} window ${window.used}/${window.limit} used; waiting ${Math.ceil(waitMs / 1000)}s for it to refill`);
        // If the provider's own deadline is beyond this request's wait
        // budget, retrying early would only earn another refusal — so the
        // row fails now, with the provider's words, instead of being written
        // off as a rival that is unreachable.
        if (waitedMs + waitMs > maxWaitMs) {
          throw new Terminal(
            `window-wait-budget-exceeded`,
            `${window.kind} window ${window.used}/${window.limit} used; the provider asks for ${Math.ceil(waitMs / 1000)}s and this request has ${Math.ceil((maxWaitMs - waitedMs) / 1000)}s of wait budget left`,
            "row",
          );
        }
        // the time ACTUALLY waited, not the time asked for: the wait is capped
        // per sleep, so the budget must count the capped value or it
        // over-counts
        waitedMs += await waitFor(rival, waitMs, `${window.kind} window ${window.used}/${window.limit} used`);
        continue;
      }
      if (verdict.terminal) throw new Terminal(verdict.reason, lastError);
      // transient: wait out the provider's own retry hint, then try again.
      // The provider's own words go into the log — a failure that is not
      // visible in the log is a failure with no evidence.
      failures += 1;
      console.log(`  ${rival.label} — attempt ${failures}/${rival.attempts} failed (HTTP ${res.status}): ${raw.replace(/\s+/g, " ").slice(0, 140)}`);
      const retryAfter = Number(headers["retry-after"]);
      const wait = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 90000)
        : Math.min(2000 * (failures) * (failures), 30000);
      await waitFor(rival, wait, `attempt ${failures}/${rival.attempts} failed (HTTP ${res.status})`);
    } catch (error) {
      if (error instanceof Terminal) throw error;
      failures += 1;
      lastError = String(error).slice(0, 200);
      console.log(`  ${rival.label} — attempt ${failures}/${rival.attempts} failed: ${lastError}`);
      await waitFor(rival, Math.min(2000 * (failures) * (failures), 30000), `attempt ${failures}/${rival.attempts} failed`);
    }
  }
  // A row that ran out of attempts is a ROW that failed, not a rival that is
  // unavailable. The scope says so: "row" means this one request could not
  // be made, "rival" means the endpoint itself is gone (credentials, quota,
  // model not served here).
  throw new Terminal(
    `request-failed-after-${rival.attempts}-attempts${waits ? `-and-${Math.round(waitedMs / 1000)}s-of-window-waits` : ""}`,
    lastError,
    "row",
  );
}

/**
 * Wait for a bounded, VISIBLE interval.
 *
 * Every wait in this script is logged with its length and capped. A silent
 * multi-minute sleep is indistinguishable from a hang: an earlier version of
 * this runner could sit in an unbounded sleep for 37 minutes and look like a
 * stalled process.
 *
 * The cap bounds ONE SLEEP, not the provider's requested wait. That
 * distinction matters: the provider's own hint was measured at up to 268s
 * ("Please try again in 4m28s"), and a runner that woke up early simply
 * asked again, was refused again, and burned its wait budget without ever
 * reaching the provider's deadline. So a longer wait is honoured IN FULL, in
 * chunks, each chunk visible.
 *
 * @returns {number} the time actually waited, so the caller can account for
 *   it against its own budget
 */
async function waitFor(rival, ms, why) {
  let remaining = Math.max(0, Math.ceil(ms));
  let waited = 0;
  while (remaining > 0) {
    const chunk = Math.min(MAX_WAIT_MS, remaining);
    console.log(`  ${rival.label} — waiting ${Math.ceil(chunk / 1000)}s (${why})`);
    await sleep(chunk);
    waited += chunk;
    remaining -= chunk;
  }
  return waited;
}

/**
 * Pace the caller to the provider's own token budget, when it publishes one.
 *
 * The rule is the MEASURED one (see `frontier-pacing.mjs` for the probe and
 * its output): the provider charges its per-minute output window for the
 * tokens the model actually PRODUCED, not for the tokens the harness asked
 * for. So the runner waits only when the output tokens produced inside the
 * current window have reached the model's published budget.
 *
 * The runner still asks for the model's FULL published budget, because a
 * smaller ask would clip the answer — and a clipped answer is a handicap.
 */
async function pace(rival) {
  const otpm = Number(rival.otpmLimit ?? 0);
  if (Number.isFinite(otpm) && otpm > 0) {
    const { spent, waitMs } = outputBudgetWait(rival.otpmSpend, otpm, Date.now());
    if (waitMs > 0) {
      await waitFor(rival, waitMs, `output budget ${otpm}/min is spent: ${spent} produced this window`);
    }
  }
  const h = rival.lastHeaders;
  if (!h) return;
  // The organisation-wide token bucket is a SEPARATE limit from the model's
  // per-model output budget, and it is a rolling one.
  const remaining = Number(h["x-ratelimit-remaining-tokens"]);
  const limit = Number(h["x-ratelimit-limit-tokens"]);
  const resetMs = parseDuration(h["x-ratelimit-reset-tokens"]);
  const ask = Number(rival.maxTokens ?? MAX_TOKENS);
  const floor = Math.max(1000, ask * 2);
  if (!Number.isFinite(remaining) || remaining >= floor) return;
  // Wait for the DEFICIT to refill, not for the bucket to be completely full.
  //
  // The provider's `x-ratelimit-reset-tokens` header is how long until the
  // bucket is FULL again — measured: with 7981 of 8000 tokens left it reads
  // "142ms", and with 7050 left it reads "55.26s". So the reset time is an
  // UPPER bound on the wait, and taking it would over-wait by however much
  // the bucket is already refilling. The deficit-based time is the shorter,
  // correct one, and if the provider disagrees it says so with a 429, which
  // the request path already handles by waiting for the window — without
  // consuming the attempt budget.
  let waitMs = 0;
  if (Number.isFinite(limit) && limit > 0) {
    const rate = limit / 60;                    // tokens per second
    waitMs = ((floor - remaining) / rate) * 1000;
  }
  if (!Number.isFinite(waitMs) || waitMs <= 0) {
    waitMs = Number.isFinite(resetMs) ? resetMs : 1000;
  }
  await waitFor(rival, waitMs + 500, `organisation token bucket: ${remaining} left of ${limit}`);
}

// ── RAREXT's side ───────────────────────────────────────────────────────────
console.log(`FRONTIER HEAD-TO-HEAD — ${N} composition tasks (the same set the suite certifies), ${COMPOSITION_PLAN_COUNT} plans`);
console.log(`rivals: ${rivals.map((r) => r.label).join(", ")}`);
const rarextRows = tasks.map((t) => {
  const cert = route(t.prompt);
  const neural = loaded.engine.run(loaded.model, { prompt: t.prompt, steps: 32, temperature: 0 }).text;
  // A certificate is only claimed if an INDEPENDENT verifier (separate file,
  // no shared code with the page) accepts it.
  let certified = false;
  if (cert) {
    const proof = cert.proof;
    if (proof.plan && proof.plan.length >= 2) certified = independentVerifyMultiHop(t.prompt, proof);
    else if (m.verifyCertificate(t.prompt, proof)) certified = true;
    else if (m.verifyExtendedCertificate(t.prompt, proof)) certified = true;
  }
  return {
    plan: t.plan,
    prompt: t.prompt,
    gold: t.gold,
    item: t.item ?? null,
    itemPhrase: t.itemPhrase ?? null,
    rarext: {
      text: cert ? cert.text : null,
      method: cert ? (cert.method ?? "certified") : null,
      // the certificate itself, so the published receipt can be re-verified by
      // the independent implementation without the page
      proof: cert ? cert.proof ?? null : null,
      exact: !!cert && cert.text === t.gold,
      semantic: !!cert && semanticOk(cert.text, t.gold),
      within1c: !!cert && within1Cent(cert.text, t.gold),
      itemNamed: cert ? namesItem(cert.text, t.itemPhrase ?? null) : null,
      certified,
      neural,
      neuralExact: neural === t.gold,
      neuralSemantic: semanticOk(neural, t.gold),
      neuralWithin1c: within1Cent(neural, t.gold),
    },
  };
});
const rExact = rarextRows.filter((r) => r.rarext.exact).length;
const rSemantic = rarextRows.filter((r) => r.rarext.semantic).length;
const rWithin = rarextRows.filter((r) => r.rarext.within1c).length;
const rCertified = rarextRows.filter((r) => r.rarext.certified).length;
const rNeural = rarextRows.filter((r) => r.rarext.neuralExact).length;
const rNeuralSemantic = rarextRows.filter((r) => r.rarext.neuralSemantic).length;
const rNeuralWithin = rarextRows.filter((r) => r.rarext.neuralWithin1c).length;
console.log(`  rarext certified  exact ${rExact}/${N} · semantic ${rSemantic}/${N} · within1c ${rWithin}/${N} · independently certified ${rCertified}/${N}`);
console.log(`  rarext neural     exact ${rNeural}/${N} · semantic ${rNeuralSemantic}/${N} · within1c ${rNeuralWithin}/${N} (the weights alone, free decoding)`);

// ── the rivals' side ────────────────────────────────────────────────────────
const rivalResults = [];
for (const rival of rivals) {
  const answers = new Array(tasks.length);
  let next = 0;
  let blocked = null;
  const workers = Array.from({ length: Math.min(CONCURRENCY, tasks.length) }, async () => {
    while (next < tasks.length) {
      const i = next;
      next += 1;
      if (blocked) { answers[i] = { text: "", error: `not attempted: ${blocked.reason}` }; continue; }
      try {
        await pace(rival);
        const a = await ask(rival, tasks[i].prompt);
        rival.lastHeaders = a.headers;
        // what this model actually PRODUCED against its per-minute output
        // budget — the number the provider counts. Measured: the provider
        // charges the window for tokens produced, not for tokens asked for.
        const completion = Number(a.usage?.completion_tokens ?? 0);
        if (Number.isFinite(completion) && completion > 0) {
          rival.otpmSpend = [...(rival.otpmSpend ?? []), { at: Date.now(), tokens: completion }];
        }
        answers[i] = { text: a.text, error: null, status: a.status, usage: a.usage, finishReason: a.finishReason };
      } catch (error) {
        if (error instanceof Terminal) {
          // A failure scoped to the RIVAL takes the whole rival down: the
          // endpoint is gone. A failure scoped to a ROW takes only that row
          // down — the rival answered the other thirty-nine questions, and
          // calling it blocked would be a handicap in the direction that
          // flatters RAREXT.
          if (error.scope === "rival") blocked = { reason: error.reason, evidence: error.evidence };
          answers[i] = { text: "", error: `terminal: ${error.reason} — ${error.evidence}` };
        } else {
          answers[i] = { text: "", error: String(error).slice(0, 200) };
        }
      }
    }
  });
  await Promise.all(workers);

    const rows = tasks.map((t, i) => {
    const a = answers[i] ?? { text: "", error: "no answer" };
    // A TRUNCATED answer is incomplete, not wrong: the harness cut it off, so
    // it is excluded from the score and reported separately. Counting it as a
    // miss would flatter RAREXT, which is the one direction this script must
    // never err in.
    const truncated = !a.error && a.finishReason === "length";
    const answered = !a.error && !truncated;
    // MEASURED, not asserted: the rival's raw answer is handed to the same
    // independent verifier that accepts RAREXT's certificates. A prose answer
    // carries no proof, so it is rejected — and that rejection is the result.
    const certificateAccepted = answered ? independentVerifyMultiHop(t.prompt, a.text) : false;
    return {
      plan: t.plan,
      gold: t.gold,
      item: t.item ?? null,
      itemPhrase: t.itemPhrase ?? null,
      text: a.text,
      error: a.error,
      answered,
      truncated,
      usage: a.usage ?? null,
      exact: answered && a.text === t.gold,
      semantic: answered && semanticOk(a.text, t.gold),
      within1c: answered && within1Cent(a.text, t.gold),
      itemNamed: answered ? namesItem(a.text, t.itemPhrase ?? null) : null,
      certificateAccepted,
    };
  });
  const answeredRows = rows.filter((r) => r.answered);
  const exact = answeredRows.filter((r) => r.exact).length;
  const semantic = answeredRows.filter((r) => r.semantic).length;
  const within = answeredRows.filter((r) => r.within1c).length;
  const itemRows = rows.filter((r) => r.itemNamed !== null);
  const itemNamed = itemRows.filter((r) => r.itemNamed).length;
  const certified = rows.filter((r) => r.certificateAccepted).length;
  const errors = rows.filter((r) => r.error).length;
  const truncated = rows.filter((r) => r.truncated).length;
  rivalResults.push({
    id: rival.id,
    label: rival.label,
    note: rival.note,
    provider: rival.providerName,
    base: rival.base,
    // The STATUS in the receipt must say what the console says. A rival that
    // answered 35 of the 40 questions was REACHABLE: it is `partial`, not
    // `blocked`. Publishing it as "ok" would hide the five failures, and
    // publishing it as "blocked" would hide the thirty-five answers it gave.
    status: blocked ? `blocked: ${blocked.reason}` : (errors > 0 ? "partial" : "ok"),
    blocked: blocked ? { reason: blocked.reason, evidence: blocked.evidence } : null,
    n: tasks.length,
    answered: answeredRows.length,
    coverage: `${answeredRows.length}/${tasks.length}`,
    // The score is over the rows the rival ACTUALLY answered. A row that was
    // cut off or never reached is not in the denominator either — otherwise a
    // harness-caused truncation would be silently counted as a wrong answer,
    // which is the one direction this script must never err in. The coverage
    // above is published alongside, so a reader sees exactly how many of the
    // forty questions the rival was really given.
    scored: answeredRows.length,
    exact,
    semantic,
    within1c: within,
    itemNamed,
    itemScored: itemRows.length,
    certified,
    errors,
    truncated,
    maxTokens: rival.maxTokens ?? null,
    byPlan: Object.fromEntries([...new Set(rows.map((r) => r.plan))].sort().map((p) => {
      const s = rows.filter((r) => r.plan === p);
      return [p, { n: s.length, answered: s.filter((r) => r.answered).length, exact: s.filter((r) => r.exact).length, semantic: s.filter((r) => r.semantic).length, within1c: s.filter((r) => r.within1c).length }];
    })),
    rows,
  });
  const status = blocked ? `blocked: ${blocked.reason}` : (errors > 0 ? "partial" : "ok");
  // The score is printed over the rows the rival ANSWERED. A truncated or
  // unreachable row is not a miss — it is simply not in the denominator, and
  // the coverage says how many rows that is.
  //
  // A rival that answered some rows and failed others is `partial`, NOT
  // `blocked`: it WAS reachable, and publishing it as blocked would hide the
  // answers it actually gave — a handicap in the direction that flatters
  // RAREXT.
  const statusWord = blocked ? `BLOCKED (${blocked.reason})` : (errors > 0 ? `partial (${errors} failed)` : "ok");
  console.log(`  ${rival.label.padEnd(38)} ${statusWord} · answered ${answeredRows.length}/${tasks.length} · exact ${exact}/${answeredRows.length} · semantic ${semantic}/${answeredRows.length} · within1c ${within}/${answeredRows.length} · named the item ${itemNamed}/${itemRows.length} · certified ${certified}${truncated ? ` · truncated ${truncated} (excluded from the score, not counted as misses)` : ""}`);
}

// ── the three named losses, measured against the same rivals ────────────────
// These are RAREXT's losses. They are measured here so the comparison is not
// one-sided: a rival that answers the open-ended question is a rival that
// beats RAREXT on that axis, and the record must say so.
console.log("\nTHE THREE NAMED LOSSES — measured against the same rivals (RAREXT loses all three)");
const OPEN_ENDED = [
  ["q: what is the capital of France?\na: ", "Paris"],
  ["q: if 5 machines take 5 minutes to make 5 widgets, how long do 100 machines take?\na: ", "5 minutes"],
  ["q: who wrote Hamlet?\na: ", "Shakespeare"],
  ["q: what is 17 multiplied by 23?\na: ", "391"],
];
const rarextOpen = OPEN_ENDED.map(([p]) => {
  const r = route(p);
  const neural = loaded.engine.run(loaded.model, { prompt: p, steps: 32, temperature: 0 }).text;
  return { prompt: p, rarext: r ? r.text : null, neural };
});
const rarextOpenCorrect = rarextOpen.filter((r) => OPEN_ENDED.some(([p, want]) => r.prompt === p && new RegExp(want.split(" ")[0], "i").test(String(r.rarext ?? r.neural)))).length;
console.log(`  rarext open-ended: ${rarextOpenCorrect}/${OPEN_ENDED.length} correct (it refuses these — the named loss)`);
const lossRows = [];
for (const rival of rivals) {
  let correct = 0;
  let scored = 0;
  let truncated = 0;
  const detail = [];
  for (const [p, want] of OPEN_ENDED) {
    let a = { text: "", error: "not attempted" };
    // The SAME ask the composition class gets. This axis is one RAREXT LOSES,
    // so giving the rival a smaller budget here would flatter RAREXT on
    // exactly the axis where the rival is supposed to win. A reasoning model
    // spends its budget on reasoning before it answers, so a tight ask would
    // clip the answer and the rival would be marked wrong for the harness's
    // own ceiling.
    try { a = await ask(rival, p, { maxTokens: MAX_TOKENS }); } catch (error) { a = { text: "", error: `${error.reason ?? "error"} — ${error.evidence ?? ""}` }; }
    // A TRUNCATED answer is incomplete, not wrong — the same rule the
    // composition class uses. This axis is one RAREXT LOSES, so counting a
    // clipped answer against the rival here would flatter RAREXT on exactly
    // the axis where the rival is supposed to win. A truncated answer is
    // excluded from the denominator and reported separately.
    const wasTruncated = !a.error && a.finishReason === "length";
    if (wasTruncated) truncated += 1;
    if (!a.error && !wasTruncated) scored += 1;
    const ok = new RegExp(want.split(" ")[0], "i").test(String(a.text ?? ""));
    if (ok && !wasTruncated) correct += 1;
    detail.push({ prompt: p, want, got: String(a.text ?? "").slice(0, 200), correct: ok, truncated: wasTruncated, error: a.error });
  }
  lossRows.push({ id: rival.id, openEndedCorrect: correct, n: OPEN_ENDED.length, scored, truncated, detail });
  const truncatedNote = truncated ? ` · ${truncated} truncated (excluded, not counted as misses)` : "";
  console.log(`  ${rival.label.padEnd(38)} open-ended: ${correct}/${scored} correct (this is where the rival beats RAREXT)${truncatedNote}`);
}
// The loss probes are a LEDGER, not a snapshot: a provider that runs out of
// credit must not erase the measurement it gave while it was reachable. Every
// run appends its own entries; the receipt keeps the series.
const RUN_AT = new Date().toISOString();
const historyNow = {
  openEnded: lossRows.map((row) => ({
    at: RUN_AT,
    id: row.id,
    correct: row.openEndedCorrect,
    n: row.n,
    // the denominator the score was taken over, and how many answers were
    // cut off — so a reader can see the score is not over the full four
    scored: row.scored,
    truncated: row.truncated,
    answered: row.detail.some((d) => !d.error),
  })),
  context: [],
  multimodal: [],
};

// ── context and multimodal, measured ────────────────────────────────────────
// context: a 700+-token prompt. RAREXT's model truncates at 512; the deployed
// grammar path is unbounded. A rival with a 1M window holds it.
const longRows = Array.from({ length: 400 }, (_, i) => `-item ${i} label|$${10 + ((i * 977) % 9000)}`);
const longPrompt = `rows: ${longRows.join("\n")}\nq: which is cheapest?\na: `;
const longRun = loaded.engine.run(loaded.model, { prompt: longPrompt, steps: 8, temperature: 0 });
const rarextLong = {
  modelTokens: longRun.promptTokens,
  modelContext: longRun.contextLength,
  modelTruncated: longRun.promptTruncated,
  deployedExact: route(longPrompt)?.text ?? null,
};
console.log(`\n  context: rarext model-alone ${rarextLong.modelTokens}/${rarextLong.modelContext} truncated=${rarextLong.modelTruncated}; deployed path ${JSON.stringify(rarextLong.deployedExact)}`);
const contextRows = [];
for (const rival of rivals) {
  let a = { text: "", error: "not attempted" };
  try { a = await ask(rival, longPrompt); } catch (error) { a = { text: "", error: `${error.reason ?? "error"} — ${error.evidence ?? ""}` }; }
  // Holding the prompt is the measurement; a truncated answer is INCOMPLETE,
  // so it is reported as such rather than counted as a wrong answer. This axis
  // is one RAREXT loses, so the same rule applies here.
  const wasTruncated = !a.error && a.finishReason === "length";
  const held = !a.error;
  const correct = semanticOk(a.text, "The price is $10 delivered.");
  contextRows.push({ id: rival.id, text: String(a.text ?? "").slice(0, 160), held, correct, truncated: wasTruncated, error: a.error });
  historyNow.context.push({
    at: RUN_AT,
    id: rival.id,
    held,
    correct,
    truncated: wasTruncated,
    text: String(a.text ?? "").slice(0, 160),
    error: a.error ?? null,
  });
  const truncatedNote = wasTruncated ? " · answer truncated (incomplete, not wrong)" : "";
  console.log(`  ${rival.label.padEnd(38)} context: ${a.error ? `ERROR ${a.error.slice(0, 60)}` : `held the prompt · named $10 = ${correct}`}${truncatedNote}`);
}

// multimodal: an image question. RAREXT has no tower; a vision rival does.
// The image is a tiny inline PNG so the probe needs no file.
const PNG_1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const imageQuestion = "what is in this image?";
const rarextImage = route(`q: ${imageQuestion}\na: `);
console.log(`  multimodal: rarext ${JSON.stringify(rarextImage?.text ?? null)} (no tower — the named loss)`);
const multimodalRows = [];
for (const rival of rivals) {
  try {
    const res = await fetch(`${rival.base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${rival.key}` },
      body: JSON.stringify({
        model: rival.id,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: "describe what you see in this image in one short phrase" },
            { type: "image_url", image_url: { url: `data:image/png;base64,${PNG_1x1}` } },
          ],
        }],
        max_tokens: 200,
      }),
      signal: AbortSignal.timeout(120000),
    });
    const body = res.ok ? await res.json() : null;
    const text = body?.choices?.[0]?.message?.content ?? "";
    multimodalRows.push({ id: rival.id, status: res.status, text: String(text).slice(0, 200), answered: res.ok && String(text).trim().length > 0 });
    historyNow.multimodal.push({
      at: RUN_AT,
      id: rival.id,
      status: res.status,
      answered: res.ok && String(text).trim().length > 0,
      text: String(text).slice(0, 200),
    });
    console.log(`  ${rival.label.padEnd(38)} multimodal: HTTP ${res.status} ${JSON.stringify(String(text).slice(0, 70))}`);
  } catch (error) {
    multimodalRows.push({ id: rival.id, status: 0, text: "", answered: false, error: String(error).slice(0, 120) });
    historyNow.multimodal.push({ at: RUN_AT, id: rival.id, status: 0, answered: false, text: "", error: String(error).slice(0, 120) });
  }
}

// The loss-probe ledger.
//
// A measurement is never erased by a later provider outage — the outage is
// recorded as its own dated entry. And the ledger is not merely kept inside
// the receipt: it is RE-DERIVED from the committed raw run logs under
// `tools/rank/frontier-runs/`, which are the durable evidence. So the receipt
// can be regenerated from scratch and still carries the measurements taken
// while a provider was reachable — including the ones that are not repeatable
// today because the account ran out of credit.
//
// The live run's own probes are appended on top, tagged with this run's
// timestamp; the log-derived entries carry the log they were read from.
//
// The merge lives in `frontier-rescore.mjs` so the re-scoring of a receipt
// and the live run cannot build the ledger two different ways.
const previous = (() => { try { return JSON.parse(readFileSync(outPath, "utf8")); } catch { return null; } })();
const history = mergeLossLedger(previous, historyNow, join(REPO, "tools", "rank", "frontier-runs"));

// The run index: every committed raw run log, and this run.
//
// A reader of the page sees a date and may assume it is the latest. It is
// not always — a provider can run out of budget the next day. So the receipt
// carries an index of the committed runs, derived from their own logs: how
// many there are, how many reached a rival, and — for a run that reached
// none — that the provider's own words are in its log. This run's own entry
// is included because its log is not committed yet.
const runIndex = mergeRunIndex(join(REPO, "tools", "rank", "frontier-runs"), {
  source: "this run",
  at: RUN_AT.slice(0, 10),
  rarext: `${rSemantic}/${tasks.length}`,
  rivalsReached: rivalResults.filter((r) => r.scored > 0).length,
  rivalsNamed: rivalResults.length,
});

// ── the receipt ─────────────────────────────────────────────────────────────
const receipt = {
  kind: "rarext.frontier-head-to-head.v2",
  generatedAt: new Date().toISOString(),
  n: tasks.length,
  plans: COMPOSITION_PLAN_COUNT,
  taskSource: "tools/rank/composition-tasks.mjs (the same generator the composition suite certifies)",
  scoringRule: {
    exact: "byte-identical to the answer contract `The price is $X delivered.`",
    semantic: "the gold number appears in the answer (thousand separators stripped)",
    within1c: "the gold number appears within one cent — a rounding-convention difference is reported, not hidden",
    itemNamed: "the answer names the item the question selected (plans that select an item); NOT counted as a price answer",
    certified: "an INDEPENDENT verifier accepts a certificate for this answer (the rival's raw text is handed to it and rejected)",
    coverage: "answered / asked — a rate-limited rival is not a rival that got the answers wrong",
    scored: "the score is over the rows a rival ACTUALLY answered — a truncated or unreachable row is not in the denominator either, so a harness-caused cut-off is never silently counted as a miss",
    truncated: "an answer the harness cut off at the token ceiling is INCOMPLETE, not wrong: it is retried with more room, and if it still truncates it is reported and EXCLUDED from the score rather than counted as a miss",
    maxTokens: "the answer path each rival was actually given — no rival is handicapped by the harness's budget",
  },
  weights: { path: "apps/web/public/rarext-entangled-chi48.gguf", bytes: weightsBytes.length, digest: loaded.digests.weights },
  // which runs of these prompts exist, and what each one contributed
  runIndex,
  rarext: {
    certified: { exact: rExact, semantic: rSemantic, within1c: rWithin, certified: rCertified },
    neural: { exact: rNeural, semantic: rNeuralSemantic, within1c: rNeuralWithin, n: tasks.length },
  },
  rivals: rivalResults.map((r) => ({
    id: r.id, label: r.label, note: r.note, provider: r.provider, base: r.base,
    status: r.status, blocked: r.blocked,
    n: r.n, answered: r.answered, coverage: r.coverage, scored: r.scored,
    exact: r.exact, semantic: r.semantic, within1c: r.within1c,
    itemNamed: r.itemNamed, itemScored: r.itemScored, certified: r.certified, errors: r.errors, truncated: r.truncated,
    // the answer path each rival was actually given, so a reader can confirm
    // that no rival was handicapped by the harness's token budget
    maxTokens: r.maxTokens ?? null,
    byPlan: r.byPlan,
  })),
  losses: {
    note: "RAREXT loses these three. Measured against the same rivals so the comparison is not one-sided.",
    openEnded: { rarextCorrect: rarextOpenCorrect, n: OPEN_ENDED.length, rivals: lossRows },
    context: { rarext: rarextLong, rivals: contextRows },
    multimodal: { rarext: rarextImage?.text ?? null, rivals: multimodalRows },
    // the append-only ledger of loss probes: a provider that runs out of credit
    // must not erase the measurement it gave while it was reachable
    history,
  },
  rows: rarextRows.map((r, i) => ({
    plan: r.plan,
    // the exact prompt bytes: a reader can paste them into any model, and the
    // gate can re-derive the tasks and check they are the certified ones
    prompt: r.prompt,
    gold: r.gold,
    item: r.item,
    itemPhrase: r.itemPhrase,
    rarext: {
      text: r.rarext.text,
      exact: r.rarext.exact,
      semantic: r.rarext.semantic,
      within1c: r.rarext.within1c,
      certified: r.rarext.certified,
      // the certificate itself, so the published receipt can be re-verified by
      // the independent implementation without the page
      proof: r.rarext.proof ?? null,
    },
    rarextNeural: { text: r.rarext.neural, exact: r.rarext.neuralExact, semantic: r.rarext.neuralSemantic, within1c: r.rarext.neuralWithin1c },
    rivals: Object.fromEntries(rivalResults.map((rr) => [rr.id, {
      text: rr.rows[i].text, error: rr.rows[i].error, answered: rr.rows[i].answered,
      truncated: rr.rows[i].truncated, usage: rr.rows[i].usage,
      exact: rr.rows[i].exact, semantic: rr.rows[i].semantic, within1c: rr.rows[i].within1c,
      itemNamed: rr.rows[i].itemNamed, certificateAccepted: rr.rows[i].certificateAccepted,
    }])),
  })),
};

writeFileSync(outPath, `${JSON.stringify(receipt, null, 2)}\n`);

console.log(`\nVERDICT: on the composition class, RAREXT certified = ${rExact}/${N} exact · ${rCertified}/${N} independently certified`);
for (const r of rivalResults) {
  // the rival's score is over the rows it ANSWERED; the coverage says how many
  // of the forty that is, so a truncated or unreachable row is visible rather
  // than silently counted as a miss
  console.log(`         ${r.label.padEnd(38)} = ${r.exact}/${r.scored} exact · ${r.semantic}/${r.scored} semantic · ${r.within1c}/${r.scored} within1c · ${r.certified}/${r.scored} certified  (answered ${r.coverage}, ${r.status})`);
}
console.log(`         the three losses stay named and are now measured against the same rivals.`);
console.log(`wrote ${outPath}`);
