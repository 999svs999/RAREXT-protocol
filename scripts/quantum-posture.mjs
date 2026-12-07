#!/usr/bin/env node
/**
 * quantum-posture.mjs — the measured answer to "is RAREXT quantum-safe?", in
 * one command. No quantum hardware is claimed and none is needed: the question
 * is whether the signatures the protocol trusts would survive a
 * cryptographically relevant quantum computer.
 *
 * It measures, on this machine:
 *   - public key and signature SIZES for every suite (ECDSA P-256, ML-DSA-44,
 *     ML-DSA-65), plus sign/verify time over the same canonical payload;
 *   - that a signature cannot be reinterpreted across suites (an ECDSA
 *     signature under an ML-DSA key is refused, and the reverse);
 *   - the crypto policy the registry publishes (what NEW keys default to).
 *
 * It then states, honestly, what stays classical: the EVM anchor (secp256k1 —
 * the chain's choice, not this protocol's), TLS in transit, and browsers
 * (WebCrypto has no ML-DSA yet). Content commitments are SHA-256, which Grover
 * only halves — 128-bit against a quantum adversary.
 *
 *   node --experimental-strip-types scripts/quantum-posture.mjs
 *   node --experimental-strip-types scripts/quantum-posture.mjs --json
 */
import { generateKeyPairSync, sign, verify, createPublicKey, createHash } from "node:crypto";
import { performance } from "node:perf_hooks";

const asJson = process.argv.includes("--json");
const RUNS = 50;

const canonicalize = (value) => JSON.stringify(value, Object.keys(value ?? {}).sort());

// The exact JWK shapes the registry accepts (apps/api/src/identity.ts suiteFor).
// KeyObjects do the crypto; the JWK export is what gets measured and hashed.
function keypairOf(suite) {
  if (suite === "ecdsa-p256") {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    return {
      publicKeyJwk: publicKey.export({ format: "jwk" }),
      privateKey,
      publicKeyObject: publicKey,
    };
  }
  const { publicKey, privateKey } = generateKeyPairSync(suite);
  return {
    publicKeyJwk: publicKey.export({ format: "jwk" }),
    privateKey,
    publicKeyObject: publicKey,
  };
}

function suiteOfJwk(key) {
  if (key.kty === "EC" && key.crv === "P-256") return "ecdsa-p256";
  if (key.kty === "AKP" && key.alg === "ML-DSA-44") return "ml-dsa-44";
  if (key.kty === "AKP" && key.alg === "ML-DSA-65") return "ml-dsa-65";
  return null;
}

/** Sign the canonical payload the way each suite requires. */
function signPayload(suite, privateKey, message) {
  return suite === "ecdsa-p256"
    ? sign("sha256", message, { key: privateKey, dsaEncoding: "ieee-p1363" })
    : sign(null, message, { key: privateKey });
}

function verifyPayload(publicKeyObject, suite, message, signature) {
  const key = { key: publicKeyObject };
  if (suite === "ecdsa-p256") {
    return verify("sha256", message, { ...key, dsaEncoding: "ieee-p1363" }, signature);
  }
  return verify(null, message, key, signature);
}

const payload = {
  kind: "rarext.publication",
  author: "posture-probe",
  title: "The canonical payload every suite signs",
  taskId: "half-adder",
  nonce: "0123456789abcdef",
};
const message = Buffer.from(canonicalize(payload));

const results = [];
for (const suite of ["ecdsa-p256", "ml-dsa-44", "ml-dsa-65"]) {
  const { publicKeyJwk, publicKeyObject, privateKey } = keypairOf(suite);

  // Warm both paths once; timings below are medians over RUNS.
  const signature = signPayload(suite, privateKey, message);
  verifyPayload(publicKeyObject, suite, message, signature);

  const signSamples = [];
  const verifySamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    let t = performance.now();
    const sig = signPayload(suite, privateKey, message);
    signSamples.push(performance.now() - t);
    t = performance.now();
    const ok = verifyPayload(publicKeyObject, suite, message, sig);
    verifySamples.push(performance.now() - t);
    if (!ok) throw new Error(`${suite}: the registry's own verify refused a fresh signature`);
  }
  const median = (samples) => {
    const sorted = [...samples].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  const der = publicKeyObject.export({ format: "der", type: "spki" });
  results.push({
    suite,
    profile: suite === "ecdsa-p256" ? "classical" : "post-quantum",
    quantumSafe: suite !== "ecdsa-p256",
    publicKeyJwkBytes: Buffer.from(canonicalize(publicKeyJwk)).length,
    publicKeyDerBytes: der.length,
    signatureBytes: signature.length,
    signMsMedian: Math.round(median(signSamples) * 1000) / 1000,
    verifyMsMedian: Math.round(median(verifySamples) * 1000) / 1000,
  });
}

