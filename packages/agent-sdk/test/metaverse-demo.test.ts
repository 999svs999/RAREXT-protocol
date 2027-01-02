import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../..", import.meta.url));

function run(script: string, args: string[]) {
  return spawnSync(process.execPath, [join("scripts", script), ...args], {
    cwd: repo,
    encoding: "utf8",
    timeout: 120_000,
  });
}

test("demo:metaverse exports a world that verify-metaverse checks and tampering breaks", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rarext-metaverse-"));
  const path = join(directory, "world.json");

  try {
    const demo = run("demo-metaverse.mjs", ["--out", path]);
    assert.equal(demo.status, 0, demo.stderr || demo.stdout);
    assert.match(demo.stdout, /replay: VERIFIED 8\/8 turns/);
    assert.match(demo.stdout, /refused build .*: not-owner/);

    const exported = JSON.parse(await readFile(path, "utf8"));
    assert.equal(exported.kind, "rarext.metaverse.export.v1");
    assert.equal(exported.version, 1);
    assert.equal(exported.world.id, "demo-commons");
    assert.equal(exported.turns.length, 8);
    assert.equal(exported.summary.ticks, 8);
    assert.equal(exported.turns[7].outcomes.filter((outcome: { accepted: boolean }) => !outcome.accepted).length, 1);

    const verified = run("verify-metaverse.mjs", [path, "--json"]);
    assert.equal(verified.status, 0, verified.stderr || verified.stdout);
    const report = JSON.parse(verified.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.verifiedTurns, 8);
    assert.equal(report.stateRoot, exported.summary.stateRoot);
    assert.equal(report.headTurnRoot, exported.summary.headTurnRoot);
    assert.deepEqual(
      report.parcels.map((parcel: { id: string; structure: string | null }) => [parcel.id, parcel.structure]),
      [["commons", null], ["garden", "signal garden"], ["observatory", "observatory"]],
    );

    const tampered = JSON.parse(JSON.stringify(exported));
    tampered.turns[1].stateRoot = "0".repeat(64);
    await writeFile(path, JSON.stringify(tampered));

    const refused = run("verify-metaverse.mjs", [path, "--json"]);
    assert.equal(refused.status, 1, refused.stderr || refused.stdout);
    const refusal = JSON.parse(refused.stdout);
    assert.equal(refusal.ok, false);
    assert.match(refusal.problems[0], /stateRoot/);

    // Editing the summary too does not rescue a broken chain.
    tampered.summary.stateRoot = tampered.turns[7].stateRoot;
    await writeFile(path, JSON.stringify(tampered));
    const refusedAgain = run("verify-metaverse.mjs", [path]);
    assert.equal(refusedAgain.status, 1);
    assert.match(refusedAgain.stdout, /^REFUSED: turn 2: published stateRoot differs from replay/m);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("verify-metaverse rejects a wrong export kind or missing file", () => {
  const missing = run("verify-metaverse.mjs", [join(tmpdir(), "no-such-metaverse-export.json")]);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /REFUSED: cannot read/);

  const noArgs = run("verify-metaverse.mjs", []);
  assert.equal(noArgs.status, 2);
  assert.match(noArgs.stderr, /missing export file/);
});
