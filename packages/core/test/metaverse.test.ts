import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

import {
  METAVERSE_ACTION_KIND,
  METAVERSE_GENESIS_TURN_ROOT,
  METAVERSE_STATE_KIND,
  METAVERSE_TURN_KIND,
  METAVERSE_WORLD_KIND,
  applyMetaverseTurn,
  canonicalize,
  genesisMetaverseState,
  metaverseActionProblems,
  metaverseActionStatement,
  metaverseStateProblems,
  metaverseStateRoot,
  metaverseTurnProblems,
  metaverseWorldProblems,
  metaverseWorldRoot,
  replayMetaverseWorld,
} from "../src/index.ts";
import type {
  JsonWebKey,
  MetaverseAction,
  MetaverseActionBody,
  MetaverseCrypto,
  MetaverseState,
  MetaverseTurn,
  MetaverseUnsignedAction,
  MetaverseWorld,
  SignatureSuite,
} from "../src/index.ts";

const hash = (value: string): string => createHash("sha256").update(value).digest("hex");

// A deterministic stand-in for real signatures: sensitive to the signer, the suite and the
// exact canonical statement. The SDK proves the real crypto port; what is exercised here is
// the world transition and replay contract.
const secretFor = (publicKey: JsonWebKey): string => `secret:${canonicalize(publicKey)}`;
const signStatement = (publicKey: JsonWebKey, statement: unknown): string =>
  createHash("sha256")
    .update(`${secretFor(publicKey)}|${canonicalize(statement)}`)
    .digest("base64");

const crypto: MetaverseCrypto = {
  keyIdOf: (publicKey) => hash(canonicalize(publicKey)),
  suiteOf: (publicKey) => {
    const key = publicKey as unknown as Record<string, unknown>;
    return key.kty === "EC" && key.crv === "P-256" ? "ecdsa-p256" : null;
  },
  verify: (publicKey, payload, signature, suite) =>
    suite === "ecdsa-p256" && signature === signStatement(publicKey, payload),
};

interface TestAgent {
  handle: string;
  publicKey: JsonWebKey;
  keyId: string;
  suite: SignatureSuite;
}

function makeAgent(handle: string): TestAgent {
  const publicKey: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: Buffer.from(`${handle}:x`).toString("base64url"),
    y: Buffer.from(`${handle}:y`).toString("base64url"),
  };
  return { handle, publicKey, keyId: hash(canonicalize(publicKey)), suite: "ecdsa-p256" };
}

const alice = makeAgent("alice");
const bob = makeAgent("bob");
const carol = makeAgent("carol");

const WORLD: MetaverseWorld = {
  kind: METAVERSE_WORLD_KIND,
  version: 1,
  id: "test-world",
  name: "Test World",
  width: 5,
  height: 4,
  entry: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ],
  blocked: [{ x: 2, y: 1 }],
  parcels: [
    { id: "commons", x: 0, y: 0, width: 1, height: 1, kind: "commons" },
    { id: "north", x: 3, y: 0, width: 2, height: 2, kind: "land" },
    { id: "south", x: 0, y: 2, width: 2, height: 2, kind: "land" },
  ],
};

function action(
  agent: TestAgent,
  tick: number,
  body: MetaverseActionBody,
  world: MetaverseWorld = WORLD,
): MetaverseAction {
  const unsigned: MetaverseUnsignedAction = {
    kind: METAVERSE_ACTION_KIND,
    version: 1,
    world: world.id,
    worldRoot: metaverseWorldRoot(world, hash),
    tick,
    agent: agent.keyId,
    suite: agent.suite,
    body,
  };
  return { ...unsigned, signature: signStatement(agent.publicKey, metaverseActionStatement(unsigned)) };
}

function enter(agent: TestAgent, tick: number, residence: string | null = null): MetaverseAction {
  return action(agent, tick, {
    type: "enter",
    handle: agent.handle,
    publicKey: agent.publicKey,
    residence,
  });
}

