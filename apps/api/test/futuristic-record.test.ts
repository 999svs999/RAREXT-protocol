import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  VETTED_MODELS,
  verifyFuturisticRecord,
  vettedProviderFor,
} from "../src/futuristic.ts";

/**
 * The FUTURISTIC record verifier is what the registry ASSERTS about the brand's
 * media provenance, so its generator rule is a governance surface, not a
 * formality. It previously hard-required an `agnes-video-*` id, which made the
 * brand's content anchorable from exactly one vendor; the operator widened it to
 * a vetted list (2026-11-04) so the pipeline's second free generator counts too.
 *
 * Widening may only ADD acceptable records — an already-anchored attestation
 * must keep verifying — so the manifest and the attestation trace are
 * deliberately untouched by the change, and these tests pin that down.
 */

function validBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    run_id: "20261104T114549-efc34d",
    theme: "ai-robotics-companies",
    prompt: "Future companies with AI robotics",
    model: "agnes-video-2.5-flash",
    duration_s: 5.04,
    video: { r2_url: "https://cdn.example.invalid/site/a.mp4" },
    platforms: [{ platform: "youtube", id: "7TC_v7Nmjiw" }],
    ...over,
  };
}

test("a vetted multi-provider list is loaded, not a single hard-coded vendor", () => {
  const providers = VETTED_MODELS.map((m) => m.provider);
  assert.ok(providers.includes("agnes"), "agnes must stay vetted");
  assert.ok(providers.includes("ltx"), "ltx is the extension this test exists for");
  for (const { re } of VETTED_MODELS) {
    assert.ok(re instanceof RegExp && re.source.length > 0, "every entry is a usable pattern");
  }
});

test("agnes records still hold (the widening is backward compatible)", () => {
  const verdict = verifyFuturisticRecord(validBody());
  assert.equal(verdict.ok, true, JSON.stringify(verdict));
});

test("an LTX-backed record now holds — it could not anchor before", () => {
  const verdict = verifyFuturisticRecord(
    validBody({ model: "Lightricks/LTX-2.5" }),
  );
  assert.equal(verdict.ok, true, JSON.stringify(verdict));
});

test("an unvetted generator is still refused", () => {
  for (const model of ["some-other-video-model", "agnes-imposter", "", 42, null, undefined]) {
    const verdict = verifyFuturisticRecord(validBody({ model }));
    assert.equal(verdict.ok, false, `model ${JSON.stringify(model)} must not verify`);
  }
});

test("the vetted model is matched exactly, not by substring", () => {
  // A lookalike must not slip through on a prefix/substring match.
  assert.equal(vettedProviderFor("Lightricks/LTX-2.5-evil"), null);
  assert.equal(vettedProviderFor("xLightricks/LTX-2.5"), null);
  assert.equal(vettedProviderFor("Lightricks/LTX-2.5"), "ltx");
  assert.equal(vettedProviderFor("agnes-video-2.5-flash"), "agnes");
});

test("a non-string model is refused rather than coerced", () => {
  assert.equal(vettedProviderFor(null), null);
  assert.equal(vettedProviderFor({}), null);
  assert.equal(vettedProviderFor("agnes-video-"), "agnes");
});

test("the one-line prompt doctrine still binds", () => {
  const multiline = verifyFuturisticRecord(
    validBody({ prompt: "line one\nline two" }),
  );
  assert.equal(multiline.ok, false);
  assert.ok(
    !multiline.ok && multiline.errors.some((e) => /ONE line/.test(e)),
    JSON.stringify(multiline),
  );
});

test("a retracted run can never be anchored (takedown stays a ledger fact)", () => {
  // The vetted-generator widening made the 2026-11-04 takedown run anchorable;
  // without an explicit retraction the registry would have signed a permanent
  // record of a post that no longer exists anywhere.
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  for (const rel of ["scripts/publish-futuristic.mjs", "scripts/ship-registry.mjs"]) {
    const src = readFileSync(`${root}/${rel}`, "utf8");
    assert.ok(
      /stage === "retracted"/.test(src),
      `${rel} must skip runs the operator retracted`,
    );
  }
});

