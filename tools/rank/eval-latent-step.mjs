#!/usr/bin/env node
/**
 * eval-latent-step.mjs — measure CERTIFIED LATENT-STEP MACHINES.
 *
 * A machine declares three integer registers and a program with at most one
 * `repeat N` block; questions ask about latent states the prompt does not
 * contain. On a 3,000,000,000,002-step machine the proof commits to the
 * loop's cycle witness, not to every step. This suite measures:
 *
 *   1. every family on generated machines (certified, gold-exact, page
 *      verified, independently re-verified, contract-checked),
 *   2. the 3,000,000,000,002-step scale machine: every answer certified from
 *      a small loop witness; total steps / committed steps is recorded,
 *   3. mutations rejected by BOTH implementations,
 *   4. malformed, out-of-fragment and cross-shape inputs refused by both,
 *   5. the model-alone control on the same prompts.
 *
 *   node tools/rank/eval-latent-step.mjs
 *   node tools/rank/eval-latent-step.mjs --no-neural
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = resolve(REPO, arg("out", "tools/rank/latent-step.json"));

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const gen = await import(pathToFileURL(join(HERE, "latent-step-tasks.mjs")).href);
const ind = await import(pathToFileURL(join(HERE, "independent-latent-step-verifier.mjs")).href);

let failures = 0;
const fail = (message) => { failures += 1; console.log(`  [FAIL] ${message}`); };
const ok = (message) => console.log(`  [ok] ${message}`);

const suite = gen.latentStepTasks(5);
const scale = gen.latentStepScaleTasks();
const all = [...suite, ...scale];
const hugeTasks = suite.filter((task) => task.repeatCount >= 1000000000);
const maxTotalSteps = Math.max(...all.map((task) => task.totalSteps));

console.log(`\nCERTIFIED LATENT-STEP MACHINES — ${suite.length} questions over ${gen.FAMILIES.length} families`);
console.log(`SCALE — ${scale[0].totalSteps.toLocaleString("en-US")} total steps per machine (repeat ${scale[0].repeatCount.toLocaleString("en-US")} × ${scale[0].bodyLength} ops + prefix/suffix), loop witness ${scale[0].loop.boundaries} boundaries`);

// ── 1. shipped module, page verifier, independent implementation ───────────
const byFamily = new Map();
let certified = 0, goldMatched = 0, pageVerified = 0, independentVerified = 0, scoredCorrect = 0;
for (const task of all) {
  const slot = byFamily.get(task.family) ?? { n: 0, ok: 0 };
  slot.n += 1;
  byFamily.set(task.family, slot);
  const cert = m.certifiedLatentStep(task.prompt);
  if (!cert) { fail(`${task.id}: the shipped layer refused its own machine`); continue; }
  if (cert.text !== task.gold) { fail(`${task.id}: answered ${JSON.stringify(cert.text)}, gold ${JSON.stringify(task.gold)}`); continue; }
  goldMatched += 1;
  if (!gen.latentStepAnswerOk(cert.text, task.gold)) fail(`${task.id}: its answer failed its own contract`);
  else scoredCorrect += 1;
  if (!m.verifyLatentStepCertificate(task.prompt, cert)) { fail(`${task.id}: the page refused its own certificate`); continue; }
  pageVerified += 1;
  const why = ind.independentVerifyLatentStep(task.prompt, cert);
  if (why === null) independentVerified += 1;
  else { fail(`${task.id}: the independent verifier refused — ${why}`); continue; }
  if (ind.independentLatentStepAnswer(task.prompt) !== task.gold) {
    fail(`${task.id}: the independent implementation derived a different answer`);
    continue;
  }
  certified += 1;
  slot.ok += 1;
}
if (certified === all.length) ok(`${certified}/${all.length} certified-correct against independently computed golds`);
if (goldMatched === all.length) ok(`${goldMatched}/${all.length} answers equal the generator's gold`);
if (scoredCorrect === all.length) ok(`${scoredCorrect}/${all.length} answers pass the published scoring contract`);
if (pageVerified === all.length) ok(`${pageVerified}/${all.length} certificates verify on the page`);
if (independentVerified === all.length) ok(`${independentVerified}/${all.length} certificates re-verify under the second implementation`);
if (byFamily.size === gen.FAMILIES.length) {
  ok(`every family is exercised: ${byFamily.size}/${gen.FAMILIES.length} — ${[...byFamily.entries()].map(([k, v]) => `${k} ${v.ok}/${v.n}`).join(" · ")}`);
} else fail(`only ${byFamily.size}/${gen.FAMILIES.length} families were exercised`);

// ── 2. depth: the proof commits to the machine and its loop witness ────────
let committedScale = 0;
const scaleSummary = [];
{
  let witnessOk = 0;
  for (const task of scale) {
    const cert = m.certifiedLatentStep(task.prompt);
    if (!cert) continue;
    const proof = cert.proof;
    const opText = (op) => (op.op === "set" ? `set ${op.a} ${op.value}` : op.b ? `${op.op} ${op.a} ${op.b}` : `${op.op} ${op.a}`);
    const parsed = m.parseLatentStepPrompt(task.prompt);
    const operandsMatch = parsed !== null
      && JSON.stringify(proof.initial) === JSON.stringify(parsed.initial)
      && JSON.stringify(proof.prefix) === JSON.stringify(parsed.prefix.map(opText))
      && JSON.stringify(proof.repeat) === JSON.stringify({
        count: parsed.repeat.count,
        body: parsed.repeat.body.map(opText),
      })
      && JSON.stringify(proof.suffix) === JSON.stringify(parsed.suffix.map(opText));
    const loopOk = proof.loop !== null
      && proof.loop.mu === 2 && proof.loop.lambda === 1
      && proof.loop.boundaries.length === 4
      && proof.loop.boundaries[3].x === proof.loop.boundaries[2].x
      && proof.loop.boundaries[3].y === proof.loop.boundaries[2].y
      && proof.loop.boundaries[3].z === proof.loop.boundaries[2].z;
    const traceOk = proof.trace.prefix.length === task.prefixLength
      && proof.trace.suffix.length === task.suffixLength;
    if (operandsMatch && loopOk && traceOk) witnessOk += 1;
    else fail(`${task.id}: scale certificate does not commit to operands or the cycle witness`);
    const committed = task.prefixLength + proof.loop.boundaries.length + task.suffixLength;
    committedScale = Math.max(committedScale, committed);
    scaleSummary.push({ id: task.id, gold: task.gold, committed });
  }
  if (witnessOk === scale.length) {
    ok(`${witnessOk}/${scale.length} scale proofs commit to machine operands and a ${scale[0].loop.boundaries}-boundary loop witness (mu=${scale[0].loop.mu}, lambda=${scale[0].loop.lambda})`);
  } else fail(`${witnessOk}/${scale.length} scale proofs carry the expected witness`);
  const maxCommitted = Math.max(...scaleSummary.map((s) => s.committed));
  const ratio = scale[0].totalSteps / maxCommitted;
  ok(`depth compression: ${scale[0].totalSteps.toLocaleString("en-US")} total steps certified from at most ${maxCommitted} committed step boundaries (${Math.round(ratio).toLocaleString("en-US")}× fewer committed steps)`);
}

// ── 3. mutations rejected by both implementations ──────────────────────────
let mutationTotal = 0, mutationRejected = 0;
{
  for (const task of all) {
    const cert = m.certifiedLatentStep(task.prompt);
    if (!cert) continue;
    const mutations = [
      (c) => { c.text = `${c.text}0`; },
      (c) => { c.proof.answer = `${c.proof.answer}0`; },
      (c) => { c.proof.prompt = "0".repeat(64); },
      (c) => { c.proof.shape = "multi-report"; },
      (c) => { c.proof.kind = c.proof.kind === "latent-max" ? "latent-min" : "latent-max"; },
      (c) => { c.proof.steps += 1; },
      (c) => { c.proof.params.extra = 1; },
      (c) => { if (c.proof.params.register) c.proof.params.register = c.proof.params.register === "x" ? "y" : "x"; else c.proof.params.target = 0; },
      (c) => { c.proof.initial.x += 1; },
      (c) => { c.proof.initial.w = 0; },
      (c) => { if (c.proof.prefix.length) c.proof.prefix[0] = c.proof.prefix[0] === "inc x" ? "dec x" : "inc x"; else c.proof.prefix.push("inc x"); },
      (c) => { if (c.proof.repeat) c.proof.repeat.count += 1; else c.proof.repeat = { count: 1, body: ["inc x"] }; },
      (c) => { if (c.proof.suffix.length) { const last = c.proof.suffix.length - 1; c.proof.suffix[last] = c.proof.suffix[last] === "dec z" ? "inc z" : "dec z"; } else c.proof.suffix.push("dec z"); },
      (c) => { if (c.proof.loop) c.proof.loop.mu = (c.proof.loop.mu ?? 0) + 1; else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } }; },
      (c) => { if (c.proof.loop) c.proof.loop.lambda = (c.proof.loop.lambda ?? 0) + 1; else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } }; },
      (c) => { if (c.proof.loop) c.proof.loop.boundaries.push({ x: 0, y: 0, z: 0 }); else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } }; },
      (c) => { if (c.proof.loop) c.proof.loop.final.x += 1; else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } }; },
      (c) => { if (c.proof.loop) c.proof.loop.extra = true; else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } }; },
      (c) => { if (c.proof.trace.prefix.length) c.proof.trace.prefix[0].x += 1; else c.proof.trace.prefix.push({ x: 0, y: 0, z: 0 }); },
      (c) => { if (c.proof.trace.suffix.length) c.proof.trace.suffix[0].y += 1; else c.proof.trace.suffix.push({ x: 0, y: 0, z: 0 }); },
      (c) => { c.proof.trace.final.z += 1; },
      (c) => { delete c.proof.trace.suffix; },
      (c) => { delete c.proof.repeat; },
      (c) => { delete c.proof.answer; },
      (c) => { c.extra = true; },
      (c) => { c.proof.params = null; },
    ];
    for (const mutate of mutations) {
      mutationTotal += 1;
      const changed = JSON.parse(JSON.stringify(cert));
      mutate(changed);
      const pageRejected = !m.verifyLatentStepCertificate(task.prompt, changed);
      const independentRejected = ind.independentVerifyLatentStep(task.prompt, changed) !== null;
      if (pageRejected && independentRejected) mutationRejected += 1;
      else fail(`${task.id}: a mutated certificate was accepted (page=${!pageRejected}, independent=${!independentRejected})`);
    }
  }
  if (mutationRejected === mutationTotal) ok(`${mutationRejected}/${mutationTotal} mutations rejected by both implementations — 0 false accepts`);
}

// ── 4. refusals: malformed, out-of-fragment and cross-shape ────────────────
let refusalTotal = 0, refusalCount = 0;
{
  const num = "answer with only the number.";
  const name = "answer with only the name.";
  const mk = (body, question, contract = num) => `machine:\n${body}\nq: ${question} ${contract}\na: `;
  const base = "x = 1\ny = 2\nz = 3\nprogram:\ninc x";
  const cases = [
    ["no header", `x = 1\ny = 2\nz = 3\nprogram:\ninc x\nq: What is x after all steps? ${num}\na: `],
    ["a duplicate register", "x = 1\nx = 2\ny = 3\nprogram:\ninc x", "What is x after all steps?"],
    ["a missing register", "x = 1\ny = 2\nprogram:\ninc x", "What is x after all steps?"],
    ["an unknown register name", "x = 1\ny = 2\nw = 3\nprogram:\ninc x", "What is x after all steps?"],
    ["an unknown op", "x = 1\ny = 2\nz = 3\nprogram:\nmul x y", "What is x after all steps?"],
    ["a nested repeat", "x = 1\ny = 2\nz = 3\nprogram:\nrepeat 2:\n  repeat 3:\n    inc x", "What is x after all steps?"],
    ["a repeat with an empty body", "x = 1\ny = 2\nz = 3\nprogram:\nrepeat 2:\ninc x", "What is x after all steps?"],
    ["a zero repeat count", "x = 1\ny = 2\nz = 3\nprogram:\nrepeat 0:\n  inc x", "What is x after all steps?"],
    ["a second repeat block", "x = 1\ny = 2\nz = 3\nprogram:\nrepeat 2:\n  inc x\nrepeat 3:\n  inc y", "What is x after all steps?"],
    ["an indented top-level op", "x = 1\ny = 2\nz = 3\nprogram:\n  inc x", "What is x after all steps?"],
    ["four-space body indentation", "x = 1\ny = 2\nz = 3\nprogram:\nrepeat 2:\n    inc x", "What is x after all steps?"],
    ["an out-of-range initial value", "x = 1000001\ny = 2\nz = 3\nprogram:\ninc x", "What is x after all steps?"],
    ["a runtime overflow", "x = 600000\ny = 2\nz = 3\nprogram:\ndouble x", "What is x after all steps?"],
    ["a repeat count above the limit", `x = 1\ny = 2\nz = 3\nprogram:\nrepeat 1000000000001:\n  inc x`, "What is x after all steps?"],
    ["a loop that never closes a cycle in budget", "x = 0\ny = 2\nz = 3\nprogram:\nrepeat 1000000000000:\n  inc x", "What is z after all steps?"],
    ["step zero", base, "What is x after step 0?"],
    ["a step beyond the end", base, "What is x after step 2?"],
    ["a first-hit target never reached", base, "At which step does x first equal -500?"],
    ["a wrong answer contract", base, "What is x after all steps?"],
    ["a free-form question", base, "What is the capital of France?"],
    ["a missing answer footer", `machine:\n${base}\nq: What is x after all steps? ${num}`],
    ["a repeated register line", "x = 1\nx = 1\ny = 2\nz = 3\nprogram:\ninc x", "What is x after all steps?"],
    ["an empty body line", "x = 1\ny = 2\nz = 3\nprogram:\n\ninc x", "What is x after all steps?"],
    ["an extra word in a set op", "x = 1\ny = 2\nz = 3\nprogram:\nset x 5 now", "What is x after all steps?"],
    ["a negative repeat", "x = 1\ny = 2\nz = 3\nprogram:\nrepeat -2:\n  inc x", "What is x after all steps?"],
  ];
  for (const [label, body, question] of cases) {
    refusalTotal += 1;
    const contract = label === "a wrong answer contract" ? name : num;
    let prompt;
    if (label === "no header") prompt = body;
    else if (label === "a missing answer footer") prompt = body;
    else if (label === "an empty body line") prompt = `machine:\n${body}\nq: ${question} ${contract}\na: `;
    else prompt = mk(body, question, contract);
    const pageRefused = m.certifiedLatentStep(prompt) === null;
    const independentRefused = ind.independentLatentStepAnswer(prompt) === null;
    if (pageRefused && independentRefused) refusalCount += 1;
    else fail(`${label}: answered instead of refusing (page=${!pageRefused}, independent=${!independentRefused})`);
  }

  // Cross-shape prompts and certificates are refused in both directions.
  const alice = "The AliceAbleAlpha stall has 4 apples for sale.";
  const prosePrompt = `report:\n${alice}\nq: How many apples does AliceAbleAlpha have? ${num}\na: `;
  const longPrompt = `document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? ${num}\na: `;
  const multiPrompt = `reports:\n${alice}\n---\n${alice}\nq: How many apples are there in total across all reports? ${num}\na: `;
  const latentPrompt = suite[0].prompt;
  const latentCert = m.certifiedLatentStep(latentPrompt);
  const proseCert = m.certifiedProseContext(prosePrompt);
  const longCert = m.certifiedLongContext(longPrompt);
  const multiCert = m.certifiedMultiReport(multiPrompt);
  const cross = [
    ["prose layer refuses latent prompt", m.certifiedProseContext(latentPrompt) === null],
    ["long-context layer refuses latent prompt", m.certifiedLongContext(latentPrompt) === null],
    ["multi-report layer refuses latent prompt", m.certifiedMultiReport(latentPrompt) === null],
    ["latent layer refuses prose prompt", m.certifiedLatentStep(prosePrompt) === null],
    ["latent layer refuses long-context prompt", m.certifiedLatentStep(longPrompt) === null],
    ["latent layer refuses multi-report prompt", m.certifiedLatentStep(multiPrompt) === null],
    ["prose verifier refuses latent certificate", m.verifyProseContextCertificate(prosePrompt, latentCert) === false],
    ["long-context verifier refuses latent certificate", m.verifyLongContextCertificate(longPrompt, latentCert) === false],
    ["multi-report verifier refuses latent certificate", m.verifyMultiReportCertificate(multiPrompt, latentCert) === false],
    ["latent verifier refuses prose certificate", m.verifyLatentStepCertificate(latentPrompt, proseCert) === false],
    ["latent verifier refuses long-context certificate", m.verifyLatentStepCertificate(latentPrompt, longCert) === false],
    ["latent verifier refuses multi-report certificate", m.verifyLatentStepCertificate(latentPrompt, multiCert) === false],
    ["independent latent verifier refuses prose certificate", ind.independentVerifyLatentStep(latentPrompt, proseCert) !== null],
    ["independent latent verifier refuses long-context certificate", ind.independentVerifyLatentStep(latentPrompt, longCert) !== null],
    ["independent latent verifier refuses multi-report certificate", ind.independentVerifyLatentStep(latentPrompt, multiCert) !== null],
    ["independent latent answer refuses prose prompt", ind.independentLatentStepAnswer(prosePrompt) === null],
    ["independent latent answer refuses long-context prompt", ind.independentLatentStepAnswer(longPrompt) === null],
    ["independent latent answer refuses multi-report prompt", ind.independentLatentStepAnswer(multiPrompt) === null],
    ["independent latent answer refuses malformed prompt", ind.independentLatentStepAnswer("machine:\nbreak\nq: x\n") === null],
  ];
  for (const [label, refused] of cross) {
    refusalTotal += 1;
    if (refused) refusalCount += 1;
    else fail(`${label}: accepted cross-shape input`);
  }
  if (refusalCount === refusalTotal) ok(`${refusalCount}/${refusalTotal} malformed, out-of-fragment and cross-shape inputs refused`);
}

// ── 5. neural-alone control ────────────────────────────────────────────────
let neuralLine = "neural control skipped (--no-neural)";
let neuralExact = null, neuralN = 0;
if (!args.includes("--no-neural")) {
  console.log("\nNEURAL-ALONE CONTROL — the same prompts, free decoding");
  const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
  const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
  const loaded = await m.loadEntangledModel({ engineSource, weightsBytes });
  const sample = suite.filter((_, i) => i % 3 === 0).slice(0, 10);
  neuralN = sample.length;
  neuralExact = 0;
  for (const task of sample) {
    const out = loaded.engine.run(loaded.model, { prompt: task.prompt, steps: 24, temperature: 0 }).text;
    if (String(out).trim() === task.gold) neuralExact += 1;
  }
  if (neuralExact === 0) ok(`neural alone: 0/${sample.length} exact — the certified path is doing the work`);
  else fail(`neural alone scored ${neuralExact}/${sample.length} — the control is not a control`);
  neuralLine = `${neuralExact}/${sample.length} neural alone → ${certified}/${all.length} certified`;
}

const receipt = {
  kind: "rarext.latent-step-eval.v1",
  generatedAt: new Date().toISOString(),
  command: "node tools/rank/eval-latent-step.mjs",
  suite: {
    n: all.length,
    certified,
    pageVerified,
    independentVerified,
    families: Object.fromEntries(byFamily),
  },
  huge: {
    tasks: hugeTasks.length,
    minRepeat: Math.min(...hugeTasks.map((task) => task.repeatCount)),
    maxTotalSteps,
  },
  scale: {
    n: scale.length,
    totalSteps: scale[0].totalSteps,
    repeatCount: scale[0].repeatCount,
    bodyLength: scale[0].bodyLength,
    prefixLength: scale[0].prefixLength,
    suffixLength: scale[0].suffixLength,
    loopMu: scale[0].loop.mu,
    loopLambda: scale[0].loop.lambda,
    loopBoundaries: scale[0].loop.boundaries,
    committedSteps: committedScale,
    ratio: Math.round(scale[0].totalSteps / committedScale),
    answers: scaleSummary,
  },
  mutations: { total: mutationTotal, rejectedByBoth: mutationRejected },
  refusals: { total: refusalTotal, refusedByBoth: refusalCount },
  neuralAlone: { n: neuralN, exact: neuralExact },
  failures,
};
writeFileSync(OUT, JSON.stringify(receipt, null, 2) + "\n");

console.log(`\nLATENT-STEP MACHINES: ${certified}/${all.length} certified-correct · ${pageVerified}/${all.length} page-verified · ${independentVerified}/${all.length} independently re-verified · ${mutationRejected}/${mutationTotal} mutations rejected · ${refusalCount}/${refusalTotal} refusals · ${neuralLine} · ${failures === 0 ? "0 false accepts" : `${failures} FAILURES`}`);
console.log(`wrote ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
