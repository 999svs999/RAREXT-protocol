// The FUTURISTIC record builder — ONE source for the publisher and the watchdog.
//
// Two consumers need to agree, exactly, on what a ledger line means:
//   - scripts/publish-futuristic.mjs anchors the record;
//   - scripts/ship-registry.mjs decides whether the anchored bundle still
//     matches reality.
//
// They used to carry SEPARATE copies of the filter, and the copy drifted: the
// publisher defaulted an unrecorded generator to "agnes-video-v2.0" (so a video
// made by another generator was anchored under a false provenance), while the
// watchdog's comment described the default as if it were the rule. The records
// are permanent and signed; the rule that makes them meaningful has to be
// written once.
//
// The rule, in one sentence: the generator is a FACT to be measured — the
// ledger line, else the run's own media metadata (video.meta.json) — and a
// record with no measured generator is NOT anchorable, because the registry's
// structural verifier refuses anything that is not a vetted generator id.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const MEDIA_ROOT = "/Users/r/FUTURISTIC/state/media";
export const VETTED_MODELS_PATH = "apps/api/src/vetted-models.json";

const PLATFORM_KEYS = [
  ["youtube", "video_id"],
  ["instagram", "instagram"],
  ["facebook", "facebook"],
  ["threads", "threads"],
];

/** The default duration the publisher writes when no run recorded one. */
export const DEFAULT_DURATION_S = 121 / 24;

export function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** The vetted-generator rule, read from the same file the verifier reads. */
export function vettedModelPatterns(root) {
  const file = join(root, VETTED_MODELS_PATH);
  return JSON.parse(readFileSync(file, "utf8")).providers.map((p) => new RegExp(p.pattern));
}

export function isVettedModel(model, patterns) {
  return typeof model === "string" && patterns.some((re) => re.test(model));
}

/**
 * The record for one ledger line, or null when the line publishes nothing.
 *
 * `buildRecord` also reports WHERE each measured field came from, because the
 * watchdog must compare only what reality actually measured. A field that is
 * absent because the run's media was pruned is not a change — it is a gap, and
 * treating a gap as a change would make the watchdog ship forever.
 *
 * `model` is null when no generator was ever recorded for the run — the caller
 * (the registry's verifier) refuses such a record, which is the honest
 * outcome; see the note at the top of this file.
 *
 * @param {object} d the ledger line
 * @param {{ defaultSeconds?: number | null }} opts the publisher's fallback for
 *   an unmeasured duration; the watchdog passes null so an unmeasured duration
 *   stays unmeasured instead of becoming a made-up number.
 */
export function buildRecord(d, { defaultSeconds = null } = {}) {
  const pub = d.publish;
  if (!pub || typeof pub !== "object") return null;

  const platforms = [];
  for (const [platform, key] of PLATFORM_KEYS) {
    const value = pub[platform]?.[key];
    if (!value) continue;
    platforms.push({
      platform,
      id: platform === "youtube" ? String(value) : String(value),
      ...(platform === "youtube" ? { url: `https://youtu.be/${value}` } : {}),
    });
  }
  if (platforms.length === 0) return null;

  const media = d.media ?? {};
  const video = {};
  if (typeof pub.r2_url === "string" && pub.r2_url.startsWith("https://")) {
    video.r2_url = pub.r2_url;
  }
  const localVideo = join(MEDIA_ROOT, d.run_id, "video.mp4");
  let videoDigestMeasured = false;
  if (existsSync(localVideo)) {
    const st = statSync(localVideo);
    if (st.size > 10_000) {
      video.sha256 = sha256File(localVideo);
      video.bytes = st.size;
      videoDigestMeasured = true;
    }
  }

  // the generator: the ledger's own word, else the run's own media metadata
  const metaPath = join(MEDIA_ROOT, d.run_id, "video.meta.json");
  let meta = {};
  if (existsSync(metaPath)) {
    try { meta = JSON.parse(readFileSync(metaPath, "utf8")); } catch { meta = {}; }
  }
  const model = media.model ?? (typeof meta.model === "string" ? meta.model : null);
  const modelSource = typeof media.model === "string"
    ? "ledger"
    : typeof meta.model === "string" ? "media-meta" : null;

  const seconds = typeof media.seconds === "number"
    ? media.seconds
    : typeof meta.seconds === "number" ? meta.seconds : defaultSeconds;
  const secondsSource = typeof media.seconds === "number"
    ? "ledger"
    : typeof meta.seconds === "number" ? "media-meta" : null;

  const record = {
    run_id: d.run_id,
    theme: d.theme ?? "unknown",
    prompt: d.prompt ?? "",
    model,
    duration_s: seconds,
    video,
    platforms,
  };
  if (d.drive && typeof d.drive === "object" && !Array.isArray(d.drive)) {
    const drive = {};
    for (const [name, id] of Object.entries(d.drive)) {
      if (typeof id === "string" && id.length >= 10) drive[name] = id;
    }
    if (Object.keys(drive).length > 0) record.drive = drive;
  }

  return {
    record,
    measured: {
      model: modelSource,
      seconds: secondsSource,
      videoDigest: videoDigestMeasured,
    },
  };
}

