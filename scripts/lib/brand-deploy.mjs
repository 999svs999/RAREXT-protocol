/**
 * brand-deploy.mjs — the brand front door (rarext.com, Cloudflare Pages
 * project rarext-com) is a second place the same release bytes are served.
 *
 * `deploy:site` only projects `site/` onto GitHub Pages. After a ship moved
 * the registry root and the native release, rarext.com still served the prior
 * release's mirror (native-3 was a 404, models.html still named native-2) —
 * the ship had succeeded while the brand site was stale. These helpers let the
 * ship pipeline deploy that origin when an operator token is available and
 * then verify the served bytes against the committed tree, instead of
 * trusting the upload command's exit code.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { DEFAULT_LABEL } from "./native-model-release.mjs";

export const BRAND_ORIGIN = "https://rarext.com";
export const BRAND_PROJECT = "rarext-com";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Parse `KEY=value` lines from a dotenv-style file (export/quotes allowed). */
export function parseEnvText(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"));
    if (quoted && value.length >= 2) value = value.slice(1, -1);
    out[match[1]] = value;
  }
  return out;
}

/**
 * Resolve the operator's Cloudflare API token: the process environment first,
 * then the operator env file (~/.hermes/.env). Never logged or returned to a
 * caller that prints it.
 */
export function resolveCloudflareToken(options = {}) {
  const env = options.env ?? process.env;
  const envFile = options.envFile ?? join(homedir(), ".hermes", ".env");
  const fromEnv = typeof env.CLOUDFLARE_API_TOKEN === "string"
    ? env.CLOUDFLARE_API_TOKEN.trim()
    : "";
  if (fromEnv) return fromEnv;
  try {
    if (existsSync(envFile)) {
      const parsed = parseEnvText(readFileSync(envFile, "utf8"));
      if (parsed.CLOUDFLARE_API_TOKEN) return parsed.CLOUDFLARE_API_TOKEN;
    }
  } catch {
    /* an unreadable operator env file is the same as no token */
  }
  return null;
}

/** The committed tree's release facts that rarext.com must serve. */
export function brandExpectation(root) {
  const bundlePath = join(root, "site", "registry", "bundle.json");
  const bundle = JSON.parse(readFileSync(bundlePath, "utf8"));
  const bundleRoot = String(bundle?.manifest?.root ?? "");
  if (!/^[0-9a-f]{64}$/.test(bundleRoot)) {
    throw new Error(`${bundlePath} has no 64-hex manifest root`);
  }
  const mirror = join(root, "site", "registry", "mirror");
  const label = DEFAULT_LABEL;
  const engine = "rarext-native-lm-engine.js";
  const weightsBytes = readFileSync(join(mirror, `${label}.rnlm`));
  const engineBytes = readFileSync(join(mirror, engine));
  return {
    label,
    engine,
    root: bundleRoot,
    weightsSha256: sha256(weightsBytes),
    engineSha256: sha256(engineBytes),
  };
}

/**
 * Ask the live origin for the four release facts and compare each against the
 * committed tree. Cloudflare Pages propagation can lag the upload, so retry
 * until every check passes or attempts run out; every problem seen on the
 * last attempt is returned.
 */
export async function verifyBrandMirror(options) {
  const {
    expected,
    fetchImpl = fetch,
    origin = BRAND_ORIGIN,
    attempts = 24,
    delayMs = 5000,
    now = () => Date.now(),
  } = options;
  let last = { ok: false, attempts: 0, problems: ["not checked"], observed: {} };

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const problems = [];
    const observed = {};
    const get = async (path) => {
      const res = await fetchImpl(`${origin}${path}?cb=${now()}`, {
        cache: "no-store",
        redirect: "follow",
      });
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return res;
    };

    try {
      const bundle = await (await get("/registry/bundle.json")).json();
      observed.root = bundle?.manifest?.root ?? null;
      if (observed.root !== expected.root) {
        problems.push(`registry root ${observed.root} != ${expected.root}`);
      }
    } catch (error) {
      problems.push(`registry bundle: ${error.message}`);
    }

    try {
      const page = await (await get("/mirror/models.html")).text();
      observed.pageNamesRelease = page.includes(`<title>${expected.label}`);
      observed.pageRunsRelease = page.includes(`Run ${expected.label} here`);
      if (!observed.pageNamesRelease) {
        problems.push(`models.html title does not name ${expected.label}`);
      }
      if (!observed.pageRunsRelease) {
        problems.push(`models.html does not say Run ${expected.label} here`);
      }
    } catch (error) {
      problems.push(`models.html: ${error.message}`);
    }

    try {
      const bytes = new Uint8Array(await (await get(`/mirror/${expected.label}.rnlm`)).arrayBuffer());
      observed.weightsSha256 = sha256(Buffer.from(bytes));
      if (observed.weightsSha256 !== expected.weightsSha256) {
        problems.push(`weights ${observed.weightsSha256} != ${expected.weightsSha256}`);
      }
    } catch (error) {
      problems.push(`weights: ${error.message}`);
    }

    try {
      const bytes = new Uint8Array(await (await get(`/mirror/${expected.engine}`)).arrayBuffer());
      observed.engineSha256 = sha256(Buffer.from(bytes));
      if (observed.engineSha256 !== expected.engineSha256) {
        problems.push(`engine ${observed.engineSha256} != ${expected.engineSha256}`);
      }
    } catch (error) {
      problems.push(`engine: ${error.message}`);
    }

    if (problems.length === 0) {
      return { ok: true, attempts: attempt, problems: [], observed };
    }
    last = { ok: false, attempts: attempt, problems, observed };
    if (attempt < attempts && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return last;
}
