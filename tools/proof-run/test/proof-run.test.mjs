// Proof Run — the game is only honest if its checks are the protocol's checks.
//
// These tests run the exact module the page ships, against the live bundle in
// the repo: the root the game folds must equal the anchored root, a tampered
// sibling must miss it, and the daily course must be identical for every player
// on the same day and different the next.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as core from "../../../site/play/proof-run-core.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const bundle = JSON.parse(readFileSync(join(ROOT, "site/registry/bundle.json"), "utf8"));
const proofs = JSON.parse(readFileSync(join(ROOT, "site/play/proofs.json"), "utf8"));
const LEAVES = bundle.manifest.publications.map((entry) => entry.leaf);
const ANCHOR_ROOT = bundle.manifest.root;

test("the core's Merkle root is the anchored root", async () => {
  assert.equal(await core.merkleRoot(LEAVES), ANCHOR_ROOT);
});

test("a leaf folded up its own path lands on the anchored root", async () => {
  for (const publication of proofs.publications.slice(0, 8)) {
    const computed = await core.rootFromPath(publication.leaf, publication.index, publication.path);
    assert.equal(computed, ANCHOR_ROOT, publication.title);
  }
});

test("one altered sibling lands somewhere else", async () => {
  const publication = proofs.publications[0];
  const altered = publication.path.map((entry, at) =>
    at === 0 ? (entry[0] === "0" ? "1" : "0") + entry.slice(1) : entry,
  );
  const computed = await core.rootFromPath(publication.leaf, publication.index, altered);
  assert.notEqual(computed, ANCHOR_ROOT);
});

test("inclusionPath matches the prebuilt paths", async () => {
  for (const publication of proofs.publications.slice(0, 5)) {
    assert.deepEqual(await core.inclusionPath(LEAVES, publication.index), publication.path);
  }
});

test("the course is the same for everyone on a day and different the next", async () => {
  const monday = await core.buildCourse(proofs.publications, "2026-12-10", ANCHOR_ROOT);
  const mondayAgain = await core.buildCourse(proofs.publications, "2026-12-10", ANCHOR_ROOT);
  const tuesday = await core.buildCourse(proofs.publications, "2026-12-11", ANCHOR_ROOT);

  const signature = (course) => course.rounds.map((round) => `${round.type}:${round.verify.publicationId ?? round.verify.realRoot}`);
  assert.deepEqual(signature(monday), signature(mondayAgain));
  assert.notDeepEqual(signature(monday), signature(tuesday));
  assert.equal(monday.rounds.length, core.ROUNDS_PER_RUN);
});

test("every round has exactly one correct option and real verification data", async () => {
  const course = await core.buildCourse(proofs.publications, "2026-12-10", ANCHOR_ROOT);
  for (const round of course.rounds) {
    assert.ok(round.options.length >= 2);
    assert.equal(round.options.filter((option) => option.correct).length, 1);
    assert.equal(round.correctIndex, round.options.findIndex((option) => option.correct));
    if (round.type === "path") {
      const shown = await core.rootFromPath(round.verify.leaf, round.verify.index, round.verify.pathShown);
      const restored = await core.rootFromPath(round.verify.leaf, round.verify.index, round.verify.correctPath);
      assert.notEqual(shown, round.verify.anchorRoot);
      assert.equal(restored, round.verify.anchorRoot);
    }
    if (round.type === "root") {
      assert.equal(await core.merkleRoot(round.verify.leaves), round.verify.realRoot);
    }
  }
});

test("speed bonus decays and never goes negative", () => {
  assert.equal(core.scoreRound(false, 10), 0);
  assert.equal(core.scoreRound(true, 0), core.POINTS_CORRECT + core.MAX_SPEED_BONUS);
  assert.ok(core.scoreRound(true, 90_000) >= core.POINTS_CORRECT);
  assert.ok(core.scoreRound(true, 10_000) < core.scoreRound(true, 100));
});

test("a perfect run banks exactly one perfect bonus", () => {
  const results = Array.from({ length: 6 }, () => ({ correct: true, points: 100 }));
  const perfect = core.runScore(results);
  assert.equal(perfect.correct, 6);
  assert.equal(perfect.score, 600 + core.PERFECT_BONUS);
  const imperfect = core.runScore([...results.slice(1), { correct: false, points: 0 }]);
  assert.equal(imperfect.perfect, false);
  assert.equal(imperfect.score, 500);
});