function play(world: MetaverseWorld, state: MetaverseState, turns: MetaverseTurn[], actions: unknown[]) {
  const result = applyMetaverseTurn({
    world,
    state,
    previousTurnRoot: turns.length === 0 ? undefined : turns[turns.length - 1]!.turnRoot,
    actions,
    crypto,
    hash,
  });
  turns.push(result.turn);
  return result;
}

function agentAt(state: MetaverseState, agent: TestAgent) {
  const found = state.agents.find((candidate) => candidate.keyId === agent.keyId);
  assert.ok(found, `expected ${agent.handle} to be present`);
  return found;
}

test("a world definition validates shape, parcels and entry cells", () => {
  assert.deepEqual(metaverseWorldProblems(WORLD), []);

  const overlapping = {
    ...WORLD,
    parcels: [
      { id: "a", x: 0, y: 0, width: 2, height: 2, kind: "land" },
      { id: "b", x: 1, y: 1, width: 2, height: 2, kind: "land" },
    ],
  } as unknown as MetaverseWorld;
  assert.match(metaverseWorldProblems(overlapping).join("\n"), /overlaps/);

  const blockedEntry = { ...WORLD, entry: [{ x: 2, y: 1 }] } as unknown as MetaverseWorld;
  assert.match(metaverseWorldProblems(blockedEntry).join("\n"), /is blocked/);

  const outOfBounds = { ...WORLD, width: 2 } as unknown as MetaverseWorld;
  assert.match(metaverseWorldProblems(outOfBounds).join("\n"), /fit inside the grid/);

  const extra = { ...WORLD, surprise: true } as unknown as MetaverseWorld;
  assert.match(metaverseWorldProblems(extra).join("\n"), /unknown field "surprise"/);

  const duplicateParcel = {
    ...WORLD,
    parcels: [WORLD.parcels[0], { ...WORLD.parcels[0], x: 1, y: 2 }],
  } as unknown as MetaverseWorld;
  assert.match(metaverseWorldProblems(duplicateParcel).join("\n"), /repeats id/);
});

test("genesis is empty, sorted by parcel id and content-addressed", () => {
  const state = genesisMetaverseState(WORLD, hash);
  assert.equal(state.kind, METAVERSE_STATE_KIND);
  assert.equal(state.tick, 0);
  assert.deepEqual(state.agents, []);
  assert.deepEqual(state.parcels, [
    { id: "commons", owner: null, structure: null },
    { id: "north", owner: null, structure: null },
    { id: "south", owner: null, structure: null },
  ]);
  assert.match(metaverseStateRoot(state, hash), /^[0-9a-f]{64}$/);
  assert.deepEqual(metaverseStateProblems(state, WORLD), []);
  assert.equal(
    metaverseStateRoot(state, hash),
    metaverseStateRoot(genesisMetaverseState(WORLD, hash), hash),
  );
});