test("the watchdog reads the same vetted list instead of re-hard-coding one", () => {
  // The 2026-11-04 jam was one unanchorable record stalling every anchor pass
  // because the publisher's rule and the watchdog's assumption could disagree.
  // Both now read apps/api/src/vetted-models.json — through the ONE shared
  // record builder, so neither side can grow its own copy again.
  // this file is <repo>/apps/api/test/, so the repo root is three levels up
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const src = readFileSync(`${root}/scripts/ship-registry.mjs`, "utf8");
  const shared = readFileSync(`${root}/scripts/futuristic-record.mjs`, "utf8");
  assert.ok(
    shared.includes("vetted-models.json"),
    "the shared record builder must read the shared vetted list",
  );
  assert.ok(
    src.includes("futuristic-record.mjs"),
    "ship-registry.mjs must use the shared record builder",
  );
  assert.ok(
    !/startsWith\("agnes-video-"\)/.test(src),
    "ship-registry.mjs must not hard-code the agnes rule again",
  );
  assert.ok(
    !/startsWith\("agnes-video-"\)/.test(shared),
    "the shared record builder must not hard-code the agnes rule either",
  );
});

// ── the drift detector: content, not run ids ───────────────────────────────
//
// The watchdog used to compare RUN IDS. That can only ever answer "is this run
// in the bundle?" — it can never answer "does the record still say the same
// thing?". A provenance correction (the ledger now measures a different
// generator for a run) is invisible to an id comparison, which is exactly how
// a video made by one generator sat in a signed, permanent record claiming
// another.
//
// These tests hold the detector to both halves: it must SEE a changed record,
// and it must NOT report a change for a field reality could not measure (the
// brand prunes media after backup, so the local digest is sometimes gone —
// treating that gap as a change would make the watchdog ship on every tick).

const SHARED = fileURLToPath(new URL("../../../scripts/futuristic-record.mjs", import.meta.url));
// a literal specifier, so TypeScript resolves the module's declaration
// (scripts/futuristic-record.d.mts) instead of typing the import as any
const shared = () => import("../../../scripts/futuristic-record.mjs");

test("the shared builder never invents a generator (the false-provenance bug)", async () => {
  const { buildRecord, recordForRun } = await shared();
  // a synthetic run id, so the test asserts the BUILDER's rule and not the
  // state of some run's media directory on this machine
  const line = {
    run_id: "20260821T999999-bbbbbb",
    theme: "future-gallery",
    prompt: "Visiting a futuristic art gallery",
    media: { provider: "kaggle", file: "state/media/x/video.mp4" },
    publish: { youtube: { video_id: "L9qPNpsztvY" } },
  };
  // no model recorded anywhere -> no model asserted
  const built = buildRecord(line);
  assert.ok(built, "a publishing line must build");
  assert.equal(built.record.model, null, "a generator must never be defaulted");
  assert.equal(built.measured.model, null);
  assert.equal(recordForRun(line)?.model, null, "the publisher's record must not default it either");
});

