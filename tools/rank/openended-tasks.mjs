#!/usr/bin/env node
/**
 * openended-tasks.mjs — the ONE generator for the decidable open-ended
 * reasoning fragment.
 *
 * WHY A SHARED GENERATOR
 *
 * The certified suite and the live rival comparison must not use two
 * measuring sticks. If the suite generated its own word problems and the live
 * probe generated its own, a difference between the two numbers could be a
 * difference between the suites rather than a difference between the systems.
 * So both import THIS file: the same sentences, the same numbers, the same
 * golds, the same scoring rule.
 *
 * THE TEMPLATES COME FROM THE SHIPPED MODULE
 *
 * The sentence shapes live in `apps/web/public/entangled.js`, because that is
 * the surface that has to parse them. The generator imports the table, so it
 * can only produce questions the deployed layer claims — a task the page would
 * refuse could never enter the suite and make the page look better than it is.
 *
 * THE GOLD IS COMPUTED HERE, not by the system under test
 *
 * Every answer below is derived by this file's own arithmetic from the slot
 * values it chose. If the shipped translator mis-reads a sentence, the gold
 * does not move with it.
 *
 * THE MIX IS DELIBERATE, and it is published
 *
 * Twelve families: six take one reasoning step, five take two, one takes
 * three. A suite of only the hard families would be a suite rigged to beat a
 * rival; one of only the easy families would be a brochure. Both are in, and
 * the per-family breakdown travels with the result.
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const { OPEN_ENDED_FAMILIES } = await import(pathToFileURL(join(WEB, "entangled.js")).href);

/** The published families, with their contract and step count. */
export const FAMILIES = OPEN_ENDED_FAMILIES.map((f) => ({
  kind: f.kind,
  contract: f.contract,
  steps: f.steps,
  variants: f.variants.length,
}));

// ── the slot pools ──────────────────────────────────────────────────────────
const VEHICLES = ["car", "truck", "bus", "train", "van", "bicycle"];
const ITEM_PAIRS = [
  ["notebook", "notebooks"], ["apple", "apples"], ["ticket", "tickets"],
  ["mug", "mugs"], ["book", "books"], ["balloon", "balloons"],
];
const OBJECTS = ["apples", "marbles", "stickers", "tickets", "cards", "shells"];
const BOX_ITEMS = ["pencils", "stickers", "marbles", "beads", "crayons"];
const RATE_ITEMS = ["tickets", "candles", "postcards"];
const NAMES = ["Sam", "Ana", "Lee", "Max", "Iris", "Omar", "Bea", "Kai", "Nia", "Zed"];
const CONTRACT_TEXT = { number: "answer with only the number." };

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── the gold: this file's OWN arithmetic, per family ────────────────────────
/**
 * The answer, computed here from the slot values.
 *
 * It is written out per family rather than shared with the shipped module, so
 * that a bug in the module's arithmetic cannot move the gold with it.
 */
function goldFor(kind, p) {
  switch (kind) {
    case "rate-time-distance": return String(p.v * p.t);
    case "unit-cost-total": return String(p.p * p.n);
    case "take-away": return String(p.n - p.k);
    case "percent-of": return String((p.p * p.n) / 100);
    case "average-of-three": return String((p.a + p.b + p.c) / 3);
    case "difference-of-possessions": return String(p.n - p.m);
    case "discount-price": return String((p.p * (100 - p.d)) / 100);
    case "two-step-boxes": return String(p.b * p.c - p.g);
    case "arithmetic-sequence": return String(p.a + (p.k - 1) * (p.b - p.a));
    case "equal-share-remainder": return String(p.n - p.m * Math.floor(p.n / p.m));
    case "unit-rate": return String((p.p * p.k) / p.n);
    case "change-from-cash": return String(p.cash - (p.n * p.p + p.m * p.q));
    default: return null;
  }
}

/**
 * Choose the slot values for one task of a family.
 *
 * The constraints are the ones that make the question WELL-POSED: a percent
 * that does not divide evenly has no exact answer, a sequence whose four
 * terms are not arithmetic is not a sequence, a remainder question whose
 * division comes out even has no remainder to report. A question that is not
 * well-posed is not a fair test of anybody, so it is not generated.
 */
