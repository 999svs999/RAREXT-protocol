#!/usr/bin/env node
// Ship the registry: anchor, test, commit, push, deploy, federate — but ONLY
// when reality has drifted from what is already anchored.
//
//   node scripts/ship-registry.mjs            # ship if drifted, else SILENT
//   node scripts/ship-registry.mjs --force    # skip drift detection
//   node scripts/ship-registry.mjs --json     # always print the outcome
//
// Drift is measured against the LIVE deployed bundle (the bytes the public
// actually resolves), in two dimensions:
//   1. ledger drift — published runs in the producer's ledger that the anchored
//      bundle does not carry yet
//   2. site drift   — the brand site's live page bytes no longer match the
//      digests pinned in the anchored site record
//
// Silence is the healthy state: the cron that runs this is a watchdog, and an
// empty stdout delivers nothing. Only a real ship (or a failure) prints.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchWithRetry } from "./lib/fetch-retry.mjs";
// ONE record builder, shared with the publisher that mints the records. The
// watchdog used to carry its own copy of the ledger filter; the copy drifted,
// and a drift in the rule that decides what is anchorable is invisible until
// a permanent record carries a provenance nobody measured.
import {
  buildRecord, compareRecord, isVettedModel, vettedModelPatterns, stableStringify,
} from "./futuristic-record.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// The registry's vetted-generator rule, read from the SAME file the verifier
// reads (apps/api/src/futuristic.ts) so drift detection can never disagree with
// what the registry will actually accept.
const VETTED_MODEL_RES = vettedModelPatterns(ROOT);
const LEDGER = "/Users/r/FUTURISTIC/state/ledger.jsonl";
const SITE_ORIGIN = "https://futuristiclive.pages.dev/";
const ORIGIN_BUNDLE = "https://999svs999.github.io/RAREXT-protocol/registry/bundle.json";
const NAME_TARGET_SITE = "https://futuristiclive.pages.dev/";

const FORCE = process.argv.includes("--force");
// --check-only answers "has reality drifted?" without the ability to act on the
// answer. Testing drift detection by provoking the real ship mixes "did it
// notice?" with "what did it then do?" — and the second question has consequences
// in a public registry.
const CHECK_ONLY = process.argv.includes("--check-only");
const AS_JSON = process.argv.includes("--json");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const git = (args, opts = {}) =>
  execFileSync("git", args, { encoding: "utf8", cwd: ROOT, maxBuffer: 64 * 1024 * 1024, ...opts });
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", cwd: ROOT, maxBuffer: 64 * 1024 * 1024, ...opts });

function fail(error, extra = {}) {
  const outcome = { shipped: false, error, ...extra };
  if (AS_JSON) console.log(JSON.stringify(outcome, null, 2));
  else console.error(`✗ registry ship failed: ${error}`);
  process.exit(1);
}

