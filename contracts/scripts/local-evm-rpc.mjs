#!/usr/bin/env node
/**
 * local-evm-rpc.mjs — the anchor deployment, executable and verifiable
 * entirely offline: the repo's own in-process EVM (@ethereumjs/vm, the same
 * engine contracts/test runs) behind a JSON-RPC endpoint the deployment
 * script can point ethers at.
 *
 *   node contracts/scripts/local-evm-rpc.mjs --port 31337
 *
 *   ANCHOR_RPC_URL=http://127.0.0.1:31337 \
 *   ANCHOR_DEPLOYER_KEY=<funded local key> \
 *   ANCHOR_EXPECTED_CHAIN_ID=31337 \
 *   ANCHOR_TESTNET_CONFIRM=deploy-testnet \
 *   ANCHOR_DEPLOYMENT_RECORD=<path> \
 *   node contracts/scripts/deploy-anchor-testnet.mjs
 *
 * WHAT THIS IS: a real deployment of the real contracts — real signed
 * transactions, real bytecode, real storage slots — on chain 31337, a
 * local testnet that exists only inside this process. WHAT THIS IS NOT: a
 * public testnet deployment. A record produced here is demonstration and
 * mechanism evidence; the validator (verify-deployment-record.mjs) accepts
 * it because 31337 is not a mainnet, and the record's own fields say so.
 */
import { createServer } from "node:http";

import { createCustomCommon, Hardfork, Mainnet } from "@ethereumjs/common";
import { createVM, runTx } from "@ethereumjs/vm";
import { createTxFromRLP } from "@ethereumjs/tx";
import {
  bytesToHex,
  createAccount,
  createAddressFromString,
  generateAddress,
  hexToBytes,
} from "@ethereumjs/util";

const args = process.argv.slice(2);
const portIdx = args.indexOf("--port");
const PORT = portIdx >= 0 ? Number(args[portIdx + 1]) : 31337;

const CHAIN_ID = 31337n;
const GAS_PRICE = 1_000_000_000n; // 1 gwei
const FUNDED_KEY =
  "0x1111111111111111111111111111111111111111111111111111111111111111";

const common = createCustomCommon(
  { name: "rarext-local", chainId: Number(CHAIN_ID), networkId: Number(CHAIN_ID) },
  Mainnet,
  { hardfork: Hardfork.Prague },
);
const vm = await createVM({ common });

// Fund the deployer key's address the way the test harness funds accounts.
const { Wallet } = await import("ethers");
const deployerWallet = new Wallet(FUNDED_KEY);
const fundedAddress = createAddressFromString(deployerWallet.address);
await vm.stateManager.putAccount(
  fundedAddress,
  createAccount({ nonce: 0n, balance: 10n ** 24n }),
);

let blockNumber = 0n;
const receipts = new Map();
const FUNDED_ADDRESS_HEX = bytesToHex(fundedAddress.bytes);

const HEX = (v) => "0x" + v.toString(16);

async function accountField(addressHex, pick) {
  const account = await vm.stateManager.getAccount(
    createAddressFromString(addressHex),
  );
  if (account === undefined) return "0x0";
  return HEX(pick(account));
}

function txFields(obj) {
  const data = obj.data ?? obj.input ?? "0x";
  return {
    from: obj.from,
    to: obj.to ?? undefined,
    data: typeof data === "string" ? data : bytesToHex(data),
    value: obj.value ?? "0x0",
    gas: obj.gas ?? obj.gasLimit,
  };
}

function intrinsicGas(dataBytes, isCreate) {
  // EIP-150-style: 21000 base + calldata tokens (+ creation surcharge).
  // runCall reports execution gas only; the intrinsic part is charged by
  // runTx, so an estimate must add it or sends will exceed their estimate.
  let gas = 21_000n;
  for (const b of dataBytes) gas += BigInt(b === 0 ? 4 : 16);
  if (isCreate) gas += 32_000n + 200n * BigInt(dataBytes.length);
  return gas;
}