function chooseSlots(kind, rnd) {
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const pair = () => ITEM_PAIRS[Math.floor(rnd() * ITEM_PAIRS.length)];
  switch (kind) {
    case "rate-time-distance": {
      const v = int(3, 9) * 10;
      return { vehicle: pick(VEHICLES), v, t: int(2, 5) };
    }
    case "unit-cost-total": {
      const [item, items] = pair();
      return { item, items, p: int(3, 40), n: int(2, 9) };
    }
    case "take-away": {
      const n = int(20, 90);
      // the name is needed by one of the two published shapes, so it is always
      // chosen — a template with an unfilled slot would render the literal
      // text "undefined" and the question would not be the published shape
      return { name: pick(NAMES), n, objects: pick(OBJECTS), k: int(3, n - 1) };
    }
    case "percent-of": {
      const p = pick([5, 10, 15, 20, 25, 50]);
      const options = [20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 240, 300];
      const divisible = options.filter((n) => (p * n) % 100 === 0);
      return { p, n: pick(divisible) };
    }
    case "average-of-three": {
      for (;;) {
        const a = int(10, 90), b = int(10, 90), c = int(10, 90);
        if ((a + b + c) % 3 === 0) return { a, b, c };
      }
    }
    case "difference-of-possessions": {
      const name = pick(NAMES);
      let name2 = pick(NAMES);
      while (name2 === name) name2 = pick(NAMES);
      const n = int(15, 90);
      return { name, name2, n, objects: pick(OBJECTS), m: int(1, n - 1) };
    }
    case "discount-price": {
      const d = pick([10, 20, 25, 50]);
      const options = [40, 60, 80, 100, 120, 140, 160, 180, 200, 240, 300];
      const divisible = options.filter((price) => (price * d) % 100 === 0);
      return { item: pair()[0], p: pick(divisible), d };
    }
    case "two-step-boxes": {
      const b = int(2, 6), c = int(3, 12);
      return { name: pick(NAMES), b, c, items: pick(BOX_ITEMS), g: int(1, b * c - 1) };
    }
    case "arithmetic-sequence": {
      const a = int(1, 20), diff = int(2, 9);
      return { k: int(5, 40), a, b: a + diff, c: a + 2 * diff, e: a + 3 * diff };
    }
    case "equal-share-remainder": {
      const m = int(3, 9);
      const options = [20, 21, 22, 23, 25, 26, 27, 29, 31, 34, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97];
      const notDivisible = options.filter((n) => n % m !== 0);
      return { n: pick(notDivisible), objects: pick(OBJECTS), m };
    }
    case "unit-rate": {
      const n = int(3, 9);
      const unit = int(2, 20);
      return { n, items: pick(RATE_ITEMS), p: n * unit, k: int(2, 8) };
    }
    case "change-from-cash": {
      const [item, items] = pair();
      let [item2, items2] = pair();
      while (item2 === item) [item2, items2] = pair();
      const p = int(2, 30), q = int(2, 30);
      const n = int(1, 5), m = int(1, 5);
      const spent = n * p + m * q;
      return { item, items, item2, items2, name: pick(NAMES), p, q, n, m, cash: spent + int(1, 80) };
    }
    default: return {};
  }
}

/** Fill a template's placeholders with the chosen values. */
function render(template, slots) {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(slots[key]));
}

// ── the task set ────────────────────────────────────────────────────────────
/**
 * The tasks: `perFamily` tasks for every published family.
 *
 * @param {number} perFamily  how many tasks per family
 * @param {number} seed       the seed, so the suite is byte-reproducible
 */
export function openEndedTasks(perFamily = 5, seed = 0x51a7c0de) {
  const rnd = mulberry32(seed);
  const tasks = [];
  for (const family of OPEN_ENDED_FAMILIES) {
    for (let i = 0; i < perFamily; i += 1) {
      const slots = chooseSlots(family.kind, rnd);
      const template = family.variants[i % family.variants.length];
      const question = render(template.text, slots);
      const gold = goldFor(family.kind, slots);
      if (gold === null) continue;
      const contract = family.contract;
      tasks.push({
        id: `${family.kind}-${i + 1}`,
        family: family.kind,
        steps: family.steps,
        contract,
        slots,
        question: `${question} ${CONTRACT_TEXT[contract]}`,
        gold,
      });
    }
  }
  return tasks;
}

/**
 * Score a free-text answer against the gold.
 *
 * Tolerant of FORMATTING and strict of CONTENT, exactly like the pixel
 * scoring rule: "There are 180 miles." is right, "about 180" is right, and
 * "180 kilometres" is right on the number — the unit is not what was asked
 * for. A rival that writes no number is wrong.
 */
export function openEndedAnswerOk(got, gold) {
  const text = String(got ?? "").toLowerCase().trim();
  if (!text) return false;
  const want = Number(gold);
  if (!Number.isFinite(want)) return false;
  const clean = text.replace(/(\d)[ \u00a0\u202f\u2009](?=\d{3}(?!\d))/g, "$1").replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  for (const m of clean.matchAll(/(\d+(?:\.\d+)?)/g)) {
    if (Math.abs(Number(m[1]) - want) < 1e-9) return true;
  }
  return false;
}

/** The answer, exactly as the contract asks for it. */
export function openEndedAnswerText(gold) {
  return String(gold);
}
