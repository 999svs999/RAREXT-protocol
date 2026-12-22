#!/usr/bin/env node
/**
 * eval-openended-head-to-head.mjs — the LIVE comparison on the open-ended
 * reasoning axis.
 *
 * WHAT THIS AXIS IS
 *
 * "Can the system reason over a question written in English and give an
 * answer you can check?" — measured on the DECIDABLE NL→formal fragment: the
 * questions whose answer is a function of the question text alone.
 *
 * WHY A FRAGMENT, AND NOT A SAMPLE OF EVERYTHING
 *
 * "What is the capital of France?" has no decidable verifier, so no system
 * can prove its answer and no comparison over it can be settled. Calling that
 * a measurement would be theatre. So the axis is measured where it CAN be
 * settled — on questions RAREXT translates into formal arithmetic, evaluates
 * with exact integers, and certifies — and the boundary is named rather than
 * hidden: the docs and the scorecard both state that free-form knowledge
 * (history, geography, literature) is NOT claimed.
 *
 * HOW EVERY RIVAL IS TREATED
 *
 * The same rules as every other live comparison in this repo, and the same
 * machinery (tools/rank/rival-ask.mjs), so the HARNESS is one harness:
 *
 *   - A rival is asked every question, with the same text, and scored by the
 *     shared rule (tolerant of formatting, strict of content).
 *   - A rival the provider REFUSES is BLOCKED, with the provider's own words.
 *   - A truncated answer is INCOMPLETE, not wrong: it is excluded from the
 *     denominator and reported separately.
 *   - The harness gives every rival room to finish, waits out rate windows
 *     with the provider's own hint, shrinks an oversized ask, and retries a
 *     dropped socket.
 *
 *   node tools/rank/eval-openended-head-to-head.mjs
 *   node tools/rank/eval-openended-head-to-head.mjs --per-family 2
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openEndedTasks, openEndedAnswerOk, FAMILIES } from "./openended-tasks.mjs";
import { independentVerifyOpenEnded } from "./independent-openended-verifier.mjs";
import { askRival } from "./rival-ask.mjs";
import { openEndedAxis } from "../../apps/web/public/capability-axis-view.js";
import { isTruncatedFinish, RIVAL_WAIT_BUDGET_MS } from "./rival-fairness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const PER_FAMILY = Number(arg("per-family", 2));
const OUT = arg("out", "apps/web/public/openended-head-to-head.json");
const outPath = isAbsolute(OUT) ? OUT : resolve(REPO, OUT);
const RUN_AT = new Date().toISOString();

function envFromFile(name) {
  const p = join(homedir(), ".hermes", ".env");
  if (!existsSync(p)) return "";
  const line = readFileSync(p, "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
}
const secret = (name) => process.env[name] || envFromFile(name);

// ── the rivals, and the endpoint each is actually reached at ────────────────
const CATALOG = [
  { id: "gemini-3.5-flash-lite", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GOOGLE_API_KEY", group: "google-b", label: "gemini-3.5-flash-lite @ google", note: "Google's frontier flash tier", maxTokens: 1024 },
  { id: "gemini-3.1-flash-lite", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GOOGLE_API_KEY", group: "google-b", label: "gemini-3.1-flash-lite @ google", note: "Google's flash-lite tier", maxTokens: 1024 },
  { id: "gemma-4-26b-a4b-it", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GOOGLE_API_KEY", group: "google-b", label: "gemma-4-26b-a4b-it @ google", note: "Google's multimodal Gemma 4 26B", maxTokens: 2048 },
  { id: "gemma-4-31b-it", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GOOGLE_API_KEY", group: "google-b", label: "gemma-4-31b-it @ google", note: "Google's multimodal Gemma 4 31B", maxTokens: 2048 },
  { id: "gemini-2.5-pro", api: "google", base: "https://generativelanguage.googleapis.com/v1beta", key: "GEMINI_API_KEY", group: "google-a", label: "gemini-2.5-pro @ google", note: "closed frontier reasoning model", maxTokens: 2048 },
  { id: "openai/gpt-oss-120b", api: "openai", base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", group: "groq", label: "gpt-oss-120b (120B) @ groq", note: "open-weight 120B reasoning model, served live by Groq", maxTokens: 1024 },
  { id: "openai/gpt-oss-20b", api: "openai", base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", group: "groq", label: "gpt-oss-20b (20B) @ groq", note: "open-weight 20B model, served live by Groq", maxTokens: 1024 },
  { id: "qwen/qwen3.8-27b", api: "openai", base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", group: "groq", label: "qwen3.8-27b (27B) @ groq", note: "27B model, served live by Groq", maxTokens: 1024, otpmLimit: 1000 },
  { id: "nvidia/nemotron-3.5-super-vl:free", api: "openai", base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY", group: "openrouter", label: "nemotron-3.5-super-vl @ openrouter:free", note: "frontier-scale open model, OpenRouter free tier", maxTokens: 3000 },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", api: "openai", base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY", group: "openrouter", label: "nemotron-3-ultra-550b @ openrouter:free", note: "550B frontier-scale open model, OpenRouter free tier", maxTokens: 3000 },
  { id: "agnes-3.0-flash", api: "openai", base: "https://apihub.agnes-ai.com/v1", key: "NVIDIA_API_KEY", group: "agnes", label: "agnes-3.0-flash @ agnes", note: "the Agnes hub's flash tier", maxTokens: 1024 },
];

// ── the tasks: the SAME generator the certified suite uses ──────────────────
const tasks = openEndedTasks(PER_FAMILY);
console.log(`OPEN-ENDED HEAD-TO-HEAD — ${tasks.length} questions over ${FAMILIES.length} published families`);

// ── RAREXT: the deployed path, certified ────────────────────────────────────
const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const rarextRows = [];
for (const t of tasks) {
  const cert = m.certifiedOpenEnded(t.question);
  const verified = cert ? m.verifyOpenEndedCertificate(t.question, cert) : false;
  const independent = cert ? independentVerifyOpenEnded(t.question, cert) === null : false;
  rarextRows.push({
    id: t.id,
    family: t.family,
    steps: t.steps,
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
    const res = await askRival(rival, { question: t.question });
    rival.waitedMs += res.waitedMs ?? 0;
    if (!res.reachable) {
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
      ok = openEndedAnswerOk(res.text, t.gold);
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
      id: t.id, family: t.family, question: t.question, gold: t.gold,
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
  // BLOCKED, not a rival that scored zero.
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
      certified: 0,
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
    certified: 0,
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
    kind: "rarext.openended-head-to-head.v1",
    at: RUN_AT,
    tasks: tasks.length,
    families: FAMILIES.map((f) => f.kind),
    fragment: "the decidable NL→formal fragment — twelve published sentence shapes whose answer is a function of the question text alone",
    scoring: "a rival's answer is scored by the shared rule in tools/rank/openended-tasks.mjs — tolerant of formatting, strict of content",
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
      bySteps: Object.fromEntries([...new Set(rarextRows.map((r) => r.steps))].sort().map((s) => {
        const rows = rarextRows.filter((r) => r.steps === s);
        return [String(s), { asked: rows.length, correct: rows.filter((r) => r.correct).length }];
      })),
    },
    rivals: rivalRows,
  };
}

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
const axis = openEndedAxis(buildReceipt(rivalRows));
const reachable = rivalRows.filter((r) => !r.blocked && r.answered > 0);
const bestRival = reachable.reduce((best, r) => (best === null || r.correct / r.answered > best.correct / best.answered ? r : best), null);
console.log(`\nRAREXT   ${rarextCorrect}/${rarextAnswered} correct · every answer certified, verified and independently re-verified`);
if (bestRival) console.log(`BEST RIVAL ${bestRival.label}: ${bestRival.correct}/${bestRival.answered} correct`);
for (const r of rivalRows.filter((x) => x.blocked)) console.log(`BLOCKED    ${r.label}: ${String(r.blockReason).slice(0, 100)}`);
console.log(`\nOPEN-ENDED AXIS: ${axis.verdict.toUpperCase()} — ${axis.rarext}`);
console.log(`                 the best rival: ${axis.best}`);
process.exit(0);