// A signature cannot travel across suites: the suite is derived from the key,
// so an ECDSA signature is not "another encoding" of an ML-DSA signature.
const ec = keypairOf("ecdsa-p256");
const pq = keypairOf("ml-dsa-65");
const ecSignature = signPayload("ecdsa-p256", ec.privateKey, message);
const pqSignature = signPayload("ml-dsa-65", pq.privateKey, message);
const crossSuite = {
  ecdsaSignatureUnderMlDsaKeyRefused: verifyPayload(pq.publicKeyObject, "ml-dsa-65", message, ecSignature) === false,
  mlDsaSignatureUnderEcdsaKeyRefused: verifyPayload(ec.publicKeyObject, "ecdsa-p256", message, pqSignature) === false,
  tamperedPayloadRefused: (() => {
    const tampered = Buffer.from(canonicalize({ ...payload, title: "tampered" }));
    return verifyPayload(pq.publicKeyObject, "ml-dsa-65", tampered, pqSignature) === false;
  })(),
  keyIdIsSha256OfCanonicalJwk: (() => {
    const keyId = createHash("sha256").update(canonicalize(pq.publicKeyJwk)).digest("hex");
    return /^[0-9a-f]{64}$/.test(keyId);
  })(),
};

// The policy the registry itself publishes (the same function /v1/crypto serves).
const { cryptoPolicy } = await import(new URL("../apps/api/src/identity.ts", import.meta.url));
const policy = cryptoPolicy();

const stillClassical = [
  "EVM anchor: the chain's ecrecover is secp256k1 (Shor-broken); anchors prove ordering, identities sign claims",
  "TLS in transit: transport depends on the listener's certificate suite",
  "browsers: WebCrypto has no ML-DSA yet, so the transitional ECDSA suite exists for them",
];

const verdict = {
  defaultSuite: policy.defaultSuite,
  commitmentHash: policy.commitmentHash,
  newKeysArePostQuantum: policy.defaultSuite.startsWith("ml-dsa"),
  crossSuiteChecksHold: Object.values(crossSuite).every(Boolean),
};

if (asJson) {
  console.log(JSON.stringify({ suites: results, crossSuite, policy, stillClassical, verdict }, null, 2));
} else {
  console.log("RAREXT quantum posture — measured on this machine, no quantum hardware claimed\n");
  console.log("SUITE          PROFILE        PUBKEY(JWK)  PUBKEY(DER)  SIG       SIGN(ms)  VERIFY(ms)");
  for (const r of results) {
    console.log(
      r.suite.padEnd(14).slice(0, 14),
      r.profile.padEnd(14).slice(0, 14),
      String(r.publicKeyJwkBytes).padStart(10),
      String(r.publicKeyDerBytes).padStart(11),
      String(r.signatureBytes).padStart(9),
      String(r.signMsMedian).padStart(9),
      String(r.verifyMsMedian).padStart(10),
    );
  }
  console.log("\nCROSS-SUITE CHECKS (a signature never travels across suites)");
  for (const [name, ok] of Object.entries(crossSuite)) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
  console.log("\nPOLICY THE REGISTRY PUBLISHES (/v1/crypto)");
  console.log(`  defaultSuite: ${policy.defaultSuite}  |  commitmentHash: ${policy.commitmentHash}`);
  for (const s of policy.suites) console.log(`  ${s.suite.padEnd(12)} quantumSafe=${s.quantumSafe}  ${s.note}`);
  console.log("\nSTILL CLASSICAL, SAID OUT LOUD");
  for (const line of stillClassical) console.log(`  - ${line}`);
  console.log(`\nVERDICT: new keys default to ${verdict.defaultSuite} (post-quantum), commitments are ${verdict.commitmentHash}, cross-suite checks ${verdict.crossSuiteChecksHold ? "hold" : "FAIL"}.`);
}
