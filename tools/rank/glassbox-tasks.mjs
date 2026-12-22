#!/usr/bin/env node
/**
 * glassbox-tasks.mjs — the ONE generator for GLASSBOX RUN tasks.
 *
 * A glassbox certificate does not certify that a model is right; it opens the
 * run — container manifest, every evaluated position's post-layer activation
 * digest, every generated token's id/logprob/top alternatives, and exact MAC
 * accounting. This generator builds deterministic held-out ledger prompts and
 * computes their gold answers with its OWN ledger parser and integer
 * arithmetic, so the eval can report two separate numbers:
 *
 *   - trace certification (the open-blackbox part): how many runs certify and
 *     independently re-verify, how many mutations/refusals are rejected;
 *   - model answer accuracy: how many generated texts equal the generator's
 *     own golds. A certified trace of a wrong answer is still certified and
 *     reported as wrong.
 *
 * Nothing here calls the page's parser, engine, or model.
 */
export const FAMILIES = ["lookup", "cheapest", "priciest"];

const WORDS = [
  "tee", "cap", "jacket", "shorts", "pants", "hoodie", "vest", "bag",
  "belt", "socks", "coat", "crew", "shark", "tiger", "college", "camo",
  "city", "mega", "mini", "classic", "high", "low", "big", "white",
  "black", "navy", "grey", "red", "green", "store", "baby", "gift",
  "down", "shirt", "chain", "alpha", "bravo", "delta",
];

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

function makeRng(seed) {
  const next = mulberry32(seed);
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (xs) => xs[Math.floor(next() * xs.length)];
  return { next, int, pick };
}

function uniqueName(rng, taken) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const parts = [];
    const k = rng.int(2, 3);
    while (parts.length < k) {
      const word = rng.pick(WORDS);
      if (!parts.includes(word)) parts.push(word);
    }
    const style = rng.next();
    const joined = parts.join(" ");
    const name = style < 0.34
      ? joined.toUpperCase()
      : style < 0.67
        ? joined
        : joined.replace(/\b\w/g, (ch) => ch.toUpperCase());
    if (!taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
  return `item ${taken.size}`;
}

function rowsText(rows) {
  return rows.map(([name, price]) => `-${name}|$${price}`).join("\n");
}

const PRICE_RE = /^\$(\d+)$/;
const ROW_RE = /^-(.+)\|(.+)$/;

/** Generator-owned ledger arithmetic: read the generated text only. */
function goldFromRows(rowsTextValue, family) {
  const rows = [];
  for (const line of rowsTextValue.split("\n")) {
    const row = ROW_RE.exec(line);
    if (!row) return null;
    const price = PRICE_RE.exec(row[2]);
    if (!price) return null;
    rows.push({ name: row[1], price: Number(price[1]) });
  }
  if (rows.length === 0) return null;
  if (family === "lookup") return `The price is $${rows[0].price} delivered.`;
  const prices = rows.map((row) => row.price);
  const chosen = family === "cheapest"
    ? Math.min(...prices)
    : Math.max(...prices);
  return `The price is $${chosen} delivered.`;
}

function buildTask(rng, id, family, taken) {
  const nRows = family === "lookup" ? 1 : rng.int(2, 3);
  const rows = [];
  for (let i = 0; i < nRows; i += 1) {
    rows.push([uniqueName(rng, taken), rng.int(5, 9999)]);
  }
  // Keep min/max unambiguous in the generated ledger: distinct prices make the
  // gold's min/max deterministic without tie-breaking assumptions.
  if (family !== "lookup") {
    const seen = new Set();
    for (const row of rows) {
      while (seen.has(row[1])) row[1] = rng.int(5, 9999);
      seen.add(row[1]);
    }
  }
  const ledger = rowsText(rows);
  let question;
  if (family === "lookup") {
    const name = rows[0][0];
    question = rng.pick([
      `how much is the ${name}?`,
      `what is the price of the ${name}?`,
      `what does the ${name} cost?`,
      "price?",
    ]);
  } else if (family === "cheapest") {
    question = "which is cheapest?";
  } else {
    question = "which is most expensive?";
  }
  const prompt = `rows: ${ledger}\nq: ${question}\na: `;
  const gold = goldFromRows(ledger, family);
  if (gold === null) throw new Error("generator could not compute its own gold");
  return {
    id,
    family,
    prompt,
    gold,
    steps: 32,
    rows: rows.map(([name, price]) => ({ name, price })),
    ledger,
  };
}

/** Deterministic held-out suite: `perFamily` tasks for each family. */
export function glassboxTasks(perFamily = 8, seed = 0x9a55b0c5) {
  if (!Number.isSafeInteger(perFamily) || perFamily < 0) return [];
  const rng = makeRng(seed);
  const taken = new Set();
  const tasks = [];
  let id = 0;
  for (let round = 0; round < perFamily; round += 1) {
    for (const family of FAMILIES) {
      tasks.push(buildTask(rng, id, family, taken));
      id += 1;
    }
  }
  return tasks;
}

/** The answer contract used by the ledger families: exact match on the gold
 *  (normalised only for outer whitespace, which tokenizer decode never adds). */
export function glassboxAnswerOk(text, gold) {
  return String(text ?? "").trim() === String(gold ?? "").trim();
}

export function glassboxRows(ledger) {
  const rows = [];
  for (const line of String(ledger ?? "").split("\n")) {
    const row = ROW_RE.exec(line);
    if (!row) continue;
    const price = PRICE_RE.exec(row[2]);
    if (!price) continue;
    rows.push({ name: row[1], price: Number(price[1]) });
  }
  return rows;
}

if (process.argv[1]?.endsWith("glassbox-tasks.mjs")) {
  const perFamily = Number(process.argv[2] ?? 8);
  const tasks = glassboxTasks(perFamily);
  console.log(`generated ${tasks.length} glassbox tasks (${FAMILIES.length} families, seed 0x9a55b0c5)`);
  for (const task of tasks.slice(0, 6)) {
    console.log(`#${task.id} ${task.family}: ${JSON.stringify(task.prompt.replace(/\n/g, "\\n"))} -> ${JSON.stringify(task.gold)}`);
  }
}
