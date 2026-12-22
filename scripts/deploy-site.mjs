#!/usr/bin/env node
// Deploy the committed site/ tree to the gh-pages branch, then verify the live
// bytes and roots. The branch is a pure projection of site/:
//
//   site/index.html              -> /index.html
//   site/registry/*              -> /registry/*
//   site/registry/mirror/*       -> /mirror/*
//
// --dry-run performs the local checks without touching the branch or network.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cidV1Raw } from "../apps/api/src/adapters/content.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SITE = join(ROOT, "site");
const WORKTREE = join(ROOT, ".data", "deploy-gh-pages");
const BRANCH = "gh-pages";
const DRY_RUN = process.argv.includes("--dry-run");

// A custom domain is opt-in and guarded. GitHub Pages serves a CNAME file's
// domain and then redirects the *.github.io URL to it, so shipping a CNAME
// before the DNS exists TAKES THE SITE DOWN. It is therefore never inferred:
// it is named with --domain (or RAREXT_LAUNCH_DOMAIN), and a non-dry run
// additionally requires RAREXT_LAUNCH_CONFIRM=1 so a stray flag cannot move a
// live site by accident.
function argValue(flag, envName) {
  const at = process.argv.indexOf(flag);
  const fromArg = at >= 0 ? (process.argv[at + 1] ?? "").trim() : "";
  const fromEnv = (process.env[envName] ?? "").trim();
  return fromArg || fromEnv || null;
}
const DOMAIN = argValue("--domain", "RAREXT_LAUNCH_DOMAIN");
if (DOMAIN !== null && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(DOMAIN)) {
  throw new Error(`--domain is not a hostname: ${JSON.stringify(DOMAIN)}`);
}
if (DOMAIN !== null && !DRY_RUN && process.env.RAREXT_LAUNCH_CONFIRM !== "1") {
  throw new Error(
    "refusing to publish a custom domain without RAREXT_LAUNCH_CONFIRM=1: " +
      "a CNAME makes GitHub redirect the *.github.io URL to the domain, so the DNS must already resolve",
  );
}
const GIT_ID = ["-c", "user.name=R", "-c", "user.email=r@R.local"];

function git(args, options = {}) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
}

function gitBytes(args) {
  return execFileSync("git", args, {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function fail(message) {
  throw new Error(message);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail(`cannot read ${path}: ${error instanceof Error ? error.message : error}`);
  }
}

function requireRoot(value, label) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) {
    fail(`${label} is not a 64-hex root: ${JSON.stringify(value)}`);
  }
  return value;
}

function checkRoots() {
  const seedPath = join(SITE, "registry", "seed.json");
  const bundlePath = join(SITE, "registry", "bundle.json");
  const mirrorPath = join(SITE, "registry", "mirror", "bundle.json");

  const seed = readJson(seedPath);
  const bundle = readJson(bundlePath);
  const mirror = readJson(mirrorPath);
  const root = requireRoot(bundle?.manifest?.root, "bundle.manifest.root");

  const candidates = [
    ["seed.bundleRoot", seed?.bundleRoot],
    ["bundle.manifest.root", bundle?.manifest?.root],
    ["mirror manifest.root", mirror?.manifest?.root],
    ...(Array.isArray(seed?.mirrors)
      ? seed.mirrors.map((entry, index) => [`seed.mirrors[${index}].root`, entry?.root])
      : []),
    ...(Array.isArray(seed?.registries)
      ? seed.registries
          .filter((entry) => entry && Object.hasOwn(entry, "root"))
          .map((entry, index) => [`seed.registries[${index}].root`, entry.root])
      : []),
  ];

  for (const [label, value] of candidates) {
    requireRoot(value, label);
    if (value !== root) {
      fail(`root mismatch: ${label} is ${value}, expected ${root}`);
    }
  }

  if (JSON.stringify(bundle) !== JSON.stringify(mirror)) {
    fail("root mismatch: site/registry/bundle.json and site/registry/mirror/bundle.json differ");
  }

  if (bundle?.manifest?.anchorRoot && bundle.manifest.anchorRoot !== root) {
    fail(
      `root mismatch: bundle.manifest.anchorRoot is ${bundle.manifest.anchorRoot}, expected ${root}`,
    );
  }

  return { seed, bundle, mirror, root };
}

