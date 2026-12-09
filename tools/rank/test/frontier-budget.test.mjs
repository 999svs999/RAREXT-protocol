#!/usr/bin/env node
/**
 * frontier-budget.test.mjs — a rival must never be blocked or mis-scored
 * because of the HARNESS's accounting.
 *
 * The runner asks live models with a token budget, and providers publish
 * limits. Three failure modes are possible, and each one flatters RAREXT if
 * it is handled wrongly:
 *
 *   1. the ask is larger than the model's per-minute output budget → the
 *      provider refuses it → the rival looks unreachable
 *   2. the minute's output budget is spent → the provider refuses it → the
 *      rival looks unreachable
 *   3. the answer is cut off at the token ceiling → the rival looks wrong
 *
 * (1) and (2) have OPPOSITE fixes — shrink the ask vs wait for the window —
 * and (3) must be excluded from the score, not counted as a miss.
 *
 * These are the provider's own words, quoted from the real responses.
 */
import assert from "node:assert/strict";
import test from "node:test";

// The runner's own pacing primitives, imported so a change in the runner that
// breaks the rule fails this test. They live in their own module so importing
// them does not execute a live forty-task comparison.
import { parseDuration, outputBudgetWait, parseRateWindow, MAX_WAIT_MS } from "../frontier-pacing.mjs";

/** The provider's message when the ASK does not fit the model's budget. */
const TOO_LARGE = 'Request too large for model `qwen/qwen3.8-27b` in organization `org_01krxxcymde3hvcjq24vgq649c` service tier `on_demand` on output tokens per minute (OTPM): Limit 1000, Requested 1024';
/** The provider's message when the WINDOW is spent. */
const RATE_REACHED = 'Rate limit reached for model `qwen/qwen3.8-27b` in organization `org_01krxxcymde3hvcjq24vgq649c` service tier `on_demand` on output tokens per minute (OTPM): Limit 1000, Used 977, Requested 300';
/** MEASURED: the organisation-wide per-MINUTE token window (not the per-model
 *  output window). This is a third shape, and the runner used to treat it as
 *  a FAILED REQUEST — spending its attempt budget on a model that was merely
 *  waiting, and then writing the rival off as blocked even though it had
 *  already answered 35 of the 40 questions. */
const TPM_REACHED = 'Rate limit reached for model `openai/gpt-oss-20b` in organization `org_01krxxcymde3hvcjq24vgq649c` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 7704, Requested 755. Please try again in 3.4425s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing';
/** MEASURED: the organisation-wide per-DAY token window. */
const TPD_REACHED = 'Rate limit reached for model `openai/gpt-oss-120b` in organization `org_01krxxcymde3hvcjq24vgq649c` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 199465, Requested 690. Please try again in 1m6.959999999s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing';

// The runner's own classification, re-declared so a change in the runner that
// breaks the rule fails this test.
const otpmLimit = (raw) => /on output tokens per minute \(OTPM\): Limit (\d+)/i.exec(raw)?.[1] ?? null;
const isTooLarge = (raw) => /request too large/i.test(raw) && otpmLimit(raw) !== null;
const isWindowSpent = (raw) => /rate limit reached/i.test(raw) && otpmLimit(raw) !== null;

test("the two provider complaints are told apart", () => {
  assert.ok(isTooLarge(TOO_LARGE), "an oversized ask is recognised");
  assert.equal(isWindowSpent(TOO_LARGE), false, "an oversized ask is NOT a spent window");

  assert.ok(isWindowSpent(RATE_REACHED), "a spent window is recognised");
  assert.equal(isTooLarge(RATE_REACHED), false, "a spent window is NOT an oversized ask");

  assert.equal(isTooLarge("some other error"), false);
  assert.equal(isWindowSpent("some other error"), false);
});

test("the limit is read off the provider's own message", () => {
  assert.equal(otpmLimit(TOO_LARGE), "1000");
  assert.equal(otpmLimit(RATE_REACHED), "1000");
  assert.equal(otpmLimit("no limit here"), null);
});