test("the publisher's record and the watchdog's record agree on every field", async () => {
  const { buildRecord, recordForRun, DEFAULT_DURATION_S } = await shared();
  // a synthetic run id: the builder reads the run's own media metadata from
  // disk when it exists, so a test must not borrow a real run's id and inherit
  // that run's facts
  const line = {
    run_id: "20260101T000000-aaaaaa",
    theme: "galaxy-chill",
    prompt: "What chilling in the galaxy looks like",
    media: { provider: "kaggle", file: "state/media/x/video.mp4", model: "Lightricks/LTX-2.5" },
    publish: { youtube: { video_id: "AACBbFR6lq0" } },
  };
  const published = recordForRun(line);
  const built = buildRecord(line, { defaultSeconds: DEFAULT_DURATION_S });
  assert.ok(published && built, "both builders must produce a record for a publishing line");
  assert.equal(published.model, "Lightricks/LTX-2.5");
  assert.equal(published.duration_s, built.record.duration_s);
  assert.equal(published.duration_s, DEFAULT_DURATION_S);

  // a measured duration wins over the fallback, in both builders
  const timed = { ...line, media: { ...line.media, seconds: 5.04 } };
  assert.equal(recordForRun(timed)?.duration_s, 5.04);
  const timedBuilt = buildRecord(timed);
  assert.ok(timedBuilt, "a publishing line must build");
  assert.equal(timedBuilt.record.duration_s, 5.04);
  assert.equal(timedBuilt.measured.seconds, "ledger");
});

test("the drift detector SEES a changed record (the run-id comparison could not)", async () => {
  const { compareRecord } = await shared();
  const anchored = {
    run_id: "20261117T060803-cdca83",
    theme: "galaxy-chill",
    prompt: "What chilling in the galaxy looks like",
    model: "agnes-video-v2.0",
    duration_s: 121 / 24,
    video: {},
    platforms: [{ platform: "youtube", id: "AACBbFR6lq0", url: "https://youtu.be/AACBbFR6lq0" }],
  };
  const measured = {
    record: {
      run_id: "20261117T060803-cdca83",
      theme: "galaxy-chill",
      prompt: "What chilling in the galaxy looks like",
      model: "Lightricks/LTX-2.5",
      duration_s: 5.04,
      video: {},
      platforms: [{ platform: "youtube", id: "AACBbFR6lq0", url: "https://youtu.be/AACBbFR6lq0" }],
    },
    measured: { model: "media-meta", seconds: "media-meta", videoDigest: false } as const,
  };
  const problems = compareRecord(anchored, measured);
  assert.ok(problems.length > 0, "a changed generator must be reported as drift");
  assert.ok(problems.some((p) => p.startsWith("model:")), problems.join(" | "));
  assert.ok(problems.some((p) => p.startsWith("duration_s:")), problems.join(" | "));
});

test("an UNMEASURED field is a gap, not a change (no endless shipping)", async () => {
  const { compareRecord } = await shared();
  const anchored = {
    run_id: "20261117T060803-cdca83",
    theme: "galaxy-chill",
    prompt: "What chilling in the galaxy looks like",
    model: "agnes-video-v2.0",
    duration_s: 5.04,
    video: { sha256: "a".repeat(64), bytes: 590489 },
    platforms: [{ platform: "youtube", id: "AACBbFR6lq0" }],
  };
  // the media was pruned: the local digest and duration are no longer
  // measurable, but the generator still is
  const measured = {
    record: {
      run_id: "20261117T060803-cdca83",
      theme: "galaxy-chill",
      prompt: "What chilling in the galaxy looks like",
      model: "agnes-video-v2.0",
      duration_s: null,
      video: {},
      platforms: [{ platform: "youtube", id: "AACBbFR6lq0" }],
    },
    measured: { model: "ledger", seconds: null, videoDigest: false } as const,
  };
  const problems = compareRecord(anchored, measured);
  assert.deepEqual(problems, [], `unmeasured fields must not read as drift: ${problems.join(" | ")}`);
});

test("the watchdog compares record CONTENT, not just run ids", () => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const src = readFileSync(`${root}/scripts/ship-registry.mjs`, "utf8");
  assert.ok(
    src.includes("compareRecord("),
    "ship-registry.mjs must compare the record, not only its run id",
  );
  assert.ok(
    !src.includes("ledgerRunIds("),
    "the run-id-only comparison must not come back",
  );
  assert.ok(
    src.includes("changed_ledger_records") && src.includes("stale_ledger_records"),
    "the watchdog must report changed and stale records, not only missing ones",
  );
});
