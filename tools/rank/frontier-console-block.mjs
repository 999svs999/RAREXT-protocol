#!/usr/bin/env node
/**
 * frontier-console-block.mjs — print the comparison's console block from the
 * PUBLISHED receipt.
 *
 * WHY
 *
 * Three documents quote the comparison's console output — the numbers a
 * reader sees next to the claim. Those quotes were hand-typed, which means
 * they could drift from the artifact they describe: the receipt moved, the
 * prose did not, and the page would be claiming a measurement it no longer
 * held.
 *
 * So the block is DERIVED from the receipt, by this script, in the runner's
 * exact format. And `tools/rank/verify-world-best.mjs` checks that each
 * document contains the block this script produces — so a moved number is a
 * gate failure, not a discrepancy nobody notices.
 *
 * The block is a rendering of the receipt, never a new measurement: every
 * number here comes out of `frontier-head-to-head.json`.
 */
import { readFileSync } from "node:fs";

/**
 * The console block, in the runner's format.
 *
 * @param {object} receipt  the published receipt
 * @returns {string}
 */
export function consoleBlock(receipt) {
  const lines = [];
  lines.push(`FRONTIER HEAD-TO-HEAD — ${receipt.n} composition tasks (the same set the suite certifies), ${receipt.plans} plans`);
  lines.push(`rivals: ${receipt.rivals.map((v) => v.label).join(", ")}`);
  const r = receipt.rarext.certified;
  lines.push(`  rarext certified  exact ${r.exact}/${receipt.n} · semantic ${r.semantic}/${receipt.n} · within1c ${r.within1c}/${receipt.n} · independently certified ${r.certified}/${receipt.n}`);
  const neural = receipt.rarext.neural;
  lines.push(`  rarext neural     exact ${neural.exact}/${receipt.n} · semantic ${neural.semantic ?? 0}/${receipt.n} · within1c ${neural.within1c ?? 0}/${receipt.n} (the weights alone, free decoding)`);
  for (const v of receipt.rivals) {
    const scored = v.scored ?? v.answered;
    // a rival that answered SOME rows is `partial`, never `blocked`: it was
    // reachable, and publishing it as blocked would hide the answers it gave
    const status = v.status === "ok" ? "ok"
      : String(v.status).startsWith("partial") ? `partial (${v.errors} failed)`
      : `BLOCKED (${String(v.status).replace(/^blocked:\s*/, "")})`;
    lines.push(
      `  ${v.label.padEnd(38)} ${status} · answered ${v.answered}/${v.n} · exact ${v.exact}/${scored} · semantic ${v.semantic}/${scored} · within1c ${v.within1c}/${scored} · named the item ${v.itemNamed}/${v.itemScored} · certified ${v.certified}`
      + (v.truncated ? ` · truncated ${v.truncated} (excluded from the score, not counted as misses)` : ""),
    );
  }
  return lines.join("\n");
}

// ── run it as a script ───────────────────────────────────────────────────────
const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const file = process.argv[2] ?? "apps/web/public/frontier-head-to-head.json";
  const receipt = JSON.parse(readFileSync(file, "utf8"));
  console.log(consoleBlock(receipt));
}