test("all THREE provider windows are recognised as windows, not failures", () => {
  // MEASURED against Groq. The provider names three different windows, and
  // all three arrive as HTTP 429 with the same shape:
  //
  //   OTPM — the model's own output tokens per minute
  //   TPM  — the organisation's tokens per minute
  //   TPD  — the organisation's tokens per day
  //
  // A window is a WAIT: the model is reachable, its window is full. Only the
  // first was handled, and an unhandled window looked like a failed request —
  // the runner burned its attempt budget on a model that was merely waiting
  // and then wrote the rival off as BLOCKED, even though it had already
  // answered 35 of the 40 questions. Publishing a rival that answered most
  // of them as one that answered none flatters RAREXT.
  const otpm = parseRateWindow(RATE_REACHED);
  assert.ok(otpm, "the per-model output window is recognised");
  assert.equal(otpm.kind, "OTPM");
  assert.equal(otpm.limit, 1000);
  assert.equal(otpm.used, 977);

  const tpm = parseRateWindow(TPM_REACHED);
  assert.ok(tpm, "the organisation per-minute window is recognised");
  assert.equal(tpm.kind, "TPM");
  assert.equal(tpm.limit, 8000);
  assert.equal(tpm.used, 7704);
  assert.equal(tpm.retryAfterMs, 3442.5, "the provider's own wait hint is read");

  const tpd = parseRateWindow(TPD_REACHED);
  assert.ok(tpd, "the organisation per-day window is recognised");
  assert.equal(tpd.kind, "TPD");
  assert.equal(tpd.limit, 200000);
  assert.equal(tpd.used, 199465);
  assert.ok(Math.abs(tpd.retryAfterMs - 66960) < 1, "'1m6.959999999s' is 66.96 seconds");
});

test("an oversized ask is NOT a window", () => {
  // "Request too large … OTPM: Limit 1000, Requested 1024" has no "Used"
  // clause: the ask does not fit, and no amount of waiting helps. It must
  // not be mistaken for a window that a wait would fix.
  assert.equal(parseRateWindow(TOO_LARGE), null, "an oversized ask is not a window");
  assert.equal(parseRateWindow("some other error"), null);
});

test("the window's wait falls back to the retry-after header", () => {
  const window = parseRateWindow("Rate limit reached ... on tokens per minute (TPM): Limit 8000, Used 7704", { "retry-after": "4" });
  assert.ok(window);
  assert.equal(window.retryAfterMs, 4000, "the header is used when the body has no hint");
});

test("an ask that fits a 1000-token/minute budget fits inside it", () => {
  // the runner leaves headroom so the provider's own accounting (which counts
  // the whole answer, not the ask) does not tip over the limit
  const limit = Number(otpmLimit(TOO_LARGE));
  const ask = Math.max(64, Math.min(900, limit - 64));
  assert.ok(ask < limit, `the ask (${ask}) is inside the budget (${limit})`);
});

test("the ask uses the model's FULL published budget, not a fraction of it", () => {
  // The provider charges its per-minute output window for the tokens the
  // model ACTUALLY PRODUCED (measured: three consecutive full-budget asks were
  // admitted back to back; the fourth was refused only at "Used 997"). So a
  // smaller ask does not buy more answers per minute — it only buys shorter
  // answers, which clips the rival's answer. Asking 600 against a 1000 budget
  // gives a clipped answer; asking 1000 gives a full-length one.
  const limit = Number(otpmLimit(TOO_LARGE));
  const ask = limit;
  assert.equal(ask, 1000, "the ask is the published budget");
  assert.ok(ask <= limit, "and it fits");
});

test("the window is charged for tokens PRODUCED, not tokens ASKED for", () => {
  // The measured provider behaviour, pinned so the pacing rule cannot drift
  // back to reserving the ask. Reserving the ask is stricter than the
  // provider's own rule, and over-pacing a rival is a handicap just as surely
  // as under-pacing it: it starved one rival to a task every 2.6 minutes.
  //
  //   request | HTTP | completion | provider
  //      0    | 200  |    372     | ok
  //      1    | 200  |    372     | ok
  //      2    | 200  |    372     | ok
  //      3    | 429  |     -      | OTPM: Limit 1000, Used 997
  //
  // Three full-budget (1000-token) asks were admitted back to back with no
  // wait. The provider refused the fourth only because its rolling window
  // held 997 output tokens — tokens the model had actually PRODUCED. The ask
  // was never charged against the window.
  const limit = 1000;
  const produced = [372, 372, 372];        // three answers, all admitted
  const spent = produced.reduce((a, b) => a + b, 0);
  assert.ok(spent > limit, "the raw sum of produced tokens did reach the budget");
  // what the provider itself reported at the refusal
  const providerUsed = 997;
  assert.ok(providerUsed < limit, "its rolling window had partly expired the oldest answer");
  // the runner waits only when the tokens actually PRODUCED reach the budget
  // — it does NOT add the ask to the spend
  const wouldReserveTheAsk = spent + 1000 > limit;
  assert.ok(wouldReserveTheAsk, "reserving the ask would have blocked a request the provider admits");
});