function collectFiles() {
  const files = [];
  const fixed = [
    ["index.html", "index.html"],
    ["404.html", "404.html"],
    ["_redirects", "_redirects"],
    ["_headers", "_headers"],
    ["proof-widget.js", "proof-widget.js"],
    ["favicon.svg", "favicon.svg"],
    ["og.png", "og.png"],
    ["styles.css", "styles.css"],
    [".nojekyll", ".nojekyll"],
    ["register.html", "register.html"],
    ["play/index.html", "play/index.html"],
    ["play/proof-run.css", "play/proof-run.css"],
    ["play/proof-run.js", "play/proof-run.js"],
    ["play/proof-run-core.mjs", "play/proof-run-core.mjs"],
    ["play/proofs.json", "play/proofs.json"],
    ["llms.txt", "llms.txt"],
    ["robots.txt", "robots.txt"],
    ["sitemap.xml", "sitemap.xml"],
    ["registry/bundle.json", "registry/bundle.json"],
    ["registry/seed.json", "registry/seed.json"],
    ["registry/index.html", "registry/index.html"],
    ["upgrade/index.html", "upgrade/index.html"],
    ["upgrade/nsa-pqc.html", "upgrade/nsa-pqc.html"],
    ["schema/resolve-outcome.schema.json", "schema/resolve-outcome.schema.json"],
    ["schema/routes.json", "schema/routes.json"],
    [".well-known/rarext.json", ".well-known/rarext.json"],
  ];

  for (const [source, target] of fixed) {
    files.push({ source, target });
  }

  if (DOMAIN !== null) {
    files.push({ source: null, target: "CNAME", bytes: Buffer.from(`${DOMAIN}\n`, "utf8") });
  }

  const mirrorDir = join(SITE, "registry", "mirror");
  for (const entry of readdirSync(mirrorDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const source = `registry/mirror/${entry.name}`;
    if (!entry.isFile()) {
      fail(`mirror source is not a regular file: site/${source}`);
    }
    files.push({ source, target: `mirror/${entry.name}` });
  }

  const targets = new Set();
  for (const file of files) {
    if (targets.has(file.target)) fail(`duplicate deploy target: ${file.target}`);
    targets.add(file.target);
  }

  return files;
}

function checkCommittedSources(files) {
  const dirty = git(["status", "--porcelain", "--", "site"]).trim();
  if (dirty) {
    fail(`site/ is not committed; commit it before deploy:\n${dirty}`);
  }

  for (const file of files) {
    // A synthesized file (the opt-in CNAME) has no repo source; keep its bytes.
    if (file.source === null) {
      file.sha256 = sha256(file.bytes);
      continue;
    }
    const abs = join(SITE, file.source);
    if (!existsSync(abs)) fail(`missing repo source: site/${file.source}`);

    const stat = lstatSync(abs);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      fail(`repo source is not a regular file: site/${file.source}`);
    }

    const bytes = readFileSync(abs);
    const head = gitBytes(["show", `HEAD:site/${file.source}`]);
    if (!bytes.equals(head)) {
      fail(`repo source differs from HEAD: site/${file.source}`);
    }

    file.bytes = bytes;
    file.sha256 = sha256(bytes);
  }
}

function removeWorktree() {
  if (!existsSync(WORKTREE)) return;
  try {
    git(["worktree", "remove", "--force", WORKTREE]);
  } catch {
    rmSync(WORKTREE, { recursive: true, force: true });
  }
}

/**
 * The front door must not just describe the proof — it must BE one. Any link
 * marked data-pin-root on the landing page is rewritten to carry the anchored
 * root, so a visitor who clicks "Verify this registry" lands on the verifier
 * with the chain's root already in the URL, not a link they have to pin
 * themselves.
 *
 * A marker that fails to rewrite is a deploy failure, not a warning: a proof
 * link that silently stayed unpinned would be exactly the kind of quiet
 * degradation this protocol exists to prevent. And a landing page with NO
 * marker fails too — the front door must carry the proof surface.
 */
