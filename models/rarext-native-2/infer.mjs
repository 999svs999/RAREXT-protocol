#!/usr/bin/env node
// Run rarext-native-2 with the packaged RAREXT native engine. No dependencies, no network.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const sandbox = {
  module: { exports: {} },
  exports: {},
  TextEncoder,
  TextDecoder,
  console,
  Math,
  JSON,
};
vm.runInNewContext(
  readFileSync(join(here, "rarext-native-lm-engine.js"), "utf8"),
  sandbox,
  { filename: "rarext-native-lm-engine.js" },
);
const engine = sandbox.module.exports;
const bytes = readFileSync(join(here, "rarext-native-2.rnlm"));
const handle = { kind: "gguf", bytes: new Uint8Array(bytes) };
const prompt = process.argv[2] ?? "RAREXT is ";
const steps = Number(process.argv[3] ?? 48);
const temperature = Number(process.argv[4] ?? 0);
const output = engine.run(handle, { prompt, steps, temperature });
console.log(JSON.stringify({
  model: "rarext-native-2",
  prompt,
  steps,
  temperature,
  tokens: output.tokens,
  text: output.text,
  finishReason: output.finishReason,
}, null, 2));
