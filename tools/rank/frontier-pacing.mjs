#!/usr/bin/env node
/**
 * frontier-pacing.mjs — how the runner talks to a provider's rate limits.
 *
 * These are the primitives, separated from the runner so they can be TESTED
 * without executing a live forty-task comparison. Three of them encode
 * measurements taken against the real provider, not assumptions:
 *
 *   parseDuration — the provider's rate-limit headers are duration STRINGS
 *     (`x-ratelimit-reset-tokens: 59.82s`, `x-ratelimit-reset-requests:
 *     6h20m9.6s`, `x-ratelimit-reset-tokens: 180ms`). `Number("59.82s")` is
 *     NaN, so a runner that reads them as numbers silently ignores the
 *     provider's own refill hint and then guesses a wait of its own.
 *
 *   parseRateWindow — the provider names THREE windows (the model's output
 *     tokens per minute, the organisation's tokens per minute, the
 *     organisation's tokens per day) and all three are WAITS, not failures.
 *     Only the first was handled, and an unhandled window looked like a
 *     failed request: the runner spent its attempt budget on a model that was
 *     merely waiting and then wrote the rival off as "blocked" — even though
 *     it had already answered 35 of the 40 questions.
 *
 *   MAX_WAIT_MS — every wait is bounded and logged. A silent multi-minute
 *     sleep is indistinguishable from a hang: an earlier version of the runner
 *     sat in an unbounded sleep for 37 minutes and looked like a stalled
 *     process. The cap bounds ONE SLEEP, not the provider's requested wait:
 *     the provider's hint was measured at up to 268s, and a runner that woke
 *     up early simply asked again and was refused again.
 */

/**
 * Parse a provider duration header into milliseconds.
 *
 * Accepts "59.82s", "180ms", "6h20m9.6s", "1m30s" and a bare number of
 * seconds. Returns NaN for anything it cannot read — never a guess.
 */
export function parseDuration(value) {
  if (value === undefined || value === null) return NaN;
  const text = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text) * 1000;   // bare seconds
  const match = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/.exec(text);
  if (!match || (!match[1] && !match[2] && !match[3] && !match[4])) return NaN;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2] ?? 0);
  const seconds = Number(match[3] ?? 0);
  const millis = Number(match[4] ?? 0);
  return ((hours * 3600) + (minutes * 60) + seconds) * 1000 + millis;
}

/** The longest any single wait may be. */
export const MAX_WAIT_MS = 150000;

/**
 * The rate-limit window a provider is complaining about.
 *
 * Groq names THREE different windows, and the runner has to treat all three
 * the same way — wait for the window, do not count the request as a failure:
 *
 *   ... on output tokens per minute (OTPM): Limit 1000, Used 997, Requested 1024.
 *   ... on tokens per minute (TPM): Limit 8000, Used 7704, Requested 755.
 *   ... on tokens per day (TPD): Limit 200000, Used 199465, Requested 690.
 *   ... on input tokens per minute (ITPM): Limit 7000, Used 6982, Requested 755.
 *
 * MEASURED against the live provider: all four arrive as HTTP 429, each
 * with the provider's own "Please try again in X" in the message and a
 * `retry-after` header. Only the first (OTPM) was handled. An unhandled
 * window looked like a FAILED REQUEST: the runner spent its attempt budget
 * on a model that was merely waiting, and then wrote the whole rival off as
 * "blocked" — even though it had already answered most of the questions.
 * That is a handicap in the direction that flatters RAREXT: a rival that
 * answered 35 of 40 was published as a rival that answered none.
 *
 * The INPUT window (ITPM) matters most for the image comparisons: an image
 * payload spends INPUT tokens, so a rival that accepts images can hit the
 * organisation's input window long before its output window.
 *
 * The separate "Request too large … OTPM: Limit 1000, Requested 1024"
 * complaint is NOT a window: the ask does not fit, and no amount of waiting
 * helps. It has no "Used" clause, so this function does not match it.
 *
 * @param {string} body    the provider's error body
 * @param {object} headers the response headers (for `retry-after`)
 * @returns {{kind:string, limit:number, used:number, retryAfterMs:number}|null}
 */
export function parseRateWindow(body, headers = {}) {
  const text = String(body ?? "");
  const match = /on (?:input |output )?tokens per (?:minute|day) \((OTPM|ITPM|TPM|TPD)\): Limit (\d+), Used (\d+)/i.exec(text);
  if (!match) return null;
  // the provider's own wait hint, in the body: "Please try again in 1m6.96s"
  //
  // The hint is a COMPOUND duration ("1m6.959999999s"), so the capture has to
  // take every unit in the token — a single-unit match would read "1m" and
  // wait 60s where the provider asked for 67.
  const please = /Please try again in ([0-9.]+(?:ms|h|m|s)(?:[0-9.]+(?:ms|h|m|s))*)/i.exec(text);
  let retryAfterMs = please ? parseDuration(please[1]) : NaN;
  if (!Number.isFinite(retryAfterMs)) {
    const header = Number(headers?.["retry-after"]);
    retryAfterMs = Number.isFinite(header) && header > 0 ? header * 1000 : NaN;
  }
  return {
    kind: match[1].toUpperCase(),
    limit: Number(match[2]),
    used: Number(match[3]),
    retryAfterMs: Number.isFinite(retryAfterMs) ? retryAfterMs : NaN,
  };
}

/**
 * The output tokens produced inside a rolling window, and how long until the
 * window has room again.
 *
 * WHAT THE PROVIDER ACTUALLY DOES (measured against Groq, not assumed):
 *
 *   A model with a 1000-token/minute OUTPUT budget does NOT reserve the ASK
 *   against that window. Three consecutive requests each asking for the full
 *   1000 tokens were all admitted, back to back, with no wait; the fourth was
 *   refused only after 997 output tokens had ACTUALLY been produced:
 *
 *     request | HTTP | completion | provider
 *        0    | 200  |    372     | ok
 *        1    | 200  |    372     | ok
 *        2    | 200  |    372     | ok
 *        3    | 429  |     -      | OTPM: Limit 1000, Used 997
 *
 *   So the window is charged for what the model PRODUCES. An earlier version
 *   of the runner reserved the ask (`spent + ask must fit`), which is stricter
 *   than the provider's own rule: it starved one rival to a task every 2.6
 *   minutes. Over-pacing a rival is a handicap just as surely as
 *   under-pacing it, so the rule here is the measured one — wait only when
 *   the output tokens actually produced have reached the published budget.
 *
 * @param {{at:number, tokens:number}[]} spend  produced tokens with timestamps
 * @param {number} limit  the model's published output-token budget per minute
 * @param {number} now    the current time (ms)
 * @returns {{spent:number, waitMs:number}} the spend in the window, and how
 *   long to wait for room (0 when there is room now)
 */
export function outputBudgetWait(spend, limit, now, windowMs = 60000) {
  const live = (spend ?? []).filter((e) => now - e.at < windowMs);
  const spent = live.reduce((sum, e) => sum + e.tokens, 0);
  if (!Number.isFinite(limit) || limit <= 0 || spent < limit) {
    return { spent, waitMs: 0 };
  }
  // the window is full: wait until enough of it has aged out. The OLDEST
  // entries expire first, so the wait is set by them.
  let excess = spent - limit + 1;
  let releaseAt = now;
  for (const entry of live) {
    if (excess <= 0) break;
    excess -= entry.tokens;
    releaseAt = entry.at + windowMs;
  }
  return { spent, waitMs: Math.max(1000, releaseAt - now + 500) };
}
