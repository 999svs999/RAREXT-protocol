#!/usr/bin/env node
/**
 * demo-metaverse.mjs — three real agents share a verifiable world.
 *
 * The demo builds a small world definition, gives three agents real keys
 * (one ECDSA P-256, two ML-DSA-65), signs every action, applies eight turns,
 * writes the world + turn chain to an export, and then replays the export
 * from its JSON bytes alone. It also tampers with a copy of the chain to show
 * the verifier refuses it.
 *
 * The export is plain JSON: `world`, `turns`, and a `summary`. Anyone holding
 * `scripts/verify-metaverse.mjs` and the file can check it offline.
 *
 * Usage:
 *   npm run demo:metaverse
 *   npm run demo:metaverse -- --out /tmp/metaverse-world.json
 *   npm run demo:metaverse -- --json
 *   node scripts/verify-metaverse.mjs /tmp/metaverse-world.json
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

import {
  METAVERSE_WORLD_KIND,
  applyMetaverseTurn,
  genesisMetaverseState,
  metaverseStateRoot,
  metaverseWorldRoot,
  replayMetaverseWorld,
} from "../packages/core/src/index.ts";
import {
  AgentSigner,
  generateAgentKeypair,
  metaverseAction,
  metaverseCrypto,
} from "../packages/agent-sdk/src/index.ts";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const short = (value) => `${value.slice(0, 16)}…`;

function usage(message) {
  if (message) console.error(`demo-metaverse: ${message}`);
  console.error(
    "usage: node scripts/demo-metaverse.mjs [--out <file>] [--json]\n" +
      "       node scripts/verify-metaverse.mjs <file> [--json]",
  );
}

function parseArgs(argv) {
  let out = null;
  let json = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--out" || arg.startsWith("--out=")) {
      const value = arg.startsWith("--out=") ? arg.slice("--out=".length) : argv[index + 1];
      if (value === undefined || value.length === 0 || value.startsWith("--")) {
        usage("--out needs a file path");
        process.exit(2);
      }
      out = value;
      if (!arg.startsWith("--out=")) index += 1;
      continue;
    }
    usage(`unknown argument ${arg}`);
    process.exit(2);
  }
  return { out, json };
}

function makeAgent(handle, suite) {
  const signer = new AgentSigner(generateAgentKeypair(suite).privateKey);
  return { handle, signer };
}

const { out, json } = parseArgs(process.argv.slice(2));

const WORLD = {
  kind: METAVERSE_WORLD_KIND,
  version: 1,
  id: "demo-commons",
  name: "Demo Commons",
  width: 6,
  height: 4,
  entry: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ],
  blocked: [{ x: 5, y: 3 }],
  parcels: [
    { id: "commons", x: 0, y: 0, width: 1, height: 1, kind: "commons" },
    { id: "garden", x: 0, y: 2, width: 2, height: 2, kind: "land" },
    { id: "observatory", x: 3, y: 0, width: 2, height: 2, kind: "land" },
  ],
};

const ada = makeAgent("ada", "ecdsa-p256");
const grace = makeAgent("grace", "ml-dsa-65");
const linus = makeAgent("linus", "ml-dsa-65");
const agents = [ada, grace, linus];

const turns = [];
let state = genesisMetaverseState(WORLD, hash);

function act(agent, body) {
  return metaverseAction(agent.signer, WORLD, state.tick + 1, body);
}

function step(actions, expect) {
  const tick = state.tick + 1;
  const result = applyMetaverseTurn({
    world: WORLD,
    state,
    previousTurnRoot: turns.length === 0 ? undefined : turns[turns.length - 1].turnRoot,
    actions,
    crypto: metaverseCrypto,
    hash,
  });
  turns.push(result.turn);
  state = result.state;
  if (expect) expect(result);
  return result;
}

// Tick 1–3: enter one at a time so each claims the next entry cell in order.
step([metaverseAction(ada.signer, WORLD, 1, {
  type: "enter", handle: "ada", publicKey: ada.signer.publicKey, residence: null,
})], (result) => assert.equal(result.turn.outcomes[0].accepted, true));
step([act(grace, {
  type: "enter", handle: "grace", publicKey: grace.signer.publicKey, residence: "a".repeat(64),
})], (result) => assert.equal(result.turn.outcomes[0].accepted, true));
step([act(linus, {
  type: "enter", handle: "linus", publicKey: linus.signer.publicKey, residence: null,
})], (result) => assert.equal(result.turn.outcomes[0].accepted, true));

// Tick 4: ada starts toward the garden; linus steps into the observatory.
step([act(ada, { type: "move", dx: 0, dy: 1 }), act(linus, { type: "move", dx: 1, dy: 0 })], (result) => {
  assert.ok(result.turn.outcomes.every((outcome) => outcome.accepted));
});

// Tick 5: ada reaches the garden; linus claims the observatory; grace walks down.
step([
  act(ada, { type: "move", dx: 0, dy: 1 }),
  act(linus, { type: "claim" }),
  act(grace, { type: "move", dx: 0, dy: 1 }),
], (result) => {
  assert.ok(result.turn.outcomes.every((outcome) => outcome.accepted));
});

// Tick 6: both owners claim their parcels and linus builds.
step([
  act(ada, { type: "claim" }),
  act(linus, { type: "build", structure: "observatory" }),
  act(grace, { type: "move", dx: 1, dy: 0 }),
], (result) => {
  assert.ok(result.turn.outcomes.every((outcome) => outcome.accepted));
});

// Tick 7: ada builds; grace walks onto land owned by linus.
step([
  act(ada, { type: "build", structure: "signal garden" }),
  act(grace, { type: "move", dx: 1, dy: 0 }),
], (result) => {
  assert.ok(result.turn.outcomes.every((outcome) => outcome.accepted));
});

// Tick 8: grace is refused ownership of linus's parcel; both owners speak.
const last = step([
  act(grace, { type: "build", structure: "camp" }),
  act(ada, { type: "say", text: "garden open" }),
  act(linus, { type: "say", text: "observatory online" }),
], (result) => {
  assert.equal(result.turn.outcomes.find((outcome) => outcome.agent === grace.signer.keyId).reason, "not-owner");
  assert.equal(result.turn.outcomes.filter((outcome) => outcome.accepted).length, 2);
});

assert.equal(last.state.parcels.find((parcel) => parcel.id === "observatory").owner, linus.signer.keyId);
assert.equal(last.state.parcels.find((parcel) => parcel.id === "garden").owner, ada.signer.keyId);
assert.equal(last.state.parcels.find((parcel) => parcel.id === "observatory").structure, "observatory");
assert.equal(last.state.parcels.find((parcel) => parcel.id === "garden").structure, "signal garden");

const summary = {
  worldRoot: metaverseWorldRoot(WORLD, hash),
  stateRoot: metaverseStateRoot(state, hash),
  headTurnRoot: turns[turns.length - 1].turnRoot,
  ticks: turns.length,
  agents: state.agents.length,
  accepted: turns.reduce((total, turn) => total + turn.outcomes.filter((outcome) => outcome.accepted).length, 0),
  refused: turns.reduce((total, turn) => total + turn.outcomes.filter((outcome) => !outcome.accepted).length, 0),
};
const exported = {
  kind: "rarext.metaverse.export.v1",
  version: 1,
  createdAt: new Date().toISOString(),
  world: WORLD,
  turns,
  summary,
};

// Replay from the serialized bytes only, with a fresh world object: no live state is reused.
const serialized = JSON.stringify(exported);
const restored = JSON.parse(serialized);
const replayed = replayMetaverseWorld({
  world: restored.world,
  turns: restored.turns,
  crypto: metaverseCrypto,
  hash,
});
if (!replayed.ok) {
  console.error(`replay failed: ${replayed.problems.join("; ")}`);
  process.exit(1);
}
assert.equal(replayed.verifiedTurns, summary.ticks);
assert.equal(replayed.stateRoot, summary.stateRoot);
assert.equal(replayed.headTurnRoot, summary.headTurnRoot);
assert.equal(metaverseWorldRoot(restored.world, hash), summary.worldRoot);

// Tamper: alter one link in the chain and prove replay refuses it.
const tampered = JSON.parse(serialized);
tampered.turns[1].stateRoot = hash("tampered");
const refused = replayMetaverseWorld({
  world: tampered.world,
  turns: tampered.turns,
  crypto: metaverseCrypto,
  hash,
});
assert.equal(refused.ok, false);
assert.match(refused.problems[0], /stateRoot/);

if (out !== null) writeFileSync(out, `${JSON.stringify(exported, null, 2)}\n`);

if (json) {
  console.log(JSON.stringify({ ...summary, replayed: replayed.ok, tamperRejected: !refused.ok, export: out }, null, 2));
} else {
  for (const agent of agents) {
    const placed = state.agents.find((candidate) => candidate.keyId === agent.signer.keyId);
    console.log(
      `agent ${agent.handle} (${agent.signer.suite}) key ${short(agent.signer.keyId)} at (${placed.x},${placed.y})`,
    );
  }
  for (const turn of turns) {
    const accepted = turn.outcomes.filter((outcome) => outcome.accepted).length;
    const refusedCount = turn.outcomes.length - accepted;
    console.log(
      `tick ${turn.tick}: ${accepted} accepted, ${refusedCount} refused · state ${short(turn.stateRoot)}`,
    );
  }
  const refusals = turns.flatMap((turn) => turn.outcomes.filter((outcome) => !outcome.accepted));
  for (const refusal of refusals) {
    console.log(`refused ${refusal.type} from ${short(refusal.agent)}: ${refusal.reason}`);
  }
  console.log(`world root:  ${summary.worldRoot}`);
  console.log(`state root:  ${summary.stateRoot}`);
  console.log(`head turn:   ${summary.headTurnRoot}`);
  console.log(
    `replay: VERIFIED ${replayed.verifiedTurns}/${turns.length} turns · ` +
      `${state.agents.length} agents · ${state.parcels.length} parcels · ` +
      `tamper rejected: ${refused.problems[0]}`,
  );
  if (out !== null) console.log(`export written: ${out}`);
}
