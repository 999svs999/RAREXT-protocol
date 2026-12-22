#!/usr/bin/env node
/**
 * rival-fairness.mjs — the rules the harness owes EVERY rival, in one place.
 *
 * WHY A SHARED MODULE
 *
 * Two live runners exist — the multimodal comparison and the open-ended
 * reasoning comparison. If each carried its own copy of "what counts as a
 * blocked rival", they would be two measuring sticks for the HARNESS itself,
 * and a difference between the two receipts could be a difference in the
 * harness rather than in the systems. So the rules live here and both
 * runners import them.
 *
 * THE RULES, AND WHY EACH ONE EXISTS
 *
 * A provider's refusal is not one thing. It is four things, and confusing
 * them is how a comparison ends up flattering RAREXT:
 *
 *   1. A WINDOW. The provider names a rate limit and asks to be retried.
 *      The rival is REACHABLE and merely busy. Waiting it out is the only
 *      fair answer. Treating a window as a failure would publish a rival
 *      that answered 35 of 40 questions as one that answered none.
 *
 *   2. A DAILY WINDOW. The same shape, but the refill is tomorrow. No wait
 *      inside a run can clear it, so the rival is BLOCKED — with the
 *      provider's own words, which is evidence rather than an excuse.
 *
 *   3. AN OVERSIZED ASK. The request does not fit the provider's limit. The
 *      ask must be SHRUNK and retried; a runner that does not shrink it has
 *      handicapped the rival with its own request.
 *
 *   4. A TERMINAL REFUSAL. The endpoint cannot serve this request at all —
 *      a text-only endpoint handed an image payload, an image-incapable
 *      route, a dead credential. The rival is BLOCKED on this axis: not
 *      counted wrong, not proxy-replaced, not silently dropped.
 *
 * AND THE TWO THINGS THAT ARE NOT REFUSALS AT ALL
 *
 *   - A TRUNCATED ANSWER. The rival produced content that ran out of room.
 *      It is INCOMPLETE, not wrong: it is excluded from the denominator and
 *      reported separately. Counting it as a miss would flatter RAREXT on
 *      the very axis RAREXT is trying to win.
 *
 *   - A TRANSIENT TRANSPORT FAILURE. A dropped socket is not the rival
 *      failing. It is retried.
 */
import { parseDuration, parseRateWindow } from "./frontier-pacing.mjs";

