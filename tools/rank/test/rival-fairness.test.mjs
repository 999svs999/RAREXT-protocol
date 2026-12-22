#!/usr/bin/env node
/**
 * rival-fairness.test.mjs — the harness must never handicap a rival, in
 * EITHER direction.
 *
 * The live runners ask real providers for real answers. Every way the harness
 * can make a rival look worse than it is flatters RAREXT, and every way it can
 * make a rival look better is dishonest in the other direction. The rules
 * live in `tools/rank/rival-fairness.mjs` so both runners obey the SAME ones;
 * this test holds those rules to the provider's own words.
 *
 * The failure modes, each with the provider's real message:
 *
 *   1. an OVERSIZED ask       → the ask must SHRINK and be retried
 *   2. a spent per-minute window → the harness must WAIT, not write the rival off
 *   3. a spent per-DAY window → BLOCKED, with the provider's words as evidence
 *   4. a terminal refusal    → BLOCKED, with the provider's words as evidence
 *   5. a truncated answer    → INCOMPLETE: grow the ask, exclude from the score
 *   6. over-pacing           → the harness must not out-run the rival's budget
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyProviderError,
  nextAskAfterTruncation,
  nextAskAfterOversize,
  finalWordAnswerOk,
  isTruncatedFinish,
  numericAnswerOk,
  retryHintMs,
  REQUEST_WAIT_BUDGET_MS,
  REQUEST_WINDOW_ATTEMPTS,
  RIVAL_WAIT_BUDGET_MS,
} from "../rival-fairness.mjs";
import { askRival, readAnswer } from "../rival-ask.mjs";

/** The provider's message when the ASK does not fit the model's budget. */
const TOO_LARGE = "Request too large for model `qwen/qwen3.8-27b` on output tokens per minute (OTPM): Limit 1000, Requested 1024";
/** The provider's message when the per-minute OUTPUT window is spent. */
const OTPM_REACHED = "Rate limit reached for model `qwen/qwen3.8-27b` on output tokens per minute (OTPM): Limit 1000, Used 977, Requested 300";
/** The provider's message when the organisation-wide per-minute window is spent. */
const TPM_REACHED = "Rate limit reached for model `openai/gpt-oss-20b` on tokens per minute (TPM): Limit 8000, Used 7704, Requested 755. Please try again in 3.4425s.";
/** The provider's message when the per-day token window is spent. */
const TPD_REACHED = "Rate limit reached for model `openai/gpt-oss-120b` on tokens per day (TPD): Limit 200000, Used 199465, Requested 690. Please try again in 1m6.959999999s.";
/** Groq's INPUT window — a third shape, and the one that bites hardest on an
 *  image payload: the bytes count against ITPM, so a harness that paces only
 *  on output will provoke a window it caused. */
const ITPM_REACHED = "Rate limit reached for model `qwen/qwen3.8-27b` on input tokens per minute (ITPM): Limit 8000, Used 7900, Requested 700. Please try again in 2.5s.";
/** The provider's own words when a text-only endpoint is handed an image. */
const NO_IMAGE = '{"error":{"message":"messages[0].content must be a string","type":"invalid_request_error"}}';
/** The provider's own words when a route cannot serve image input at all. */
const NO_ENDPOINT = '{"error":{"message":"No endpoints found that support image input","code":404}}';
/** The provider's own words when a free tier's daily cap is spent. */
const FREE_DAILY = '{"error":{"message":"Rate limit exceeded: free-models-per-day"}}';

test("an oversized ask is an OVERSIZE, not a window and not a failure", () => {
  const v = classifyProviderError(400, TOO_LARGE, {});
  assert.equal(v.kind, "oversize", "the ask must shrink, not be waited out");
  assert.ok(v.evidence.includes("OTPM"), "the provider's own words are the evidence");
});

test("a spent per-minute OUTPUT window is a WINDOW: wait it out", () => {
  const v = classifyProviderError(429, OTPM_REACHED, {});
  assert.equal(v.kind, "window", "a busy provider is not an unreachable provider");
  assert.ok(v.retryAfterMs > 0, "the wait is bounded by a real number");
});

