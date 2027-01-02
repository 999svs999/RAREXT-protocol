#!/usr/bin/env -S node --experimental-strip-types
/**
 * become-a-node: the ONE command from "I have a server" to "I am a full node with a join
 * request in hand".
 *
 * The pieces have existed separately since the journey iteration — boot, publish, anchor,
 * journey-verify — and the admission document has existed since the 民主 rail grew the
 * federation. But an operator following the docs runs five commands across three files and
 * two processes, and every place a human assembles steps by hand is a place a step gets
 * skipped silently. This script composes the WHOLE path and prints every step's evidence:
 *
 *   [boot]      the node answers /health (or an --origin already running)
 *   [publish]   a publication lands (a seeded challenge's half-adder, composed of NANDs)
 *   [anchor]    the anchor root — the node's first Merkle commitment
 *   [archive]   the state archive frozen at that anchor — the ledger's history begins
 *   [identity]  the operator's key, registered as a real identity on the node
 *   [receipt]   the operator's FIRST work receipt — the anchoring is COUNTED (bounty 0;
 *               a 民主 decision can pay it later), so the role is real from the first run
 *   [journey]   the four-rail full-node check (binding, registry, ledger, governance)
 *   [join]      the admission document, ready to attach to a proposal on a registry
 *               that is ALREADY in the federation — the 民主 rail does the rest
 *   [announce]  (--announce <target-origin>) the join request FILED as a real proposal on a
 *               federation node's 民主 rail — a live decision with a window and a tally. The
 *               script proposes and attaches; it never votes or decides.
 *
 * The script never files the join request itself: an admission is a proposal's attachment,
 * and a proposal is a decision the community makes — an operator ASKS to join, the tally
 * APPLIES the join. Exit 0 only when every step held; a failed step names itself and stops.
 *
 * Usage (run with --experimental-strip-types, as package.json's script does):
 *   node --experimental-strip-types scripts/become-a-node.mjs   # boots its own node, free port
 *   … --origin <url>                                            # verifies an ALREADY-running node
 *   both: [--registry <id>] [--operator <name>] [--url <public-url>] [--json]
 *         [--announce <federation-origin>]   # file the join request as a live proposal
 *
 * Environment: RAREXT_BOOT_TIMEOUT_MS (default 60000) bounds the boot of a node the script
 * itself started; RAREXT_REQUEST_TIMEOUT_MS (default 30000) bounds EVERY other request it makes
 * to a node. Both are hang guards, not performance contracts: a HEALTHY node on a loaded
 * machine — or across a slow link — can take longer than 10 s to verify-and-anchor, and a
 * request that would have landed must not be aborted on its way there. Tighten either when a
 * fast failure is wanted; the step that outlives the bound names itself in the report.
 *
 * --registry names the federation registry whose seed this node wants to JOIN (default
 * "rarext"). --url is the node's PUBLIC origin (what the admission proposes; defaults to
 * the local origin, right for a demo, wrong for a real deployment — the script says so).
 */

import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, sign as signBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Core's canonicalization is the ONE rule a signature's bytes are made from — the script signs
// the operator's anchor claim with the same canonical form the node verifies it against, so the
// two cannot disagree about what was signed. Run with --experimental-strip-types (see package.json).
import { canonicalize } from "../packages/core/src/index.ts";

const scriptRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const serverEntry = join(scriptRoot, "apps", "api", "src", "server.ts");

const argv = process.argv.slice(2);
let origin = "";
let registryId = "rarext";
let operator = "";
let publicUrl = "";
let announceTarget = "";
let asJson = false;

for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index];
  if (arg === "--origin") origin = (argv[++index] ?? "").trim();
  else if (arg === "--registry") registryId = (argv[++index] ?? "").trim();
  else if (arg === "--operator") operator = (argv[++index] ?? "").trim();
  else if (arg === "--url") publicUrl = (argv[++index] ?? "").trim();
  else if (arg === "--announce") announceTarget = (argv[++index] ?? "").trim();
  else if (arg === "--json") asJson = true;
  else if (arg === "--help" || arg === "-h") {
    console.log("usage: node scripts/become-a-node.mjs [--origin <url>] [--registry <id>] [--operator <name>] [--url <public-url>] [--announce <target-origin>] [--json]");
    process.exit(0);
  } else {
    console.error(`unknown argument: ${arg}`);
    process.exit(2);
  }
}

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const GENESIS = "0".repeat(64);

