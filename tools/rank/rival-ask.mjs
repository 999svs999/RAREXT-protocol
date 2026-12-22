#!/usr/bin/env node
/**
 * rival-ask.mjs — the ONE way this repo asks a rival a question.
 *
 * WHY A SHARED MODULE
 *
 * Two live runners exist — the multimodal comparison and the open-ended
 * reasoning comparison. If each carried its own copy of "how do I ask a
 * provider, and what counts as a refusal", they would be two measuring
 * sticks for the HARNESS itself, and a difference between the two receipts
 * could be a difference in the harness rather than in the systems.
 *
 * So the machinery lives here. The RULES it implements live in
 * `rival-fairness.mjs`.
 *
 * WHAT THE HARNESS OWES A RIVAL
 *
 *   1. ENOUGH ROOM. A model that reasons before it answers must be given the
 *      room to finish, or the HARNESS is what made it fail. An ask that comes
 *      back with finish_reason=length is grown and retried; only a refusal to
 *      grow is a truncation, and a truncation is never counted as a miss.
 *   2. THE WAIT. A provider that names a rate window is WAITING, not failing.
 *      A 429 is waited out with the provider's own retry hint. A window that
 *      refills tomorrow is a block, with the provider's words.
 *   3. A SHRINKING ASK. A request the provider says is too large is retried
 *      smaller.
 *   4. A RETRY ON TRANSPORT. A dropped socket is not the rival failing.
 *   5. THE PACE. The rival is not asked faster than its published per-minute
 *      OUTPUT budget, and not faster than its published INPUT budget once
 *      the provider has told the harness what an image costs.
 */
import { outputBudgetWait, MAX_WAIT_MS } from "./frontier-pacing.mjs";
import {
  classifyProviderError,
  isTruncatedFinish,
  nextAskAfterTruncation,
  nextAskAfterOversize,
  REQUEST_WAIT_BUDGET_MS,
  REQUEST_WINDOW_ATTEMPTS,
} from "./rival-fairness.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The request body and URL, in the provider's own wire format.
 *
 * `api` is "openai" (chat/completions with an image_url part) or "google"
 * (the native generateContent route with an inline_data part). The two are
 * different providers' wire formats, and both carry the SAME bytes and the
 * SAME question.
 */
export function buildRequest(rival, { question, imageBytes, budget }) {
  const hasImage = !!imageBytes;
  if (rival.api === "google") {
    const parts = [{ text: question }];
    if (hasImage) {
      parts.push({ inline_data: { mime_type: "image/png", data: Buffer.from(imageBytes).toString("base64") } });
    }
    return {
      url: `${rival.base}/models/${rival.id}:generateContent`,
      body: {
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0, maxOutputTokens: budget },
      },
    };
  }
  const content = hasImage
    ? [
      { type: "text", text: question },
      { type: "image_url", image_url: { url: `data:image/png;base64,${Buffer.from(imageBytes).toString("base64")}` } },
    ]
    : question;
  return {
    url: `${rival.base}/chat/completions`,
    body: {
      model: rival.id,
      messages: [{ role: "user", content }],
      temperature: 0,
      max_tokens: budget,
    },
  };
}

/** The answer, the finish reason and the token usage, in the provider's shape. */
export function readAnswer(body) {
  if (body?.choices?.[0]) {
    const choice = body.choices[0];
    return {
      text: String(choice.message?.content ?? ""),
      finishReason: choice.finish_reason ?? null,
      completionTokens: body.usage?.completion_tokens ?? 0,
      promptTokens: body.usage?.prompt_tokens ?? 0,
    };
  }
  if (body?.candidates?.[0]) {
    const candidate = body.candidates[0];
    const text = (candidate.content?.parts ?? []).map((p) => p.text ?? "").join("");
    return {
      text,
      finishReason: candidate.finishReason ?? null,
      // Thoughts are output too: omitting them lets the harness out-pace the
      // very output window it is supposed to respect.
      completionTokens: (body.usageMetadata?.candidatesTokenCount ?? 0) + (body.usageMetadata?.thoughtsTokenCount ?? 0),
      promptTokens: body.usageMetadata?.promptTokenCount ?? 0,
    };
  }
  return { text: "", finishReason: null, completionTokens: 0, promptTokens: 0 };
}

/**
 * One request against a rival.
 *
 * @returns {Promise<{ok:boolean, reachable:boolean, status:number, text:string,
 *   error:string|null, finishReason:string|null, produced:number, waits:number,
 *   waitedMs:number}>}
 *   `reachable: false` means the provider REFUSED this rival outright — its
 *   words are in `error`, and the rival is blocked on this axis.
 */
