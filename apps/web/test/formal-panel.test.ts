import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, "..");
const repo = join(here, "..", "..", "..");
const pageHtml = readFileSync(join(webRoot, "public", "entangled.html"), "utf8");
const mirrorHtml = readFileSync(
  join(repo, "site", "registry", "mirror", "entangled.html"),
  "utf8",
);

const page = await import(
  pathToFileURL(join(webRoot, "public", "entangled.js")).href
);

const FORMAL_DEMOS: Array<{
  name: string;
  prompt: string;
  cert: (prompt: string) => { text: string; proof: any } | null;
  verify: (prompt: string, proof: any) => boolean;
  tamper: (proof: any) => void;
}> = [
  {
    name: "logic",
    prompt: "formula: p | !(p)\nq: is it a tautology?\na: ",
    cert: page.certifiedLogic,
    verify: page.verifyLogicCertificate,
    tamper: (proof) => { proof.table[0].result = !proof.table[0].result; },
  },
  {
    name: "linear",
    prompt: "eq: 3x + 7 = 22\nq: solve for integer x in [-1000, 1000]\na: ",
    cert: page.certifiedLinear,
    verify: page.verifyLinearCertificate,
    tamper: (proof) => { proof.solutions = []; },
  },
  {
    name: "dates",
    prompt: "dates: 2026-01-01 to 2026-03-01\nq: how many days apart?\na: ",
    cert: page.certifiedFormal2,
    verify: page.verifyFormal2Certificate,
    tamper: (proof) => { proof.days += 1; },
  },
  {
    name: "graph",
    prompt: "graph: a->b\nb->c\nq: is there a path from a to c?\na: ",
    cert: page.certifiedFormal2,
    verify: page.verifyFormal2Certificate,
    tamper: (proof) => { proof.path = []; },
  },
];

test("the workbench ships the formal panel, wired and mirrored byte-identical", () => {
  assert.equal(pageHtml, mirrorHtml, "entangled.html and its registry mirror must be byte-identical");
  assert.match(pageHtml, /id="formal"/, "the formal panel button is present");
  assert.match(pageHtml, /id="formal-out"/, "the formal panel output is present");
  assert.match(pageHtml, /getElementById\("formal"\)\.addEventListener/, "the button is wired");
  for (const name of [
    "certifiedLogic", "certifiedLinear", "certifiedFormal2",
    "verifyLogicCertificate", "verifyLinearCertificate", "verifyFormal2Certificate",
  ]) {
    assert.match(pageHtml, new RegExp(`\\b${name}\\b`), `the page imports ${name}`);
  }
});

test("the formal panel certifies, verifies and tamper-refuses all four shapes in-tab", () => {
  for (const demo of FORMAL_DEMOS) {
    const cert = demo.cert(demo.prompt);
    assert.ok(cert, `${demo.name}: the layer refused its own panel prompt`);
    const proof = cert!.proof;
    assert.equal(proof.op, demo.name === "logic" ? "logic"
      : demo.name === "linear" ? "linear"
      : demo.name === "dates" ? "dates" : "graph", `${demo.name}: certificate op`);
    assert.match(proof.inputRoot, /^[0-9a-f]{64}$/, `${demo.name}: input root is a digest`);
    assert.equal(demo.verify(demo.prompt, proof), true, `${demo.name}: verifier recomputes the answer`);
    assert.ok(cert!.text.length > 0, `${demo.name}: the certified text is present`);

    const tampered = JSON.parse(JSON.stringify(proof));
    demo.tamper(tampered);
    assert.equal(demo.verify(demo.prompt, tampered), false, `${demo.name}: tampered proof refused`);
  }
});

test("the formal layers refuse out-of-grammar questions instead of guessing", () => {
  // A wrong connective, an unbounded box, and a malformed graph line are
  // refusals on every shape — the panel's grammar boundary holds.
  assert.equal(page.certifiedLogic("formula: p && !(p)\nq: is it a tautology?\na: "), null,
    "logic must refuse a foreign connective");
  assert.equal(page.certifiedLinear("eq: 3x + 7 = 22\nq: solve for integer x\na: "), null,
    "linear must refuse an undeclared box");
  assert.equal(page.certifiedFormal2("graph: a -> b\nq: is there a path from a to b?\na: "), null,
    "graph must refuse malformed arc lines");
  // Cross-shape leakage is a refusal, not a re-read under another shape.
  const logicCert = page.certifiedLogic(FORMAL_DEMOS[0].prompt);
  assert.ok(logicCert);
  assert.equal(page.verifyFormal2Certificate(FORMAL_DEMOS[0].prompt, logicCert!.proof), false,
    "formal2 verifier must refuse a logic proof");
});
