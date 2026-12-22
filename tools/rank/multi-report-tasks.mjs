#!/usr/bin/env node
/**
 * multi-report-tasks.mjs — the ONE generator for certified MULTI-REPORT joins.
 *
 * Each prompt carries at least two independent prose reports separated by a
 * `---` line. Fact sentences (`The <Name> stall has <N> <object> for sale.`)
 * are interleaved with the five named distractor shapes, and the same entity
 * can appear in several reports with a different count in each. The question
 * joins those partial facts across report boundaries: lookup totals, how many
 * reports mention an entity, max/min/rank of aggregated totals, overall total,
 * count above a threshold, and difference of aggregated totals.
 *
 * The generator builds the reports AND its own gold answer from an in-memory
 * fact table. It never calls the page's parser or arithmetic. The independent
 * verifier is a second implementation with its own token scanner and
 * aggregation.
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { finalWordAnswerOk, numericAnswerOk } from "./rival-fairness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "..", "..", "apps", "web", "public");
const { MULTI_REPORT_FAMILIES } = await import(pathToFileURL(join(WEB, "entangled.js")).href);

export const FAMILIES = MULTI_REPORT_FAMILIES.map((family) => ({
  kind: family.kind,
  contract: family.contract,
  steps: family.steps,
  variants: family.variants.length,
}));

const OBJECTS = ["apples", "oranges", "marbles", "tickets", "cards", "shells"];
const BASE_NAMES = [
  "Ade", "Bram", "Cora", "Drew", "Esme", "Flint", "Greta", "Hale", "Ines", "Jules",
  "Kira", "Lars", "Mina", "Nolan", "Opal", "Pax", "Quin", "Rhea", "Soren", "Tessa",
];
const MIDDLE_NAMES = [
  "Arbor", "Brook", "Cliff", "Dune", "Ember", "Field", "Grove", "Heath", "Isle", "Juniper",
  "Knoll", "Ledge", "Meadow", "Nook", "Orchard", "Pebble", "Quarry", "Ridge", "Summit", "Thicket",
];
const TAIL_NAMES = [
  "Ash", "Birch", "Cedar", "Drift", "Elm", "Fern", "Glen", "Harbor", "Ivy", "Jade",
  "Kelp", "Lark", "Moss", "Nettle", "Oak", "Pine", "Quartz", "Reed", "Sage", "Thorn",
  "Umber", "Vale", "Willow", "Yarrow", "Zephyr",
];
const CONTRACT_TEXT = {
  number: "answer with only the number.",
  name: "answer with only the name.",
};
const ORDINALS = [
  "first", "second", "third", "fourth", "fifth",
  "sixth", "seventh", "eighth", "ninth", "tenth",
];
const DISTRACTOR_SHAPES = ["band", "close", "lanterns", "open", "weather"];
const WEATHER_WORDS = ["bright", "calm", "cool", "damp", "hazy"];
const BAND_WORDS = ["drums", "flute", "harp", "piano", "viola"];
const LANTERN_WORDS = ["amber", "blue", "coral", "green", "white"];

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

/** Three CamelCase components give 20 × 20 × 25 = 10,000 unique names. */
export function multiReportName(index) {
  const i = index % 10000;
  return BASE_NAMES[i % 20]
    + MIDDLE_NAMES[Math.floor(i / 20) % 20]
    + TAIL_NAMES[Math.floor(i / 400) % 25];
}