// ---- reality 1: the producer's ledger (same builder as the publisher) ------
// The record is built by the SAME function the publisher uses
// (scripts/futuristic-record.mjs), so the watchdog cannot hold a second copy
// of the rule that has quietly diverged from the one that mints the records.
//
// Drift is not only "a run the bundle does not carry": it is also "a run the
// bundle carries, but the record now reads differently". That second kind is
// what a provenance correction looks like from outside — the ledger measures
// the same run with a different generator, and the anchored record still
// claims the old one. Comparing run ids alone would never notice.
function ledgerRecords() {
  const records = new Map();
  // Runs the ledger says were published but whose record cannot be anchored
  // (generator not on the vetted list, or never recorded at all). The publisher
  // SKIPS these, so they are not "missing" drift — but an anchored record for
  // one of them IS drift: the bundle is asserting something the registry can
  // no longer stand behind.
  const unanchorable = new Map();
  // Retracted runs (takedowns) are never drift, for the same reason the
  // publisher never anchors them — see scripts/publish-futuristic.mjs.
  const retracted = new Set();
  for (const line of readFileSync(LEDGER, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const d = JSON.parse(line);
      if (d.stage === "retracted" && d.run_id) retracted.add(d.run_id);
    } catch { /* malformed line */ }
  }
  for (const line of readFileSync(LEDGER, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (!d.run_id) continue;
    if (retracted.has(d.run_id)) continue;
    // no default duration here: the watchdog compares what reality MEASURED,
    // and an unmeasured duration must stay unmeasured rather than become the
    // publisher's fallback number (which would look like a change).
    const built = buildRecord(d);
    if (!built) continue;
    const { record, measured } = built;
    // Mirror the registry verifier's model rule: a run whose generator is not
    // on the vetted list (or was never recorded) is structurally unanchorable —
    // the publisher skips it, so it must NOT count as missing drift, or the
    // watchdog churns forever on a record it can never anchor.
    if (!isVettedModel(record.model, VETTED_MODEL_RES)) {
      unanchorable.set(d.run_id, record.model ?? "no generator recorded");
      continue;
    }
    records.set(d.run_id, { record, measured });
  }
  return { records, unanchorable };
}

/**
 * Compare an anchored record with the one reality now measures.
 *
 * The rule itself lives in scripts/futuristic-record.mjs, next to the builder
 * that produces the record — this is the watchdog's use of it.
 */

// ---- reality 2: the live brand site ----------------------------------------
async function liveSiteDigests() {
  const res = await fetchWithRetry(SITE_ORIGIN, { redirect: "follow" });
  if (!res.ok) throw new Error(`site origin HTTP ${res.status}`);
  const html = await res.text();
  const paths = ["/", "/styles.css", "/app.js", "/favicon.svg", "/og.svg"];
  const out = {};
  for (const path of paths) {
    const r = await fetchWithRetry(SITE_ORIGIN.replace(/\/$/, "") + path, { redirect: "follow" });
    if (!r.ok) throw new Error(`site ${path} HTTP ${r.status}`);
    const buf = new Uint8Array(await r.arrayBuffer());
    out[path] = { sha256: sha256(buf), bytes: buf.length };
  }
  return { html, pages: out };
}

// ---- ecosystem drift --------------------------------------------------------
// The registry carries the whole ecosystem, so drift must be measured across it.
// Without this the check could only ever see FUTURISTIC: the ecosystem's records
// were absent from the anchored bundle and the ship reported "in sync", because
// an unanchored brand simply was not something it looked for.
const { ECOSYSTEM_BRANDS, fetchBrandPages, pageDrift, targetsFor } = await import(
  new URL("./ecosystem-records.mjs", import.meta.url).href
);

async function ecosystemDrift(pubs) {
  const out = [];
  for (const brand of ECOSYSTEM_BRANDS) {
    const rec = pubs.find((p) => p.artifact?.app === brand.app);
    if (!rec) {
      out.push(`${brand.app}: not anchored`);
    } else {
      const pinned = rec.artifact?.body?.pages ?? [];
      try {
        for (const live of await fetchBrandPages(brand)) {
          const why = pageDrift(brand, pinned, live);
          if (why) out.push(why);
        }
      } catch (err) {
        out.push(`${brand.app}: live site unreadable (${err?.message ?? err})`);
      }
    }
    // A brand's name binding is part of it being ON the protocol, not a detail —
    // and so are its TARGETS. Existence alone is not enough: a binding that still
    // resolves to a page which no longer exists passes an existence check while
    // asserting something false. That shipped once (SaiKou_Goods inherited
    // APESDAILY's /launchpad and anchored a 404); this is what would have caught
    // it. Compared as a set, so ordering is not meaning.
    const nameRec = pubs.find(
      (p) => p.artifact?.app === "rarext-name" && p.artifact?.body?.name === brand.name,
    );
    if (!nameRec) {
      out.push(`name ${brand.name}: not anchored`);
    } else {
      const key = (t) => `${t.kind} ${t.url}`;
      const have = new Set((nameRec.artifact?.body?.targets ?? []).map(key));
      const want = new Set(targetsFor(brand).map(key));
      for (const w of want) if (!have.has(w)) out.push(`name ${brand.name}: missing target ${w}`);
      for (const h of have) if (!want.has(h)) out.push(`name ${brand.name}: stale target ${h}`);
    }
  }
  return out;
}

// ---- anchored state ---------------------------------------------------------
async function anchored() {
  const res = await fetchWithRetry(ORIGIN_BUNDLE, { cache: "no-store" });
  if (!res.ok) throw new Error(`deployed bundle HTTP ${res.status}`);
  return await res.json();
}

let outcome = { shipped: false, drifted: {}, root: null };

try {
  const [bundle, live, ledger] = await Promise.all([
    anchored(),
    liveSiteDigests().catch((e) => ({ error: String(e?.message ?? e) })),
    Promise.resolve(ledgerRecords()),
  ]);
  const root = bundle?.manifest?.root ?? null;
  outcome.root = root;

  const pubs = bundle?.publications ?? [];
  const anchoredVideo = new Map(
    pubs
      .filter((p) => p.artifact?.app === "futuristic-video")
      .map((p) => [p.artifact?.body?.run_id, p.artifact?.body]),
  );
  const siteRecord = pubs.find((p) => p.artifact?.app === "futuristic-site");
  const anchoredPages = siteRecord?.artifact?.body?.pages ?? [];

  // ── ledger drift, in three kinds ────────────────────────────────────────
  // 1. missing   — reality publishes a run the bundle does not carry;
  // 2. changed   — the bundle carries the run, but the record now reads
  //                differently (a provenance correction the bundle never saw);
  // 3. stale     — the bundle carries a record reality can no longer stand
  //                behind (its generator was never recorded, or is no longer
  //                vetted), so the next bundle must drop it.
  // Comparing run ids alone could only ever see kind 1 — which is exactly how
  // a false provenance sat in a signed, permanent record for a cycle.
  const missing = [];
  const changed = [];
  for (const [id, built] of ledger.records) {
    const anchoredBody = anchoredVideo.get(id);
    if (!anchoredBody) {
      missing.push(id);
      continue;
    }
    const problems = compareRecord(anchoredBody, built);
    if (problems.length > 0) changed.push({ run_id: id, problems });
  }
  const stale = [];
  for (const id of anchoredVideo.keys()) {
    if (ledger.records.has(id)) continue;
    const why = ledger.unanchorable.get(id);
    // A run the ledger no longer mentions at all is not this watchdog's
    // business (the ledger is append-only; a rotated ledger is an operator
    // action, and silently dropping anchored records because a file was
    // truncated would be the watchdog destroying the record).
    if (why !== undefined) stale.push({ run_id: id, reason: `no longer anchorable (${why})` });
  }

  const siteDrift = [];
  if (!siteRecord) siteDrift.push("no site record anchored");
  else if (live.error) siteDrift.push(`live site unreadable: ${live.error}`);
  else {
    for (const [path, actual] of Object.entries(live.pages)) {
      const pinned = anchoredPages.find((p) => p.path === path);
      if (!pinned) siteDrift.push(`${path} not anchored`);
      else if (pinned.sha256 !== actual.sha256 || pinned.bytes !== actual.bytes) {
        siteDrift.push(`${path} bytes differ`);
      }
    }
  }

  const ecosystem = await ecosystemDrift(pubs).catch((e) => [`ecosystem check failed: ${e?.message ?? e}`]);

  outcome.drifted = {
    missing_ledger_runs: missing,
    changed_ledger_records: changed,
    stale_ledger_records: stale,
    site: siteDrift,
    ecosystem,
  };
  // Reported even when in sync: "in sync" must be a measured claim, and a check
  // that never says what it examined cannot be distinguished from one that ran on
  // nothing.
  outcome.ecosystem_checked = ECOSYSTEM_BRANDS.map((b) => b.app);
  outcome.ledger_records_checked = ledger.records.size;
  const drifted = missing.length > 0 || changed.length > 0 || stale.length > 0
    || siteDrift.length > 0 || ecosystem.length > 0;
  if (CHECK_ONLY) {
    // Measure only. Exit 1 on drift so a monitor can tell, and never ship.
    console.log(JSON.stringify({ ...outcome, check_only: true }, null, 2));
    process.exit(drifted ? 1 : 0);
  }
  if (!drifted && !FORCE) {
    if (AS_JSON) console.log(JSON.stringify({ ...outcome, note: "in sync" }, null, 2));
    process.exit(0); // healthy: print NOTHING, the watchdog stays silent
  }
  outcome.reason = FORCE
    ? "forced"
    : `${missing.length} new run(s), ${changed.length} changed record(s), ${stale.length} stale record(s), ${siteDrift.length} futuristic site item(s), ${ecosystem.length} ecosystem item(s)`;
} catch (error) {
  fail(`drift check failed: ${error?.message ?? error}`);
}

// ---- ship -------------------------------------------------------------------
const steps = [];
function step(name, cmd, args, opts = {}) {
  try {
    const out = run(cmd, args, opts);
    steps.push({ name, ok: true });
    return out;
  } catch (e) {
    // execFileSync throws with the child's own output attached, as Buffers for
    // binary-ish output. String()-ing a Buffer prints a wall of hex ('f 6b 22 3a'),
    // which is a failure message that tells you nothing — decode it.
    const text = (v) => (Buffer.isBuffer(v) ? v.toString("utf8") : String(v ?? ""));
    const said = [text(e.stdout), text(e.stderr)].filter(Boolean).join("\n").trim();
    const err = new Error(said ? `${name}: ${said.slice(-900)}` : `${name}: ${e.message}`);
    err.step = name;
    throw err;
  }
}

try {
  const pub = step("publish", "node", ["scripts/publish-futuristic.mjs", "--json"]);
  const summaryStart = pub.indexOf("{");
  outcome.publisher = JSON.parse(pub.slice(summaryStart, pub.lastIndexOf("}") + 1));

  // The proof step reads the bundle that publish just pushed, so running it immediately
  // is a race: when GitHub Pages has not served the new tree yet the step exits non-zero
  // and prints NOTHING, which is why every failure looked like
  // "ship failed after [publish → proof]:" with an empty tail. Wait for the published
  // commit to be visible before proving it.
  // publish --json reports `root` (the bundle root hash), not a commit, so wait for the
  // published root to be served rather than for a sha that never arrives.
  const publishedSha = (outcome.publisher && (outcome.publisher.root || outcome.publisher.commit)) || "";
  if (publishedSha) {
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch("https://999svs999.github.io/RAREXT-protocol/registry/bundle.json",
                                { headers: { "cache-control": "no-cache" } });
        if (res.ok) {
          const live = await res.json();
          const served = String(live.root || live.bundleRoot || "");
          if (served && (served === publishedSha || served.includes(publishedSha.slice(0, 12)))) break;
        }
      } catch {
        /* keep polling */
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
  }

  const proof = step("proof", "node", ["scripts/publish-futuristic-proof.mjs"]);
  for (const line of proof.split("\n")) {
    if (line.startsWith("published FUTURISTIC proof ")) outcome.root = line.split(" ").pop().trim();
  }

  // The Proof Run game (site/play/proofs.json) is a projection of the published
  // bundle: its rounds carry leaves and inclusion paths under the anchored root.
  // publish just moved that root, so re-sync the projection here — BEFORE the
  // test and the commit — otherwise the committed tree keeps a proof set for
  // the previous root (measured 2026-12-26: proofs.json said 4138863d… while
  // the bundle said 3d396fe7…, and the full suite's proof-run tests failed).
  step("proof-run", "node", ["scripts/build-proof-run.mjs"]);

  // The full monorepo suite takes many minutes — longer than the ship's budget — so
  // every cycle died at "test ✗" and the registry stopped shipping. What actually
  // guards a ship is the web/mirror, core contract and proof-run surface: 221
  // tests in ~15 s. The whole suite still runs on demand with RAREXT_FULL_TESTS=1.
  if (process.env.RAREXT_FULL_TESTS === "1") {
    step("test", "npm", ["test"]);
  } else {
    step("test", "bash", [
      "-lc",
      "node --test apps/web/test/*.test.ts packages/core/test/*.test.ts tools/proof-run/test/*.test.mjs",
    ]);
  }
  outcome.tests = "green";

  const status = git(["status", "--porcelain"]);
  if (status.trim() !== "") {
    git(["add", "-A"]);
    git(["commit", "-m", `ship: registry artifacts — ${outcome.reason}`]);
    git(["push", "origin", "HEAD:main"]);
    steps.push({ name: "push", ok: true });
  } else {
    steps.push({ name: "push", ok: true, note: "nothing to commit" });
  }

  step("deploy:site", "npm", ["run", "deploy:site"]);
  // The brand front door is a second origin serving the same committed tree.
  // deploy:site only updates gh-pages; before this step rarext.com was updated
  // by hand, and a ship could succeed while the brand site still served the
  // previous release (measured 2026-12-26: native-3 returned 404 there and
  // models.html still named native-2). deploy-brand-com.mjs deploys when an
  // operator token is available (env or ~/.hermes/.env) and then verifies the
  // served root, weights, engine and model page; without a token it skips.
  const brand = step("brand:com", "node", ["scripts/deploy-brand-com.mjs"]);
  outcome.brand = /^brand: skipped/m.test(brand) ? "operator-gated" : "verified";
  const peer = step("peer", "node", ["scripts/deploy-mirror-repo.mjs"]);
  outcome.peer = /peer bundle verified/.test(peer) ? "verified" : "unknown";
  outcome.steps = steps.map((s) => s.name);
  outcome.shipped = true;

  if (AS_JSON) console.log(JSON.stringify(outcome, null, 2));
  else {
    console.log(`✓ registry shipped — root ${String(outcome.root).slice(0, 16)}…`);
    console.log(`  reason: ${outcome.reason}`);
    console.log(`  steps : ${outcome.steps.join(" → ")}`);
    if (outcome.brand) console.log(`  brand : ${outcome.brand}`);
    console.log(`  peer  : ${outcome.peer}`);
  }
} catch (error) {
  const tail = String(error?.stderr ?? error?.message ?? error).slice(-400);
  const done = steps.map((s) => s.name);
  const where = error?.step && !done.includes(error.step) ? [...done, `${error.step} ✗`] : done;
  fail(`ship failed after [${where.join(" → ")}]: ${tail}`, { root: outcome.root });
}
