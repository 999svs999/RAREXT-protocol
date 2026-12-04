#!/usr/bin/env node
// publish-main.mjs — push the current branch to origin.
//
// The site deploy (scripts/deploy-site.mjs) pushes the gh-pages projection
// with the same credentials, but the SOURCE branch was left to whoever
// committed last. A live page whose source commit is not on the remote is
// drift: the next clone cannot reproduce what is served.
//
//   node scripts/publish-main.mjs [branch]
//
// Exit 0 on success, 1 on failure (the reason is printed).
import { execFileSync } from "node:child_process";

const branch = process.argv[2] ?? "main";

try {
  const out = execFileSync("git", ["push", "origin", branch], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  process.stdout.write(out || `pushed ${branch}\n`);
} catch (err) {
  const stderr = err.stderr ? String(err.stderr) : String(err.message);
  process.stderr.write(stderr);
  process.exit(1);
}