export async function askRival(rival, { question, imageBytes = null, maxTokens, ceiling = 8000 }) {
  let budget = maxTokens ?? rival.maxTokens ?? 800;
  let produced = 0;
  let waits = 0;
  let windowAttempts = 0;
  let waitedMs = 0;
  let failures = 0;
  // the rolling windows belong to the RIVAL, not to one request: the
  // provider's minute does not reset between questions
  const spend = rival.otpmSpend;
  const inputSpend = rival.inputSpend;
  for (;;) {
    // pace to the model's published OUTPUT budget: wait only when the tokens
    // actually produced have reached it (the measured provider rule)
    const { waitMs } = outputBudgetWait(spend, rival.otpmLimit ?? Infinity, Date.now());
    if (waitMs > 0 && waitedMs + waitMs <= REQUEST_WAIT_BUDGET_MS) {
      waitedMs += waitMs;
      waits += 1;
      await sleep(waitMs);
    }
    // pace to the rival's published INPUT budget as well. An image payload's
    // input cost is known only after the provider has counted it, so the
    // cost of the LAST request is what is paced against — which is exactly
    // the rule that keeps the harness from provoking a window in the first
    // place. Over-pacing a rival is a handicap too.
    if (rival.itpmLimit) {
      const last = inputSpend[inputSpend.length - 1];
      if (last) {
        const input = outputBudgetWait(inputSpend, rival.itpmLimit, Date.now());
        if (input.waitMs > 0 && waitedMs + input.waitMs <= REQUEST_WAIT_BUDGET_MS) {
          waitedMs += input.waitMs;
          waits += 1;
          await sleep(input.waitMs);
        }
      }
    }
    try {
      const { url, body } = buildRequest(rival, { question, imageBytes, budget });
      // the two wire formats carry their credentials differently: Google's
      // native route takes its key in its own header, the OpenAI-compatible
      // routes take a bearer token
      const headers = rival.api === "google"
        ? { "content-type": "application/json", "x-goog-api-key": rival.key }
        : { "content-type": "application/json", authorization: `Bearer ${rival.key}` };
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      });
      const resHeaders = Object.fromEntries(res.headers.entries());
      const raw = await res.text();
      if (!res.ok) {
        const verdict = classifyProviderError(res.status, raw, resHeaders);
        if (verdict.kind === "terminal" || verdict.kind === "daily-window") {
          return {
            ok: false, reachable: false, status: res.status, text: "",
            error: verdict.evidence ?? `HTTP ${res.status}`, finishReason: null, produced, waits, waitedMs,
          };
        }
        if (verdict.kind === "oversize") {
          const next = nextAskAfterOversize(budget);
          if (next.retry) {
            budget = next.budget;
            waits += 1;
            await sleep(300);
            continue;
          }
          return { ok: false, reachable: true, status: res.status, text: "", error: verdict.evidence, finishReason: null, produced, waits, waitedMs };
        }
        // a WINDOW: wait it out with the provider's own hint
        if (verdict.kind === "window") {
          // Only WINDOW waits consume the window-attempt budget. Growing a
          // truncated answer or pacing a previous request must not make the
          // next provider window look like the rival's third refusal.
          if (windowAttempts >= REQUEST_WINDOW_ATTEMPTS || waitedMs >= REQUEST_WAIT_BUDGET_MS) {
            return {
              ok: false, reachable: true, status: res.status, text: "",
              error: `${verdict.evidence ?? `HTTP ${res.status}`} — waited ${Math.round(waitedMs / 1000)}s for the window and it did not clear`,
              finishReason: null, produced, waits, waitedMs,
            };
          }
          const hint = Number.isFinite(verdict.retryAfterMs) ? verdict.retryAfterMs : 20000;
          const wait = Math.max(1000, Math.min(MAX_WAIT_MS, hint));
          waitedMs += wait;
          waits += 1;
          windowAttempts += 1;
          console.log(`      ${rival.label} — window; waiting ${Math.ceil(wait / 1000)}s for it to refill`);
          await sleep(wait);
          continue;
        }
        // transient
        failures += 1;
        if (failures < 4 && waitedMs < REQUEST_WAIT_BUDGET_MS) {
          waitedMs += 5000;
          await sleep(5000);
          continue;
        }
        return { ok: false, reachable: true, status: res.status, text: "", error: verdict.evidence ?? `HTTP ${res.status}`, finishReason: null, produced, waits, waitedMs };
      }
      const parsed = JSON.parse(raw);
      const { text, finishReason, completionTokens, promptTokens } = readAnswer(parsed);
      produced += completionTokens;
      spend.push({ at: Date.now(), tokens: completionTokens });
      if (promptTokens) inputSpend.push({ at: Date.now(), tokens: promptTokens });
      // An answer cut off at the ceiling is INCOMPLETE: give it more room.
      if (isTruncatedFinish(finishReason) && budget < ceiling) {
        const next = nextAskAfterTruncation(budget, ceiling);
        if (next.retry) {
          budget = next.budget;
          waits += 1;
          await sleep(300);
          continue;
        }
      }
      return { ok: true, reachable: true, status: res.status, text, error: null, finishReason, produced, waits, waitedMs, headers: resHeaders };
    } catch (error) {
      // a transport failure is transient; it is not the rival failing
      failures += 1;
      if (failures < 4 && waitedMs < REQUEST_WAIT_BUDGET_MS) {
        waitedMs += 5000;
        await sleep(5000);
        continue;
      }
      return { ok: false, reachable: true, status: 0, text: "", error: String(error?.message ?? error).slice(0, 220), finishReason: null, produced, waits, waitedMs };
    }
  }
}