test("ranks only move up and the ladder ends somewhere", () => {
  let last = -1;
  for (const rank of core.RANKS) {
    assert.ok(rank.xp > last);
    last = rank.xp;
  }
  assert.equal(core.rankFor(0).id, "observer");
  assert.equal(core.rankFor(10_000_000).id, "notary");
  const progress = core.rankProgress(700);
  assert.equal(progress.current.id, "verifier");
  assert.ok(progress.fraction > 0 && progress.fraction < 1);
});

test("a second run on the same day banks nothing", () => {
  const first = core.applyRun(core.emptyState(), "2026-12-10", {
    correct: 4, total: 6, score: 480, perApp: [{ app: "futuristic-video", correct: 3 }],
  });
  assert.equal(first.banked, true);
  assert.equal(first.state.runs, 1);
  assert.equal(first.state.streak, 1);

  const second = core.applyRun(first.state, "2026-12-10", {
    correct: 6, total: 6, score: 800, perApp: [],
  });
  assert.equal(second.banked, false);
  assert.equal(second.reason, "already-run");
  assert.equal(second.state.xp, first.state.xp);
});

test("the streak continues on consecutive days and resets after a gap", () => {
  let state = core.emptyState();
  state = core.applyRun(state, "2026-12-08", { correct: 1, total: 6, score: 100 }).state;
  state = core.applyRun(state, "2026-12-09", { correct: 1, total: 6, score: 100 }).state;
  assert.equal(state.streak, 2);
  state = core.applyRun(state, "2026-12-10", { correct: 1, total: 6, score: 100 }).state;
  assert.equal(state.streak, 3);
  state = core.applyRun(state, "2026-12-13", { correct: 1, total: 6, score: 100 }).state;
  assert.equal(state.streak, 1);
});

test("achievements unlock once and stay unlocked", () => {
  const first = core.applyRun(core.emptyState(), "2026-12-10", {
    correct: 6, total: 6, score: 800, elapsedSeconds: 60,
  });
  for (const id of ["first-run", "clean-run", "fast-run"]) {
    assert.ok(first.unlocked.includes(id), id);
  }
  const second = core.applyRun(first.state, "2026-12-11", {
    correct: 6, total: 6, score: 800, elapsedSeconds: 60,
  });
  assert.equal(second.unlocked.includes("first-run"), false);
  assert.equal(second.state.achievements.filter((id) => id === "first-run").length, 1);
});

test("a receipt round-trips and a hand-edited one does not", async () => {
  const receipt = await core.receiptFor("2026-12-10", 640, ANCHOR_ROOT);
  assert.match(receipt, /^PRF-261210-/);
  const verified = await core.verifyReceipt(receipt, ANCHOR_ROOT);
  assert.equal(verified.ok, true);
  assert.equal(verified.score, 640);

  const [, day, , checksum] = receipt.split("-");
  const forged = `PRF-${day}-${(641).toString(36).toUpperCase()}-${checksum}`;
  const refused = await core.verifyReceipt(forged, ANCHOR_ROOT);
  assert.equal(refused.ok, false);
  assert.equal((await core.verifyReceipt("PRF-nope", ANCHOR_ROOT)).reason, "shape");
});

test("a real leaf verifies and an invented one is unknown", async () => {
  const publication = proofs.publications[3];
  const real = await core.verifyLeaf(proofs.publications, publication.leaf, ANCHOR_ROOT);
  assert.equal(real.ok, true);
  assert.equal(real.publication.id, publication.id);

  const prefix = await core.verifyLeaf(proofs.publications, publication.leaf.slice(0, 16), ANCHOR_ROOT);
  assert.equal(prefix.ok, true);

  const invented = await core.verifyLeaf(proofs.publications, "f".repeat(64), ANCHOR_ROOT);
  assert.equal(invented.ok, false);
  assert.equal(invented.reason, "unknown");
});

test("proofs.json is a faithful projection of the published bundle", () => {
  assert.equal(proofs.registry.root, ANCHOR_ROOT);
  assert.equal(proofs.registry.publications, bundle.publications.length);
  assert.equal(proofs.publications.length, LEAVES.length);
  proofs.publications.forEach((publication, at) => {
    assert.equal(publication.leaf, LEAVES[at]);
    assert.equal(publication.index, at);
    assert.ok(publication.path.length >= 1);
    assert.equal(publication.path.length, Math.ceil(Math.log2(LEAVES.length)) || 0);
  });
});

test("sector counts add up to the published total", () => {
  const sectors = core.sectors(proofs.publications);
  const sum = sectors.reduce((total, sector) => total + sector.total, 0);
  assert.equal(sum, proofs.publications.length);
});