/**
 * A handle the node will accept: lowercase [a-z0-9-], 1..32 chars. The operator's own name when it
 * already fits; otherwise a slug, with the key's first bytes appended so two operators who typed
 * the same un-sluggable name do not collide on one identity.
 */
function operatorHandle(name, keyIdValue) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  if (/^[a-z0-9][a-z0-9-]{0,31}$/.test(slug) && slug.length >= 1) return slug;
  return `operator-${keyIdValue.slice(0, 8)}`;
}

/**
 * A handle the node has NOT registered. Two callers need one: the operator's ROLE identity (a
 * handle may be registered once) and the first publication's AUTHOR (a registered handle must
 * sign its builds, and the operator's first build has no reason to). The node is ASKED
 * (GET /v1/identities/<handle>) rather than guessed — a name that collided with a seeded identity
 * would fail as a 401/409 the operator cannot act on. Suffixes are tried; null when all are taken.
 */
async function freeHandle(originValue, base, unique) {
  // The bare name first (the operator's own, when it is free), then names salted with the key's
  // own bytes. Numeric suffixes are NOT enough: a seeded node registers operator-alice AND
  // operator-alice-1..N, so counting up walks into a wall of demo identities. A keyId-derived
  // suffix is unique per run, which is what makes "ask, then salt" terminate.
  const salt = String(unique).slice(0, 6);
  const candidates = [base, `${base}-${salt}`];
  for (let attempt = 1; attempt <= 4; attempt += 1) candidates.push(`${base}-${salt}-${attempt}`);
  for (const candidate of candidates) {
    if (candidate.length > 32) continue;
    const probe = await fetchJson(`${originValue}/v1/identities/${candidate}`);
    if (probe.status === 404) return candidate;
  }
  return null;
}

const events = [];
const emit = (step, verdict, detail) => {
  events.push({ step, verdict, detail });
  if (!asJson) {
    const mark = verdict === "ok" ? "ok" : verdict === "fail" ? "FAIL" : "…";
    console.log(`[${mark}] ${step}: ${detail}`);
  }
};

// Every request to a node is bounded (a hang guard, see the header's Environment note): the
// DEFAULT is generous, because a healthy node on a loaded machine can take longer than 10 s to
// verify-and-anchor, and aborting a request that would have landed is how a loaded test suite
// turned this journey into a coin flip. The operator tunes the bound from the outside.
const requestTimeoutMs = Number(process.env.RAREXT_REQUEST_TIMEOUT_MS ?? "30000") || 30_000;

/**
 * Was this a BOUND we hit, not the node dying? A fetch aborted by its own signal reports
 * that way on Node 24 as a TimeoutError with no `cause` — the old code read the missing cause
 * as "unreachable", which is the exact conflation site-binding.ts names as a bug: "my client
 * refused to look" is not "the node is dead". The operator's remedy is different.
 */
function isAborted(error) {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" ||
      error.name === "AbortError" ||
      (error.cause?.name === "TimeoutError" || error.cause?.name === "AbortError" || error.cause?.code === "ABORT_ERR"))
  );
}

async function fetchJson(url, init) {
  const response = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(requestTimeoutMs), ...init });
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 200) };
  }
  return { status: response.status, body };
}

/** The half-adder in NANDs: the seeded challenge the node can verify and anchor. */
const halfAdder = {
  components: [
    { id: "a", type: "INPUT" },
    { id: "b", type: "INPUT" },
    { id: "n1", type: "NAND", inputs: ["a", "b"] },
    { id: "n2", type: "NAND", inputs: ["a", "n1"] },
    { id: "n3", type: "NAND", inputs: ["b", "n1"] },
    { id: "xor", type: "NAND", inputs: ["n2", "n3"] },
    { id: "n5", type: "NAND", inputs: ["n1", "n1"] },
    { id: "sum", type: "OUTPUT", inputs: ["xor"] },
    { id: "carry", type: "OUTPUT", inputs: ["n5"] },
  ],
};

let child = null;
let dataDir = null;

function stopChild() {
  if (child) {
    child.kill("SIGTERM");
    child = null;
  }
  if (dataDir) {
    try {
      rmSync(dataDir, { recursive: true, force: true });
    } catch {
      /* the evidence is printed; a temp dir that will not die is not a failed journey */
    }
    dataDir = null;
  }
}

