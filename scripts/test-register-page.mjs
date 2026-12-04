#!/usr/bin/env node
/**
 * test-register-page.mjs — the /register page, exercised in a browser.
 *
 * The static HTML cannot tell us whether the copy button actually copies the
 * command, whether the theme toggle works on this page, or whether the page
 * quietly calls a third party. This drives a real Chrome over CDP and
 * asserts each of those — the same harness shape as test-showcase-ui.mjs.
 *
 *   node scripts/test-register-page.mjs                    # 127.0.0.1:8080/register.html
 *   REGISTER_URL=https://rarext-com.pages.dev/register.html node scripts/test-register-page.mjs
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const URL_UNDER_TEST = process.env.REGISTER_URL ?? "http://127.0.0.1:8080/register.html";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}
function equal(name, actual, expected) {
  check(name, actual === expected, `${JSON.stringify(actual)} === ${JSON.stringify(expected)}`);
}

const profile = mkdtempSync(join(tmpdir(), "rarext-register-test-"));
const port = 9491;
const chrome = spawn(CHROME, [
  "--headless=new",
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-gpu",
  "--hide-scrollbars",
  "--window-size=1440,900",
  "about:blank",
], { stdio: "ignore" });

let ws;
try {
  let version = null;
  for (let i = 0; i < 60; i += 1) {
    try {
      version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      break;
    } catch {
      await sleep(150);
    }
  }
  if (version === null) throw new Error("Chrome did not start");

  const info = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method) {
      events.push(msg);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      id += 1;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const res = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.result?.exceptionDetails) {
      throw new Error(res.result.exceptionDetails.text ?? JSON.stringify(res.result.exceptionDetails));
    }
    return res.result?.result?.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Page.navigate", { url: URL_UNDER_TEST });
  await sleep(2500);

  const structure = await evaluate(`(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim() ?? '',
    h1Count: document.querySelectorAll('h1').length,
    description: document.querySelector('meta[name="description"]')?.content ?? '',
    canonical: document.querySelector('link[rel="canonical"]')?.href ?? '',
    steps: document.querySelectorAll('.steps > li').length,
    cards: document.querySelectorAll('.card').length,
    codeBlocks: document.querySelectorAll('pre code').length,
    command: document.querySelector('#reproduce-command')?.textContent ?? '',
    copyButton: !!document.querySelector('#copy-command'),
    jsonLd: !!document.querySelector('script[type="application/ld+json"]'),
    forms: document.querySelectorAll('form').length,
    extScripts: [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')),
    links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
  }))()`);

  equal("the page has exactly one h1", structure.h1Count, 1);
  check("the title names the page", /Register your node/.test(structure.title), structure.title);
  check("the h1 names the page", /Register your node/.test(structure.h1), structure.h1.slice(0, 60));
  check("there is a meta description", structure.description.length > 60, `${structure.description.length} chars`);
  check("the canonical is the register page", structure.canonical.endsWith("rarext.com/register"), structure.canonical);
  check("the path is laid out in steps", structure.steps === 4, `${structure.steps} steps`);
  check("the command is shown as a code block", structure.codeBlocks >= 2, `${structure.codeBlocks} blocks`);
  check("the command names become-a-node", structure.command.includes("become-a-node.mjs"));
  check("the command shows the --announce flag", structure.command.includes("--announce"));
  check("there is a copy button", structure.copyButton);
  check("structured data is present", structure.jsonLd);
  equal("no form posts anywhere (CSP form-action none)", structure.forms, 0);
  check(
    "every script is same-origin",
    structure.extScripts.every((s) => s.startsWith("./") || s.startsWith("/")),
    JSON.stringify(structure.extScripts),
  );
  check(
    "the register page's nav keeps the front-door sections",
    structure.links.some((h) => h.includes("#build")),
  );

  // The copy button must actually copy the command.
  await evaluate(`(() => {
    window.__copied = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t) => { window.__copied = t; } },
    });
    document.querySelector('#copy-command').click();
    return true;
  })()`);
  await sleep(400);
  const copied = await evaluate(`window.__copied`);
  check(
    "the copy button copies the command",
    typeof copied === "string" && copied.includes("become-a-node.mjs"),
    typeof copied === "string" ? `${copied.length} chars` : String(copied),
  );
  const copyStatus = await evaluate(`document.querySelector('#copy-status')?.textContent ?? ''`);
  check("the copy status reports back", copyStatus.length > 0, copyStatus);

  // Theme toggle works on this page too.
  const before = await evaluate(`document.documentElement.dataset.theme`);
  await evaluate(`document.querySelector('#theme-toggle').click(); true`);
  await sleep(200);
  const after = await evaluate(`document.documentElement.dataset.theme`);
  check("the theme toggles", before !== after, `${before} -> ${after}`);

  // No third-party requests, no console errors.
  const hosts = new Set();
  for (const ev of events) {
    if (ev.method === "Network.requestWillBeSent") {
      try {
        hosts.add(new URL(ev.params.request.url).host);
      } catch {}
    }
  }
  check("no third-party hosts", hosts.size <= 1, [...hosts].join(", "));
  const errors = events
    .filter((ev) => ev.method === "Runtime.consoleAPICalled" && ev.params.type === "error")
    .map((ev) => ev.params.args?.map((a) => a.value ?? a.description).join(" "));
  check("no console errors", errors.length === 0, errors.join(" | "));

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length) process.exitCode = 1;

  // Finally: the front door must LINK to /register — that is the traffic path.
  const homeUrl = new URL("/", URL_UNDER_TEST).href;
  await send("Page.navigate", { url: homeUrl });
  await sleep(1500);
  const homeLinks = await evaluate(
    `[...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))`,
  );
  check(
    "the front door links to /register",
    homeLinks.some((h) => h.includes("register")),
    homeLinks.filter((h) => h.includes("register")).join(", "),
  );
  const homeFailed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - homeFailed.length}/${checks.length} checks passed (including the front-door link)`);
  if (homeFailed.length) process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {}
  chrome.kill();
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {
    // Chrome may still be flushing its profile; the temp dir is harmless.
  }
}
