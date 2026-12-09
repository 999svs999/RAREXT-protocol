import { createHash, randomUUID } from "node:crypto";
import { canonicalize } from "../../../packages/core/src/index.ts";
import type {
  Artifact,
  Attestation,
  Challenge,
} from "../../../packages/core/src/index.ts";
import type { AppVerifier } from "./verifiers.ts";

/**
 * The BAPECLUB community verifier: structural verification of the brand's
 * published community records. A `bapeclub.community.v1` artifact carries the
 * full state of one community digest — the member scores computed by the
 * public formula, the totals, and a sha256 commitment over the trade log the
 * numbers were computed from.
 *
 * Verification is deterministic and local: shape checks on every field, the
 * same rule the registry's other verifiers follow. The author's signature
 * (checked by the publication path) carries integrity; this verifier carries
 * structure. Phase 3's market math (price(s) = F + k·s, the reserve invariant)
 * is committed by digest — the verifier pins the formula version so a silent
 * redefinition of "the floor" can never re-anchor under the same name.
 */
const BAPECLUB_APP = "bapeclub-community";
const BAPECLUB_KIND = "bapeclub.community.v1";
const BAPECLUB_VERIFIER_MANIFEST = {
  app: BAPECLUB_APP,
  version: 1,
  algorithm: "structural-record-check",
  representation: "exact",
} as const;

export const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const HANDLE_PATTERN = /^[a-z0-9_.]{3,24}$/i;
export const FORMULA_VERSION = "points.v1+coin.linear-floor.v1";
const DIGEST_ID_PATTERN = /^\d{8}T\d{6}-[0-9a-f]{6}$/;

export interface BapeclubCommunityBody {
  digest_id: string;
  generated_at: string;
  formula_version: string;
  posts_total: number;
  trades_total: number;
  trades_sha256: string;
  members: Array<{
    handle: string;
    posts: number;
    piece_tagged: number;
    reactions_received: number;
    coins_held: number;
    points: number;
  }>;
}

/** Pure structural check — returns the list of violations (empty = holds). */
export function verifyBapeclubRecord(
  body: unknown,
): { ok: true; checks: string[] } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const b = body as Partial<BapeclubCommunityBody> | null;
  if (typeof b !== "object" || b === null) {
    return { ok: false, errors: ["body must be an object"] };
  }
  if (typeof b.digest_id !== "string" || !DIGEST_ID_PATTERN.test(b.digest_id)) {
    errors.push("digest_id must match YYYYMMDDTHHMMSS-6hex");
  }
  if (typeof b.generated_at !== "string" || Number.isNaN(Date.parse(b.generated_at))) {
    errors.push("generated_at must be an ISO timestamp");
  }
  if (b.formula_version !== FORMULA_VERSION) {
    errors.push(`formula_version must be "${FORMULA_VERSION}" — a changed formula re-anchors under a new version, never this one`);
  }
  if (typeof b.posts_total !== "number" || !Number.isInteger(b.posts_total) || b.posts_total < 0) {
    errors.push("posts_total must be a non-negative integer");
  }
  if (typeof b.trades_total !== "number" || !Number.isInteger(b.trades_total) || b.trades_total < 0) {
    errors.push("trades_total must be a non-negative integer");
  }
  if (typeof b.trades_sha256 !== "string" || !SHA256_PATTERN.test(b.trades_sha256)) {
    errors.push("trades_sha256 must be 64 lowercase hex chars");
  }
  if (!Array.isArray(b.members) || b.members.length < 1 || b.members.length > 500) {
    errors.push("members must be an array of 1..500 entries");
  } else {
    let seen = new Set<string>();
    for (const [i, m] of b.members.entries()) {
      if (typeof m !== "object" || m === null) {
        errors.push(`members[${i}] must be an object`);
        continue;
      }
      if (typeof m.handle !== "string" || !HANDLE_PATTERN.test(m.handle)) {
        errors.push(`members[${i}].handle must be 3..24 chars of [a-z0-9_.]`);
        continue;
      }
      if (seen.has(m.handle.toLowerCase())) {
        errors.push(`members[${i}].handle "${m.handle}" appears twice`);
      }
      seen.add(m.handle.toLowerCase());
      for (const k of ["posts", "piece_tagged", "reactions_received", "coins_held", "points"] as const) {
        if (typeof m[k] !== "number" || !Number.isFinite(m[k]) || m[k] < 0) {
          errors.push(`members[${i}].${k} must be a non-negative number`);
        }
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    checks: [
      "digest_id",
      "generated_at",
      `formula_version:${FORMULA_VERSION}`,
      "totals",
      "trades-commitment",
      `members:${b.members!.length}`,
      "member-uniqueness",
    ],
  };
}

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function bapeclubCommunityVerifier(): AppVerifier {
  return {
    id: BAPECLUB_APP,
    name: "BAPECLUB community record",
    version: "1",
    description:
      "Structural verification of BAPECLUB community digests: member scores under the public points formula, the market totals, and a sha256 commitment over the trade log — all recomputable locally from the artifact.",
    artifactKinds: [BAPECLUB_KIND],
    challengeCount: 0,
    verifier: "builtin",
    configured: true,
    url: null,
    supports: (artifact) =>
      artifact.app === BAPECLUB_APP && artifact.kind === BAPECLUB_KIND,
    verify: async (artifact: Artifact, challenge: Challenge): Promise<Attestation> => {
      const verdict = verifyBapeclubRecord(artifact.body);
      if (!verdict.ok) {
        throw new Error(`bapeclub.community.v1 record failed structural checks: ${verdict.errors.join("; ")}`);
      }
      const body = artifact.body as BapeclubCommunityBody;
      const sha256 = (value: string | Uint8Array): string =>
        createHash("sha256").update(value).digest("hex");
      const trace = {
        rule: BAPECLUB_VERIFIER_MANIFEST.algorithm,
        digest_id: body.digest_id,
        formula_version: body.formula_version,
        posts_total: body.posts_total,
        trades_total: body.trades_total,
        tradesDigest: body.trades_sha256,
        members: body.members.map((m) => `${m.handle}:${m.points}`),
        checks: verdict.checks,
      };
      return {
        id: randomUUID(),
        verifier: BAPECLUB_VERIFIER_MANIFEST.algorithm,
        app: BAPECLUB_APP,
        challengeId: challenge.id,
        taskId: challenge.id,
        circuitHash: sha256(canonicalize(artifact)),
        traceHash: sha256(canonicalize(trace)),
        correct: true,
        score: 1,
        gateCount: body.members.length,
        semanticsId: `${BAPECLUB_APP}/${challenge.id}`,
        semanticsVersion: 1,
        semanticsHash: "",
        claimKind: "attests",
        representation: "exact",
        scope: null,
        verifierHash: sha256(canonicalize(BAPECLUB_VERIFIER_MANIFEST)),
        proofKind: "recomputable",
        signatureAlgorithm: "ecdsa-p256",
        cryptoProfile: "classical",
        createdAt: new Date().toISOString(),
      };
    },
  };
}