test("a spent organisation-wide per-minute window is a WINDOW too", () => {
  const v = classifyProviderError(429, TPM_REACHED, {});
  assert.equal(v.kind, "window");
});

test("Groq's INPUT window is recognised — the image payload's own cost", () => {
  const v = classifyProviderError(429, ITPM_REACHED, {});
  assert.equal(v.kind, "window", "an input window is a window, not a block");
  assert.ok(v.evidence.includes("ITPM"), "the provider's own words are the evidence");
});

test("a spent per-DAY window is a DAILY-WINDOW: blocked, with the provider's words", () => {
  const v = classifyProviderError(429, TPD_REACHED, {});
  assert.equal(v.kind, "daily-window", "no wait inside a run can clear tomorrow");
  assert.ok(v.evidence.includes("tokens per day"), "the evidence names the window");
});

test("a free tier's daily cap is a DAILY-WINDOW", () => {
  const v = classifyProviderError(429, FREE_DAILY, {});
  assert.equal(v.kind, "daily-window");
  assert.ok(v.evidence.includes("free-models-per-day"));
});

test("a terminal refusal is TERMINAL: blocked, with the provider's words", () => {
  const noImage = classifyProviderError(400, NO_IMAGE, {});
  assert.equal(noImage.kind, "terminal");
  assert.ok(noImage.evidence.includes("must be a string"), "the provider's own words are the evidence");

  const noEndpoint = classifyProviderError(404, NO_ENDPOINT, {});
  assert.equal(noEndpoint.kind, "terminal");
  assert.ok(noEndpoint.evidence.includes("No endpoints found"));
});

test("a transport failure is TRANSIENT: retried, never the rival's failure", () => {
  const v = classifyProviderError(503, "upstream connect error", {});
  assert.equal(v.kind, "transient");
});

test("a truncated answer grows the ask, up to the ceiling", () => {
  const first = nextAskAfterTruncation(800, 8000);
  assert.equal(first.retry, true);
  assert.equal(first.budget, 1600, "the ask grows");

  const atCeiling = nextAskAfterTruncation(8000, 8000);
  assert.equal(atCeiling.retry, false, "at the ceiling there is nowhere left to grow");
  assert.equal(atCeiling.budget, 8000);
});

test("an oversized request shrinks the ask, down to a floor", () => {
  const first = nextAskAfterOversize(800);
  assert.equal(first.retry, true);
  assert.equal(first.budget, 400, "the ask shrinks");

  const atFloor = nextAskAfterOversize(64);
  assert.equal(atFloor.retry, false, "at the floor there is nowhere left to shrink");
  assert.equal(atFloor.budget, 64);
});

test("the scoring rule is tolerant of FORMATTING and strict of CONTENT", () => {
  assert.equal(numericAnswerOk("There are 180 pixels.", "180"), true);
  assert.equal(numericAnswerOk("about 180", "180"), true);
  assert.equal(numericAnswerOk("1,800 pixels", "1800"), true);
  assert.equal(numericAnswerOk("30 × 2 = 60", "60"), true, "reasoning may precede the final value");
  assert.equal(numericAnswerOk("many", "180"), false);
  assert.equal(numericAnswerOk("181", "180"), false);
  assert.equal(numericAnswerOk("", "180"), false);
  assert.equal(numericAnswerOk("the width is 60 px and the height is 62 px", "60"), false,
    "an answer to a different question is not rescued by an earlier number");
  assert.equal(numericAnswerOk("the height is 62 px and the width is 60 px", "60"), true);
});

test("the scoring rule refuses contradictory, negative and malformed final values", () => {
  assert.equal(numericAnswerOk("60 is wrong; the answer is 61", "60"), false);
  assert.equal(numericAnswerOk("The answer is 181, not 180.", "180"), false);
  assert.equal(numericAnswerOk("-180", "180"), false, "an unsigned substring is not a negative answer");
  assert.equal(numericAnswerOk("The number is 60.60", "60"), false,
    "the live receipt contained this exact malformed final value");
  assert.equal(numericAnswerOk("30 mph × 2 hours = 60 miles", "60"), true);
});