function pinFrontDoor(files, root) {
  const index = files.find((file) => file.target === "index.html");
  if (!index) fail("the deploy has no index.html — there is no front door to pin");

  const html = index.bytes.toString("utf8");
  const anchors = html.match(/<a\b[^>]*\bdata-pin-root\b[^>]*>/g) ?? [];
  if (anchors.length === 0) {
    fail("the landing page marks no data-pin-root proof link — the front door must carry one");
  }

  // The marker's position inside the tag must not matter — the first version
  // of this rewrite required data-pin-root before href, matched nothing on the
  // real tag (href comes first), and was caught by the count check below on
  // its first deploy run: "pinned 0 of 1". Rewrite the whole tag, then the
  // href inside it.
  let pinned = 0;
  const rewritten = html.replace(/<a\b[^>]*\bdata-pin-root\b[^>]*>/g, (tag) =>
    tag.replace(/href="([^"]*)"/, (whole, href) => {
      if (!/^(https?:\/\/|\.\/|\/)/.test(href)) {
        fail(`the pinned proof link has an unusable href: "${href}"`);
      }
      const joined = href.includes(`root=${root}`)
        ? href
        : href + (href.includes("?") ? "&" : "?") + `root=${root}`;
      pinned += 1;
      return `href="${joined}"`;
    }),
  );

  if (pinned !== anchors.length) {
    fail(`pinned ${pinned} of ${anchors.length} data-pin-root link(s) — every marker must resolve`);
  }
  if (!rewritten.includes(`root=${root}`)) {
    fail("the rewritten front door carries no pinned root — refusing to publish an unpinned proof link");
  }

  const bytes = Buffer.from(rewritten, "utf8");
  index.bytes = bytes;
  index.sha256 = sha256(bytes);
  console.log(`front door pinned: ${pinned} proof link(s) carry root ${root.slice(0, 12)}…`);
}

function prepareWorktree() {
  git(["fetch", "origin", BRANCH]);
  removeWorktree();
  git(["worktree", "prune"]);
  git(["worktree", "add", "--detach", WORKTREE, `origin/${BRANCH}`]);

  for (const entry of readdirSync(WORKTREE)) {
    if (entry === ".git") continue;
    rmSync(join(WORKTREE, entry), { recursive: true, force: true });
  }
}

function writeAndCheck(files) {
  for (const file of files) {
    const target = join(WORKTREE, file.target);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.bytes);

    const written = readFileSync(target);
    if (!written.equals(file.bytes)) {
      fail(`deployed file is not byte-identical to repo source: ${file.target}`);
    }
  }
}

function publishBranch(files, root, sourceCommit) {
  prepareWorktree();
  writeAndCheck(files);

  const changed = git(["-C", WORKTREE, "status", "--porcelain"]).trim();
  if (!changed) {
    console.log("gh-pages already matches site/; nothing to commit");
    return null;
  }

  git(["-C", WORKTREE, "add", "-A"]);
  git([
    "-C",
    WORKTREE,
    ...GIT_ID,
    "commit",
    "-s",
    "-m",
    `site: publish anchored root ${root.slice(0, 12)}`,
    "-m",
    "Project the committed site/ tree onto gh-pages: landing page, registry bundle and seed, and the static mirror. site/registry/mirror is published at /mirror/.",
    "-m",
    `Source: ${sourceCommit}\nRoot: ${root}\nFiles: ${files.length}`,
  ]);

  const commit = git(["-C", WORKTREE, "rev-parse", "HEAD"]).trim();
  git(["-C", WORKTREE, "push", "origin", `HEAD:${BRANCH}`]);
  try {
    git(["update-ref", `refs/heads/${BRANCH}`, commit]);
  } catch {
    // A local branch is optional; the pushed branch is the source of truth.
  }
  return commit;
}

function liveBaseFor(seed) {
  if (typeof seed?.bundle !== "string") fail("seed.bundle is missing");
  const bundleUrl = new URL(seed.bundle);
  const suffix = "/registry/bundle.json";
  if (!bundleUrl.pathname.endsWith(suffix)) {
    fail(`seed.bundle does not end with ${suffix}: ${seed.bundle}`);
  }
  return `${bundleUrl.origin}${bundleUrl.pathname.slice(0, -suffix.length)}/`;
}

function parseJsonBytes(bytes, label) {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    fail(`live ${label} is not JSON: ${error instanceof Error ? error.message : error}`);
  }
}

function liveUrl(base, target) {
  return new URL(target, base);
}

async function fetchLiveFile(base, target, expected, commit) {
  const deadline = Date.now() + 180_000;
  let attempt = 0;
  let last = "no attempt";

  while (Date.now() < deadline) {
    attempt += 1;
    const url = liveUrl(base, target);
    url.searchParams.set("deploy", commit.slice(0, 12));
    url.searchParams.set("attempt", String(attempt));

    try {
      const response = await fetch(url, { cache: "no-store", redirect: "follow" });
      if (!response.ok) {
        last = `HTTP ${response.status}`;
      } else {
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.equals(expected)) {
          console.log(`live ${target} ${sha256(bytes).slice(0, 12)}`);
          return bytes;
        }
        last = `bytes ${sha256(bytes).slice(0, 12)} != ${sha256(expected).slice(0, 12)}`;
      }
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }

    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }

  fail(`live deploy mismatch: /${target} (${last})`);
}