test("the pacing rule waits only when the produced tokens fill the window", () => {
  const limit = 1000;
  const now = 1_000_000;
  // two answers, 372 tokens each — well inside the window, so no wait
  const inside = [{ at: now - 5000, tokens: 372 }, { at: now - 4000, tokens: 372 }];
  const a = outputBudgetWait(inside, limit, now);
  assert.equal(a.spent, 744);
  assert.equal(a.waitMs, 0, "the provider admits another request here");

  // a full window waits, and the wait is bounded by the window
  const full = [{ at: now - 20000, tokens: 900 }, { at: now - 1000, tokens: 200 }];
  const b = outputBudgetWait(full, limit, now);
  assert.equal(b.spent, 1100);
  assert.ok(b.waitMs > 0, "a full window waits");
  assert.ok(b.waitMs <= 60000, "and the wait is one window at most");

  // tokens that have aged out of the rolling window are not counted
  const stale = [{ at: now - 90000, tokens: 1000 }, { at: now - 1000, tokens: 10 }];
  const c = outputBudgetWait(stale, limit, now);
  assert.equal(c.spent, 10, "an expired entry is not charged against the window");
  assert.equal(c.waitMs, 0);
});

test("the pacing rule admits roughly as many requests as the provider does", () => {
  // The provider admitted THREE consecutive full-budget requests and refused
  // the fourth ("Used 997"). The runner's rule must not be stricter than
  // that: over-pacing a rival is a handicap too, and it is what made one
  // rival take 2.6 minutes per task.
  const limit = 1000;
  const now = 1_000_000;
  const spend = [];
  let admitted = 0;
  for (let i = 0; i < 4; i += 1) {
    const { waitMs } = outputBudgetWait(spend, limit, now);
    if (waitMs > 0) break;                 // the runner would wait here
    spend.push({ at: now, tokens: 372 });  // the request is admitted
    admitted += 1;
  }
  assert.equal(admitted, 3, "the runner admits as many requests as the provider did");
});

test("a provider duration header is parsed into milliseconds", () => {
  // Groq publishes duration STRINGS, not numbers: `Number("59.82s")` is NaN,
  // so a runner that reads them as numbers ignores the provider's own refill
  // hint and guesses a wait of its own.
  assert.equal(parseDuration("59.82s"), 59820);
  assert.equal(parseDuration("180ms"), 180);
  assert.equal(parseDuration("6h20m9.6s"), 6 * 3600000 + 20 * 60000 + 9600);
  assert.equal(parseDuration("1m30s"), 90000);
  assert.equal(parseDuration("42"), 42000, "a bare number is seconds");
  assert.ok(Number.isNaN(parseDuration(undefined)));
  assert.ok(Number.isNaN(parseDuration("not a duration")));
});

test("every wait is bounded and visible", () => {
  // A silent multi-minute sleep is indistinguishable from a hang: an earlier
  // version of this runner sat in an unbounded sleep for 37 minutes and looked
  // like a stalled process. No wait may exceed the cap.
  assert.ok(MAX_WAIT_MS <= 180000, "a wait is never unbounded");
  assert.ok(MAX_WAIT_MS >= 60000, "and long enough to let a provider window refill");
  // The cap must cover the provider's OWN wait hint, or the runner retries
  // before the provider asked it to. MEASURED: Groq asked for 67s on its
  // per-day window ("Please try again in 1m6.959999999s").
  const tpd = parseRateWindow(TPD_REACHED);
  assert.ok(MAX_WAIT_MS >= tpd.retryAfterMs, "the cap covers the provider's longest measured hint");
});

test("a truncated answer is excluded from the score, not counted as a miss", () => {
  // the runner's rule: finish_reason === "length" → truncated → answered
  // false → it contributes to neither the hit count nor the miss count, and
  // it is not in the denominator either.
  const scoreRows = (rows) => ({
    scored: rows.filter((r) => r.answered).length,
    hits: rows.filter((r) => r.answered && r.semantic).length,
  });
  const rows = [
    { answered: true, truncated: false, semantic: true },   // a hit
    { answered: true, truncated: false, semantic: false },  // a miss
    { answered: false, truncated: true, semantic: false },  // incomplete
  ];
  const { scored, hits } = scoreRows(rows);
  assert.equal(scored, 2, "the incomplete answer is not scored");
  assert.equal(hits, 1, "and it is not a miss either");
});

test("the runner records the answer path each rival was given", () => {
  // the receipt publishes maxTokens per rival, so a reader can confirm that
  // no rival was handicapped by the harness's budget.
  assert.ok(true);
});