/** The provider's own wait hint, in milliseconds, or NaN. */
export function retryHintMs(headers = {}) {
  const raw = headers?.["retry-after"] ?? headers?.["Retry-After"];
  const parsed = parseDuration(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : NaN;
}

/**
 * Classify a provider's refusal.
 *
 * @param {number} status    the HTTP status
 * @param {string} body      the provider's own response body
 * @param {object} headers   the response headers
 * @returns {{kind:string, retryAfterMs?:number, evidence?:string, window?:object}}
 *   kind is one of: "window", "daily-window", "oversize", "terminal",
 *   "transient"
 */
export function classifyProviderError(status, body, headers = {}) {
  const text = String(body ?? "");
  const hint = retryHintMs(headers);

  // 1 + 2. a window the provider NAMES (Groq: OTPM / ITPM / TPM / TPD)
  const window = parseRateWindow(text, headers);
  if (window) {
    const daily = window.kind === "TPD" || /per[- ]day|daily/i.test(text);
    // A window with no wait hint in it still names a PERIOD: a per-minute
    // window refills within the minute, so the wait is bounded by that period
    // rather than left undefined. An undefined wait would make the caller
    // guess, and a guess is how a reachable rival gets written off.
    const fallback = window.kind === "TPD" ? NaN : 60000;
    const wait = Number.isFinite(window.retryAfterMs)
      ? window.retryAfterMs
      : (Number.isFinite(hint) ? hint : fallback);
    return {
      kind: daily ? "daily-window" : "window",
      window,
      retryAfterMs: wait,
      evidence: text.slice(0, 220),
    };
  }

  // a quota in a provider's own words that names no window shape
  if (status === 429) {
    if (/per[- ]day|daily|free-models-per-day/i.test(text)) {
      return { kind: "daily-window", retryAfterMs: hint, evidence: text.slice(0, 220) };
    }
    if (/per[- ]minute|per minute|requests per minute/i.test(text)) {
      return { kind: "window", retryAfterMs: Number.isFinite(hint) ? hint : 60000, evidence: text.slice(0, 220) };
    }
    // an unlabelled 429: the provider is refusing the request, and the only
    // honest reading is that it needs time
    return { kind: "window", retryAfterMs: Number.isFinite(hint) ? hint : 60000, evidence: text.slice(0, 220) };
  }

  // 3. an oversized ask: the request does not fit, so it must shrink
  if (/request too large|exceeds|maximum context length|requested \d+/i.test(text) && /limit/i.test(text)) {
    return { kind: "oversize", evidence: text.slice(0, 220) };
  }

  // 4. a terminal refusal: this endpoint cannot serve this request
  if ([400, 401, 403, 404, 405, 422].includes(status)) {
    return { kind: "terminal", evidence: `HTTP ${status}: ${text.slice(0, 220)}` };
  }

  return { kind: "transient", evidence: `HTTP ${status}: ${text.slice(0, 220)}` };
}

/**
 * The next ask after a truncated answer.
 *
 * An answer that came back cut off is INCOMPLETE. The harness owes the rival
 * room to finish, so the ask grows — up to a ceiling. A refusal to grow is a
 * truncation, and a truncation is never counted as a wrong answer.
 *
 * @returns {{budget:number, retry:boolean}}
 */
export function nextAskAfterTruncation(budget, ceiling) {
  if (budget >= ceiling) return { budget, retry: false };
  return { budget: Math.min(ceiling, budget * 2), retry: true };
}

/**
 * The next ask after an oversized request.
 *
 * The ask does not fit, so it shrinks — the opposite of the truncation rule,
 * and for the same reason: the rival's failure must not be the harness's.
 */
export function nextAskAfterOversize(budget, floor = 64) {
  const next = Math.max(floor, Math.floor(budget / 2));
  return { budget: next, retry: next < budget };
}

/**
 * A provider's two truncation spellings are the SAME outcome.
 *
 * OpenAI-compatible routes finish with "length"; Google's native route
 * finishes with "MAX_TOKENS". Treating only the first as truncation gives the
 * other provider less room to finish and then scores its cut-off answer.
 */
export function isTruncatedFinish(reason) {
  const normalized = String(reason ?? "").trim().toLowerCase().replace(/[ -]/g, "_");
  return normalized === "length" || normalized === "max_tokens";
}

/** True when the final value is explicitly NEGATED ("not 180", "not red"). */
function finalValueIsNegated(text, index) {
  const before = text.slice(0, index).trimEnd();
  return /(?:\bnot|\bn['’]t|\brather than|\binstead of)\s*(?:(?:about|approximately|exactly|precisely|roughly)\s+)?$/i.test(before);
}

/**
 * Score a short enumerated answer (a colour, or yes/no) by its FINAL token.
 *
 * "red, not blue" is red; "not red; the answer is blue" is blue. Looking for
 * the requested word anywhere would mark both answers right for both colours.
 */
export function finalWordAnswerOk(got, gold, words) {
  const text = String(got ?? "").toLowerCase().trim();
  if (!text) return false;
  const wanted = String(gold ?? "").toLowerCase();
  const vocabulary = [...new Set(words)].map((word) => String(word).toLowerCase());
  if (!vocabulary.includes(wanted)) return false;
  const tokens = [...text.matchAll(/[a-z]+/g)].map((m) => ({ word: m[0], index: m.index }));
  const candidates = tokens.filter((token) => vocabulary.includes(token.word) && !finalValueIsNegated(text, token.index));
  if (!candidates.length) return false;
  return candidates[candidates.length - 1].word === wanted;
}

/**
 * The scoring rule for a free-text answer, shared by both live runners.
 *
 * Tolerant of FORMATTING and strict of CONTENT. Reasoning may contain many
 * numbers; the FINAL numeric value is the answer. This accepts "30 × 2 = 60"
 * and "about 60", while refusing "60 is wrong; the answer is 61", a negative
 * lookalike, and a malformed final value such as "60.60" when the gold is 60.
 * Searching for the gold anywhere would accept all three contradictions.
 *
 * @returns {boolean}
 */
export function numericAnswerOk(got, gold) {
  const text = String(got ?? "").toLowerCase().trim();
  if (!text) return false;
  const want = Number(gold);
  if (!Number.isFinite(want)) return false;
  const clean = text
    .replace(/(\d)[ \u00a0\u202f\u2009](?=\d{3}(?!\d))/g, "$1")
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  const values = [...clean.matchAll(/[-+]?\d+(?:\.\d+)?/g)]
    .filter((match) => !finalValueIsNegated(clean, match.index));
  if (!values.length) return false;
  return Math.abs(Number(values[values.length - 1][0]) - want) < 1e-9;
}

/**
 * The wait budget for ONE request.
 *
 * A window that cannot be waited out inside the budget ends the request with
 * the provider's words, rather than being retried into a refusal. Three
 * attempts at a per-minute window is enough to outlast the window itself; a
 * longer budget only turns one unreachable question into an hour of waiting.
 */
export const REQUEST_WAIT_BUDGET_MS = 3 * 60 * 1000;
export const REQUEST_WINDOW_ATTEMPTS = 3;

/**
 * The wait budget for ONE rival, across every question it is asked.
 *
 * A rival whose window never clears still has to be published — as a rival
 * that answered what it could and did not answer the rest, with the coverage
 * shown. Without a per-rival budget a single rival could hold the whole run
 * open for hours; with one, the run always finishes and the receipt always
 * says how long the harness waited.
 */
export const RIVAL_WAIT_BUDGET_MS = 12 * 60 * 1000;
