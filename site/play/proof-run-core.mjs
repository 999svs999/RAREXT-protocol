// Proof Run — the game half of the registry, and the verifier half.
//
// Every round is a real check a visitor can perform: a Merkle inclusion path
// that must reach the anchored root, a leaf that belongs to exactly one
// publication, or a root that must equal the hash of the leaves shown. There is
// no server: the browser has WebCrypto, the same primitive the protocol's own
// verifier uses, and the bundle it runs against is the live one.
//
// This module is DOM-free so the tests can run it under `node --test` with the
// same code the page ships.

export const GAME_VERSION = "proof-run-v1";
export const STORAGE_KEY = "rarext-proof-run-v1";
export const ROUNDS_PER_RUN = 6;
export const POINTS_CORRECT = 100;
export const MAX_SPEED_BONUS = 20;
export const PERFECT_BONUS = 200;
export const RUN_SECONDS = 180;

export const RANKS = [
  { id: "observer", name: "Observer", xp: 0, line: "You read the claims." },
  { id: "verifier", name: "Verifier", xp: 600, line: "You recompute instead of trusting." },
  { id: "auditor", name: "Auditor", xp: 1600, line: "You catch a mirror that drifts." },
  { id: "attester", name: "Attester", xp: 3200, line: "Your checks close the loop." },
  { id: "sentinel", name: "Sentinel", xp: 6000, line: "Nothing anchors without your pass." },
  { id: "notary", name: "Notary", xp: 10000, line: "The root is only as good as your run." },
];

export const ACHIEVEMENTS = [
  { id: "first-run", name: "First receipt", detail: "Finish one Proof Run." },
  { id: "clean-run", name: "Clean run", detail: "Six of six in a single run." },
  { id: "streak-3", name: "Three-day chain", detail: "Run three days in a row." },
  { id: "streak-7", name: "Seven-day chain", detail: "Run seven days in a row." },
  { id: "checks-25", name: "Twenty-five checks", detail: "Get 25 rounds right, lifetime." },
  { id: "checks-100", name: "Hundred-check auditor", detail: "Get 100 rounds right, lifetime." },
  { id: "fast-run", name: "Speed of the verifier", detail: "Finish a run in under 90 seconds." },
  { id: "auditor-rank", name: "Auditor", detail: "Reach the Auditor rank." },
];

const encoder = new TextEncoder();

function toHex(bytes) {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

/** sha256 of a UTF-8 string, lowercase hex — the protocol's digest shape. */
export async function sha256Hex(value) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoder.encode(value));
  return toHex(new Uint8Array(digest));
}

/**
 * The registry's Merkle root over hex-string leaves: pair-wise sha256 of the
 * concatenated hex, odd leaf promoted unchanged. Identical to
 * `packages/core/src/merkle.ts`, which is the point.
 */
export async function merkleRoot(leaves) {
  if (!leaves.length) return sha256Hex("");
  let level = [...leaves];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(await sha256Hex(level[i] + (level[i + 1] ?? level[i])));
    }
    level = next;
  }
  return level[0];
}

/**
 * Fold one leaf up its inclusion path. The path is ordered leaf-level first;
 * each entry is combined left/right per the index bit. A path that carries one
 * altered sibling lands on a root that is not the anchored one — which is what
 * the game asks the player to notice.
 */
export async function rootFromPath(leaf, index, path) {
  let cursor = leaf;
  let position = index;
  for (const sibling of path) {
    cursor = position % 2 === 0 ? await sha256Hex(cursor + sibling) : await sha256Hex(sibling + cursor);
    position = Math.floor(position / 2);
  }
  return cursor;
}

/** The inclusion path for one leaf, siblings bottom-up. */
export async function inclusionPath(leaves, index) {
  if (!Number.isInteger(index) || index < 0 || index >= leaves.length) {
    throw new Error("leaf index out of range");
  }
  const path = [];
  let level = [...leaves];
  let cursor = index;
  while (level.length > 1) {
    const sibling = cursor % 2 === 0 ? cursor + 1 : cursor - 1;
    path.push(level[sibling] ?? level[cursor]);
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(await sha256Hex(level[i] + (level[i + 1] ?? level[i])));
    }
    level = next;
    cursor = Math.floor(cursor / 2);
  }
  return path;
}

/** Deterministic integer seed for a day, tied to the anchored root. */
export async function dailySeed(dateISO, root) {
  const hex = await sha256Hex(`${dateISO}|${root}|${GAME_VERSION}`);
  return parseInt(hex.slice(0, 13), 16) % 2147483647;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, array) {
  return array[Math.floor(rng() * array.length)];
}