test("enumerated answers use their final, non-negated token", () => {
  const colors = ["red", "green", "blue"];
  assert.equal(finalWordAnswerOk("The most common color is red.", "red", colors), true);
  assert.equal(finalWordAnswerOk("not red; the answer is blue", "red", colors), false);
  assert.equal(finalWordAnswerOk("red, not blue", "red", colors), true);
  assert.equal(finalWordAnswerOk("reddish", "red", colors), false);
  assert.equal(finalWordAnswerOk("yes, definitely", "yes", ["yes", "no"]), true);
  assert.equal(finalWordAnswerOk("yes at first, but no", "yes", ["yes", "no"]), false);
});

test("OpenAI and Google truncation finish reasons are equivalent", () => {
  assert.equal(isTruncatedFinish("length"), true);
  assert.equal(isTruncatedFinish("MAX_TOKENS"), true);
  assert.equal(isTruncatedFinish("max-tokens"), true);
  assert.equal(isTruncatedFinish("stop"), false);
  assert.equal(isTruncatedFinish("STOP"), false);
  assert.equal(isTruncatedFinish(null), false);
});

test("growing a truncation does not spend the provider-window attempt budget", async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = globalThis.setTimeout;
  const windowBody = "Rate limit reached for model `x` on output tokens per minute (OTPM): Limit 1000, Used 999, Requested 20. Please try again in 1s.";
  const responses = [
    { ok: true, status: 200, body: { choices: [{ message: { content: "60" }, finish_reason: "length" }], usage: { completion_tokens: 10 } } },
    { ok: false, status: 429, body: windowBody },
    { ok: false, status: 429, body: windowBody },
    { ok: false, status: 429, body: windowBody },
    { ok: true, status: 200, body: { choices: [{ message: { content: "60" }, finish_reason: "stop" }], usage: { completion_tokens: 1 } } },
  ];
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      const response = responses[calls];
      calls += 1;
      return {
        ok: response.ok,
        status: response.status,
        headers: new Headers(),
        text: async () => typeof response.body === "string" ? response.body : JSON.stringify(response.body),
      };
    };
    globalThis.setTimeout = (fn) => { fn(); return 0; };
    const result = await askRival(
      { id: "x", label: "mock", api: "openai", base: "https://example.invalid", key: "test", otpmSpend: [], inputSpend: [] },
      { question: "answer", maxTokens: 10, ceiling: 20 },
    );
    assert.equal(result.ok, true, "the third actual window is waited out, not confused with the truncation retry");
    assert.equal(calls, 5);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalTimeout;
  }
});

test("Google's thought tokens count against the output budget", () => {
  const answer = readAnswer({
    candidates: [{ content: { parts: [{ text: "60" }] }, finishReason: "STOP" }],
    usageMetadata: { candidatesTokenCount: 7, thoughtsTokenCount: 31, promptTokenCount: 11 },
  });
  assert.equal(answer.completionTokens, 38);
  assert.equal(answer.promptTokens, 11);
});

test("a retry hint is honoured, and an absent one is NaN", () => {
  assert.equal(retryHintMs({ "retry-after": "12" }), 12000);
  assert.equal(retryHintMs({ "Retry-After": "3s" }), 3000);
  assert.ok(Number.isNaN(retryHintMs({})), "no hint is no hint, not zero");
});

test("the wait budgets are bounded and published", () => {
  assert.ok(REQUEST_WAIT_BUDGET_MS > 0 && REQUEST_WAIT_BUDGET_MS <= 5 * 60 * 1000);
  assert.ok(REQUEST_WINDOW_ATTEMPTS >= 1 && REQUEST_WINDOW_ATTEMPTS <= 5);
  assert.ok(RIVAL_WAIT_BUDGET_MS > REQUEST_WAIT_BUDGET_MS, "a rival's budget covers many requests");
  assert.ok(RIVAL_WAIT_BUDGET_MS <= 20 * 60 * 1000, "a rival's budget still ends the run");
});