test("agents enter in key order, are placed in entry cells, and can carry a residence digest", () => {
  const state = genesisMetaverseState(WORLD, hash);
  const turns: MetaverseTurn[] = [];
  const residence = "a".repeat(64);
  // Pass in arrival order; placement follows sorted key ids and entry-cell order.
  const first = play(WORLD, state, turns, [enter(bob, 1), enter(alice, 1, residence)]);
  assert.equal(first.turn.tick, 1);
  assert.equal(first.turn.previousTurnRoot, METAVERSE_GENESIS_TURN_ROOT);
  assert.equal(first.turn.outcomes.length, 2);
  assert.ok(first.turn.outcomes.every((outcome) => outcome.accepted));
  assert.deepEqual(
    first.turn.outcomes.map((outcome) => outcome.agent).sort(),
    [alice.keyId, bob.keyId].sort(),
  );

  // State keeps agents sorted by key id.
  const keys = first.state.agents.map((agent) => agent.keyId);
  assert.deepEqual(keys, [...keys].sort());
  assert.deepEqual(
    first.state.agents.map((agent) => agent.keyId),
    [alice.keyId, bob.keyId].sort(),
  );

  const placedAlice = agentAt(first.state, alice);
  const placedBob = agentAt(first.state, bob);
  assert.equal(placedAlice.handle, "alice");
  assert.equal(placedAlice.residence, residence);
  assert.equal(placedAlice.joinedTick, 1);
  assert.equal(placedBob.residence, null);

  // The smaller key id chose the first entry cell; the other took the next free one.
  const ordered = [alice, bob].sort((left, right) => (left.keyId < right.keyId ? -1 : 1));
  assert.deepEqual(
    [agentAt(first.state, ordered[0]), agentAt(first.state, ordered[1])].map((agent) => [agent.x, agent.y]),
    WORLD.entry.map((cell) => [cell.x, cell.y]),
  );

  const replayed = replayMetaverseWorld({ world: WORLD, turns, crypto, hash });
  assert.equal(replayed.ok, true);
  assert.equal(replayed.verifiedTurns, 1);
  assert.equal(replayed.headTurnRoot, first.turn.turnRoot);
  assert.equal(replayed.stateRoot, first.turn.stateRoot);
});

test("refuses bad signatures, wrong world, wrong tick, handles and duplicate per-agent actions", () => {
  const state = genesisMetaverseState(WORLD, hash);
  const turns: MetaverseTurn[] = [];

  const forged = enter(alice, 1);
  forged.signature = signStatement(bob.publicKey, metaverseActionStatement(forged));
  const wrongTick = enter(bob, 2);
  const wrongWorld = action(carol, 1, { type: "say", text: "wrong world" }, { ...WORLD, id: "other" });
  const malformed = { ...enter(bob, 1), extra: 1 };

  const turn = play(WORLD, state, turns, [forged, wrongTick, wrongWorld, malformed]);
  assert.equal(turn.turn.outcomes.length, 4);
  assert.ok(turn.turn.outcomes.every((outcome) => !outcome.accepted));
  assert.deepEqual(
    turn.turn.outcomes.map((outcome) => outcome.reason).sort(),
    ["invalid-signature", "malformed", "wrong-tick", "wrong-world"],
  );
  assert.equal(turn.state.agents.length, 0);

  // A grammar-valid action from an absent agent is refused, not silently accepted.
  const second = play(WORLD, turn.state, turns, [
    enter(alice, 2),
    action(alice, 2, { type: "say", text: "hi" }),
  ]);
  assert.equal(second.turn.outcomes.find((outcome) => outcome.type === "enter")!.accepted, true);
  assert.equal(second.turn.outcomes.find((outcome) => outcome.type === "say")!.reason, "not-present");
  assert.equal(second.state.agents.length, 1);

  // Two authenticated actions from one agent in one tick are both refused.
  const third = play(WORLD, second.state, turns, [enter(alice, 3), enter(alice, 3)]);
  assert.deepEqual(
    third.turn.outcomes.map((outcome) => outcome.reason),
    ["duplicate-agent", "duplicate-agent"],
  );
  assert.equal(third.state.agents.length, 1);

  // Handle collision and then a clean entry into the remaining entry cell.
  const sameHandle = action(bob, 4, {
    type: "enter",
    handle: "alice",
    publicKey: bob.publicKey,
    residence: null,
  });
  const fourth = play(WORLD, third.state, turns, [sameHandle]);
  assert.equal(fourth.turn.outcomes[0]!.reason, "handle-taken");
  const fifth = play(WORLD, fourth.state, turns, [enter(bob, 5)]);
  assert.equal(fifth.turn.outcomes[0]!.accepted, true);
  assert.deepEqual([agentAt(fifth.state, bob).x, agentAt(fifth.state, bob).y], [1, 0]);

  // A third entrant has no entry cell left.
  const sixth = play(WORLD, fifth.state, turns, [enter(carol, 6)]);
  assert.equal(sixth.turn.outcomes[0]!.reason, "entry-full");

  const replayed = replayMetaverseWorld({ world: WORLD, turns, crypto, hash });
  assert.equal(replayed.ok, true);
  assert.equal(replayed.verifiedTurns, 6);
  assert.equal(replayed.state!.agents.length, 2);
});