function shuffled(rng, array) {
  const out = [...array];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Flip one hex character so the sibling is provably not the real one. */
function tamperHex(hex, rng) {
  const at = Math.floor(rng() * Math.min(hex.length, 16));
  const digit = parseInt(hex[at], 16);
  const replacement = ((digit + 1 + Math.floor(rng() * 15)) % 16).toString(16);
  return hex.slice(0, at) + replacement + hex.slice(at + 1);
}

export function shortHex(hex, length = 12) {
  return hex.length <= length ? hex : `${hex.slice(0, length)}…`;
}

/**
 * Today's course: the same six rounds for everyone, on the same anchored root.
 * Types rotate so one run touches all three surfaces (path, leaf, root).
 */
export async function buildCourse(publications, dateISO, root, count = ROUNDS_PER_RUN) {
  const usable = publications.filter((p) => p.leaf && Array.isArray(p.path) && p.path.length);
  if (usable.length < 4) throw new Error("not enough anchored publications to build a course");
  const seed = await dailySeed(dateISO, root);
  const rng = mulberry32(seed);
  const order = shuffled(rng, usable);
  const types = ["path", "leaf", "root"];
  const rounds = [];

  for (let i = 0; i < count; i += 1) {
    const type = types[i % types.length];
    const publication = order[i % order.length];

    if (type === "path") {
      const tampered = Math.floor(rng() * publication.path.length);
      const pathShown = publication.path.map((entry, at) =>
        at === tampered ? tamperHex(entry, rng) : entry,
      );
      const options = pathShown.map((entry, at) => ({
        label: shortHex(entry, 14),
        correct: at === tampered,
      }));
      rounds.push({
        type,
        title: "One sibling was swapped. Which one breaks the path?",
        hint: `Leaf ${shortHex(publication.leaf, 10)} · ${publication.path.length} siblings · anchord root ${shortHex(root, 10)}`,
        options,
        correctIndex: tampered,
        verify: {
          publicationId: publication.id,
          leaf: publication.leaf,
          index: publication.index,
          pathShown,
          correctPath: publication.path,
          anchorRoot: root,
        },
      });
    } else if (type === "leaf") {
      const pool = shuffled(rng, usable).slice(0, 4);
      if (!pool.some((p) => p.id === publication.id)) pool[0] = publication;
      const options = pool.map((p) => ({
        label: `${p.title} — ${p.app}`,
        correct: p.id === publication.id,
      }));
      rounds.push({
        type,
        title: "Which publication does this leaf belong to?",
        hint: `leaf ${shortHex(publication.leaf, 24)}`,
        options,
        correctIndex: options.findIndex((option) => option.correct),
        verify: { publicationId: publication.id, leaf: publication.leaf, index: publication.index },
      });
    } else {
      const pool = shuffled(rng, usable).slice(0, 4);
      const leaves = pool.map((p) => p.leaf);
      const realRoot = await merkleRoot(leaves);
      const decoys = new Set([realRoot]);
      while (decoys.size < 4) decoys.add(tamperHex(realRoot, rng));
      const options = shuffled(rng, [...decoys]).map((entry) => ({
        label: shortHex(entry, 16),
        correct: entry === realRoot,
      }));
      rounds.push({
        type,
        title: "Four leaves, four roots. Which root is the honest one?",
        hint: `leaves: ${leaves.map((leaf) => shortHex(leaf, 8)).join(" · ")}`,
        options,
        correctIndex: options.findIndex((option) => option.correct),
        verify: { leaves, realRoot },
      });
    }
  }

  return { dateISO, root, seed, rounds };
}

/** Points for one round: a correct answer plus up to 20 for speed. */
export function scoreRound(correct, elapsedMs) {
  if (!correct) return 0;
  const seconds = Math.max(0, elapsedMs / 1000);
  const bonus = Math.max(0, Math.round(MAX_SPEED_BONUS - seconds));
  return POINTS_CORRECT + bonus;
}

export function runScore(roundResults) {
  const correct = roundResults.filter((result) => result.correct).length;
  const base = roundResults.reduce((sum, result) => sum + (result.points || 0), 0);
  const perfect = correct === roundResults.length && roundResults.length > 0;
  return { correct, total: roundResults.length, base, perfect, score: base + (perfect ? PERFECT_BONUS : 0) };
}

export function rankFor(xp) {
  let current = RANKS[0];
  for (const rank of RANKS) if (xp >= rank.xp) current = rank;
  return current;
}

export function nextRank(xp) {
  return RANKS.find((rank) => rank.xp > xp) || null;
}

export function rankProgress(xp) {
  const current = rankFor(xp);
  const next = nextRank(xp);
  if (!next) return { current, next: null, fraction: 1, toNext: 0 };
  const span = next.xp - current.xp;
  return {
    current,
    next,
    fraction: span > 0 ? Math.min(1, Math.max(0, (xp - current.xp) / span)) : 1,
    toNext: Math.max(0, next.xp - xp),
  };
}

/** UTC day key — one scored run per day, the same for every timezone. */
export function dayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function previousDay(dateISO) {
  const date = new Date(`${dateISO}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function emptyState() {
  return {
    xp: 0,
    runs: 0,
    correct: 0,
    rounds: 0,
    streak: 0,
    best: 0,
    lastRun: null,
    achievements: [],
    perApp: {},
    history: [],
  };
}

/**
 * Apply a finished run to the saved state. Streak is consecutive UTC days; a
 * second run on the same day is refused here as well as in the UI, because a
 * state file edited by hand should not buy a second scored run.
 */
export function applyRun(state, dateISO, result) {
  const next = { ...emptyState(), ...state };
  next.achievements = [...(state.achievements || [])];
  next.perApp = { ...(state.perApp || {}) };
  next.history = [...(state.history || [])];

  if (next.lastRun === dateISO) {
    return { state: next, banked: false, reason: "already-run", unlocked: [] };
  }

  const yesterday = previousDay(dateISO);
  next.streak = next.lastRun === yesterday ? (next.streak || 0) + 1 : 1;
  next.lastRun = dateISO;
  next.runs = (next.runs || 0) + 1;
  next.correct = (next.correct || 0) + result.correct;
  next.rounds = (next.rounds || 0) + result.total;
  next.xp = (next.xp || 0) + result.score;
  next.best = Math.max(next.best || 0, result.score);
  for (const entry of result.perApp || []) {
    next.perApp[entry.app] = (next.perApp[entry.app] || 0) + entry.correct;
  }
  next.history = [{ date: dateISO, score: result.score, correct: result.correct, total: result.total }, ...next.history].slice(0, 30);

  const unlocked = [];
  for (const achievement of earnedAchievements(next, result)) {
    if (!next.achievements.includes(achievement.id)) {
      next.achievements.push(achievement.id);
      unlocked.push(achievement.id);
    }
  }
  return { state: next, banked: true, reason: "", unlocked };
}

export function earnedAchievements(state, result) {
  const earned = [];
  const has = (id) => state.achievements.includes(id);
  const add = (id) => {
    const found = ACHIEVEMENTS.find((achievement) => achievement.id === id);
    if (found && !has(id)) earned.push(found);
  };
  if (state.runs >= 1) add("first-run");
  if (result && result.correct === result.total && result.total > 0) add("clean-run");
  if ((state.streak || 0) >= 3) add("streak-3");
  if ((state.streak || 0) >= 7) add("streak-7");
  if ((state.correct || 0) >= 25) add("checks-25");
  if ((state.correct || 0) >= 100) add("checks-100");
  if (result && result.elapsedSeconds != null && result.elapsedSeconds < 90) add("fast-run");
  if (rankFor(state.xp || 0).id === "auditor" || RANKS.indexOf(rankFor(state.xp || 0)) > 2) add("auditor-rank");
  return earned;
}

/**
 * A run receipt: `PRF-<yymmdd>-<score base36>-<checksum>`. The checksum is a
 * digest over the day, score and the anchored root. It is a checksum, not a
 * signature — the page says so — and it proves a receipt was not mistyped or
 * hand-edited without recomputing, not that a human sat through the run.
 */
export async function receiptFor(dateISO, score, root) {
  const day = dateISO.replaceAll("-", "").slice(2);
  const body = `${day}-${score.toString(36).toUpperCase()}`;
  const checksum = (await sha256Hex(`${dateISO}|${score}|${root}|receipt`)).slice(0, 6).toUpperCase();
  return `PRF-${body}-${checksum}`;
}

export async function verifyReceipt(code, root) {
  const match = /^PRF-(\d{6})-([0-9A-Z]+)-([0-9A-F]{6})$/i.exec((code || "").trim());
  if (!match) return { ok: false, reason: "shape" };
  const [, day, scorePart, checksum] = match;
  const dateISO = `20${day.slice(0, 2)}-${day.slice(2, 4)}-${day.slice(4, 6)}`;
  const score = parseInt(scorePart, 36);
  if (!Number.isFinite(score)) return { ok: false, reason: "score" };
  const expected = (await sha256Hex(`${dateISO}|${score}|${root}|receipt`)).slice(0, 6).toUpperCase();
  if (expected !== checksum.toUpperCase()) return { ok: false, reason: "checksum" };
  return { ok: true, dateISO, score };
}

/** Look a leaf up in the published set and fold its path to the anchored root. */
export async function verifyLeaf(publications, leaf, root) {
  const needle = (leaf || "").trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(needle)) return { ok: false, reason: "not-hex" };
  const found = publications.find((publication) => publication.leaf.startsWith(needle) || publication.leaf === needle);
  if (!found) return { ok: false, reason: "unknown" };
  const computed = await rootFromPath(found.leaf, found.index, found.path);
  return {
    ok: computed === root,
    reason: computed === root ? "" : "path-does-not-reach-root",
    publication: found,
    computed,
  };
}

export function sectorCounts(publications) {
  const counts = {};
  for (const publication of publications) counts[publication.app] = (counts[publication.app] || 0) + 1;
  return counts;
}

const SECTORS = [
  { id: "films", label: "Film proofs", apps: ["futuristic-video"] },
  { id: "names", label: "Anchored names", apps: ["rarext-name"] },
  { id: "ai", label: "AI claims", apps: ["ai-generative", "ai-bounded"] },
  { id: "sites", label: "Brand sites", apps: ["futuristic-site", "apesdaily-site", "bapeclub-site", "saikougoods-site", "rarext-site"] },
];

export function sectors(publications) {
  const counts = sectorCounts(publications);
  return SECTORS.map((sector) => ({
    ...sector,
    total: sector.apps.reduce((sum, app) => sum + (counts[app] || 0), 0),
  })).filter((sector) => sector.total > 0);
}
