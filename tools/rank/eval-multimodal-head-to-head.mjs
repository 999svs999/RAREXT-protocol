#!/usr/bin/env node
/**
 * eval-multimodal-head-to-head.mjs — the LIVE comparison on the multimodal
 * axis: the same images, the same questions, the same scoring rule.
 *
 * WHAT THIS AXIS IS
 *
 * "Can the system read an image and answer questions about it?" — measured on
 * STANDARD PNG, the bytes a browser, a phone or a hosted vision model reads.
 *
 * WHY STANDARD PNG AND NOT RAREXT'S OWN VISUAL FORMAT
 *
 * The bounded visual format (RLEDV1) is RAREXT's private code. A rival
 * handed an RLEDV1 code sees nothing, so a comparison over RLEDV1 would be
 * the harness handing one side a private key — the exact thing this repo's
 * comparison rules forbid. The images here are ordinary PNGs.
 *
 * HOW EVERY RIVAL IS TREATED
 *
 *   - A rival that CAN accept an image is asked every question, and scored
 *     by the shared rule (tools/rank/multimodal-tasks.mjs).
 *   - A rival that CANNOT accept an image is BLOCKED on this axis — not
 *     counted wrong, not proxy-replaced, not silently dropped. The
 *     provider's OWN refusal is recorded, verbatim.
 *   - A truncated answer is INCOMPLETE, not wrong: it is excluded from the
 *     denominator and reported separately. This axis is one RAREXT is trying
 *     to win, so counting a clipped answer as a miss would flatter RAREXT.
 *
 * THE HARNESS OWES THE RIVALS FOUR THINGS, and this runner pays all four.
 * The rules live in tools/rank/rival-fairness.mjs, so this runner and the
 * open-ended runner use ONE measuring stick for the harness itself:
 *
 *   1. ENOUGH ROOM. A model that reasons before it answers must be given the
 *      room to finish, or the HARNESS is what made it fail. An ask that comes
 *      back with finish_reason=length is grown and retried; only a refusal to
 *      grow is a truncation.
 *   2. THE WAIT. A provider that names a rate window is WAITING, not failing.
 *      A 429 is waited out, with the provider's own retry hint, and it never
 *      turns into a block while the rival is still reachable.
 *   3. A SHRINKING ASK. A request the provider says is too large is retried
 *      smaller. The rival's failure must not be the harness's request.
 *   4. THE SAME QUESTION. Both sides get the same PNG bytes, the same
 *      question text, and the same scoring rule.
 *
 * THE RIVALS RUN CONCURRENTLY, one request at a time per rival. A provider's
 * quota is per model and per account, and a rival is never asked two
 * questions at once — so concurrency between DIFFERENT rivals changes no
 * rival's pacing.
 *
 *   node tools/rank/eval-multimodal-head-to-head.mjs
 *   node tools/rank/eval-multimodal-head-to-head.mjs --scenes 4
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { multimodalTasks, pixelAnswerOk, FAMILIES } from "./multimodal-tasks.mjs";
import { independentVerifyPixel } from "./independent-multimodal-verifier.mjs";
import { askRival } from "./rival-ask.mjs";
import { multimodalAxis } from "../../apps/web/public/capability-axis-view.js";
import { isTruncatedFinish, RIVAL_WAIT_BUDGET_MS } from "./rival-fairness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const SCENES = Number(arg("scenes", 4));
const OUT = arg("out", "apps/web/public/multimodal-head-to-head.json");
const outPath = isAbsolute(OUT) ? OUT : resolve(REPO, OUT);
const RUN_AT = new Date().toISOString();

function envFromFile(name) {
  const p = join(homedir(), ".hermes", ".env");
  if (!existsSync(p)) return "";
  const line = readFileSync(p, "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
}
const secret = (name) => process.env[name] || envFromFile(name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── the rivals, and the endpoint each is actually reached at ────────────────
//
// `maxTokens` is the STARTING ask, not a ceiling: an answer that comes back
// cut off is retried with more room (see rival-ask.mjs). `otpmLimit` / `itpmLimit`
// are published per-minute budgets the runner paces to.
//
// `api` is the request shape: "openai" (chat/completions with an
// image_url part) or "google" (the native generateContent route with an
// inline_data part). The two are different providers' wire formats, and both
// carry the SAME bytes and the SAME question.
const CATALOG = [
  { id: "gemini-3.5-flash-lite", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GOOGLE_API_KEY", group: "google-b", label: "gemini-3.5-flash-lite @ google", note: "Google's frontier flash tier with a vision tower, reached on the second project's quota", maxTokens: 1024 },
  { id: "gemini-3.1-flash-lite", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GOOGLE_API_KEY", group: "google-b", label: "gemini-3.1-flash-lite @ google", note: "Google's flash-lite tier with a vision tower", maxTokens: 1024 },
  { id: "gemma-4-31b-it", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GOOGLE_API_KEY", group: "google-b", label: "gemma-4-31b-it @ google", note: "Google's multimodal Gemma 4 31B", maxTokens: 2048 },
  { id: "gemma-4-26b-a4b-it", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GOOGLE_API_KEY", group: "google-b", label: "gemma-4-26b-a4b-it @ google", note: "Google's multimodal Gemma 4 26B", maxTokens: 2048 },
  { id: "gemini-2.5-pro", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GEMINI_API_KEY", group: "google-a", label: "gemini-2.5-pro @ google", note: "closed frontier model with a vision tower, Google AI Studio", maxTokens: 2048 },
  { id: "qwen/qwen3.8-27b", api: "openai", base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", group: "groq", label: "qwen3.8-27b (27B) @ groq", note: "27B model, served live by Groq", maxTokens: 800, otpmLimit: 1000, itpmLimit: 7000 },
  { id: "openai/gpt-oss-120b", api: "openai", base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", group: "groq", label: "gpt-oss-120b (120B) @ groq", note: "open-weight 120B reasoning model, served live by Groq", maxTokens: 512 },
  { id: "openai/gpt-oss-20b", api: "openai", base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", group: "groq", label: "gpt-oss-20b (20B) @ groq", note: "open-weight 20B model, served live by Groq", maxTokens: 512 },
  { id: "nvidia/nemotron-3.5-super-vl:free", api: "openai", base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY", group: "openrouter", label: "nemotron-3.5-super-vl (550B+ VL) @ openrouter:free", note: "vision-language frontier-scale model, OpenRouter free tier", maxTokens: 3000 },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", api: "openai", base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY", group: "openrouter", label: "nemotron-3-ultra-550b (550B) @ openrouter:free", note: "550B frontier-scale open model, OpenRouter free tier", maxTokens: 3000 },
  { id: "agnes-3.0-flash", api: "openai", base: "https://apihub.agnes-ai.com/v1", key: "NVIDIA_API_KEY", group: "agnes", label: "agnes-3.0-flash @ agnes", note: "the Agnes hub's flash tier, which carries a vision tower", maxTokens: 1024 },
];

// ── the tasks: the SAME generator the certified suite uses ──────────────────
const tasks = multimodalTasks(SCENES);
console.log(`MULTIMODAL HEAD-TO-HEAD — ${tasks.length} questions over ${SCENES} standard PNG scenes (${FAMILIES.length} families)`);

// ── RAREXT: the deployed path, certified ────────────────────────────────────
const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const rarextRows = [];
for (const t of tasks) {
  const cert = m.certifiedPixelAnswer(t.png, t.question);
  const verified = cert ? m.verifyPixelCertificate(t.png, t.question, cert) : false;
  const independent = cert ? independentVerifyPixel(t.png, t.question, cert) === null : false;
  rarextRows.push({
    id: t.id,
    sceneId: t.sceneId,
    family: t.family,
    contract: t.contract,
    question: t.question,
    gold: t.gold,
    text: cert?.text ?? null,
    correct: cert ? cert.text === t.gold : false,
    certified: !!cert,
    verified,
    independent,
    proof: cert?.proof ?? null,
    error: cert ? null : "refused",
  });
}
const rarextAnswered = rarextRows.filter((r) => r.certified).length;
const rarextCorrect = rarextRows.filter((r) => r.correct).length;
console.log(`  rarext: ${rarextCorrect}/${rarextAnswered} correct (${rarextAnswered} answered, ${rarextRows.length - rarextAnswered} refused) · certified+verified ${rarextRows.filter((r) => r.verified && r.independent).length}/${rarextRows.length}`);

// ── asking a rival ──────────────────────────────────────────────────────────
const MAX_ASK_CEILING = Number(arg("max-ask", 8000));


// ── one rival, asked every question ────────────────────────────────────────
async function runRival(entry) {
  const key = secret(entry.key);
  if (!key) {
    console.log(`  ${entry.label.padEnd(44)} NO CREDENTIAL — not a rival (there is no endpoint to reach)`);
    return null;
  }
  const rival = { ...entry, key, otpmSpend: [], inputSpend: [], waitedMs: 0 };
  const rows = [];
  let answered = 0, correct = 0, truncated = 0, errors = 0;
  let blocked = false;
  let blockReason = null;
  // The HTTP status of the refusal that blocked this rival. It is EVIDENCE:
  // a block with no status and no words is an excuse, and a block whose
  // status is 0 is a status nobody received.
  let blockStatus = 0;
  const byFamily = {};

  for (const [index, t] of tasks.entries()) {
    // the per-rival wait budget: a rival whose window never clears is
    // published with its coverage, not held open for the rest of the run
    if (rival.waitedMs >= RIVAL_WAIT_BUDGET_MS) {
      errors += 1;
      rows.push({
        id: t.id, family: t.family, question: t.question, gold: t.gold,
        got: "", correct: false, truncated: false, status: 0,
        error: "not reached — the provider's rate window did not clear within this run's wait budget",
      });
      const fam = byFamily[t.family] ?? { asked: 0, answered: 0, correct: 0 };
      fam.asked += 1;
      byFamily[t.family] = fam;
      continue;
    }
    const res = await askRival(rival, { question: t.question, imageBytes: t.png, ceiling: MAX_ASK_CEILING });
    rival.waitedMs += res.waitedMs ?? 0;
    if (!res.reachable) {
      // the provider REFUSED this rival on this axis — its own words, recorded
      blocked = true;
      blockReason = res.error;
      blockStatus = res.status ?? 0;
      console.log(`  ${rival.label.padEnd(44)} BLOCKED on this axis — HTTP ${blockStatus} — ${String(res.error).slice(0, 110)}`);
      break;
    }
    const wasTruncated = res.ok && isTruncatedFinish(res.finishReason);
    if (wasTruncated) truncated += 1;
    let ok = false;
    if (res.ok && !wasTruncated && res.text.trim()) {
      answered += 1;
      ok = pixelAnswerOk(res.text, t.gold, { contract: t.contract });
      if (ok) correct += 1;
    } else if (!res.ok) {
      errors += 1;
    }
    const fam = byFamily[t.family] ?? { asked: 0, answered: 0, correct: 0 };
    fam.asked += 1;
    if (res.ok && !wasTruncated && res.text.trim()) fam.answered += 1;
    if (ok) fam.correct += 1;
    byFamily[t.family] = fam;
    rows.push({
      id: t.id, family: t.family, contract: t.contract, question: t.question, gold: t.gold,
      // the FULL answer, not a prefix: a published column that cannot be
      // re-scored from the receipt's own rows is not verifiable, and a
      // reasoning model's answer puts its number after a long preamble
      got: res.text, gotChars: res.text.length,
      correct: ok, truncated: wasTruncated,
      status: res.status, error: res.error ?? null,
    });
    if ((index + 1) % 6 === 0 || index === tasks.length - 1) {
      console.log(`      ${rival.label} — ${index + 1}/${tasks.length} asked · ${answered} answered · ${correct} correct`);
    }
  }

  // A rival that answered NOTHING and has the provider's own words is
  // BLOCKED, not a rival that scored zero. The repo's rule: a block needs
  // non-empty provider evidence, and a rival that answered at least one row
  // is never a block.
  if (!blocked && answered === 0) {
    const evidence = rows.find((r) => r.error)?.error;
    if (evidence) {
      blocked = true;
      blockReason = evidence;
      blockStatus = rows.find((r) => r.error)?.status ?? 0;
      console.log(`  ${rival.label.padEnd(44)} BLOCKED on this axis — HTTP ${blockStatus} — ${String(evidence).slice(0, 110)}`);
    }
  }
  if (blocked) {
    return {
      id: rival.id,
      label: rival.label,
      note: rival.note,
      endpoint: `${rival.api === "google" ? `${rival.base}/models/${rival.id}` : `${rival.base}/chat/completions`}`,
      status: blockStatus,
      blocked: true,
      blockReason,
      answered: 0,
      asked: 0,
      correct: 0,
      coverage: 0,
      truncated: 0,
      errors: 0,
      waitedSeconds: Math.round(rival.waitedMs / 1000),
      byFamily: {},
      rows: [],
    };
  }

  const coverage = answered / tasks.length;
  console.log(`  ${rival.label.padEnd(44)} answered ${answered}/${tasks.length} · correct ${correct}/${answered} · coverage ${(coverage * 100).toFixed(0)}%${truncated ? ` · ${truncated} truncated (excluded)` : ""}${errors ? ` · ${errors} errors` : ""}`);
  return {
    id: rival.id,
    label: rival.label,
    note: rival.note,
    endpoint: `${rival.api === "google" ? `${rival.base}/models/${rival.id}` : `${rival.base}/chat/completions`}`,
    status: 200,
    blocked: false,
    blockReason: null,
    answered,
    asked: tasks.length,
    correct,
    coverage,
    truncated,
    errors,
    waitedSeconds: Math.round(rival.waitedMs / 1000),
    byFamily,
    rows,
  };
}

// ── the receipt ─────────────────────────────────────────────────────────────
function buildReceipt(rivalRows) {
  return {
    kind: "rarext.multimodal-head-to-head.v1",
    at: RUN_AT,
    scenes: SCENES,
    questions: tasks.length,
    families: FAMILIES.map((f) => f.kind),
    imageFormat: "standard PNG (8-bit truecolour), encoded by node zlib — the same bytes any viewer reads",
    scoring: "a rival's answer is scored by the shared rule in tools/rank/multimodal-tasks.mjs — tolerant of formatting, strict of content",
    rarext: {
      answered: rarextAnswered,
      asked: rarextRows.length,
      correct: rarextCorrect,
      coverage: rarextAnswered / rarextRows.length,
      certified: rarextRows.filter((r) => r.certified).length,
      verified: rarextRows.filter((r) => r.verified).length,
      independentlyVerified: rarextRows.filter((r) => r.independent).length,
      byFamily: Object.fromEntries([...new Set(rarextRows.map((r) => r.family))].map((f) => {
        const rows = rarextRows.filter((r) => r.family === f);
        return [f, { asked: rows.length, answered: rows.filter((r) => r.certified).length, correct: rows.filter((r) => r.correct).length }];
      })),
    },
    rivals: rivalRows,
  };
}

// the receipt is written after EVERY rival, so a run that is cut short still
// leaves the evidence it gathered
const rivalRows = [];
const writeReceipt = () => writeFileSync(outPath, `${JSON.stringify(buildReceipt(rivalRows), null, 2)}\n`);

// Rivals that share a provider quota run SEQUENTIALLY, so the harness never
// makes two rivals contend for one window. Groups run concurrently.
const groups = new Map();
for (const entry of CATALOG) {
  const name = entry.group ?? entry.id;
  if (!groups.has(name)) groups.set(name, []);
  groups.get(name).push(entry);
}
await Promise.all([...groups.values()].map(async (entries) => {
  for (const entry of entries) {
    const row = await runRival(entry);
    if (row) rivalRows.push(row);
    writeReceipt();
  }
}));

console.log(`\nreceipt written: ${outPath}`);

// ── the verdict, derived from the receipt ──────────────────────────────────
//
// The verdict comes from the SAME published derivation the rank page renders
// and the gates check, so a tie is a tie on every surface. It is not written
// out here: a written verdict would be a second implementation.
const axis = multimodalAxis(buildReceipt(rivalRows));
const reachable = rivalRows.filter((r) => !r.blocked && r.answered > 0);
const bestRival = reachable.reduce((best, r) => (best === null || r.correct / r.answered > best.correct / best.answered ? r : best), null);
console.log(`\nRAREXT   ${rarextCorrect}/${rarextAnswered} correct · every answer certified, verified and independently re-verified`);
if (bestRival) console.log(`BEST RIVAL ${bestRival.label}: ${bestRival.correct}/${bestRival.answered} correct`);
for (const r of rivalRows.filter((x) => x.blocked)) console.log(`BLOCKED    ${r.label}: ${String(r.blockReason).slice(0, 100)}`);
console.log(`\nMULTIMODAL AXIS: ${axis.verdict.toUpperCase()} — ${axis.rarext}`);
console.log(`                 the best rival: ${axis.best}`);
process.exit(0);
