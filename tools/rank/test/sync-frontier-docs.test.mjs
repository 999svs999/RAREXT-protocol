#!/usr/bin/env node
/**
 * sync-frontier-docs.test.mjs — the documents' numbers must come from the
 * receipt, not from a human typing them.
 *
 * The three documents print the comparison's console output next to their
 * claim, and two of them also carry prose whose every number is a
 * measurement. All of it is GENERATED from the published receipt and the
 * committed raw run logs — because a hand-typed number is a number that can
 * drift from the artifact it describes, and a drifted number on a page that
 * claims to be evidence is the one failure this whole apparatus exists to
 * prevent.
 *
 * These tests pin the generation: the same receipt must produce the same
 * text, a changed receipt must change the text, and the sync must be
 * idempotent.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { consoleBlock } from "../frontier-console-block.mjs";
import { rivalsAreGood, determinism, futureFrameAxes, syncDocument } from "../sync-frontier-docs.mjs";
import { FUTURE_AXES } from "../future-frame.mjs";

/** A receipt shaped like the published one. */
const receipt = {
  n: 40,
  plans: 40,
  rarext: {
    certified: { exact: 40, semantic: 40, within1c: 40, certified: 40 },
    neural: { exact: 0, semantic: 0, within1c: 0, n: 40 },
  },
  rivals: [
    { id: "openai/gpt-oss-120b", label: "gpt-oss-120b (120B) @ groq", status: "ok", n: 40, answered: 40, scored: 40, exact: 0, semantic: 31, within1c: 32, itemNamed: 15, itemScored: 15, certified: 0, errors: 0, truncated: 0 },
    { id: "openai/gpt-oss-20b", label: "gpt-oss-20b (20B) @ groq", status: "ok", n: 40, answered: 40, scored: 40, exact: 0, semantic: 21, within1c: 22, itemNamed: 14, itemScored: 15, certified: 0, errors: 0, truncated: 0 },
    { id: "agnes-3.0-pro", label: "agnes-3.0-pro @ agnes", status: "blocked: credentials-rejected", n: 40, answered: 0, scored: 0, exact: 0, semantic: 0, within1c: 0, itemNamed: 0, itemScored: 0, certified: 0, errors: 40, truncated: 0 },
  ],
};

test("the console block is the runner's format, with the denominator", () => {
  const block = consoleBlock(receipt);
  assert.match(block, /^FRONTIER HEAD-TO-HEAD — 40 composition tasks/);
  assert.match(block, /rarext certified {2}exact 40\/40 · semantic 40\/40 · within1c 40\/40 · independently certified 40\/40/);
  assert.match(block, /gpt-oss-120b \(120B\) @ groq\s+ok · answered 40\/40 · exact 0\/40 · semantic 31\/40 · within1c 32\/40 · named the item 15\/15 · certified 0/);
  assert.match(block, /agnes-3\.0-pro @ agnes\s+BLOCKED \(credentials-rejected\) · answered 0\/40/);
});

test("a rival that answered SOME rows is printed as partial, not blocked", () => {
  const partial = {
    ...receipt,
    rivals: [{ ...receipt.rivals[0], status: "partial", answered: 35, scored: 35, semantic: 27, errors: 5 }, ...receipt.rivals.slice(1)],
  };
  const block = consoleBlock(partial);
  const line = block.split("\n").find((l) => l.includes("gpt-oss-120b") && l.includes("answered"));
  assert.match(line, /partial \(5 failed\) · answered 35\/40 · exact 0\/35 · semantic 27\/35/);
  assert.doesNotMatch(line, /BLOCKED/, "the rival that answered 35 rows is not published as blocked");
});

test("the rivals-are-good paragraph is derived from the receipt", () => {
  const text = rivalsAreGood(receipt);
  assert.match(text, /\*\*gpt-oss-120b \(120B\) 31\/40\*\*/);
  assert.match(text, /\*\*gpt-oss-20b \(20B\) 21\/40\*\*/);
  // the best rival is the one with the most correct answers; the weakest,
  // the fewest. The blocked rival is not quoted at all — it answered nothing.
  // (the paragraph is wrapped, so the matcher tolerates any whitespace)
  assert.match(text, /9\s+wrong\s+answers\s+for\s+the\s+best\s+rival,\s+19\s+for\s+the\s+weakest/);
  assert.doesNotMatch(text, /agnes/);
});

test("the determinism paragraph is derived from the committed logs", () => {
  const runs = [
    { source: "tools/rank/frontier-runs/a.log", rarext: { semantic: 40, n: 40 }, rivals: { "openai/gpt-oss-120b": { scored: 40, semantic: 31 } } },
    { source: "tools/rank/frontier-runs/b.log", rarext: { semantic: 40, n: 40 }, rivals: { "openai/gpt-oss-120b": { scored: 40, semantic: 30 } } },
  ];
  const text = determinism(runs);
  assert.match(text, /Across the 2 committed runs/);
  assert.match(text, /40\/40, 40\/40 — the same every time/);
  assert.match(text, /`gpt-oss-120b` measured 31 → 30 semantic/);
});

test("the sync is idempotent, and a changed receipt changes the text", () => {
  const doc = [
    "before",
    "",
    "```console",
    "$ node tools/rank/eval-frontier-head-to-head.mjs --n 40",
    "an old block",
    "```",
    "",
    "<!-- frontier:rivals-are-good -->",
    "an old paragraph",
    "<!-- /frontier:rivals-are-good -->",
    "",
    "after",
  ].join("\n");
  const once = syncDocument(doc);
  assert.notEqual(once.text, doc, "the block and the paragraph were rewritten");
  const twice = syncDocument(once.text);
  assert.equal(twice.text, once.text, "and the second pass changes nothing");

  // a DIFFERENT receipt produces different text
  const moved = { ...receipt, rivals: [{ ...receipt.rivals[0], semantic: 28 }, ...receipt.rivals.slice(1)] };
  assert.notEqual(rivalsAreGood(moved), rivalsAreGood(receipt), "a moved number moves the prose");
});

test("a document with no comparison block is left alone", () => {
  const doc = "# A document\n\nNothing to sync here.\n";
  const result = syncDocument(doc);
  assert.equal(result.replaced, false);
  assert.equal(result.text, doc);
});

test("the future frame's axis list is generated, and it names every axis", () => {
  // "37 axes" is a published number. It is rendered from the axis
  // definitions, so it cannot drift from the frame it describes.
  const text = futureFrameAxes();
  assert.match(text, new RegExp(`The frame is \\*\\*${FUTURE_AXES.length} axes\\*\\*`));
  for (const axis of FUTURE_AXES) {
    assert.ok(text.includes(`- \`${axis.id}\` — ${axis.scarcity}`), `${axis.id} is listed`);
  }
  // and the sync writes it into the document that carries the region
  const doc = [
    "<!-- future-frame:axes -->",
    "an old list",
    "<!-- /future-frame:axes -->",
  ].join("\n");
  const once = syncDocument(doc);
  assert.ok(once.text.includes(`The frame is **${FUTURE_AXES.length} axes**`));
  const twice = syncDocument(once.text);
  assert.equal(twice.text, once.text, "and the second pass changes nothing");
});
