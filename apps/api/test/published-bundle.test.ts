import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  REGISTRY_LIST_COMMITMENT_KIND,
  SEMANTICS_COMMITMENT_KIND,
  parseRegistrySeedList,
} from "../../../packages/core/src/index.ts";
import { federationCommitment, registryListDigestOf } from "../../../packages/agent-sdk/src/index.ts";
import { verifyBundle, type Bundle } from "../src/bundle.ts";
import { cidV1Raw } from "../src/adapters/content.ts";

const site = fileURLToPath(new URL("../../../site", import.meta.url));

test("the published registry bundle is readable over HTTP and verifies", { timeout: 30_000 }, async () => {
  const server = createServer((request, response) => {
    const path = request.url?.split("?")[0];
    const files: Record<string, string> = {
      "/registry/bundle.json": `${site}/registry/bundle.json`,
      "/registry/seed.json": `${site}/registry/seed.json`,
    };
    const file = path ? files[path] : undefined;

    if (!file) {
      response.writeHead(404);
      response.end();
      return;
    }

    const body = readFileSync(file);
    response.writeHead(200, {
      "content-type": "application/json",
      "content-length": String(body.length),
    });
    response.end(body);
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as { port: number }).port;

  try {
    const base = `http://127.0.0.1:${port}`;
    const bundleResponse = await fetch(`${base}/registry/bundle.json`);
    const bundleBytes = new Uint8Array(await bundleResponse.arrayBuffer());
    const bundle = JSON.parse(new TextDecoder().decode(bundleBytes)) as Bundle;
    const seed = (await (await fetch(`${base}/registry/seed.json`)).json()) as {
      bundle: string;
      bundleRoot: string;
      bundleCid?: string;
      pins?: { cid: string; service: string; reference?: string; error?: string }[];
      mirrors: { bundle: string; root: string }[];
    };

    const verification = verifyBundle(bundle);
    assert.equal(verification.valid, true, verification.reason ?? undefined);
    assert.equal(verification.computedRoot, bundle.manifest.root);
    assert.equal(seed.bundleRoot, bundle.manifest.root);
    assert.equal(seed.bundle, "https://999svs999.github.io/RAREXT-protocol/registry/bundle.json");
    // The seed pins the bundle's content address over the exact published
    // bytes; a mirror pointer is a hash, not just a URL.
    assert.ok(typeof seed.bundleCid === "string" && seed.bundleCid.length > 0, "the seed must pin a bundleCid");
    assert.equal(cidV1Raw(bundleBytes), seed.bundleCid, "the served bytes must hash to the seed's pin");
    // The publish's pinning call is recorded, never faked: the seed carries the
    // array (empty when no service is configured, which is this tree's state
    // and CI's), and every entry it does carry must name this published bundle,
    // the service it went to, and exactly one of what came back or why nothing
    // did — a pin is a record of an attempt, not an assertion of permanence.
    assert.ok(Array.isArray(seed.pins), "the seed records a pins array");
    if (!process.env.RAREXT_PIN_SERVICE_URL && !process.env.RAREXT_PIN_URL) {
      assert.deepEqual(
        seed.pins,
        [],
        "no pinning service is configured here, so the publish must record no pins at all",
      );
    }
    for (const pin of seed.pins ?? []) {
      assert.equal(pin.cid, seed.bundleCid, "a recorded pin names the published bundle's content address");
      assert.ok(pin.service.length > 0, "a recorded pin says which service it went to");
      const outcome = ["reference", "error"].filter((key) => key in pin);
      assert.equal(outcome.length, 1, `a pin is a reference or an error, never both or neither (${outcome.join(",")})`);
    }
    // A mirror entry must be a genuinely separate location that pins the same
    // root, and there must be at least one. This assertion previously required
    // mirror.bundle === seed.bundle — it ENCODED the duplication that made
    // "find mirrors" meaningless, and it stayed green for exactly as long as
    // the seed named one location twice. A test can hold a bug in place as
    // firmly as it can catch one.
    assert.ok(
      seed.mirrors.length >= 1,
      "the seed must name at least one mirror",
    );
    for (const mirror of seed.mirrors) {
      assert.equal(mirror.root, seed.bundleRoot, `mirror ${mirror.bundle} must pin the seed's root`);
      assert.notEqual(mirror.bundle, seed.bundle, `mirror ${mirror.bundle} merely repeats the seed's own location`);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

/**
 * The federation commitment, as a standing property of the PUBLISHED artifacts:
 * the committed bundle must commit to the committed list, and be anchored at its
 * own root. This is the assertion that would have caught every step of RFC 0020's
 * sequence being run out of order — a new bundle without a re-anchor, a list
 * changed without the digest following, a mirror left holding older bytes.
 */
test("the published bundle commits to the published seed list, anchored at its own root", () => {
  const bundle = JSON.parse(readFileSync("site/registry/bundle.json", "utf8")) as Bundle;
  const seed = JSON.parse(readFileSync("site/registry/seed.json", "utf8")) as unknown;

  const commitment = federationCommitment(bundle as never);
  assert.ok(commitment, "the published bundle carries a federation commitment");

  const entries = parseRegistrySeedList(seed);
  assert.ok(entries.length > 0, "the published list names at least one registry");
  const digest = registryListDigestOf(entries);
  assert.equal(
    commitment.digest,
    digest,
    "the committed digest must be the digest of the list that is actually published",
  );

  // Anchored at its own root, and the anchor says so.
  assert.equal(bundle.anchors.length, 1, "the published bundle carries one anchor");
  assert.equal(bundle.anchors[0].root, bundle.manifest.root, "the anchor covers the published root");
  assert.equal(bundle.manifest.anchorRoot, bundle.manifest.root);
  assert.equal(
    bundle.anchors[0].leafCount,
    bundle.publications.length,
    "the anchor says how many leaves it covers",
  );
  assert.ok(
    bundle.publications.some((publication) => publication.artifact?.kind === REGISTRY_LIST_COMMITMENT_KIND),
    "and the commitment is one of them",
  );

  // The commitment is NOT an AI claim: the surface that proves AI results must
  // not be padded by a publication that proves nothing about a model. The
  // brand's own records (futuristic-video, attested exact) are legitimate
  // representation carriers beside the two seeded AI proofs.
  const commitmentPublications = bundle.publications.filter(
    (publication) =>
      publication.artifact?.kind === REGISTRY_LIST_COMMITMENT_KIND ||
      publication.artifact?.kind === SEMANTICS_COMMITMENT_KIND,
  );
  for (const publication of commitmentPublications) {
    assert.equal(
      (publication.attestation as { representation?: unknown } | undefined)?.representation,
      undefined,
      `the commitment ${publication.id} must not pose as an AI claim`,
    );
  }
  const ai = bundle.publications.filter(
    (publication) => (publication.attestation as { representation?: unknown } | undefined)?.representation,
  );
  const representations = new Set(
    ai.map((publication) => (publication.attestation as { representation?: string }).representation),
  );
  assert.ok(representations.has("generative"), "the generative AI representation is present");
  assert.ok(representations.has("bounded"), "the bounded AI representation is present");
  assert.ok(
    ai.every((publication) =>
      ["generative", "bounded", "exact"].includes(
        (publication.attestation as { representation?: string }).representation ?? "",
      ),
    ),
    "no other representation kind sneaks in",
  );
  // The two lists are disjoint by construction (the commitment declares no
  // representation, so the `ai` filter cannot pick it up). Assert the
  // consequence directly, independent of how many AI proofs the bundle carries:
  // a commitment that ever gains a representation must fail here, not merely
  // raise a total that someone later "fixes" by updating a constant.
  const aiIds = new Set(ai.map((publication) => publication.id));
  assert.equal(
    commitmentPublications.some((publication) => aiIds.has(publication.id)),
    false,
    "the commitment is not counted as an AI claim",
  );
});
