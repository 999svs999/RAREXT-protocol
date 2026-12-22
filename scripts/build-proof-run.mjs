#!/usr/bin/env node
// Build the Proof Run's data from the published registry bundle.
//
// The game must not carry numbers of its own: every count, leaf and inclusion
// path it shows is read from site/registry/bundle.json, and this script refuses
// to write a file whose recomputed root disagrees with the anchored one. Run it
// whenever the registry is republished:
//
//   npm run build:proof-run
//
// The output is deterministic (no clock, no randomness), so a rebuild is a
// no-op unless the registry changed.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BUNDLE = join(ROOT, "site/registry/bundle.json");
const OUTPUT = join(ROOT, "site/play/proofs.json");

function sha256Hex(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function merkleRoot(leaves) {
  if (!leaves.length) return sha256Hex("");
  let level = [...leaves];
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(sha256Hex(level[i] + (level[i + 1] ?? level[i])));
    }
    level = next;
  }
  return level[0];
}

function inclusionPath(leaves, index) {
  const path = [];
  let level = [...leaves];
  let cursor = index;
  while (level.length > 1) {
    const sibling = cursor % 2 === 0 ? cursor + 1 : cursor - 1;
    path.push(level[sibling] ?? level[cursor]);
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(sha256Hex(level[i] + (level[i + 1] ?? level[i])));
    }
    level = next;
    cursor = Math.floor(cursor / 2);
  }
  return path;
}

function appCounts(publications) {
  const counts = {};
  for (const publication of publications) {
    counts[publication.app] = (counts[publication.app] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

const bundle = JSON.parse(readFileSync(BUNDLE, "utf8"));
const publications = bundle.publications ?? [];
const manifest = bundle.manifest ?? {};
const leaves = (manifest.publications ?? []).map((entry) => entry.leaf);
const root = merkleRoot(leaves);

if (!leaves.length) {
  console.error("build-proof-run: bundle carries no leaves");
  process.exit(1);
}
if (root !== manifest.root) {
  console.error(`build-proof-run: root mismatch\n  computed ${root}\n  anchored ${manifest.root}`);
  process.exit(1);
}

const byId = new Map(publications.map((publication) => [publication.id, publication]));
const entries = [];
leaves.forEach((leaf, index) => {
  const id = manifest.publications[index].id;
  const publication = byId.get(id);
  if (!publication) {
    console.error(`build-proof-run: manifest leaf ${id} has no publication record`);
    process.exit(1);
  }
  entries.push({
    id,
    title: publication.title || publication.id,
    app: publication.app || "unknown",
    claimKind: publication.attestation?.claimKind || "unknown",
    createdAt: publication.createdAt || "",
    leaf,
    index,
    path: inclusionPath(leaves, index),
  });
});

const output = {
  source: "site/registry/bundle.json",
  registry: {
    root,
    anchorId: manifest.anchorId ?? null,
    anchoredAt: manifest.createdAt ?? null,
    leafVersion: manifest.leafVersion ?? null,
    publications: publications.length,
    anchors: (bundle.anchors ?? []).length,
    challenges: (bundle.challenges ?? []).length,
    apps: appCounts(publications),
  },
  publications: entries,
};

writeFileSync(OUTPUT, `${JSON.stringify(output, null, 2)}\n`);
console.log(
  `build-proof-run: ${entries.length} publications · root ${root.slice(0, 12)}… · wrote site/play/proofs.json`,
);
