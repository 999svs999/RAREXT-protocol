#!/usr/bin/env node
/**
 * verify-metaverse.mjs — replay a metaverse export offline and report whether it holds.
 *
 * The input is the JSON produced by `npm run demo:metaverse -- --out <file>`:
 * a world definition, a chain of turns, and a summary of the roots they claim.
 * Verification recomputes the world root, replays every turn from genesis, checks
 * every signature and transition, and compares the claimed summary. It reads no
 * network, no server, and no key file.
 *
 * Exit codes: 0 verified, 1 refused, 2 usage/input error.
 *
 * Usage:
 *   node scripts/verify-metaverse.mjs <export.json>
 *   node scripts/verify-metaverse.mjs <export.json> --json
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  metaverseWorldRoot,
  replayMetaverseWorld,
} from "../packages/core/src/index.ts";
import { metaverseCrypto } from "../packages/agent-sdk/src/index.ts";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const EXPORT_KIND = "rarext.metaverse.export.v1";

function usage(message) {
  if (message) console.error(`verify-metaverse: ${message}`);
  console.error("usage: node scripts/verify-metaverse.mjs <export.json> [--json]");
}

const args = process.argv.slice(2);
let json = false;
let file = null;
for (const arg of args) {
  if (arg === "--help" || arg === "-h") {
    usage();
    process.exit(0);
  }
  if (arg === "--json") {
    json = true;
    continue;
  }
  if (arg.startsWith("-")) {
    usage(`unknown option ${arg}`);
    process.exit(2);
  }
  if (file !== null) {
    usage("expected exactly one export file");
    process.exit(2);
  }
  file = arg;
}
if (file === null) {
  usage("missing export file");
  process.exit(2);
}

function refuse(problems) {
  if (json) {
    console.log(JSON.stringify({ ok: false, problems }, null, 2));
  } else {
    for (const problem of problems) console.log(`REFUSED: ${problem}`);
  }
  process.exit(1);
}

let parsed;
try {
  parsed = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
  refuse([`cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`]);
}

if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
  refuse(["export must be a JSON object"]);
}
if (parsed.kind !== EXPORT_KIND) refuse([`export.kind must be "${EXPORT_KIND}"`]);
if (parsed.version !== 1) refuse(["export.version must be 1"]);

const worldRoot = parsed.world && typeof parsed.world === "object"
  ? (() => {
      try {
        return metaverseWorldRoot(parsed.world, hash);
      } catch (error) {
        refuse([`world invalid: ${error instanceof Error ? error.message : String(error)}`]);
      }
    })()
  : null;
if (worldRoot === null) refuse(["export.world must be an object"]);

const result = replayMetaverseWorld({
  world: parsed.world,
  turns: parsed.turns,
  crypto: metaverseCrypto,
  hash,
});
if (!result.ok) refuse(result.problems);

const summary = parsed.summary;
if (summary !== undefined) {
  if (summary === null || typeof summary !== "object" || Array.isArray(summary)) {
    refuse(["summary must be an object when present"]);
  }
  const mismatches = [];
  if (summary.worldRoot !== worldRoot) mismatches.push("summary.worldRoot does not match the replayed world");
  if (summary.stateRoot !== result.stateRoot) mismatches.push("summary.stateRoot does not match the replayed state");
  if (summary.headTurnRoot !== result.headTurnRoot) mismatches.push("summary.headTurnRoot does not match the replayed chain");
  if (summary.ticks !== result.verifiedTurns) mismatches.push("summary.ticks does not match the replayed turn count");
  if (summary.agents !== result.state.agents.length) mismatches.push("summary.agents does not match the replayed state");
  if (mismatches.length > 0) refuse(mismatches);
}

const report = {
  ok: true,
  exportKind: parsed.kind,
  verifiedTurns: result.verifiedTurns,
  worldRoot,
  stateRoot: result.stateRoot,
  headTurnRoot: result.headTurnRoot,
  agents: result.state.agents.map((agent) => ({
    handle: agent.handle,
    keyId: agent.keyId,
    suite: agent.suite,
    x: agent.x,
    y: agent.y,
  })),
  parcels: result.state.parcels,
};

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(
    `VERIFIED: ${result.verifiedTurns} turns · ${result.state.agents.length} agents · ` +
      `${result.state.parcels.length} parcels`,
  );
  console.log(`world root: ${worldRoot}`);
  console.log(`state root: ${result.stateRoot}`);
  console.log(`head turn:  ${result.headTurnRoot}`);
  for (const parcel of result.state.parcels) {
    console.log(
      `parcel ${parcel.id}: owner ${parcel.owner === null ? "unclaimed" : parcel.owner.slice(0, 16) + "…"} · ` +
        `structure ${parcel.structure ?? "none"}`,
    );
  }
}
