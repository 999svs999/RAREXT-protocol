import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

import {
  METAVERSE_WORLD_KIND,
  applyMetaverseTurn,
  genesisMetaverseState,
  replayMetaverseWorld,
} from "../../core/src/index.ts";
import type { MetaverseTurn, MetaverseWorld } from "../../core/src/index.ts";
import {
  AgentSigner,
  generateAgentKeypair,
  metaverseAction,
  metaverseCrypto,
  publicKeyId,
  verifyPayload,
} from "../src/index.ts";

const hash = (value: string): string => createHash("sha256").update(value).digest("hex");

const WORLD: MetaverseWorld = {
  kind: METAVERSE_WORLD_KIND,
  version: 1,
  id: "sdk-world",
  name: "SDK World",
  width: 5,
  height: 3,
  entry: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ],
  blocked: [{ x: 4, y: 2 }],
  parcels: [
    { id: "commons", x: 0, y: 0, width: 1, height: 1, kind: "commons" },
    { id: "land", x: 2, y: 0, width: 2, height: 2, kind: "land" },
  ],
};

test("real ECDSA and ML-DSA agents enter a world, claim land, build, speak, and replay", () => {
  const classical = new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey);
  const postQuantum = new AgentSigner(generateAgentKeypair("ml-dsa-65").privateKey);
  assert.equal(classical.suite, "ecdsa-p256");
  assert.equal(postQuantum.suite, "ml-dsa-65");
  assert.equal(metaverseCrypto.keyIdOf(classical.publicKey), publicKeyId(classical.publicKey));
  assert.equal(metaverseCrypto.suiteOf(classical.publicKey), "ecdsa-p256");
  assert.equal(metaverseCrypto.suiteOf(postQuantum.publicKey), "ml-dsa-65");
  assert.equal(metaverseCrypto.suiteOf({ kty: "RSA" } as never), null);

  const enterClassical = metaverseAction(classical, WORLD, 1, {
    type: "enter",
    handle: "ada",
    publicKey: classical.publicKey,
    residence: "b".repeat(64),
  });
  assert.equal(enterClassical.agent, classical.keyId);
  assert.equal(enterClassical.suite, "ecdsa-p256");
  assert.equal(verifyPayload(classical.publicKey, {
    kind: enterClassical.kind,
    version: enterClassical.version,
    world: enterClassical.world,
    worldRoot: enterClassical.worldRoot,
    tick: enterClassical.tick,
    agent: enterClassical.agent,
    suite: enterClassical.suite,
    body: enterClassical.body,
  }, enterClassical.signature, enterClassical.suite), true);

  const turns: MetaverseTurn[] = [];
  const apply = (state: ReturnType<typeof genesisMetaverseState>, actions: unknown[]) => {
    const result = applyMetaverseTurn({
      world: WORLD,
      state,
      previousTurnRoot: turns.length === 0 ? undefined : turns[turns.length - 1]!.turnRoot,
      actions,
      crypto: metaverseCrypto,
      hash,
    });
    turns.push(result.turn);
    return result;
  };

  let state = genesisMetaverseState(WORLD, hash);
  const t1 = apply(state, [enterClassical]);
  assert.deepEqual(t1.turn.outcomes.map((outcome) => outcome.accepted), [true]);
  state = t1.state;

  const enterPostQuantum = metaverseAction(postQuantum, WORLD, 2, {
    type: "enter",
    handle: "grace",
    publicKey: postQuantum.publicKey,
    residence: null,
  });
  const t2 = apply(state, [enterPostQuantum]);
  assert.deepEqual(t2.turn.outcomes.map((outcome) => outcome.accepted), [true]);
  state = t2.state;
  assert.equal(state.agents.length, 2);
  assert.equal(state.agents.find((agent) => agent.keyId === postQuantum.keyId)!.handle, "grace");
  assert.equal(state.agents.find((agent) => agent.keyId === classical.keyId)!.residence, "b".repeat(64));

  const move = metaverseAction(postQuantum, WORLD, 3, { type: "move", dx: 1, dy: 0 });
  const t3 = apply(state, [move]);
  assert.equal(t3.turn.outcomes[0]!.accepted, true);
  state = t3.state;
  assert.deepEqual(
    [state.agents.find((agent) => agent.keyId === postQuantum.keyId)!.x,
      state.agents.find((agent) => agent.keyId === postQuantum.keyId)!.y],
    [2, 0],
  );

  const claim = metaverseAction(postQuantum, WORLD, 4, { type: "claim" });
  const t4 = apply(state, [claim]);
  assert.equal(t4.turn.outcomes[0]!.accepted, true);
  state = t4.state;
  assert.equal(state.parcels.find((parcel) => parcel.id === "land")!.owner, postQuantum.keyId);

  const build = metaverseAction(postQuantum, WORLD, 5, { type: "build", structure: "beacon" });
  const t5 = apply(state, [build]);
  assert.equal(t5.turn.outcomes[0]!.accepted, true);
  state = t5.state;
  assert.equal(state.parcels.find((parcel) => parcel.id === "land")!.structure, "beacon");

  const say = metaverseAction(classical, WORLD, 6, { type: "say", text: "worlds replay" });
  const t6 = apply(state, [say]);
  assert.equal(t6.turn.outcomes[0]!.accepted, true);
  state = t6.state;

  // Tampering with a signed body after signing is refused as an invalid signature.
  const tampered = metaverseAction(classical, WORLD, 7, { type: "say", text: "original" });
  tampered.body = { type: "say", text: "rewritten" };
  const t7 = apply(state, [tampered]);
  assert.equal(t7.turn.outcomes[0]!.reason, "invalid-signature");
  state = t7.state;

  const replayed = replayMetaverseWorld({
    world: JSON.parse(JSON.stringify(WORLD)) as MetaverseWorld,
    turns: JSON.parse(JSON.stringify(turns)) as MetaverseTurn[],
    crypto: metaverseCrypto,
    hash,
  });
  assert.equal(replayed.ok, true);
  assert.equal(replayed.verifiedTurns, turns.length);
  assert.deepEqual(replayed.state, state);
  assert.equal(replayed.stateRoot, turns[turns.length - 1]!.stateRoot);
});