process.on("exit", stopChild);
process.on("SIGINT", () => {
  stopChild();
  process.exit(130);
});

async function bootOwnNode() {
  dataDir = mkdtempSync(join(tmpdir(), "rarext-become-"));
  // PORT=0 asks the OS for a free port; the server's ready line names the one it got.
  // Point every on-disk path the server reads at the temp dir: the server reads
  // RAREXT_DATA / RAREXT_BLOB_DIR / RAREXT_PLACEMENTS_DIR / RAREXT_VERIFIER_OPERATORS_DIR,
  // NOT a single RAREXT_DATA_DIR. Before this, a "fresh" node silently loaded and
  // overwrote the repo's .data/rarext.json (307 MB, thousands of publications) and
  // concurrent test processes raced on that one file until requests timed out.
  child = spawn(process.execPath, ["--experimental-strip-types", serverEntry], {
    env: {
      ...process.env,
      PORT: "0",
      RAREXT_DATA: join(dataDir, "rarext.json"),
      RAREXT_BLOB_DIR: join(dataDir, "blobs"),
      RAREXT_PLACEMENTS_DIR: join(dataDir, "placements"),
      RAREXT_VERIFIER_OPERATORS_DIR: join(dataDir, "verifier-operators"),
      RAREXT_REGISTRY_ID: registryId,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  // Boot can take longer than 15 s on a loaded machine (the full suite boots
  // several nodes at once), so the bound is configurable and generous by
  // default. It is a hang guard, not a performance contract.
  const bootTimeoutMs = Number(process.env.RAREXT_BOOT_TIMEOUT_MS ?? "60000");
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`the node did not report its port within ${Math.round(bootTimeoutMs / 1000)}s`)),
      bootTimeoutMs,
    );
    child.stdout.on("data", (chunk) => {
      const match = /listening on (http:\/\/\S+)/.exec(String(chunk));
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    child.on("exit", (code) => reject(new Error(`the node exited during boot (code ${code})`)));
    child.on("error", reject);
  });
  return ready;
}