test("moves are simultaneous with contest, occupancy, bounds and blocked-cell rules", () => {
  // Enter one per tick so each takes the first free entry cell.
  const chain: MetaverseTurn[] = [];
  let s = play(WORLD, genesisMetaverseState(WORLD, hash), chain, [enter(alice, 1)]).state;
  s = play(WORLD, s, chain, [enter(bob, 2)]).state;
  assert.deepEqual([agentAt(s, alice).x, agentAt(s, alice).y], [0, 0]);
  assert.deepEqual([agentAt(s, bob).x, agentAt(s, bob).y], [1, 0]);

  // Both target the same empty cell (0,1): contested, nobody moves.
  const contested = play(WORLD, s, chain, [
    action(alice, 3, { type: "move", dx: 0, dy: 1 }),
    action(bob, 3, { type: "move", dx: -1, dy: 1 }),
  ]);
  assert.deepEqual(contested.turn.outcomes.map((outcome) => outcome.reason), ["contested", "contested"]);
  assert.deepEqual([agentAt(contested.state, alice).x, agentAt(contested.state, alice).y], [0, 0]);
  assert.deepEqual([agentAt(contested.state, bob).x, agentAt(contested.state, bob).y], [1, 0]);
  s = contested.state;

  // Clear moves: alice to (0,1), bob to (2,0).
  s = play(WORLD, s, chain, [
    action(alice, 4, { type: "move", dx: 0, dy: 1 }),
    action(bob, 4, { type: "move", dx: 1, dy: 0 }),
  ]).state;
  assert.deepEqual([agentAt(s, alice).x, agentAt(s, alice).y], [0, 1]);
  assert.deepEqual([agentAt(s, bob).x, agentAt(s, bob).y], [2, 0]);

  // alice to (1,1); bob to (1,0).
  s = play(WORLD, s, chain, [
    action(alice, 5, { type: "move", dx: 1, dy: 0 }),
    action(bob, 5, { type: "move", dx: -1, dy: 0 }),
  ]).state;

  // bob moves into alice's stationary cell: occupied, refused.
  const occupied = play(WORLD, s, chain, [action(bob, 6, { type: "move", dx: 0, dy: 1 })]);
  assert.equal(occupied.turn.outcomes[0]!.reason, "occupied");
  assert.deepEqual([agentAt(occupied.state, bob).x, agentAt(occupied.state, bob).y], [1, 0]);
  s = occupied.state;

  // bob steps off the top edge (out of bounds); alice moves to (0,1).
  const edge = play(WORLD, s, chain, [
    action(bob, 7, { type: "move", dx: 0, dy: -1 }),
    action(alice, 7, { type: "move", dx: -1, dy: 0 }),
  ]);
  assert.equal(edge.turn.outcomes.find((outcome) => outcome.agent === bob.keyId)!.reason, "out-of-bounds");
  assert.equal(edge.turn.outcomes.find((outcome) => outcome.agent === alice.keyId)!.accepted, true);
  s = edge.state;

  // alice to (1,1); bob to (2,0).
  s = play(WORLD, s, chain, [
    action(alice, 8, { type: "move", dx: 1, dy: 0 }),
    action(bob, 8, { type: "move", dx: 1, dy: 0 }),
  ]).state;

  // bob tries to step onto the blocked cell (2,1).
  const blocked = play(WORLD, s, chain, [action(bob, 9, { type: "move", dx: 0, dy: 1 })]);
  assert.equal(blocked.turn.outcomes[0]!.reason, "blocked");
  assert.deepEqual([agentAt(blocked.state, bob).x, agentAt(blocked.state, bob).y], [2, 0]);
  assert.deepEqual([agentAt(blocked.state, alice).x, agentAt(blocked.state, alice).y], [1, 1]);

  const replayed = replayMetaverseWorld({ world: WORLD, turns: chain, crypto, hash });
  assert.equal(replayed.ok, true);
  assert.equal(replayed.verifiedTurns, chain.length);
  assert.equal(replayed.headTurnRoot, blocked.turn.turnRoot);
});