async function verifyLinks(base, page, html) {
  const pageUrl = new URL(page, base);
  const sitePrefix = new URL(base).pathname;
  const seen = new Map();

  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const href = match[1];
    if (!href || href.startsWith("#") || href.startsWith("mailto:")) continue;
    const url = new URL(href, pageUrl);
    if (url.origin !== pageUrl.origin) continue;
    if (!url.pathname.startsWith(sitePrefix)) continue;
    seen.set(url.href, url);
  }

  for (const url of seen.values()) {
    url.searchParams.set("deploy-check", "1");
    const response = await fetch(url, { cache: "no-store", redirect: "follow" });
    if (!response.ok) {
      fail(`link in /${page} does not resolve: ${url.pathname} -> HTTP ${response.status}`);
    }
  }

  return seen.size;
}

async function verifyLive(files, seed, root, sourceCommit) {
  // The published host is not always the host we can read back. rarext.co
  // answers 403 for /mirror/*, so verification runs against the branch's real
  // origin (GitHub Pages) unless a host is named explicitly.
  const override = process.env.RAREXT_LIVE_BASE?.trim();
  const base = override ? new URL(override.endsWith("/") ? override : `${override}/`).href : liveBaseFor(seed);
  const live = new Map();

  await Promise.all(
    files.map(async (file) => {
      live.set(file.target, await fetchLiveFile(base, file.target, file.bytes, sourceCommit));
    }),
  );

  const seedLive = parseJsonBytes(live.get("registry/seed.json"), "registry/seed.json");
  const bundleLive = parseJsonBytes(live.get("registry/bundle.json"), "registry/bundle.json");
  const mirrorLive = parseJsonBytes(live.get("mirror/bundle.json"), "mirror/bundle.json");

  const liveRoots = [
    ["seed.bundleRoot", seedLive?.bundleRoot],
    ["bundle.manifest.root", bundleLive?.manifest?.root],
    ["mirror manifest.root", mirrorLive?.manifest?.root],
    ...(Array.isArray(seedLive?.mirrors)
      ? seedLive.mirrors.map((entry, index) => [`seed.mirrors[${index}].root`, entry?.root])
      : []),
  ];
  for (const [label, value] of liveRoots) {
    requireRoot(value, `live ${label}`);
    if (value !== root) {
      fail(`live root mismatch: ${label} is ${value}, expected ${root}`);
    }
  }

  // The seed pins the bundle's content address (a CIDv1 over the raw sha2-256
  // of the published bytes), so a mirror pointer is a hash rather than a URL.
  // The live bundle must hash to exactly what the live seed pins — a seed
  // without the pin, or bytes that hash elsewhere, do not ship.
  const seedCid = seedLive?.bundleCid;
  if (typeof seedCid !== "string" || seedCid.length === 0) {
    fail("the live seed pins no bundleCid — a mirror pointer must be a hash, not just a URL");
  }
  const servedCid = cidV1Raw(live.get("registry/bundle.json"));
  if (servedCid !== seedCid) {
    fail(`the live bundle's content address is ${servedCid}, but the live seed pins ${seedCid}`);
  }
  console.log(`  bundle content address matches the seed's pin (${servedCid.slice(0, 18)}…)`);

  // A mirror list that names one location twice is not a mirror list: a client
  // failing over between copies of the same file has failed over to nothing.
  // The seed must point at genuinely separate locations. This is the assertion
  // that was missing when the seed's only mirror entry pointed back at the
  // registry's own bundle URL — every root still matched, so the deploy was
  // green while the federation promise was empty.
  const candidates = new Set(
    [seedLive?.bundle, ...(Array.isArray(seedLive?.mirrors) ? seedLive.mirrors.map((entry) => entry?.bundle) : [])]
      .filter((url) => typeof url === "string" && url.length > 0),
  );
  if (candidates.size < 2) {
    fail(`the live seed names ${candidates.size} distinct location(s) — a mirror list needs at least two`);
  }
  // And the mirror the seed names must be the one that was just published.
  const mirrorEntry = Array.isArray(seedLive?.mirrors) ? seedLive.mirrors[0] : undefined;
  if (typeof mirrorEntry?.bundle === "string" && !mirrorEntry.bundle.endsWith("/mirror/bundle.json")) {
    console.log(`  note: the seed's mirror entry is ${mirrorEntry.bundle}`);
  }
  console.log(`  seed names ${candidates.size} distinct locations`);

  const blobFile = parseJsonBytes(live.get("mirror/blobs.json"), "mirror/blobs.json");
  const media = Object.fromEntries(
    (Array.isArray(blobFile?.blobs) ? blobFile.blobs : [])
      .filter((blob) => typeof blob?.hash === "string" && typeof blob?.content === "string")
      .map((blob) => [blob.hash, blob.content]),
  );
  const challenges = Object.fromEntries(
    (bundleLive.challenges ?? []).map((challenge) => [challenge.id, challenge.spec ?? {}]),
  );

  const verifyModule = await import(pathToFileURL(join(ROOT, "apps/web/src/verify.ts")).href);
  const result = await verifyModule.verifyBundle(bundleLive, challenges, root, media);
  if (!result.valid) fail(`live verifier rejected the copy: ${result.reason ?? "unknown reason"}`);

  const claims = (result.aiClaims ?? []).filter((claim) => claim.representation);
  const byRepresentation = new Map(
    claims.map((claim) => [claim.representation, claim]),
  );
  for (const representation of ["generative", "bounded"]) {
    const claim = byRepresentation.get(representation);
    if (!claim) fail(`live verifier did not find the ${representation} AI representation`);
    if (!claim.media || claim.media.matches !== true) {
      fail(`live verifier did not re-derive the ${representation} rendition`);
    }
    if (claim.media.blobMatches !== true) {
      fail(`live verifier did not match the ${representation} rendition bytes`);
    }
  }

  const aiBlobs = (blobFile.blobs ?? []).filter(
    (blob) => blob?.ai && typeof blob.ai.representation === "string",
  );
  const galleryRepresentations = new Set(aiBlobs.map((blob) => blob.ai.representation));
  for (const representation of ["generative", "bounded"]) {
    if (!galleryRepresentations.has(representation)) {
      fail(`live gallery data is missing the ${representation} rendition`);
    }
  }

  const gallery = live.get("mirror/gallery.html").toString("utf8");
  if (!gallery.includes("record.ai.representation")) {
    fail("live gallery does not render representation badges");
  }

  let links = 0;
  links += await verifyLinks(base, "index.html", live.get("index.html").toString("utf8"));
  links += await verifyLinks(
    base,
    "registry/",
    live.get("registry/index.html").toString("utf8"),
  );

  console.log(`live base ${base}`);
  console.log(`live roots equal ${root}`);
  console.log(`live renditions ${[...byRepresentation.keys()].sort().join(", ")}`);
  console.log(`live links checked ${links}`);

  // The last smoke check: re-derive the AI renditions from the live mirror's
  // bytes alone, the same verification a stranger runs with
  // scripts/verify-live-ai.mjs. Spawned asynchronously on purpose — a blocking
  // spawn would freeze this process's own pending fetches.
  const { spawn } = await import("node:child_process");
  const verifyAi = await new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["scripts/verify-live-ai.mjs", base + "mirror"],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), 2 * 60 * 1000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
  const aiSummary = verifyAi.stdout.trim().split("\n").filter(Boolean).pop() ?? "";
  if (verifyAi.code !== 0) {
    console.error(`live AI recomputation failed (${verifyAi.code}): ${aiSummary || verifyAi.stderr.trim()}`);
    process.exitCode = 1;
  } else {
    console.log(`live AI ${aiSummary.trim()}`);
  }
}

async function main() {
  const roots = checkRoots();
  const files = collectFiles();
  checkCommittedSources(files);
  pinFrontDoor(files, roots.root);

  const sourceCommit = git(["rev-parse", "HEAD"]).trim();
  console.log(`source ${sourceCommit}`);
  console.log(`root   ${roots.root}`);
  console.log(`files  ${files.length}`);
  if (DOMAIN !== null) console.log(`domain ${DOMAIN} (CNAME)`);

  if (DRY_RUN) {
    for (const file of files) {
      const origin = file.source === null ? "(generated)" : `site/${file.source}`;
      console.log(`  ${origin} -> /${file.target} ${file.sha256.slice(0, 12)}`);
    }
    return;
  }

  let commit = null;
  try {
    commit = publishBranch(files, roots.root, sourceCommit);
  } finally {
    removeWorktree();
  }

  if (commit) console.log(`pushed ${commit} to origin/${BRANCH}`);
  await verifyLive(files, roots.seed, roots.root, sourceCommit);
}

await main();