/** Run a call in a reverted state checkpoint; returns execResult. */
async function simulate(from, to, data, gasLimit) {
  await vm.stateManager.checkpoint();
  try {
    const result = await vm.evm.runCall({
      caller: from,
      ...(to ? { to } : {}),
      data,
      gasLimit,
      skipBalance: true,
      // the same block shape contracts/test/anchor.test.mjs proves works
      block: {
        header: {
          number: blockNumber,
          coinbase: fundedAddress,
          timestamp: 1_700_000_000n,
          difficulty: 0n,
          prevRandao: new Uint8Array(32),
          gasLimit: 30_000_000n,
          baseFeePerGas: GAS_PRICE,
          slotNumber: 0n,
          getBlobGasPrice: () => undefined,
        },
      },
    });
    return result;
  } finally {
    await vm.stateManager.revert();
  }
}

function rpcError(message) {
  return { code: -32000, message };
}

const methods = {
  eth_chainId: () => HEX(CHAIN_ID),
  net_version: () => String(CHAIN_ID),
  eth_blockNumber: () => HEX(blockNumber),
  eth_gasPrice: () => HEX(GAS_PRICE),
  eth_maxPriorityFeePerGas: () => HEX(GAS_PRICE),

  eth_getBalance: async ([addr]) =>
    accountField(addr, (a) => a.balance),
  eth_getTransactionCount: async ([addr]) =>
    accountField(addr, (a) => a.nonce),

  eth_getCode: async ([addr]) => {
    const code = await vm.stateManager.getCode(createAddressFromString(addr));
    return bytesToHex(code);
  },

  eth_getStorageAt: async ([addr, slot]) => {
    const key = setLength(hexToBytes(slot));
    const value = await vm.stateManager.getStorage(
      createAddressFromString(addr),
      key,
    );
    return bytesToHex(value ?? new Uint8Array(32));
  },

  eth_getBlockByNumber: () => ({
    number: HEX(blockNumber),
    gasLimit: HEX(30_000_000n),
    gasUsed: "0x0",
    timestamp: HEX(1_700_000_000n),
    baseFeePerGas: HEX(GAS_PRICE),
    difficulty: "0x0",
    totalDifficulty: "0x0",
    miner: "0x" + "00".repeat(20),
    extraData: "0x",
    nonce: "0x" + "00".repeat(8),
    sha3Uncles: "0x" + "1e".repeat(16) + "cc",
    stateRoot: "0x" + "00".repeat(32),
    transactionsRoot: "0x" + "56".repeat(32),
    receiptsRoot: "0x" + "56".repeat(32),
    logsBloom: "0x" + "00".repeat(256),
    size: "0x500",
    uncles: [],
    transactions: [],
    hash: "0x" + "ab".repeat(32),
    parentHash: "0x" + "cd".repeat(32),
  }),

  eth_estimateGas: async ([obj]) => {
    const t = txFields(obj ?? {});
    const from = createAddressFromString(t.from ?? FUNDED_ADDRESS_HEX);
    const dataBytes = hexToBytes(t.data);
    const isCreate = !t.to;
    const result = await simulate(
      from,
      isCreate ? undefined : createAddressFromString(t.to),
      dataBytes,
      BigInt(t.gas ?? 30_000_000),
    );
    if (result.execResult.exceptionError) {
      const err = rpcError(
        `estimate reverted: ${result.execResult.exceptionError.error ?? "unknown"}`,
      );
      err.data = bytesToHex(result.execResult.returnValue ?? new Uint8Array());
      throw err;
    }
    return HEX(result.execResult.executionGasUsed + intrinsicGas(dataBytes, isCreate));
  },

  eth_call: async ([obj]) => {
    const t = txFields(obj ?? {});
    const result = await simulate(
      createAddressFromString(t.from ?? FUNDED_ADDRESS_HEX),
      t.to ? createAddressFromString(t.to) : undefined,
      hexToBytes(t.data),
      BigInt(t.gas ?? 30_000_000),
    );
    if (result.execResult.exceptionError) {
      const err = rpcError(
        `call reverted: ${result.execResult.exceptionError.error ?? "unknown"}`,
      );
      err.data = bytesToHex(result.execResult.returnValue ?? new Uint8Array());
      throw err;
    }
    return bytesToHex(result.execResult.returnValue);
  },

  eth_sendRawTransaction: async ([raw]) => {
    const tx = createTxFromRLP(hexToBytes(raw), { common });
    const result = await runTx(vm, { tx, skipHardForkValidation: true });
    if (result.execResult.exceptionError) {
      throw rpcError(
        `tx reverted: ${result.execResult.exceptionError.error ?? "unknown"}`,
      );
    }
    const sender = bytesToHex(tx.getSenderAddress().bytes);
    const nonce = tx.nonce;
    const nonceBytes = nonce === 0n ? new Uint8Array() : hexToBytes(HEX(nonce));
    const blockHex = HEX(++blockNumber);
    const blockHash = "0x" + "ef".repeat(32);
    const txHash = bytesToHex(tx.hash());
    const receipt = {
      transactionHash: txHash,
      transactionIndex: "0x0",
      blockNumber: blockHex,
      blockHash,
      from: sender,
      to: tx.to ? bytesToHex(tx.to.bytes) : null,
      contractAddress: tx.to
        ? null
        : bytesToHex(generateAddress(tx.getSenderAddress().bytes, nonceBytes)),
      gasUsed: HEX(result.totalGasSpent),
      cumulativeGasUsed: HEX(result.totalGasSpent),
      effectiveGasPrice: HEX(GAS_PRICE),
      logsBloom: "0x" + "00".repeat(256),
      type: "0x2",
      status: "0x1",
      logs: (result.receipt.logs ?? []).map(([address, topics, data], logIndex) => ({
        address: bytesToHex(address),
        topics: topics.map(bytesToHex),
        data: bytesToHex(data),
        transactionHash: txHash,
        transactionIndex: "0x0",
        blockNumber: blockHex,
        blockHash,
        logIndex: HEX(logIndex),
        removed: false,
      })),
    };
    receipts.set(txHash, receipt);
    return txHash;
  },

  eth_getTransactionReceipt: ([hash]) => receipts.get(hash) ?? null,
  eth_getTransactionByHash: ([hash]) => receipts.get(hash) ?? null,
};