test("swap is allowed when both agents move into each other's cells", () => {
  const turns: MetaverseTurn[] = [];
  let state = play(WORLD, genesisMetaverseState(WORLD, hash), turns, [enter(alice, 1)]).state;
  state = play(WORLD, state, turns, [enter(bob, 2)]).state;
  const swap = play(WORLD, state, turns, [
    action(alice, 3, { type: "move", dx: 1, dy: 0 }),
    action(bob, 3, { type: "move", dx: -1, dy: 0 }),
  ]);
  assert.deepEqual(swap.turn.outcomes.map((outcome) => outcome.accepted), [true, true]);
  assert.deepEqual([agentAt(swap.state, alice).x, agentAt(swap.state, alice).y], [1, 0]);
  assert.deepEqual([agentAt(swap.state, bob).x, agentAt(swap.state, bob).y], [0, 0]);
  assert.equal(replayMetaverseWorld({ world: WORLD, turns, crypto, hash }).ok, true);
});

test("claim and build enforce parcel ownership; commons cannot be claimed", () => {
  const turns: MetaverseTurn[] = [];
  let state = play(WORLD, genesisMetaverseState(WORLD, hash), turns, [enter(alice, 1)]).state;
  state = play(WORLD, state, turns, [enter(bob, 2)]).state;
  assert.deepEqual([agentAt(state, alice).x, agentAt(state, alice).y], [0, 0]);

  const commons = play(WORLD, state, turns, [action(alice, 3, { type: "claim" })]);
  assert.equal(commons.turn.outcomes[0]!.reason, "not-claimable");

  const down = play(WORLD, commons.state, turns, [action(alice, 4, { type: "move", dx: 0, dy: 1 })]);
  assert.equal(down.turn.outcomes[0]!.accepted, true);

  const nowhere = play(WORLD, down.state, turns, [action(alice, 5, { type: "claim" })]);
  assert.equal(nowhere.turn.outcomes[0]!.reason, "no-parcel");

  const down2 = play(WORLD, nowhere.state, turns, [action(alice, 6, { type: "move", dx: 0, dy: 1 })]);
  assert.equal(down2.turn.outcomes[0]!.accepted, true);

  const claim = play(WORLD, down2.state, turns, [action(alice, 7, { type: "claim" })]);
  assert.deepEqual(claim.turn.outcomes[0], { agent: alice.keyId, type: "claim", accepted: true, reason: null });
  assert.equal(claim.state.parcels.find((parcel) => parcel.id === "south")!.owner, alice.keyId);

  const again = play(WORLD, claim.state, turns, [action(alice, 8, { type: "claim" })]);
  assert.equal(again.turn.outcomes[0]!.reason, "already-owned");

  const build = play(WORLD, again.state, turns, [action(alice, 9, { type: "build", structure: "signal tower" })]);
  assert.equal(build.turn.outcomes[0]!.accepted, true);
  assert.equal(build.state.parcels.find((parcel) => parcel.id === "south")!.structure, "signal tower");

  // Bob walks into alice's parcel from (1,0) and cannot build there.
  const b1 = play(WORLD, build.state, turns, [action(bob, 10, { type: "move", dx: 0, dy: 1 })]);
  assert.equal(b1.turn.outcomes[0]!.accepted, true);
  const b2 = play(WORLD, b1.state, turns, [action(bob, 11, { type: "move", dx: 0, dy: 1 })]);
  assert.equal(b2.turn.outcomes[0]!.accepted, true);
  const intrude = play(WORLD, b2.state, turns, [action(bob, 12, { type: "build", structure: "camp" })]);
  assert.equal(intrude.turn.outcomes[0]!.reason, "not-owner");
  assert.equal(intrude.state.parcels.find((parcel) => parcel.id === "south")!.structure, "signal tower");

  const say = play(WORLD, intrude.state, turns, [action(bob, 13, { type: "say", text: "hello world" })]);
  assert.equal(say.turn.outcomes[0]!.accepted, true);

  const replayed = replayMetaverseWorld({ world: WORLD, turns, crypto, hash });
  assert.equal(replayed.ok, true);
  assert.equal(replayed.verifiedTurns, turns.length);
  assert.equal(replayed.state!.parcels.find((parcel) => parcel.id === "south")!.owner, alice.keyId);
  assert.equal(replayed.state!.parcels.find((parcel) => parcel.id === "south")!.structure, "signal tower");
});

