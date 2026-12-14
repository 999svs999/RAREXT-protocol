// The suite's own gate: a test file that no glob reaches is a test that never
// runs, and the suite keeps reporting its old count as a perfect pass.
//
// docs/WORK.md points at `apps/verifiers/chess` as the proof that the chess
// verifier port agrees with the Python implementation that generated the
// fixtures — and that proof sat in `apps/verifiers/chess/test`, outside every
// glob in `npm test`, so it never ran. This gate makes the decision explicit:
// a new test directory either joins the test script or the suite fails and
// names it.
//
// It lives beside the other script-level tests (mirror-blobs, site-record-live-
// check) rather than inventing a new globbed directory.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

const TEST_FILE = /\.test\.[cm]?[jt]s$/;

// Directories that hold no test the suite should run: build output, installed
// packages, and VCS/private state (dot-directories carry gitignored proof and
// identity trees).
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", "out", ".next"]);

/** Translate a shell-style glob into a RegExp: `**` crosses directories, `*` and `?` do not. */
export function globToRegExp(glob) {
  let source = "";
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          source += "(?:[^/]+/)*";
          i += 2;
        } else {
          source += ".*";
          i += 1;
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

/** The file patterns the `test` script hands to `node --test`, nothing else. */
export function testGlobs(pkg) {
  const script = pkg?.scripts?.test;
  assert.equal(typeof script, "string", "package.json has no test script to read");
  return script.split(/\s+/).filter((arg) => TEST_FILE.test(arg));
}

/** Every `*.test.*` file under `root`, as repo-relative POSIX paths. */
export function collectTestFiles(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(join(dir, entry.name));
      } else if (TEST_FILE.test(entry.name)) {
        found.push(relative(root, join(dir, entry.name)).split(sep).join("/"));
      }
    }
  };
  walk(root);
  return found.sort();
}

/** The test files no glob in the script reaches, sorted. */
export function unreachedTests(files, globs) {
  const matchers = globs.map(globToRegExp);
  return files.filter((file) => !matchers.some((matcher) => matcher.test(file)));
}

/** The globs that match no file at all — a typo that silently runs nothing. */
export function emptyGlobs(files, globs) {
  return globs.filter((glob) => {
    const matcher = globToRegExp(glob);
    return !files.some((file) => matcher.test(file));
  });
}

const repoFiles = () => collectTestFiles(repoRoot);
const repoGlobs = () => testGlobs(JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")));

test("the glob matcher crosses directories only on **", () => {
  const dir = globToRegExp("apps/api/test/*.test.ts");
  assert.equal(dir.test("apps/api/test/work.test.ts"), true, "a file in the directory matches");
  assert.equal(dir.test("apps/api/test/nested/work.test.ts"), false, "a single star does not cross a directory");
  assert.equal(dir.test("apps/api/test/work.test.mjs"), false, "the extension is part of the pattern");

  const any = globToRegExp("tools/**/*.test.mjs");
  assert.equal(any.test("tools/rank/test/one.test.mjs"), true, "** crosses directories");
  assert.equal(any.test("tools/one.test.mjs"), true, "** matches zero directories");
  assert.equal(any.test("other/one.test.mjs"), false, "the literal prefix still binds");

  assert.equal(globToRegExp("device/test/device.test.mjs").test("device/test/deviceXtest.mjs"), false, "dots are literal, not wildcards");
});

test("every test file in the tree is reached by the test script", () => {
  const files = repoFiles();
  const globs = repoGlobs();

  // Non-vacuous: a walker that found nothing, or a parser that read no globs,
  // would otherwise pass this gate by measuring nothing.
  assert.ok(globs.length >= 8, `read ${globs.length} test globs from package.json; expected the suite's patterns`);
  assert.ok(files.length >= 150, `found ${files.length} test files in the tree; a walk this small cannot be the repo`);

  const unreached = unreachedTests(files, globs);
  assert.deepEqual(
    unreached,
    [],
    `test files no glob in \`npm test\` reaches (add their directory to the test script):\n  ${unreached.join("\n  ")}`,
  );
});

test("no glob in the test script points at nothing", () => {
  const files = repoFiles();
  const empty = emptyGlobs(files, repoGlobs());
  assert.deepEqual(
    empty,
    [],
    `test globs that match no file (a pattern that runs nothing still reports green):\n  ${empty.join("\n  ")}`,
  );
});