function setLength(bytes) {
  const out = new Uint8Array(32);
  out.set(bytes.slice(-32), 32 - Math.min(bytes.length, 32));
  return out;
}

process.on("uncaughtException", (error) => {
  console.error("[fatal] uncaught:", error);
});
process.on("unhandledRejection", (reason) => {
  console.error("[fatal] unhandled rejection:", reason);
});

const server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    let id = null;
    try {
      const parsed = JSON.parse(body);
      const calls = Array.isArray(parsed) ? parsed : [parsed];
      const answers = [];
      for (const call of calls) {
        id = call.id ?? null;
        const fn = methods[call.method];
        if (fn === undefined) {
          answers.push({
            jsonrpc: "2.0", id: call.id,
            error: { code: -32601, message: `no ${call.method} — this shim serves the anchor deployment only` },
          });
          continue;
        }
        try {
          answers.push({ jsonrpc: "2.0", id: call.id, result: await fn(call.params ?? []) });
        } catch (error) {
          answers.push({ jsonrpc: "2.0", id: call.id, error: error.code ? error : rpcError(String(error.message ?? error)) });
        }
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(Array.isArray(parsed) ? answers : answers[0]));
    } catch (error) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id, error: rpcError(String(error.message ?? error)) }));
    }
  });
});

// Compilation between RPC calls can run for minutes; Node's 5s keep-alive
// timeout would close the socket under the client and the next request on the
// pooled connection would read ECONNRESET.
server.keepAliveTimeout = 0;
server.requestTimeout = 0;

server.listen(PORT, "127.0.0.1", () => {
  const bound = server.address().port;
  console.log(`local evm rpc on http://127.0.0.1:${bound} — chain ${CHAIN_ID}, ` +
    `deployer ${deployerWallet.address} funded, hardfork ${common.hardfork()}`);
  console.log(`deployer key (local only): ${FUNDED_KEY}`);
});