test("action, turn and state structural checks name bad inputs", () => {
  const state = genesisMetaverseState(WORLD, hash);
  const turns: MetaverseTurn[] = [];
  const turn = play(WORLD, state, turns, [
    enter(alice, 1),
    action(bob, 1, { type: "say", text: "x".repeat(281) }),
    action(bob, 1, { type: "move", dx: 0, dy: 0 }),
    action(bob, 1, { type: "build", structure: "" }),
    action(bob, 1, { type: "unknown" as never }),
  ]).turn;

  const enterOutcome = turn.outcomes.find((outcome) => outcome.type === "enter");
  assert.equal(enterOutcome!.accepted, true);
  assert.ok(
    turn.outcomes.filter((outcome) => outcome.type !== "enter").every((outcome) => outcome.reason === "malformed"),
  );

  assert.ok(metaverseActionProblems({ ...enter(alice, 1), extra: true }).some((p) => p.includes("unknown field")));
  assert.ok(metaverseActionProblems({ ...enter(alice, 1), signature: "not base64!!" }).some((p) => p.includes("base64")));
  assert.ok(metaverseActionProblems({ ...enter(alice, 1), tick: 0 }).some((p) => p.includes("positive integer")));
  assert.ok(
    metaverseActionProblems({
      ...enter(alice, 1),
      body: { type: "enter", handle: "alice", publicKey: { kty: "EC", d: "secret" }, residence: null },
    })
      .join("\n")
      .includes("private key material"),
  );
  assert.ok(metaverseActionProblems({ ...enter(alice, 1), agent: "not-a-key" }).some((p) => p.includes("64-hex")));
  assert.ok(metaverseTurnProblems({ ...turn, turnRoot: "not-a-root" }).some((p) => p.includes("64-hex")));
  assert.ok(metaverseTurnProblems({ ...turn, outcomes: turn.outcomes.slice(1) }).some((p) => p.includes("one for one")));
  assert.ok(metaverseStateProblems({ ...state, agents: "none" }).some((p) => p.includes("must be an array")));
  assert.ok(
    metaverseStateProblems({ ...state, parcels: [{ id: "north", owner: null, structure: null }] }, WORLD).some((p) =>
      p.includes("exactly the world's parcels"),
    ),
  );
});

