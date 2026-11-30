#!/usr/bin/env node
/**
 * world-model-session.mjs — a SEPARATE SESSION loading a persistent
 * holographic world-model pack.
 *
 * This is the persistence half of the world-model measurement: the parent
 * encodes a world state into ONE fixed-size phasor trace, serializes it with a
 * content digest, and this process — with no access to the parent's vectors —
 * reloads the bytes, verifies the digest, and answers cue queries. A tampered
 * pack refuses to load. Nothing is recomputed from the world; recall comes
 * only from the persisted trace, exactly as a second session would.
 *
 *   node tools/rank/world-model-session.mjs <pack.json>
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { hrrUnbind, hrrCleanup } = m;

const [, , packPath] = process.argv;
if (!packPath) {
  console.error("usage: world-model-session.mjs <pack.json>");
  process.exit(2);
}

const pack = JSON.parse(readFileSync(packPath, "utf8"));
const canonical = JSON.stringify({ d: pack.d, memory: pack.memory, items: pack.items, prices: pack.prices });
const digest = createHash("sha256").update(canonical).digest("hex");
if (digest !== pack.digest) {
  console.log(JSON.stringify({
    refused: true,
    reason: `pack digest mismatch — persistent memory tampered: got ${digest.slice(0, 16)}… want ${pack.digest.slice(0, 16)}…`,
  }));
  process.exit(1);
}

const f32 = (b64) => {
  const bytes = Buffer.from(b64, "base64");
  const ab = new ArrayBuffer(bytes.length);
  new Uint8Array(ab).set(bytes);
  return new Float32Array(ab);
};

const memory = f32(pack.memory);
const itemVectors = new Map(pack.items.map(([name, b64]) => [name, f32(b64)]));
const priceVectors = new Map(pack.prices.map(([name, b64]) => [name, f32(b64)]));

const recalls = pack.world.map(([item]) => {
  const cue = itemVectors.get(item);
  if (!cue) return { item, recalled: null, sim: 0 };
  const recovered = hrrUnbind(memory, cue);
  const { name, sim } = hrrCleanup(recovered, priceVectors);
  return { item, recalled: name, sim };
});

console.log(JSON.stringify({ refused: false, d: pack.d, bytes: pack.bytes, recalls }));
