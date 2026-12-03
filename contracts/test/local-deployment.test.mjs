import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { verifyDeploymentRecord } from "../scripts/verify-deployment-record.mjs";

const REPO = resolve(import.meta.dirname, "../..");

// The deployer key the local EVM funds; it exists only inside the shim
// process and holds nothing on any real chain.
const LOCAL_KEY = "0x" + "11".repeat(32);

describe("local anchor deployment (offline, chain 31337)", () => {
  it(
    "deploys implementation + proxy on the in-process EVM and validates the record",
    { timeout: 240_000 },
    async () => {
      const work = mkdtempSync(join(tmpdir(), "rarext-local-deploy-"));
      const recordPath = join(work, "deployment.json");

      // Start the RPC shim on an ephemeral port and wait for its banner.
      const shim = spawn(
        process.execPath,
        [join(REPO, "contracts/scripts/local-evm-rpc.mjs"), "--port", "0"],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      const shimUrl = await new Promise((resolveUrl, reject) => {
        let buffer = "";
        const timer = setTimeout(
          () => reject(new Error(`shim did not start: ${buffer}`)),
          30_000,
        );
        shim.stdout.on("data", (chunk) => {
          buffer += chunk.toString();
          const match = buffer.match(/http:\/\/127\.0\.0\.1:(\d+)/);
          if (match) {
            clearTimeout(timer);
            resolveUrl(`http://127.0.0.1:${match[1]}`);
          }
        });
        shim.on("exit", (code) => reject(new Error(`shim exited (${code}): ${buffer}`)));
      });

      try {
        execFileSync(
          process.execPath,
          [join(REPO, "contracts/scripts/deploy-anchor-testnet.mjs")],
          {
            cwd: REPO,
            encoding: "utf8",
            timeout: 200_000,
            env: {
              ...process.env,
              ANCHOR_RPC_URL: shimUrl,
              ANCHOR_DEPLOYER_KEY: LOCAL_KEY,
              ANCHOR_EXPECTED_CHAIN_ID: "31337",
              ANCHOR_TESTNET_CONFIRM: "deploy-testnet",
              ANCHOR_DEPLOYMENT_RECORD: recordPath,
            },
          },
        );

        const record = JSON.parse(readFileSync(recordPath, "utf8"));
        assert.equal(record.kind, "rarext.anchor-deployment");
        assert.equal(record.deployment.chainId, "31337");
        assert.equal(record.networkClass, "testnet");

        // the same validator the operator runs before quoting any record
        const verdict = verifyDeploymentRecord(record);
        assert.deepEqual(
          { ok: verdict.ok, problems: verdict.problems },
          { ok: true, problems: [] },
        );
      } finally {
        shim.kill("SIGKILL");
        rmSync(work, { recursive: true, force: true });
      }
    },
  );
});