async function run() {
  if (!origin) {
    origin = await bootOwnNode();
    emit("boot", "ok", `a fresh node at ${origin} (temp data dir, registry ${registryId})`);
  } else {
    emit("boot", "ok", `an already-running node at ${origin}`);
  }

  let health;
  try {
    health = await fetchJson(`${origin}/health`);
  } catch (healthError) {
    const cause = isAborted(healthError)
      ? `the request outlived the ${requestTimeoutMs}ms bound (RAREXT_REQUEST_TIMEOUT_MS) — the node may be slow, not dead`
      : healthError instanceof Error && healthError.cause ? String(healthError.cause.code ?? healthError.cause) : "unreachable";
    emit("health", "fail", `the node did not answer at /health (${cause})`);
    return finish(1);
  }
  if (health.status !== 200) {
    emit("health", "fail", `the node answered HTTP ${health.status} at /health`);
    return finish(1);
  }
  emit("health", "ok", `registry ${health.body?.registry ?? "(unnamed)"}, ${health.body?.publications ?? 0} publication(s) on file`);

  // The operator's key and role identity are decided UP FRONT, and the key is
  // POST-QUANTUM: ML-DSA-65 (FIPS 204) via Node's native crypto. The suite is
  // derived from the key by the node, so a classical key would still be accepted
  // here — but a new operator has no reason to mint a key a quantum computer
  // could forge. The publication below is authored by a node-scoped handle
  // derived from this key, and a registered handle may not publish unsigned —
  // so the author must be a handle this node has not registered. The node is
  // asked rather than guessed: an identity that already exists would refuse the
  // unsigned build.
  const operatorKey = generateKeyPairSync("ml-dsa-65");
  const operatorJwk = operatorKey.publicKey.export({ format: "jwk" });
  const operatorKeyId = sha256(canonicalize(operatorJwk));
  const handle = await freeHandle(origin, operatorHandle(operator || "operator", operatorKeyId), operatorKeyId);
  if (!handle) {
    emit("identity", "fail", "could not find a free operator handle on this node — every candidate is already registered");
    return finish(1);
  }
  const author = await freeHandle(origin, `node-${operatorKeyId.slice(0, 8)}`, operatorKeyId);
  if (!author) {
    emit("publish", "fail", "could not find a free author handle on this node — every candidate is a registered identity, which would demand a signed publication");
    return finish(1);
  }

  const publish = await fetchJson(`${origin}/v1/publications`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      author,
      title: "the operator's first publication",
      taskId: "half-adder",
      circuit: halfAdder,
    }),
  });
  if (publish.status !== 201) {
    emit("publish", "fail", `the node refused the publication (HTTP ${publish.status}): ${JSON.stringify(publish.body).slice(0, 160)}`);
    return finish(1);
  }
  emit("publish", "ok", `publication ${String(publish.body?.id ?? "?").slice(0, 8)}… — the node verified a half-adder of NANDs`);

  const anchor = await fetchJson(`${origin}/v1/anchors`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  if (anchor.status !== 201) {
    emit("anchor", "fail", `nothing to anchor (HTTP ${anchor.status}): ${JSON.stringify(anchor.body).slice(0, 160)}`);
    return finish(1);
  }
  const anchorRoot = String(anchor.body?.root ?? "");
  emit("anchor", "ok", `anchor root ${anchorRoot.slice(0, 16)}… — the publications are committed`);

  const archive = await fetchJson(`${origin}/v1/history/${anchorRoot}`);
  if (archive.status !== 200 || archive.body?.stateRoot === undefined) {
    emit("archive", "fail", `no state archive frozen at the anchor (HTTP ${archive.status})`);
    return finish(1);
  }
  emit("archive", "ok", `state root ${String(archive.body?.stateRoot ?? "").slice(0, 16)}… — the ledger's history has begun`);

  // THE OPERATOR'S SIDE: the node just did its first real work (it committed publications and
  // froze the archive). Register the operator's key and claim the anchoring — a zero-bounty
  // receipt that says the work happened, so a community's budget decision can pay it later. The
  // script does not price the work; it only makes the operator's contribution COUNTABLE from the
  // first run, which is what a role without a record can never be.
  const registration = await fetchJson(`${origin}/v1/identities`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ handle, publicKey: operatorJwk }),
  });
  if (registration.status !== 201) {
    emit("identity", "fail", `the node refused the operator identity (HTTP ${registration.status}): ${JSON.stringify(registration.body).slice(0, 160)}`);
    return finish(1);
  }
  emit("identity", "ok", `operator ${handle} registered — key ${operatorKeyId.slice(0, 16)}… is a real identity`);

  const claimBase = {
    kind: "rarext.anchor-work.v1",
    operator: operatorKeyId,
    root: anchorRoot,
    at: new Date().toISOString(),
  };
  // ML-DSA signs the message itself (no prehash, no P1363 encoding): the same
  // canonical bytes the node recomputes, signed by the operator's post-quantum key.
  const claimSignature = signBytes(null, Buffer.from(canonicalize(claimBase)), {
    key: operatorKey.privateKey,
  }).toString("base64");
  const receipt = await fetchJson(`${origin}/v1/work/anchor`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...claimBase, signature: claimSignature }),
  });
  if (receipt.status !== 201) {
    emit("receipt", "fail", `the node refused the anchor receipt (HTTP ${receipt.status}): ${JSON.stringify(receipt.body).slice(0, 160)}`);
    return finish(1);
  }
  emit("receipt", "ok", `anchor receipt ${String(receipt.body?.receipt?.root ?? "").slice(0, 16)}… — the operator's work is COUNTED (bounty 0; a 民主 decision can pay it)`);

  const journey = spawn(process.execPath, [
    "--experimental-strip-types",
    join(scriptRoot, "scripts", "node-journey.mjs"),
    origin,
    "--registry", registryId,
    "--root", anchorRoot,
    "--allow-private",
    "--json",
  ]);
  const journeyOutput = await new Promise((resolve) => {
    let out = "";
    journey.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    journey.on("close", () => resolve(out));
  });
  let journeyVerdict = null;
  try {
    journeyVerdict = JSON.parse(journeyOutput);
  } catch {
    journeyVerdict = null;
  }
  const rails = journeyVerdict && Array.isArray(journeyVerdict.rails) ? journeyVerdict.rails : [];
  const failedRails = rails.filter((rail) => rail.ok !== true);
  if (failedRails.length > 0) {
    emit(
      "journey",
      "fail",
      `not a full node yet: ${failedRails.map((rail) => rail.rail).join(", ")} — ${failedRails
        .map((rail) => (Array.isArray(rail.evidence) ? rail.evidence.join("; ") : ""))
        .join(" | ")
        .slice(0, 220)}`,
    );
    return finish(1);
  }
  emit("journey", "ok", `FULL NODE: ${rails.map((rail) => rail.rail).join(", ")} all verified`);

  const joinUrl = publicUrl || origin;
  const admission = {
    kind: "rarext.registry-admission.v1",
    registry: {
      id: `node-${sha256(joinUrl).slice(0, 8)}`,
      url: joinUrl,
      operator: handle,
      chains: ["rarex"],
      note: `a full node (anchor ${anchorRoot.slice(0, 16)}…) asking to join ${registryId}`,
    },
    issuedAt: new Date().toISOString(),
    payOn: "admit",
  };
  emit("join", "ok", `the admission document is ready — attach it to a proposal on a registry already in the federation; the tally applies it`);
  if (publicUrl === "") {
    emit("join", "note", `the document proposes THIS machine (${origin}) — pass --url <public-origin> when the node is reachable from the network`);
  }

  // ANNOUNCE: file the join request as a real PROPOSAL on a federation node's 民主 rail. The
  // document above is what an operator would otherwise paste somewhere by hand; filing it turns
  // the ask into a live decision with a window and a tally. The script still does not DECIDE
  // anything — it proposes and attaches, exactly as any participant may; the votes apply it.
  let announcement = null;
  if (announceTarget) {
    const closesAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const document = {
      kind: "rarext.governance-proposal.v1",
      id: `admit-${admission.registry.id}`,
      title: `Admit ${admission.registry.id} to the federation`,
      question: `Should ${handle}'s node (${admission.registry.url}) join the federation's list?`,
      choices: ["admit", "reject"],
      closesAt,
      quorum: { kind: "keys", value: 1 },
      policy: { kind: "key" },
    };
    const created = await fetchJson(`${announceTarget}/v1/governance/proposals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(document),
    });
    if (created.status === 201 && typeof created.body?.root === "string") {
      const proposalRootValue = created.body.root;
      const attached = await fetchJson(`${announceTarget}/v1/governance/proposals/${proposalRootValue}/admission`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(admission),
      });
      if (attached.status === 201) {
        announcement = { target: announceTarget, proposalRoot: proposalRootValue, closesAt, votes: `${announceTarget}/v1/governance/proposals/${proposalRootValue}/votes` };
        emit("announce", "ok", `filed as proposal ${proposalRootValue.slice(0, 16)}… on ${announceTarget} — it closes ${closesAt}; the community votes, the tally applies`);
      } else if (attached.status === 409) {
        emit("announce", "note", `a decision for this registry is already open on ${announceTarget} — one decision at a time (the rail's own rule)`);
      } else {
        emit("announce", "fail", `the target refused the attach (HTTP ${attached.status}): ${JSON.stringify(attached.body).slice(0, 160)}`);
        return finish(1);
      }
    } else if (created.status === 409) {
      emit("announce", "note", `a proposal with this id already exists on ${announceTarget} — the join request is already filed`);
    } else {
      emit("announce", "fail", `the target refused the proposal (HTTP ${created.status}): ${JSON.stringify(created.body).slice(0, 160)}`);
      return finish(1);
    }
  }

  const anchorReceipt = receipt.body?.receipt ?? null;
  if (asJson) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          origin,
          anchorRoot,
          stateRoot: archive.body?.stateRoot,
          operator: { handle, keyId: operatorKeyId },
          anchorReceipt,
          announcement,
          admission,
          events,
        },
        null,
        2,
      ),
    );
  } else {
    console.log("\n--- join request (attach to a governance proposal) ---");
    console.log(JSON.stringify(admission, null, 2));
    console.log("\n--- the operator's first work receipt (bounty 0; a decision can pay it) ---");
    console.log(JSON.stringify(anchorReceipt, null, 2));
  }
  return finish(0);
}

function finish(code) {
  stopChild();
  if (asJson && code !== 0) {
    console.log(JSON.stringify({ ok: false, events }, null, 2));
  }
  process.exit(code);
}

run().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  emit(
    "become-a-node",
    "fail",
    isAborted(error)
      ? `a request after the last-named step outlived the ${requestTimeoutMs}ms bound (RAREXT_REQUEST_TIMEOUT_MS): ${message}`
      : message,
  );
  finish(1);
});
