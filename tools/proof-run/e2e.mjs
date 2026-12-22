// Real-browser acceptance for Proof Run.
//
//   node tools/proof-run/e2e.mjs http://127.0.0.1:8099/play/ out.png
//
// Drives the page in headless Chrome: starts a run, answers every round with
// the course the same module computes for today, and asserts the XP, streak,
// receipt and "already banked" state are the real ones. No server beyond a
// static file host; no network.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as core from "../../site/play/proof-run-core.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const url = process.argv[2] || "http://127.0.0.1:8099/play/";
const out = process.argv[3] || join(ROOT, "state", "proof-run-e2e.png");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9339;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const proofs = JSON.parse(readFileSync(join(ROOT, "site/play/proofs.json"), "utf8"));
const course = await core.buildCourse(proofs.publications, core.dayKey(), proofs.registry.root);
const correct = course.rounds.map((round) => round.correctIndex);

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=/tmp/rarext-proof-run-${process.pid}`,
    "--window-size=1200,1400",
    url,
  ],
  { stdio: "ignore" },
);

let socket;
let messageId = 0;
const pending = new Map();

function send(method, params = {}) {
  messageId += 1;
  const id = messageId;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`page threw: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ""}`);
  }
  return result.result.value;
}

async function waitFor(expression, label, timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await evaluate(expression)) return true;
    } catch {
      /* page may still be loading */
    }
    await sleep(120);
  }
  throw new Error(`timed out waiting for ${label}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(`assertion failed: ${message}`);
}

try {
  let target;
  for (let i = 0; i < 60 && !target; i += 1) {
    await sleep(200);
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((response) => response.json());
      target = list.find((entry) => entry.type === "page" && entry.webSocketDebuggerUrl);
    } catch {
      /* not up yet */
    }
  }
  if (!target) throw new Error("Chrome never exposed a page target");

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });

  await send("Runtime.enable");
  await send("Page.enable");
  await waitFor('document.getElementById("stat-publications")?.textContent === "35"', "registry stats");
  assert(
    (await evaluate('document.getElementById("season-root").textContent')) ===
      `${proofs.registry.root.slice(0, 12)}…`,
    "season root is the anchored root",
  );

  await evaluate('document.getElementById("start-run").click()');
  await waitFor('!document.getElementById("run-panel").hidden', "run panel");

  for (let round = 0; round < course.rounds.length; round += 1) {
    await waitFor(
      `document.querySelectorAll("#round-options button").length >= 2 && !document.querySelector("#round-options button").disabled`,
      `round ${round + 1} options`,
    );
    await evaluate(`document.querySelectorAll("#round-options button")[${correct[round]}].click()`);
    await waitFor(
      `[...document.querySelectorAll("#round-feedback button")].some((b) => b.textContent.includes("Next") || b.textContent.includes("result"))`,
      `round ${round + 1} feedback`,
    );
    const proofLine = await evaluate('document.querySelector("#round-feedback .proof")?.textContent ?? ""');
    assert(proofLine.length > 0, `round ${round + 1} shows its verification`);
    await evaluate('[...document.querySelectorAll("#round-feedback button")].at(-1).click()');
  }

  await waitFor('!document.getElementById("result-panel").hidden', "result panel");
  const receipt = (await evaluate('document.getElementById("result-receipt").textContent')).trim();
  assert(/^PRF-\d{6}-[0-9A-Z]+-[0-9A-F]{6}$/.test(receipt), `receipt shape: ${receipt}`);
  const score = Number(await evaluate('document.getElementById("result-score").textContent'));
  assert(score > 0, "score is positive");

  const stored = JSON.parse(await evaluate('localStorage.getItem("rarext-proof-run-v1")'));
  assert(stored.runs === 1, `runs ${stored.runs}`);
  assert(stored.xp === score, `xp ${stored.xp} vs score ${score}`);
  assert(stored.correct === course.rounds.length, `correct ${stored.correct}`);
  assert(stored.achievements.includes("first-run"), "first-run unlocked");
  assert(stored.achievements.includes("clean-run"), "clean-run unlocked");

  const checked = await evaluate(
    `(async () => { const core = await import("./proof-run-core.mjs"); const v = await core.verifyReceipt(${JSON.stringify(receipt)}, ${JSON.stringify(proofs.registry.root)}); return v.ok; })()`,
  );
  assert(checked === true, "the page's own console verifies the receipt");

  await evaluate('document.getElementById("start-run").click()');
  await waitFor('!document.getElementById("run-panel").hidden', "practice run panel");
  for (let round = 0; round < course.rounds.length; round += 1) {
    await waitFor(
      `document.querySelectorAll("#round-options button").length >= 2 && !document.querySelector("#round-options button").disabled`,
      `practice round ${round + 1}`,
    );
    await evaluate(`document.querySelectorAll("#round-options button")[${correct[round]}].click()`);
    await waitFor(
      `[...document.querySelectorAll("#round-feedback button")].some((b) => b.textContent.includes("Next") || b.textContent.includes("result"))`,
      `practice feedback ${round + 1}`,
    );
    await evaluate('[...document.querySelectorAll("#round-feedback button")].at(-1).click()');
  }
  await waitFor('!document.getElementById("result-panel").hidden', "practice result");
  const note = await evaluate('document.getElementById("result-note").textContent');
  assert(note.includes("already banked"), `second run refused: ${note}`);
  const after = JSON.parse(await evaluate('localStorage.getItem("rarext-proof-run-v1")'));
  assert(after.xp === stored.xp, "practice run added no XP");

  const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  writeFileSync(out, Buffer.from(shot.data, "base64"));
  console.log(
    JSON.stringify(
      {
        ok: true,
        root: proofs.registry.root,
        score,
        receipt,
        xp: stored.xp,
        streak: stored.streak,
        achievementCount: stored.achievements.length,
        secondRun: note,
        screenshot: out,
      },
      null,
      1,
    ),
  );
} finally {
  chrome.kill("SIGTERM");
}