/**
 * The record as the publisher anchors it: a duration fallback applied, because
 * the registry's structural verifier requires a real number.
 */
export function recordForRun(d) {
  const built = buildRecord(d, { defaultSeconds: DEFAULT_DURATION_S });
  return built ? built.record : null;
}

/** Stable serialization (sorted keys) so two records compare by VALUE. */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

/**
 * Compare an anchored record with the one reality now measures.
 *
 * Only MEASURED fields are compared. A field the rebuild could not measure
 * (the media was pruned, so the local digest is gone) is a gap, not a change —
 * comparing it would report drift forever and the watchdog would ship on every
 * tick. Everything else is compared by VALUE (stableStringify sorts keys, so
 * the bundle's canonical JSON and the rebuilt object compare equal).
 *
 * This lives next to the builder on purpose: the record and the rule for
 * noticing that the record changed are one thing, and the watchdog's whole job
 * is to notice the change.
 */
export function compareRecord(anchoredBody, built) {
  const problems = [];
  const { record, measured } = built;
  const eq = (a, b) => stableStringify(a) === stableStringify(b);

  for (const field of ["run_id", "theme", "prompt", "model"]) {
    if (!eq(record[field], anchoredBody?.[field])) {
      problems.push(`${field}: measured ${JSON.stringify(record[field])} != anchored ${JSON.stringify(anchoredBody?.[field])}`);
    }
  }
  if (measured.seconds && !eq(record.duration_s, anchoredBody?.duration_s)) {
    problems.push(`duration_s: measured ${record.duration_s} != anchored ${anchoredBody?.duration_s}`);
  }
  if (!eq(record.platforms, anchoredBody?.platforms)) {
    problems.push(`platforms: measured ${JSON.stringify(record.platforms)} != anchored ${JSON.stringify(anchoredBody?.platforms)}`);
  }
  if (!eq(record.video?.r2_url ?? null, anchoredBody?.video?.r2_url ?? null)) {
    problems.push(`video.r2_url: measured ${JSON.stringify(record.video?.r2_url ?? null)} != anchored ${JSON.stringify(anchoredBody?.video?.r2_url ?? null)}`);
  }
  if (measured.videoDigest) {
    if (!eq(record.video?.sha256 ?? null, anchoredBody?.video?.sha256 ?? null)
      || !eq(record.video?.bytes ?? null, anchoredBody?.video?.bytes ?? null)) {
      problems.push(`video digest: measured ${JSON.stringify(record.video?.sha256 ?? null)} != anchored ${JSON.stringify(anchoredBody?.video?.sha256 ?? null)}`);
    }
  }
  if (record.drive && !eq(record.drive, anchoredBody?.drive ?? null)) {
    problems.push(`drive: measured ${JSON.stringify(record.drive)} != anchored ${JSON.stringify(anchoredBody?.drive ?? null)}`);
  }
  return problems;
}