test("replay rejects tampering at the first broken turn and reports where", () => {
  const turns: MetaverseTurn[] = [];
  let state = play(WORLD, genesisMetaverseState(WORLD, hash), turns, [enter(alice, 1), enter(bob, 1)]).state;
  state = play(WORLD, state, turns, [action(alice, 2, { type: "say", text: "first" })]).state;
  play(WORLD, state, turns, [action(alice, 3, { type: "say", text: "second" })]);

  const good = replayMetaverseWorld({ world: WORLD, turns, crypto, hash });
  assert.equal(good.ok, true);
  assert.equal(good.verifiedTurns, 3);
  assert.equal(good.headTurnRoot, turns[2]!.turnRoot);

  const clone = (): MetaverseTurn[] => JSON.parse(JSON.stringify(turns)) as MetaverseTurn[];
  const expectBroken = (mutate: (copy: MetaverseTurn[]) => void, pattern: RegExp) => {
    const copy = clone();
    mutate(copy);
    const result = replayMetaverseWorld({ world: WORLD, turns: copy, crypto, hash });
    assert.equal(result.ok, false);
    assert.match(result.problems[0]!, pattern);
    assert.ok(result.verifiedTurns < 3);
  };

  expectBroken((copy) => { copy[1]!.stateRoot = hash("other"); }, /published stateRoot differs/);
  expectBroken((copy) => { copy[1]!.previousTurnRoot = hash("other"); }, /previousTurnRoot does not match/);
  expectBroken((copy) => { copy[1]!.previousStateRoot = hash("other"); }, /previousStateRoot does not match/);
  expectBroken((copy) => { copy[0]!.actions = []; }, /one for one/);
  expectBroken((copy) => { copy[0]!.turnRoot = hash("other"); }, /turnRoot differs/);
  expectBroken((copy) => { copy[2]!.tick = 4; }, /expected tick 3/);
  expectBroken((copy) => { copy[1]!.worldRoot = hash("other"); }, /worldRoot does not match/);
  expectBroken((copy) => {
    const tampered = copy[1]!.actions[0] as MetaverseAction;
    tampered.body = { type: "say", text: "rewritten" };
  }, /actionsRoot differs from replay/);
  expectBroken((copy) => {
    copy[1]!.outcomes[0] = { agent: alice.keyId, type: "say", accepted: false, reason: "not-present" };
  }, /outcomes differs from replay/);
  expectBroken((copy) => { copy.splice(1, 1); }, /expected tick 2/);

  // A turn chain for another world is rejected outright.
  const otherWorld = { ...WORLD, id: "other-world" };
  const otherResult = replayMetaverseWorld({ world: otherWorld, turns, crypto, hash });
  assert.equal(otherResult.ok, false);

  // Invalid worlds never replay.
  const invalid = replayMetaverseWorld({
    world: { ...WORLD, width: 0 } as unknown as MetaverseWorld,
    turns: [],
    crypto,
    hash,
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.verifiedTurns, 0);
});

test("turn ordering is canonical and duplicate actions never enter state", () => {
  const state = genesisMetaverseState(WORLD, hash);
  const actions = [enter(alice, 1), enter(bob, 1), enter(alice, 1)];
  const forward = applyMetaverseTurn({ world: WORLD, state, actions, crypto, hash });
  const reverse = applyMetaverseTurn({ world: WORLD, state, actions: [...actions].reverse(), crypto, hash });
  assert.deepEqual(forward.turn, reverse.turn);
  assert.equal(forward.turn.kind, METAVERSE_TURN_KIND);
  assert.equal(forward.turn.actions.length, 3);
  assert.equal(forward.turn.outcomes.length, 3);
  assert.equal(forward.turn.outcomes.filter((outcome) => outcome.reason === "duplicate-agent").length, 2);
  assert.equal(forward.turn.outcomes.filter((outcome) => outcome.accepted).length, 1);
  assert.equal(forward.state.agents.length, 1);
  assert.equal(forward.state.agents[0]!.keyId, bob.keyId);
  assert.equal(metaverseWorldRoot(WORLD, hash), metaverseWorldRoot(WORLD, hash));

  // The same inputs added again produce the exact same roots.
  const again = applyMetaverseTurn({ world: WORLD, state, actions, crypto, hash });
  assert.equal(again.turn.turnRoot, forward.turn.turnRoot);
  assert.equal(again.turn.stateRoot, forward.turn.stateRoot);
});
