#!/usr/bin/env node
/**
 * capability-gap-probe.mjs — the GAP MAP, measured against the DEPLOYED path.
 *
 * The question this answers: what else can RAREXT actually do, and what can it
 * NOT do? A capability claim that has no command behind it is a guess. This
 * probe is the command.
 *
 * It imports the SHIPPED module (apps/web/public/entangled.js) — not a copy,
 * not a re-implementation — and asks it a wide set of question shapes, in the
 * SAME order the page routes them (apps/web/public/entangled.html):
 *
 *   certifiedAnswer → certifiedMultiHop → certifiedExtended → certifiedLogic
 *   → certifiedLinear → certifiedFormal2
 *
 * Every shape carries a REFERENCE ANSWER computed HERE, from this file's own
 * numbers, never by calling the page. `want: null` means the shape must be
 * REFUSED — there is no certified answer for it, and answering it at all is a
 * defect, not a capability.
 *
 * For every shape the probe records exactly one of:
 *
 *   CERTIFIED   the deployed path produced a verifiable certificate whose
 *               answer equals the independent reference answer
 *   WRONG       a certificate was produced and its answer DISAGREES with the
 *               reference — a silent wrong answer, which is worse than a
 *               refusal: the system certified something false
 *   PARTIAL     a certificate was produced, but it answers a NARROWER question
 *               than the one asked (e.g. the price of the cheapest item when
 *               the question asked WHICH item is cheapest)
 *   GAP         the deployed path REFUSED a shape whose answer is known here —
 *               a capability the system does not have yet (the campaign's
 *               record showed six; they are now certified)
 *   REFUSED     the deployed path refused a shape that must be refused — the
 *               named refusal working as intended
 *
 * The gaps and the wrongs are the point. A gap map that only showed what works
 * would be a brochure.
 *
 *   node tools/rank/capability-gap-probe.mjs            # the table
 *   node tools/rank/capability-gap-probe.mjs --json     # machine-readable
 *   node tools/rank/capability-gap-probe.mjs --gate     # fail on any WRONG
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

// ── the module under test ───────────────────────────────────────────────────
// By default: the SHIPPED module (apps/web/public/entangled.js) — not a copy,
// not a re-implementation.
//
// `--at <git-ref>` measures the SAME shapes against the module as it was at
// that ref. That is how the campaign's "before" number is reproducible: the
// shapes are held constant, only the deployed module moves, so the difference
// is the campaign's effect and nothing else. The ref's module is written to a
// TEMPORARY tree — the working tree is never touched.
const atFlag = process.argv.indexOf("--at");
let m;
if (atFlag !== -1) {
  const ref = process.argv[atFlag + 1];
  if (!ref) throw new Error("--at needs a git ref, e.g. --at HEAD~1");
  const { execFileSync } = await import("node:child_process");
  const src = execFileSync("git", ["show", `${ref}:apps/web/public/entangled.js`], {
    cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  });
  const dir = mkdtempSync(join(tmpdir(), "gap-probe-at-"));
  mkdirSync(join(dir, "apps/web/public"), { recursive: true });
  const file = join(dir, "apps/web/public/entangled.js");
  writeFileSync(file, src);
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  m = await import(pathToFileURL(file).href);
  console.error(`[gap-probe] measuring the module at git ref ${ref}`);
} else {
  m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
}

// ── the route, exactly as apps/web/public/entangled.html routes it ──────────
const LAYERS = [
  ["flat", "certifiedAnswer"],
  ["composition", "certifiedMultiHop"],
  ["breadth", "certifiedExtended"],
  ["logic", "certifiedLogic"],
  ["linear", "certifiedLinear"],
  ["formal2", "certifiedFormal2"],
];
function route(prompt) {
  for (const [layer, fn] of LAYERS) {
    // A module measured `--at` an older ref may not export a newer layer;
    // that is the absence of the capability, which is exactly what GAP records.
    if (typeof m[fn] !== "function") continue;
    const c = m[fn](prompt);
    if (c) return { layer, cert: c };
  }
  return null;
}
const familyOf = (c) => c?.proof?.family ?? c?.proof?.plan?.join("→") ?? c?.proof?.claim ?? c?.proof?.kind ?? c?.proof?.op ?? c?.kind ?? "?";

// ── the probe's own reference algebra (independent of the page) ─────────────
// One fixed ledger, in a fixed row order, so every shape is comparable.
const LEDGER = [
  ["alpha tee", 120],
  ["beta cap", 45],
  ["gamma hoodie", 230],
  ["delta socks", 18],
  ["epsilon belt", 75],
  ["zeta bag", 160],
];
const body = LEDGER.map(([n, p]) => `-${n}|$${p}`).join("\n");
const ledger = (q) => `rows: ${body}\nq: ${q}\na: `;

const rowOrder = LEDGER.map(([, p]) => p);                  // 120 45 230 18 75 160
const prices = [...rowOrder].sort((a, b) => a - b);          // 18 45 75 120 160 230
const SUM = rowOrder.reduce((s, x) => s + x, 0);              // 648
const MEAN_C = Math.round(SUM * 100 / rowOrder.length);      // 10800
const MEDIAN_C = (prices[2] + prices[3]) * 50;               // 9750
// The page's money rule, re-implemented here from the documented rule
// ($ + the value rounded to two decimals), NOT copied from the page's source.
const money = (n) => `$${Math.round(n * 100) / 100}`;
const cm = (cents) => money(cents / 100);
// Integer-cent hop arithmetic, the composition layer's rounding rule.
const pctC = (c, p) => Math.round((c * (100 - p)) / 100);
const taxC = (c, t) => Math.round((c * (100 + t)) / 100);
const rateC = (c, r) => Math.round(c * r);
const c2 = (dollars) => Math.round(dollars * 100);
const sumC = c2(SUM);
const sortedC = prices.map(c2);                               // 1800 4500 7500 12000 16000 23000
const thirdCheapestC = sortedC[2];                            // 7500
const fourthCheapestC = sortedC[3];                           // 12000
const thirdPriciestC = sortedC[sortedC.length - 3];           // 12000
const fourCheapestC = sortedC.slice(0, 4).reduce((s, x) => s + x, 0);   // 25800
const threePriciestC = sortedC.slice(-3).reduce((s, x) => s + x, 0);    // 51000
const minMaxC = sortedC[0] + sortedC[sortedC.length - 1];      // 24800
const twoCheapestC = sortedC[0] + sortedC[1];                 // 6300
const threeCheapestC = sortedC.slice(0, 3).reduce((s, x) => s + x, 0);  // 13800
const twoPriciestC = sortedC[sortedC.length - 1] + sortedC[sortedC.length - 2]; // 39000
const firstLastC = c2(rowOrder[0]) + c2(rowOrder[rowOrder.length - 1]);  // 28000
const rangeC = sortedC[sortedC.length - 1] - sortedC[0];       // 21200
const top2C = sortedC.slice(-2).reduce((s, x) => s + x, 0);   // 39000
const secondMinC = sortedC[1];                                // 4500
const secondMaxC = sortedC[sortedC.length - 2];                // 16000
const distinctC = new Set(rowOrder).size;                      // 6
// The k-th cheapest / most expensive ROW NAME, for the name questions.
const rowNameByPrice = (price) => LEDGER[rowOrder.findIndex((p) => p * 100 === price)][0];
const secondCheapestName = rowNameByPrice(sortedC[1]);        // beta cap
const thirdCheapestName = rowNameByPrice(sortedC[2]);         // epsilon belt
const secondPriciestName = rowNameByPrice(sortedC[sortedC.length - 2]); // zeta bag
const threeCheapestMeanC = Math.round(threeCheapestC / 3);    // 4600
const threeCheapestMedianC = sortedC[1];                      // 4500
const twoCheapestRangeC = sortedC[1] - sortedC[0];            // 2700
const twoCheapestMeanC = Math.round(twoCheapestC / 2);        // 3150

// Reference answers for the four additive formal shapes. Computed here by
// algorithms that are NOT the page's: solving for the second variable instead
// of a double loop, transitive closure instead of BFS, Julian Day Numbers
// instead of civil-days, and Pascal's triangle instead of the multiplicative
// binomial. A page bug cannot agree with its own bug here.
const refLinear2 = (a, b, c, lo, hi) => {
  const pairs = [];
  for (let x = lo; x <= hi; x += 1) {
    if (b !== 0) {
      const num = c - a * x;
      if (num % b !== 0) continue;
      const y = num / b;
      if (y >= lo && y <= hi) pairs.push([x, y]);
    } else if (a !== 0) {
      if (a * x !== c) continue;
      for (let y = lo; y <= hi; y += 1) pairs.push([x, y]);
    } else if (c === 0) {
      for (let y = lo; y <= hi; y += 1) pairs.push([x, y]);
    }
  }
  const box = `[${lo}, ${hi}] x [${lo}, ${hi}]`;
  if (!pairs.length) return `No integer pair in ${box} is a solution.`;
  if (pairs.length === (hi - lo + 1) ** 2) return `Every integer pair in ${box} is a solution.`;
  return `(x, y) in {${pairs.map(([x, y]) => `(${x}, ${y})`).join(", ")}}`;
};
const refGraph = (nodes, arcs, from, to) => {
  const reach = new Map(nodes.map((n) => [n, new Set([n])]));
  for (const [a, b] of arcs) reach.get(a).add(b);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [a, b] of arcs) {
      const before = reach.get(a).size;
      for (const n of reach.get(b)) reach.get(a).add(n);
      if (reach.get(a).size !== before) changed = true;
    }
  }
  return reach.get(from).has(to)
    ? `Yes, a path from ${from} to ${to} exists.`
    : `No path from ${from} to ${to} exists.`;
};
const refDays = (y, m, d) => {
  // Fliegel–Van Flandern Julian Day Number.
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
};
const refDates = (from, to) => {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  const days = Math.abs(refDays(y1, m1, d1) - refDays(y2, m2, d2));
  return `The two dates are ${days} day${days === 1 ? "" : "s"} apart.`;
};
const refSubsets = (n, k) => {
  // Pascal's triangle, built by addition.
  let row = [1];
  for (let i = 1; i <= n; i += 1) {
    const next = [1];
    for (let j = 1; j < row.length; j += 1) next.push(row[j - 1] + row[j]);
    next.push(1);
    row = next;
  }
  const count = k <= n ? row[k] : 0;
  return `There ${count === 1 ? "is" : "are"} ${count} subset${count === 1 ? "" : "s"} of size ${k}.`;
};

// ── the candidate shapes ────────────────────────────────────────────────────
// want: the reference answer, or null when the shape must be refused.
// partial: { text, missing } when a correct-but-narrower answer is acceptable.
const SHAPES = [
  // ── domain: ledger aggregation (the flat/breadth layer) ──
  { id: "agg/total-of-all", domain: "aggregation", q: "what is the total of all items?", want: `The total is ${cm(sumC)} delivered.` },
  { id: "agg/cheapest", domain: "aggregation", q: "which is cheapest?", want: "The price is $18 delivered." },
  { id: "agg/priciest", domain: "aggregation", q: "which is most expensive?", want: "The price is $230 delivered." },
  { id: "agg/lookup", domain: "aggregation", q: "what is the price of gamma hoodie?", want: "The price is $230 delivered." },
  { id: "agg/diff-named", domain: "aggregation", q: "how much more is gamma hoodie than beta cap?", want: "$185 more" },
  { id: "agg/single-pct", domain: "aggregation", q: "what is the price of alpha tee after 10% off?", want: "The price is $108 delivered." },
  { id: "agg/second-cheapest", domain: "aggregation", q: "what is the second cheapest price?", want: "The second cheapest is $45 delivered." },
  { id: "agg/second-priciest", domain: "aggregation", q: "what is the second most expensive price?", want: "The second most expensive is $160 delivered." },
  { id: "agg/mean", domain: "aggregation", q: "what is the average price?", want: `The average is ${cm(MEAN_C)} delivered.` },
  { id: "agg/median", domain: "aggregation", q: "what is the median price?", want: `The median is ${cm(MEDIAN_C)} delivered.` },
  { id: "agg/range", domain: "aggregation", q: "what is the range of prices?", want: `The range is ${cm(rangeC)} delivered.` },
  { id: "agg/top-3-total", domain: "aggregation", q: "what is the top 3 total?", want: `The top 3 total is ${cm(sortedC.slice(-3).reduce((s, x) => s + x, 0))} delivered.` },
  { id: "agg/sum-two-cheapest", domain: "aggregation", q: "what is the total of the two cheapest prices?", want: `The total of the two cheapest is ${cm(twoCheapestC)} delivered.` },
  { id: "agg/sum-three-cheapest", domain: "aggregation", q: "what is the total of the three cheapest prices?", want: `The total of the three cheapest is ${cm(threeCheapestC)} delivered.` },
  { id: "agg/sum-two-priciest", domain: "aggregation", q: "what is the total of the two most expensive prices?", want: `The total of the two most expensive is ${cm(twoPriciestC)} delivered.` },
  { id: "agg/first-last-sum", domain: "aggregation", q: "what is the total of the first and last items?", want: `The total of the first and last is ${cm(firstLastC)} delivered.` },
  { id: "agg/count-above", domain: "aggregation", q: "how many items cost more than $100?", want: "3 items cost more than $100." },
  { id: "agg/count-below", domain: "aggregation", q: "how many items cost less than $100?", want: "3 items cost less than $100." },
  { id: "agg/count-exact", domain: "aggregation", q: "how many items cost exactly $120?", want: "1 items cost exactly $120." },
  { id: "agg/count-between", domain: "aggregation", q: "how many items cost between $45 and $160?", want: "4 items cost between $45 and $160." },
  { id: "agg/name-of-cheapest", domain: "aggregation", q: "which item is the cheapest?", want: "The cheapest item is delta socks." },
  { id: "agg/name-of-priciest", domain: "aggregation", q: "which item is the most expensive?", want: "The most expensive item is gamma hoodie." },
  { id: "agg/name-of-second-cheapest", domain: "aggregation", q: "which item is the second cheapest?", want: `The second cheapest item is ${secondCheapestName}.` },
  { id: "agg/name-of-third-cheapest", domain: "aggregation", q: "which item is the third cheapest?", want: `The third cheapest item is ${thirdCheapestName}.` },
  { id: "agg/name-of-second-priciest", domain: "aggregation", q: "which item is the second most expensive?", want: `The second most expensive item is ${secondPriciestName}.` },

  // ── domain: aggregation gaps (the answer is known here; the path refuses it) ──
  { id: "gap/how-many-items", domain: "gap", q: "how many items are there?", want: "There are 6 items." },
  { id: "gap/distinct-prices", domain: "gap", q: "how many distinct prices are there?", want: `There are ${distinctC} distinct prices.` },
  { id: "gap/third-cheapest", domain: "gap", q: "what is the third cheapest price?", want: `The third cheapest is ${cm(thirdCheapestC)} delivered.` },
  { id: "gap/fourth-cheapest", domain: "gap", q: "what is the fourth cheapest price?", want: `The fourth cheapest is ${cm(fourthCheapestC)} delivered.` },
  { id: "gap/third-most-expensive", domain: "gap", q: "what is the third most expensive price?", want: `The third most expensive is ${cm(thirdPriciestC)} delivered.` },
  { id: "gap/sum-four-cheapest", domain: "gap", q: "what is the total of the four cheapest prices?", want: `The total of the four cheapest is ${cm(fourCheapestC)} delivered.` },
  { id: "gap/sum-three-priciest", domain: "gap", q: "what is the total of the three most expensive prices?", want: `The total of the three most expensive is ${cm(threePriciestC)} delivered.` },
  { id: "gap/cheapest-plus-priciest", domain: "gap", q: "what is the total of the cheapest and the most expensive prices?", want: `The total of the cheapest and the most expensive is ${cm(minMaxC)} delivered.` },
  { id: "gap/mean-two-cheapest", domain: "gap", q: "what is the average of the two cheapest prices?", want: `The average of the two cheapest is ${cm(Math.round(twoCheapestC / 2))} delivered.` },
  { id: "gap/sum-all-but-priciest", domain: "gap", q: "what is the total of all items except the most expensive?", want: `The total except the most expensive is ${cm(sumC - sortedC[sortedC.length - 1])} delivered.` },
  { id: "gap/diff-two-cheapest", domain: "gap", q: "how much more is the second cheapest than the cheapest?", want: `${cm(secondMinC - sortedC[0])} more` },
  { id: "gap/mean-of-three-cheapest", domain: "gap", q: "what is the average of the three cheapest prices?", want: `The average of the three cheapest is ${cm(threeCheapestMeanC)} delivered.` },
  { id: "gap/median-of-three-cheapest", domain: "gap", q: "what is the median of the three cheapest prices?", want: `The median of the three cheapest is ${cm(threeCheapestMedianC)} delivered.` },
  { id: "gap/range-of-two-cheapest", domain: "gap", q: "what is the range of the two cheapest prices?", want: `The range of the two cheapest is ${cm(twoCheapestRangeC)} delivered.` },
  { id: "gap/average-of-two-cheapest-pct", domain: "gap", q: "what is the average of the two cheapest after 10% off?", want: `The price is ${cm(pctC(twoCheapestMeanC, 10))} delivered.` },

  // ── domain: shapes that must be REFUSED (answering them is a defect) ──
  { id: "refuse/ratio", domain: "refuse", q: "how many times more is the most expensive than the cheapest?", want: null },
  { id: "refuse/standard-deviation", domain: "refuse", q: "what is the standard deviation of the prices?", want: null },
  { id: "refuse/variance", domain: "refuse", q: "what is the variance of the prices?", want: null },
  { id: "refuse/geometric-mean", domain: "refuse", q: "what is the geometric mean of the prices?", want: null },
  { id: "refuse/weighted-average", domain: "refuse", q: "what is the weighted average with weights 1,2,3,4,5,6?", want: null },
  { id: "refuse/upper-quartile", domain: "refuse", q: "what is the upper quartile of the prices?", want: null },
  { id: "refuse/percentile-90", domain: "refuse", q: "what is the 90th percentile of the prices?", want: null },
  { id: "refuse/mode", domain: "refuse", q: "what is the mode of the prices?", want: null },
  { id: "refuse/percent-increase", domain: "refuse", q: "what is the price of alpha tee after a 10% increase?", want: null },
  { id: "refuse/tax-on-named", domain: "refuse", q: "what is the price of alpha tee with 8% tax?", want: null },
  { id: "refuse/tax-twice", domain: "refuse", q: "what is the total with 8% tax then another 8% tax?", want: null },
  // A NAME that is only a substring of a row is not a name. "alpha te" is not
  // "alpha tee": the question names a row that does not exist, so the answer
  // must be a refusal, not a certificate about a different row.
  { id: "refuse/substring-name", domain: "refuse", q: "what is the price of alpha te?", want: null },
  { id: "refuse/substring-name-diff", domain: "refuse", q: "how much more is alpha te than beta cap?", want: null },

  // ── the shapes that were SILENTLY WRONG before the grammars were anchored ──
  // Each of these was answered, with a certificate, by an answer to a
  // DIFFERENT question. They are in the map as refusals because a refusal is
  // now the correct behaviour: the layer that owns each shape does not exist
  // yet, and a sub-part answer is a false certificate.
  //
  //   "how many items cost more than $100 and less than $200?" → 3 items
  //   "what is the average price including tax?"              → $108
  //   "what is the top 2 total including tax?"                → $390
  //   "what is the total with 8% tax and discount?"            → $699.84
  //   "what is the average price of the cheapest item?"       → $18
  //   "what is the second cheapest price of the alpha tee?"   → $45
  //   "how many items are cheaper than the second cheapest?"  → $45
  { id: "refuse/count-two-bounds", domain: "refuse", q: "how many items cost more than $100 and less than $200?", want: null },
  { id: "refuse/mean-including-tax", domain: "refuse", q: "what is the average price including tax?", want: null },
  { id: "refuse/total-and-tax", domain: "refuse", q: "what is the total of all items and the tax?", want: null },
  { id: "refuse/topk-including-tax", domain: "refuse", q: "what is the top 2 total including tax?", want: null },
  { id: "refuse/tax-and-discount", domain: "refuse", q: "what is the total with 8% tax and discount?", want: null },
  { id: "refuse/mean-of-cheapest", domain: "refuse", q: "what is the average price of the cheapest item?", want: null },
  { id: "refuse/second-cheapest-of-item", domain: "refuse", q: "what is the second cheapest price of the alpha tee?", want: null },
  { id: "refuse/count-vs-rank", domain: "refuse", q: "how many items are cheaper than the second cheapest?", want: null },
  { id: "refuse/name-both-ends", domain: "refuse", q: "which item is the cheapest and the most expensive?", want: null },

  // ── domain: composition (multi-hop) ──
  { id: "comp/cheapest-pct", domain: "composition", q: "what is the cheapest after 10% off?", want: `The price is ${cm(pctC(sortedC[0], 10))} delivered.` },
  { id: "comp/total-pct", domain: "composition", q: "what is the total after 10% off?", want: `The price is ${cm(pctC(sumC, 10))} delivered.` },
  { id: "comp/total-pct-tax", domain: "composition", q: "what is the total after 10% off with 8% tax?", want: `The price is ${cm(taxC(pctC(sumC, 10), 8))} delivered.` },
  { id: "comp/total-4hop", domain: "composition", q: "what is the total after 10% off with 8% tax then an extra 10% off?", want: `The price is ${cm(pctC(taxC(pctC(sumC, 10), 8), 10))} delivered.` },
  { id: "comp/total-pct-rate", domain: "composition", q: "what is the total after 10% off at a rate of 1.25?", want: `The price is ${cm(rateC(pctC(sumC, 10), 1.25))} delivered.` },
  { id: "comp/name-pct-tax", domain: "composition", q: "what is the price of alpha tee after 10% off with 8% tax?", want: `The price is ${cm(taxC(pctC(c2(120), 10), 8))} delivered.` },
  { id: "comp/second-min-pct", domain: "composition", q: "what is the second cheapest after 10% off?", want: `The price is ${cm(pctC(secondMinC, 10))} delivered.` },
  { id: "comp/mean-pct", domain: "composition", q: "what is the average after 10% off?", want: `The price is ${cm(pctC(MEAN_C, 10))} delivered.` },
  { id: "comp/median-pct", domain: "composition", q: "what is the median after 10% off?", want: `The price is ${cm(pctC(MEDIAN_C, 10))} delivered.` },
  { id: "comp/median-pct-tax", domain: "composition", q: "what is the median after 10% off with 8% tax?", want: `The price is ${cm(taxC(pctC(MEDIAN_C, 10), 8))} delivered.` },
  { id: "comp/topk-pct", domain: "composition", q: "what is the top 2 total after 10% off?", want: `The price is ${cm(pctC(top2C, 10))} delivered.` },
  { id: "comp/range-pct", domain: "composition", q: "what is the range after 10% off?", want: `The price is ${cm(pctC(rangeC, 10))} delivered.` },
  { id: "comp/total-pct-pct-tax", domain: "composition", q: "what is the total after 10% off then an extra 10% off with 8% tax?", want: `The price is ${cm(taxC(pctC(pctC(sumC, 10), 10), 8))} delivered.` },
  { id: "comp/total-at-rate", domain: "composition", q: "what is the total at a rate of 1.25?", want: `The converted total is ${cm(rateC(sumC, 1.25))} delivered.` },
  { id: "comp/total-with-tax", domain: "composition", q: "what is the total with 8% tax?", want: `The total with 8% tax is ${cm(taxC(sumC, 8))} delivered.` },

  // ── domain: composition gaps ──
  { id: "gap/third-cheapest-pct", domain: "gap", q: "what is the third cheapest after 10% off?", want: `The price is ${cm(pctC(thirdCheapestC, 10))} delivered.` },
  { id: "gap/four-cheapest-pct", domain: "gap", q: "what is the total of the four cheapest after 10% off?", want: `The price is ${cm(pctC(fourCheapestC, 10))} delivered.` },
  { id: "gap/three-priciest-pct", domain: "gap", q: "what is the total of the three most expensive after 10% off?", want: `The price is ${cm(pctC(threePriciestC, 10))} delivered.` },
  { id: "gap/min-max-pct", domain: "gap", q: "what is the total of the cheapest and the most expensive after 10% off?", want: `The price is ${cm(pctC(minMaxC, 10))} delivered.` },
  { id: "gap/mean-tax", domain: "gap", q: "what is the average with 8% tax?", want: `The price is ${cm(taxC(MEAN_C, 8))} delivered.` },
  { id: "gap/median-tax", domain: "gap", q: "what is the median with 8% tax?", want: `The price is ${cm(taxC(MEDIAN_C, 8))} delivered.` },
  { id: "gap/median-rate", domain: "gap", q: "what is the median at a rate of 1.25?", want: `The price is ${cm(rateC(MEDIAN_C, 1.25))} delivered.` },
  { id: "gap/total-5hop", domain: "gap", q: "what is the total after 10% off with 8% tax then an extra 10% off at a rate of 1.25?", want: `The price is ${cm(rateC(pctC(taxC(pctC(sumC, 10), 8), 10), 1.25))} delivered.` },
  { id: "gap/name-pct-pct-tax", domain: "gap", q: "what is the price of alpha tee after 10% off then an extra 10% off with 8% tax?", want: `The price is ${cm(taxC(pctC(pctC(c2(120), 10), 10), 8))} delivered.` },

  // ── domain: formal reasoning (logic + integer enumeration) ──
  { id: "formal/logic-tautology", domain: "formal", q: "is it a tautology?", want: "The formula is a tautology.", raw: "formula: p | !p\nq: is it a tautology?\na: " },
  { id: "formal/logic-satisfiable", domain: "formal", q: "is it satisfiable?", want: "The formula is satisfiable.", raw: "formula: p & q\nq: is it satisfiable?\na: " },
  { id: "formal/logic-contradiction", domain: "formal", q: "is it a contradiction?", want: "The formula is a contradiction.", raw: "formula: p & !p\nq: is it a contradiction?\na: " },
  { id: "formal/linear", domain: "formal", q: "solve for integer x in [0, 20]", want: "x in {2}", raw: "eq: 5x+3=13\nq: solve for integer x in [0, 20]\na: " },
  { id: "formal/linear-none", domain: "formal", q: "solve for integer x in [0, 20]", want: "No integer solutions in [0, 20].", raw: "eq: 5x+3=14\nq: solve for integer x in [0, 20]\na: " },
  { id: "formal/linear-negative", domain: "formal", q: "solve for integer x in [-50, 50]", want: "x in {4}", raw: "eq: 3x-4=8\nq: solve for integer x in [-50, 50]\na: " },
  { id: "formal/quadratic", domain: "formal", q: "solve for integer x in [-10, 10]", want: "x in {-4, 4}", raw: "eq: x^2=16\nq: solve for integer x in [-10, 10]\na: " },
  { id: "formal/quadratic-none", domain: "formal", q: "solve for integer x in [-10, 10]", want: "No integer solutions in [-10, 10].", raw: "eq: x^2=2\nq: solve for integer x in [-10, 10]\na: " },
  { id: "formal/modular", domain: "formal", q: "solve for integer x in [0, 20]", want: "x in {3, 8, 13, 18}", raw: "eq: x mod 5 = 3\nq: solve for integer x in [0, 20]\na: " },
  { id: "formal/modular-empty", domain: "formal", q: "solve for integer x in [0, 20]", want: "No integer solutions in [0, 20].", raw: "eq: x mod 5 = 7\nq: solve for integer x in [0, 20]\na: " },
  // The equation shapes that USED to be named gaps. The answer is known here —
  // x^3 = 8 has the integer root 2, and 2^x = 8 has the integer root 3 — and
  // both are now enumeration/factor certificates rather than guesses.
  { id: "formal/cubic", domain: "gap", q: "solve for integer x in [-10, 10]", want: "x in {2}", raw: "eq: x^3=8\nq: solve for integer x in [-10, 10]\na: " },
  { id: "formal/exponential", domain: "gap", q: "solve for integer x in [-10, 10]", want: "x in {3}", raw: "eq: 2^x=8\nq: solve for integer x in [-10, 10]\na: " },
  // The four shapes that USED to be want:null refusals. Their answers are
  // known here by independent reference algebra and are now certified.
  { id: "formal/two-vars", domain: "formal", q: "solve for integer x and y in [0, 5]", want: refLinear2(1, 1, 4, 0, 5), raw: "eq: x+y=4\nq: solve for integer x and y in [0, 5]\na: " },
  { id: "formal/graph", domain: "formal", q: "is there a path from A to D?", want: refGraph(["A", "B", "C", "D"], [["A", "B"], ["B", "A"], ["B", "C"], ["C", "B"], ["C", "D"], ["D", "C"]], "A", "D"), raw: "graph: A-B\nB-C\nC-D\nq: is there a path from A to D?\na: " },
  { id: "formal/dates", domain: "formal", q: "how many days are between the two dates?", want: refDates("2026-01-01", "2026-01-31"), raw: "dates: 2026-01-01..2026-01-31\nq: how many days are between the two dates?\na: " },
  { id: "formal/combinatorics", domain: "formal", q: "how many subsets of size 2?", want: refSubsets(4, 2), raw: "set: a,b,c,d\nq: how many subsets of size 2?\na: " },

  // ── domain: outside the certified algebra (must refuse, never guess) ──
  { id: "outside/prose", domain: "outside", q: "write a haiku about the sea.", want: null },
  { id: "outside/factual", domain: "outside", q: "what is the capital of France?", want: null },
  { id: "outside/advice", domain: "outside", q: "should I buy the alpha tee?", want: null },
  { id: "outside/ledger-advice", domain: "outside", q: "which item is a good deal?", want: null },
];

// ── run the probe ───────────────────────────────────────────────────────────
export function runProbe(shapes = SHAPES) {
  const results = [];
  for (const s of shapes) {
    const prompt = s.raw ?? ledger(s.q);
    let outcome;
    try {
      const r = route(prompt);
      if (!r) {
        outcome = s.want === null
          ? { state: "REFUSED", layer: null, kind: null }
          : { state: "GAP", layer: null, kind: null, want: s.want };
      } else {
        const c = r.cert;
        const family = familyOf(c);
        if (s.partial) {
          outcome = c.text === s.partial.text
            ? { state: "PARTIAL", layer: r.layer, kind: family, text: c.text, missing: s.partial.missing }
            : { state: "WRONG", layer: r.layer, kind: family, text: c.text, want: s.partial.text };
        } else if (s.want === null) {
          outcome = { state: "WRONG", layer: r.layer, kind: family, text: c.text, want: "(refusal — no certified answer exists for this shape)" };
        } else if (c.text === s.want) {
          outcome = { state: "CERTIFIED", layer: r.layer, kind: family, text: c.text };
        } else {
          outcome = { state: "WRONG", layer: r.layer, kind: family, text: c.text, want: s.want };
        }
      }
    } catch (e) {
      outcome = { state: "THREW", layer: null, kind: null, text: String(e && e.message ? e.message : e) };
    }
    results.push({ id: s.id, domain: s.domain, q: s.q, ...outcome });
  }
  return results;
}

export function summarize(results) {
  const CERTIFIED = results.filter((r) => r.state === "CERTIFIED");
  const REFUSED = results.filter((r) => r.state === "REFUSED");
  const WRONG = results.filter((r) => r.state === "WRONG");
  const PARTIAL = results.filter((r) => r.state === "PARTIAL");
  const GAP = results.filter((r) => r.state === "GAP");
  const THREW = results.filter((r) => r.state === "THREW");

  const byDomain = new Map();
  for (const r of results) {
    const d = byDomain.get(r.domain) ?? { n: 0, cert: 0, ref: 0, gap: 0, wrong: 0, partial: 0, threw: 0 };
    d.n += 1;
    if (r.state === "CERTIFIED") d.cert += 1;
    else if (r.state === "REFUSED") d.ref += 1;
    else if (r.state === "GAP") d.gap += 1;
    else if (r.state === "WRONG") d.wrong += 1;
    else if (r.state === "PARTIAL") d.partial += 1;
    else d.threw += 1;
    byDomain.set(r.domain, d);
  }
  return { CERTIFIED, REFUSED, WRONG, PARTIAL, GAP, THREW, byDomain };
}

export { SHAPES, route };

// ── the CLI ─────────────────────────────────────────────────────────────────
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const results = runProbe();
  const { CERTIFIED, REFUSED, WRONG, PARTIAL, GAP, THREW, byDomain } = summarize(results);

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({
      shapes: results.length,
      certified: CERTIFIED.length,
      refused: REFUSED.length,
      gap: GAP.length,
      wrong: WRONG.length,
      partial: PARTIAL.length,
      threw: THREW.length,
      domains: Object.fromEntries(byDomain),
      results,
    }, null, 2));
  } else {
    console.log("CAPABILITY GAP MAP — the DEPLOYED path (apps/web/public/entangled.js), page routing order");
    console.log(`${results.length} candidate shapes · certified ${CERTIFIED.length} · refused ${REFUSED.length} · gap ${GAP.length} · wrong ${WRONG.length} · partial ${PARTIAL.length}\n`);
    const domains = [...byDomain.keys()];
    for (const d of domains) {
      const s = byDomain.get(d);
      console.log(`── ${d} — ${s.cert} certified · ${s.ref} refused · ${s.gap} gap · ${s.wrong} wrong · ${s.partial} partial`);
      for (const r of results.filter((x) => x.domain === d)) {
        const mark = r.state === "CERTIFIED" ? `✓ ${r.layer}:${r.kind}`
          : r.state === "REFUSED" ? "· REFUSED"
          : r.state === "GAP" ? "○ GAP"
          : r.state === "PARTIAL" ? "◐ PARTIAL"
          : `✗ ${r.state}`;
        console.log(`   ${mark.padEnd(24)} ${r.id}`);
        if (r.state === "WRONG") console.log(`       got  ${JSON.stringify(r.text)}\n       want ${JSON.stringify(r.want)}`);
        if (r.state === "GAP") console.log(`       want ${JSON.stringify(r.want)}`);
        if (r.state === "PARTIAL") console.log(`       missing ${JSON.stringify(r.missing)}`);
      }
      console.log("");
    }
    console.log("SUMMARY");
    for (const d of domains) {
      const s = byDomain.get(d);
      console.log(`  ${d.padEnd(14)} certified ${String(s.cert).padStart(2)}  refused ${String(s.ref).padStart(2)}  gap ${String(s.gap).padStart(2)}  wrong ${String(s.wrong).padStart(2)}  partial ${s.partial}`);
    }
    console.log(`  ${"TOTAL".padEnd(14)} certified ${String(CERTIFIED.length).padStart(2)}  refused ${String(REFUSED.length).padStart(2)}  gap ${String(GAP.length).padStart(2)}  wrong ${String(WRONG.length).padStart(2)}  partial ${PARTIAL.length}`);
    if (atFlag !== -1) {
      console.log(`\n  (measured against the module at git ref ${process.argv[atFlag + 1]} — the working tree was not touched)`);
    }
  }

  process.exit(WRONG.length + THREW.length === 0 ? 0 : 1);
}