function shuffled(n, rnd) {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function makeDistractor(shape, rnd) {
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  switch (shape) {
    case "open": return `The market opens at ${1 + Math.floor(rnd() * 12)} in the morning.`;
    case "close": return `The market closes at ${1 + Math.floor(rnd() * 12)} in the evening.`;
    case "weather": return `The weather is ${pick(WEATHER_WORDS)} today.`;
    case "band": return `A band plays ${pick(BAND_WORDS)} near the gate.`;
    case "lanterns": return `The lanterns are ${pick(LANTERN_WORDS)} this week.`;
    default: throw new Error(`unknown distractor shape ${shape}`);
  }
}

/**
 * Build a multi-report document and its own fact table, without using the
 * page's parser. Every name has a unique GLOBAL total, distributed as
 * positive counts across the reports that mention it (at most once per report
 * and object, because the prose grammar refuses duplicate `(name, object)`
 * pairs inside one report). Thus max/min/rank over aggregated totals are
 * always decidable, while lookup/count-reports require genuinely joining
 * reports.
 */
export function makeMultiReportDocument(
  factCount, reportCount, seed, object, distractorCount = Math.floor(factCount / 3),
) {
  if (!Number.isInteger(reportCount) || reportCount < 2 || reportCount > 64) {
    throw new Error("report count outside 2..64");
  }
  if (!Number.isInteger(factCount) || factCount < reportCount || factCount > 20000) {
    throw new Error("fact count outside reportCount..20000");
  }
  if (!Number.isInteger(distractorCount) || distractorCount < 1) {
    throw new Error("need at least one distractor sentence");
  }
  const rnd = mulberry32(seed);
  const nNames = Math.max(reportCount, Math.ceil(factCount / 2));
  if (nNames > 10000) throw new Error("too many names for the unique name table");
  if (nNames * reportCount < factCount) throw new Error("not enough (name, report) cells");

  const names = shuffled(10000, rnd).slice(0, nNames).map(multiReportName);
  const totalOrder = shuffled(nNames, rnd);
  const globalTotals = new Map();
  for (let i = 0; i < names.length; i += 1) {
    globalTotals.set(names[i], totalOrder[i] + reportCount + 1);
  }

  // Every name appears at least once; initial reports are balanced across all
  // reports. Remaining facts fill distinct (name, report) cells at random.
  const occurrences = new Map(names.map((name) => [name, []]));
  const initialReport = new Map();
  const shuffledNames = shuffled(nNames, rnd).map((i) => names[i]);
  for (let i = 0; i < shuffledNames.length; i += 1) {
    const name = shuffledNames[i];
    const report = i % reportCount;
    occurrences.get(name).push(report);
    initialReport.set(name, report);
  }
  const extraNeeded = factCount - nNames;
  if (extraNeeded > 0) {
    const cells = [];
    for (const name of names) {
      const first = initialReport.get(name);
      for (let report = 0; report < reportCount; report += 1) {
        if (report !== first) cells.push({ name, report });
      }
    }
    for (let i = cells.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    for (let i = 0; i < extraNeeded; i += 1) {
      occurrences.get(cells[i].name).push(cells[i].report);
    }
  }

  const facts = [];
  for (const name of names) {
    const reportsForName = occurrences.get(name).slice().sort((a, b) => a - b);
    if (reportsForName.length < 1 || reportsForName.length > reportCount) {
      throw new Error(`bad occurrence count for ${name}`);
    }
    let remaining = globalTotals.get(name);
    if (remaining < reportsForName.length) throw new Error("total too small to split");
    for (let j = 0; j < reportsForName.length; j += 1) {
      let count;
      if (j === reportsForName.length - 1) {
        count = remaining;
      } else {
        const maxPart = remaining - (reportsForName.length - j - 1);
        count = 1 + Math.floor(rnd() * maxPart);
        remaining -= count;
      }
      if (!Number.isSafeInteger(count) || count < 1) throw new Error("bad split count");
      facts.push({
        name,
        count,
        object,
        report: reportsForName[j],
        line: null,
        text: `The ${name} stall has ${count} ${object} for sale.`,
      });
    }
  }
  if (facts.length !== factCount) throw new Error("fact table size mismatch");

  const reportDistractors = Array.from({ length: reportCount }, () => []);
  for (let i = 0; i < distractorCount; i += 1) {
    const shape = DISTRACTOR_SHAPES[Math.floor(rnd() * DISTRACTOR_SHAPES.length)];
    reportDistractors[i % reportCount].push({ shape, text: makeDistractor(shape, rnd) });
  }

  const reports = [];
  const aggregateDistractors = { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 };
  for (let r = 0; r < reportCount; r += 1) {
    const factsHere = facts.filter((fact) => fact.report === r);
    const items = [
      ...factsHere.map((fact) => ({ kind: "fact", fact })),
      ...reportDistractors[r].map((entry) => ({ kind: "distractor", entry })),
    ];
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    const distractors = { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 };
    let distractorCountHere = 0;
    const lines = items.map((item, line) => {
      if (item.kind === "fact") {
        item.fact.line = line;
        return item.fact.text;
      }
      distractors[item.entry.shape] += 1;
      distractorCountHere += 1;
      return item.entry.text;
    });
    for (const shape of DISTRACTOR_SHAPES) aggregateDistractors[shape] += distractors[shape];
    const text = lines.join("\n");
    reports.push({
      text,
      lines,
      lineCount: lines.length,
      chars: text.length,
      facts: factsHere,
      distractors,
      distractorCount: distractorCountHere,
    });
  }

  const documentText = reports.map((report) => report.text).join("\n---\n");
  return {
    reports,
    documentText,
    reportCount,
    facts: facts.map(({ text: _text, ...fact }) => ({ ...fact })),
    factsCount: facts.length,
    distractorCount,
    distractors: aggregateDistractors,
    lineCount: reports.reduce((sum, report) => sum + report.lineCount, 0),
    reportChars: reports.reduce((sum, report) => sum + report.chars, 0),
    chars: documentText.length,
  };
}

function aggregate(facts) {
  const byName = new Map();
  for (const fact of facts) {
    if (!byName.has(fact.name)) byName.set(fact.name, { total: 0, reports: [] });
    const entry = byName.get(fact.name);
    entry.total += fact.count;
    if (!entry.reports.includes(fact.report)) entry.reports.push(fact.report);
  }
  return byName;
}

/** The generator's OWN arithmetic, never the shipped module's. */
function goldFor(kind, facts, params) {
  const relevant = facts.filter((fact) => fact.object === params.object);
  const byName = aggregate(relevant);
  const totals = [...byName.values()].map((entry) => entry.total);
  const totalsUnique = new Set(totals).size === totals.length;
  if (kind === "multi-fact-lookup") {
    const entry = byName.get(params.name);
    return entry ? String(entry.total) : null;
  }
  if (kind === "multi-fact-count-reports") {
    const entry = byName.get(params.name);
    return entry ? String(entry.reports.length) : null;
  }
  if (kind === "multi-fact-max-name" || kind === "multi-fact-min-name") {
    if (!relevant.length || !totalsUnique) return null;
    let chosen = null;
    for (const [name, entry] of byName) {
      if (chosen === null
        || (kind === "multi-fact-max-name" ? entry.total > chosen.total : entry.total < chosen.total)) {
        chosen = { name, total: entry.total };
      }
    }
    return chosen ? chosen.name : null;
  }
  if (kind === "multi-fact-total") {
    if (!relevant.length) return null;
    const total = relevant.reduce((sum, fact) => sum + fact.count, 0);
    return Number.isSafeInteger(total) ? String(total) : null;
  }
  if (kind === "multi-fact-rank-name") {
    if (!relevant.length || !totalsUnique) return null;
    const wanted = ORDINALS.indexOf(params.ordinal) + 1;
    if (wanted < 1) return null;
    const ranked = [...byName.entries()].sort((a, b) => b[1].total - a[1].total);
    return wanted <= ranked.length ? ranked[wanted - 1][0] : null;
  }
  if (kind === "multi-fact-count-above") {
    if (!relevant.length) return null;
    let count = 0;
    for (const entry of byName.values()) if (entry.total > params.threshold) count += 1;
    return String(count);
  }
  if (kind === "multi-fact-difference") {
    const first = byName.get(params.name1);
    const second = byName.get(params.name2);
    if (!first || !second || first.total < second.total) return null;
    const difference = first.total - second.total;
    return Number.isSafeInteger(difference) ? String(difference) : null;
  }
  return null;
}

function questionFor(kind, params) {
  switch (kind) {
    case "multi-fact-lookup":
      return `How many ${params.object} does ${params.name} have in total across all reports?`;
    case "multi-fact-count-reports":
      return `In how many reports does ${params.name} have ${params.object}?`;
    case "multi-fact-max-name":
      return `Who has the most ${params.object} in total across all reports?`;
    case "multi-fact-min-name":
      return `Who has the fewest ${params.object} in total across all reports?`;
    case "multi-fact-total":
      return `How many ${params.object} are there in total across all reports?`;
    case "multi-fact-rank-name":
      return `Who has the ${params.ordinal} most ${params.object} in total across all reports?`;
    case "multi-fact-count-above":
      return `How many people have more than ${params.threshold} ${params.object} in total across all reports?`;
    case "multi-fact-difference":
      return `How many more ${params.object} does ${params.name1} have than ${params.name2} in total across all reports?`;
    default: return null;
  }
}

function taskFrom(document, family, params, id) {
  const question = questionFor(family.kind, params);
  if (!question) return null;
  const gold = goldFor(family.kind, document.facts, params);
  if (gold === null) return null;
  const prompt = `reports:\n${document.documentText}\nq: ${question} ${CONTRACT_TEXT[family.contract]}\na: `;
  return {
    id,
    family: family.kind,
    contract: family.contract,
    steps: family.steps,
    params,
    reportCount: document.reportCount,
    reports: document.reports.map((report) => ({
      lines: report.lineCount,
      chars: report.chars,
      distractors: { ...report.distractors },
    })),
    documentLines: document.lineCount,
    documentChars: document.chars,
    reportChars: document.reportChars,
    factsCount: document.factsCount,
    distractorCount: document.distractorCount,
    distractors: { ...document.distractors },
    prompt,
    gold,
  };
}

/** A balanced suite: every family, multi-report joins, independent golds. */
export function multiReportTasks(perFamily = 5, seed = 0x6d2c0a17) {
  const tasks = [];
  for (let familyIndex = 0; familyIndex < MULTI_REPORT_FAMILIES.length; familyIndex += 1) {
    const family = MULTI_REPORT_FAMILIES[familyIndex];
    for (let i = 0; i < perFamily; i += 1) {
      const nFacts = 12 + ((i * 3) % 9);
      const reportCount = 2 + ((i + familyIndex) % 3);
      const nDistractors = 5 + ((i + familyIndex) % 4);
      const object = OBJECTS[(i + familyIndex) % OBJECTS.length];
      const document = makeMultiReportDocument(
        nFacts, reportCount, seed + tasks.length * 977 + familyIndex * 101, object, nDistractors,
      );
      const relevant = document.facts.filter((fact) => fact.object === object);
      const byName = aggregate(relevant);
      const ranked = [...byName.entries()].sort((a, b) => b[1].total - a[1].total);
      const joinNames = ranked.filter(([, entry]) => entry.reports.length > 1).map(([name]) => name);
      const namePool = joinNames.length ? joinNames : ranked.map(([name]) => name);
      const sortedTotals = ranked.map(([, entry]) => entry.total).sort((a, b) => a - b);
      let params;
      switch (family.kind) {
        case "multi-fact-lookup":
          params = { object, name: namePool[(i + familyIndex) % namePool.length] };
          break;
        case "multi-fact-count-reports":
          params = { object, name: namePool[i % namePool.length] };
          break;
        case "multi-fact-max-name":
        case "multi-fact-min-name":
        case "multi-fact-total":
          params = { object };
          break;
        case "multi-fact-rank-name":
          params = { object, ordinal: ORDINALS[1 + ((i + familyIndex) % 3)] };
          break;
        case "multi-fact-count-above":
          params = {
            object,
            threshold: sortedTotals[Math.floor(sortedTotals.length / 2)] - ((i + familyIndex) % 2),
          };
          break;
        case "multi-fact-difference":
          params = {
            object,
            name1: ranked[0][0],
            name2: ranked[1 + ((i + familyIndex) % Math.min(2, ranked.length - 1))][0],
          };
          break;
        default:
          params = { object };
      }
      const task = taskFrom(document, family, params, `${family.kind}-${i + 1}`);
      if (task) tasks.push(task);
    }
  }
  return tasks;
}

/**
 * 10,000 sentences across 5 reports (6,000 facts + 4,000 distractors): the
 * model cannot hold this, and no answer fits in one report.
 */
export function multiReportScaleTasks(
  factCount = 6000, distractorCount = 4000, seed = 0x6d2c0a17,
) {
  const reportCount = 5;
  const document = makeMultiReportDocument(factCount, reportCount, seed, "apples", distractorCount);
  const byName = aggregate(document.facts);
  const ranked = [...byName.entries()].sort((a, b) => b[1].total - a[1].total);
  const byReports = [...byName.entries()].sort((a, b) => (b[1].reports.length - a[1].reports.length)
    || (b[1].total - a[1].total));
  const sortedTotals = [...byName.values()].map((entry) => entry.total).sort((a, b) => a - b);
  const specs = [
    { kind: "multi-fact-lookup", params: { object: "apples", name: byReports[0][0] } },
    { kind: "multi-fact-count-reports", params: { object: "apples", name: byReports[Math.min(1, byReports.length - 1)][0] } },
    { kind: "multi-fact-max-name", params: { object: "apples" } },
    { kind: "multi-fact-min-name", params: { object: "apples" } },
    { kind: "multi-fact-total", params: { object: "apples" } },
    { kind: "multi-fact-rank-name", params: { object: "apples", ordinal: "tenth" } },
    {
      kind: "multi-fact-count-above",
      params: {
        object: "apples",
        threshold: sortedTotals[Math.max(0, sortedTotals.length - 51)],
      },
    },
    {
      kind: "multi-fact-difference",
      params: { object: "apples", name1: ranked[0][0], name2: ranked[1][0] },
    },
  ];
  return specs.map(({ kind, params }, i) => taskFrom(
    document,
    MULTI_REPORT_FAMILIES.find((family) => family.kind === kind),
    params,
    `multi-scale-${i + 1}-${kind}`,
  )).filter(Boolean);
}

/** Every name the generator can place in a report. */
export const ALL_NAMES = Array.from({ length: 10000 }, (_, i) => multiReportName(i));

/** The same final-value rule as every other live comparison. */
export function multiReportAnswerOk(got, gold, contract) {
  return contract === "name"
    ? finalWordAnswerOk(got, gold, ALL_NAMES)
    : numericAnswerOk(got, gold);
}
