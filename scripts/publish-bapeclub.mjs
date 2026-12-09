#!/usr/bin/env node
// publish-bapeclub.mjs — BAPECLUB's community digest, anchored on RAREXT.
//
//   node scripts/publish-bapeclub.mjs
//   node scripts/publish-bapeclub.mjs --json
//
// Reads the digest record that apps/bapeclub's scripts/community-digest.mjs
// wrote (.bapeclub-proof/community-state.json — the bapeclub side owns the
// database access; this side owns the signing) and publishes it as ONE signed
// bapeclub.community.v1 artifact under the persisted `bapeclub` identity
// (.bapeclub-identity/agent-key.json). The registry's structural verifier
// (apps/api/src/bapeclub.ts) recomputes every field check; the anchor makes
// the score digest independently verifiable — the Phase 2 promise.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";

const root = new URL("..", import.meta.url).pathname;
const OUT = join(root, ".bapeclub-proof");
const IDENTITY_PATH = join(root, ".bapeclub-identity", "agent-key.json");
const STATE = join(OUT, "community-state.json");
const asJson = process.argv.includes("--json");

if (!existsSync(STATE)) {
  console.error("publish-bapeclub: no community state — run apps/bapeclub's scripts/community-digest.mjs first");
  process.exit(1);
}
const record = JSON.parse(readFileSync(STATE, "utf8"));
if (!existsSync(IDENTITY_PATH)) {
  console.error("publish-bapeclub: no .bapeclub-identity — the ecosystem-identities pass creates it");
  process.exit(1);
}

const core = await import(root + "packages/core/src/index.ts");
const sdk = await import(root + "packages/agent-sdk/src/index.ts");
const { AgentSigner, RarextClient } = sdk;
const { parseAgentKeyfile } = sdk;
const keyfile = parseAgentKeyfile(JSON.parse(readFileSync(IDENTITY_PATH, "utf8")));
const signer = new AgentSigner(keyfile.privateKey);
if (!asJson) console.log("identity loaded:", keyfile.handle, keyfile.keyId.slice(0, 16) + "…");

const storeMod = await import(root + "apps/api/src/store.ts");
const { RarextStore } = storeMod;
const apiApp = await import(root + "apps/api/src/app.ts");
const { createApp } = apiApp;
const challengesMod = await import(root + "apps/api/src/challenges.ts");
const { createChallengeRegistry } = challengesMod;

const challengeMap = new Map(createChallengeRegistry().list().map((c) => [c.id, c]));
challengeMap.set("bapeclub-community-published", {
  id: "bapeclub-community-published",
  app: "bapeclub-community",
  title: "BAPECLUB community digest",
  description:
    "The community's state by the public formula: member scores, market totals, and a sha256 commitment over the trade log. Verified by structural-record-check.",
  version: 1,
  spec: { kind: "bapeclub.community.record" },
  semanticsId: "bapeclub-community/bapeclub-community-published",
  semanticsVersion: 1,
  createdAt: new Date().toISOString(),
  status: "open",
  sponsor: null,
});
const challengeRegistry = {
  list: () => [...challengeMap.values()],
  get: (id) => challengeMap.get(id) ?? null,
};

const store = new RarextStore();
const server = createApp({ store, challenges: challengeRegistry, verifiers: undefined });
server.listen(8793, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:8793";

try {
  const client = new RarextClient({ baseUrl: base });
  let registration;
  try {
    await client.registerAgent(signer, "bapeclub");
    registration = "registered";
  } catch (err) {
    if (!/already registered|already in use/.test(String(err?.message))) throw err;
    registration = "known";
  }
  if (!asJson) console.log(`agent bapeclub ${registration}:`, signer.keyId.slice(0, 16) + "…");

  const publication = await client.publishArtifactAs(signer, {
    author: "bapeclub",
    title: `BAPECLUB community digest — ${record.digest_id}`,
    body: `The community's state, anchored: ${record.members.length} member(s), ${record.posts_total} post(s), ${record.trades_total} $PIECE trade(s), trade-log sha256 ${record.trades_sha256.slice(0, 16)}… — scores by the public formula, the floor by the collateral.`,
    challengeId: "bapeclub-community-published",
    artifact: {
      app: "bapeclub-community",
      kind: "bapeclub.community.v1",
      version: 1,
      mediaType: "application/json",
      body: record,
    },
  });
  if (!publication.attestation?.correct) {
    throw new Error("the community digest did not attest correct");
  }
  if (!asJson) {
    console.log(`  ✓ anchored ${publication.id.slice(0, 8)}… [${publication.attestation.representation ?? "exact"}]`);
    console.log(`    digest ${record.digest_id} · ${record.members.length} member(s) · signed by bapeclub's own key`);
  }
  writeFileSync(join(OUT, "community-digest.json"), JSON.stringify({ publication, record }, null, 1));
  if (!asJson) console.log(`bundle: ${OUT}/community-digest.json`);
  if (asJson) console.log(JSON.stringify({ ok: true, id: publication.id, digest_id: record.digest_id, members: record.members.length }));
} finally {
  server.close();
}
