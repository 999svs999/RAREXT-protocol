#!/usr/bin/env node
/**
 * independent-latent-step-verifier.mjs — a SECOND implementation of the
 * certified latent-step machine protocol.
 *
 * Different algorithms from the page: prompts are parsed with hand-written
 * line/token scans (no regular expressions), states are arrays, the loop's
 * preperiod and cycle are found with Floyd's tortoise-and-hare rather than a
 * Map of seen states, sums and change counts are accumulated in BigInt, and
 * digests use Node crypto. A disagreement between the two implementations is
 * a real defect.
 */
import { createHash } from "node:crypto";

const hash = (text) => createHash("sha256").update(String(text), "utf8").digest("hex");

const HEADER = "machine:\n";
const FOOTER = "\na: ";
const MARKER = "\nq: ";
const INSTRUCTION = "answer with only the number.";
const MAX_CHARS = 2 * 1024 * 1024;
const MAX_PROGRAM = 20000;
const MAX_BODY = 16;
const MAX_REPEAT = 1000000000000;
const MAX_SCAN = 20000;
const VALUE_LIMIT = 1000000;
const SAFE = BigInt(Number.MAX_SAFE_INTEGER);

const PROOF_KEYS = [
  "answer", "contract", "initial", "kind", "loop", "params",
  "prefix", "prompt", "repeat", "shape", "steps", "suffix", "trace",
];
const LOOP_KEYS = ["boundaries", "final", "lambda", "mu"];
const REPEAT_KEYS = ["body", "count"];
const TRACE_KEYS = ["final", "prefix", "suffix"];
const STATE_KEYS = ["x", "y", "z"];
const FAMILIES = {
  "latent-final": { contract: "number", steps: 2 },
  "latent-step": { contract: "number", steps: 2 },
  "latent-first-hit": { contract: "number", steps: 3 },
  "latent-sum": { contract: "number", steps: 3 },
  "latent-distinct": { contract: "number", steps: 3 },
  "latent-max": { contract: "number", steps: 2 },
  "latent-min": { contract: "number", steps: 2 },
  "latent-changes": { contract: "number", steps: 3 },
};

function sameKeys(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const got = Object.keys(value).sort();
  if (got.length !== keys.length) return false;
  for (let i = 0; i < got.length; i += 1) {
    if (got[i] !== keys[i]) return false;
  }
  return true;
}

function sameParams(a, b) {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const left = Object.keys(a).sort();
  const right = Object.keys(b).sort();
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
    if (a[left[i]] !== b[left[i]]) return false;
  }
  return true;
}

function regIndex(text) {
  if (text === "x") return 0;
  if (text === "y") return 1;
  if (text === "z") return 2;
  return -1;
}

function parseInteger(text) {
  const s = String(text);
  if (!s.length) return null;
  let i = 0;
  let negative = false;
  if (s[0] === "-") { negative = true; i = 1; }
  if (i >= s.length) return null;
  let value = 0;
  for (; i < s.length; i += 1) {
    const ch = s[i];
    if (ch < "0" || ch > "9") return null;
    value = value * 10 + (ch.charCodeAt(0) - 48);
    if (value > Number.MAX_SAFE_INTEGER) return null;
  }
  if (value > Number.MAX_SAFE_INTEGER) return null;
  return negative ? -value : value;
}

function parseOpLine(line) {
  const parts = line.split(" ");
  if (parts.length === 2) {
    const name = parts[0];
    if (name !== "inc" && name !== "dec" && name !== "double" && name !== "negate") return null;
    const a = regIndex(parts[1]);
    if (a < 0) return null;
    return { name, a };
  }
  if (parts.length === 3) {
    const name = parts[0];
    if (name === "set") {
      const a = regIndex(parts[1]);
      if (a < 0) return null;
      const value = parseInteger(parts[2]);
      if (value === null || Math.abs(value) > VALUE_LIMIT) return null;
      return { name, a, value };
    }
    if (name !== "add" && name !== "sub" && name !== "swap" && name !== "copy") return null;
    const a = regIndex(parts[1]);
    const b = regIndex(parts[2]);
    if (a < 0 || b < 0) return null;
    return { name, a, b };
  }
  return null;
}

function opText(op) {
  const r = (i) => (i === 0 ? "x" : i === 1 ? "y" : "z");
  if (op.name === "inc" || op.name === "dec" || op.name === "double" || op.name === "negate") {
    return `${op.name} ${r(op.a)}`;
  }
  if (op.name === "set") return `set ${r(op.a)} ${op.value}`;
  return `${op.name} ${r(op.a)} ${r(op.b)}`;
}

function validState(state) {
  if (!Array.isArray(state) || state.length !== 3) return false;
  for (const v of state) {
    if (!Number.isSafeInteger(v) || Math.abs(v) > VALUE_LIMIT) return false;
  }
  return true;
}

function applyOp(state, op) {
  const next = state.slice();
  if (op.name === "inc") next[op.a] = state[op.a] + 1;
  else if (op.name === "dec") next[op.a] = state[op.a] - 1;
  else if (op.name === "double") next[op.a] = state[op.a] * 2;
  else if (op.name === "negate") next[op.a] = -state[op.a];
  else if (op.name === "add") next[op.a] = state[op.a] + state[op.b];
  else if (op.name === "sub") next[op.a] = state[op.a] - state[op.b];
  else if (op.name === "swap") {
    next[op.a] = state[op.b];
    next[op.b] = state[op.a];
  } else if (op.name === "copy") next[op.b] = state[op.a];
  else if (op.name === "set") next[op.a] = op.value;
  else return null;
  return validState(next) ? next : null;
}

function runOps(state, ops) {
  const states = [];
  let cur = state;
  for (const op of ops) {
    cur = applyOp(cur, op);
    if (!cur) return null;
    states.push(cur);
  }
  return states;
}

function stepIteration(state, body) {
  let cur = state;
  for (const op of body) {
    cur = applyOp(cur, op);
    if (!cur) return null;
  }
  return cur;
}

function keyOf(state) {
  return `${state[0]},${state[1]},${state[2]}`;
}

/** Floyd's tortoise and hare finds the loop's preperiod and cycle; this is a
 *  different algorithm from the page's Map of every boundary state. */
function loopWitness(entry, body, count) {
  const directSimulation = () => {
    if (count > MAX_SCAN) return null;
    const boundaries = [entry.slice()];
    let cur = entry;
    for (let i = 0; i < count; i += 1) {
      const next = stepIteration(cur, body);
      if (!next) return null;
      cur = next;
      boundaries.push(cur.slice());
    }
    return { mu: null, lambda: null, boundaries, final: boundaries[count].slice() };
  };

  // Floyd phase 1.
  let tortoise = entry;
  let hare = entry;
  let hareSteps = 0;
  const limit = Math.min(count, MAX_SCAN) * 2 + 4;
  const one = () => {
    tortoise = stepIteration(tortoise, body);
    return tortoise !== null;
  };
  const two = () => {
    hare = stepIteration(hare, body);
    if (!hare) return false;
    hare = stepIteration(hare, body);
    if (!hare) return false;
    hareSteps += 2;
    return true;
  };
  if (!one() || !two()) return directSimulation();
  while (keyOf(tortoise) !== keyOf(hare)) {
    if (hareSteps > limit) return directSimulation();
    if (!one() || !two()) return directSimulation();
  }
  const meeting = hare.slice();

  // Floyd phase 2: find mu.
  let mu = 0;
  tortoise = entry.slice();
  hare = meeting.slice();
  while (keyOf(tortoise) !== keyOf(hare)) {
    tortoise = stepIteration(tortoise, body);
    hare = stepIteration(hare, body);
    if (!tortoise || !hare) return directSimulation();
    mu += 1;
    if (mu > MAX_SCAN) return directSimulation();
  }

  // Floyd phase 3: find lambda.
  let lambda = 1;
  hare = stepIteration(meeting, body);
  if (!hare) return directSimulation();
  while (keyOf(hare) !== keyOf(meeting)) {
    hare = stepIteration(hare, body);
    if (!hare) return directSimulation();
    lambda += 1;
    if (lambda > MAX_SCAN) return directSimulation();
  }

  if (mu + lambda > Math.min(count, MAX_SCAN)) return directSimulation();

  // Rebuild the explicit boundary witness for the verifier to compare.
  const boundaries = [entry.slice()];
  let cur = entry;
  for (let i = 0; i < mu + lambda; i += 1) {
    cur = stepIteration(cur, body);
    if (!cur) return null;
    boundaries.push(cur.slice());
  }
  let final;
  if (count < boundaries.length) final = boundaries[count].slice();
  else final = boundaries[mu + ((count - mu) % lambda)].slice();
  return { mu, lambda, boundaries, final };
}

function parseQuestion(question) {
  const parts = question.split(" ");
  if (parts.some((part) => part.length === 0)) return null;
  const w = parts.map((part) => part.toLowerCase());
  const parseReg = (word) => {
    const idx = regIndex(word);
    return idx < 0 ? null : ["x", "y", "z"][idx];
  };
  const questionWord = (word) => {
    if (!word.endsWith("?")) return null;
    return word.slice(0, -1);
  };

  if (w.length === 6 && w[0] === "what" && w[1] === "is" && w[3] === "after") {
    const register = parseReg(w[2]);
    if (!register) return null;
    if (w[4] === "all" && w[5] === "steps?") {
      return { kind: "latent-final", params: { register } };
    }
    if (w[4] === "step") {
      const stepText = questionWord(w[5]);
      if (stepText === null) return null;
      const step = parseInteger(stepText);
      if (step === null) return null;
      return { kind: "latent-step", params: { register, step } };
    }
    return null;
  }
  if (w.length === 8 && w[0] === "at" && w[1] === "which" && w[2] === "step"
    && w[3] === "does" && w[5] === "first" && w[6] === "equal") {
    const register = parseReg(w[4]);
    const targetText = questionWord(w[7]);
    if (!register || targetText === null) return null;
    const target = parseInteger(targetText);
    if (target === null) return null;
    return { kind: "latent-first-hit", params: { register, target } };
  }
  if (w.length === 9 && w[0] === "what" && w[1] === "is" && w[2] === "the" && w[3] === "sum"
    && w[4] === "of" && w[6] === "after" && w[7] === "each" && w[8] === "step?") {
    const register = parseReg(w[5]);
    if (!register) return null;
    return { kind: "latent-sum", params: { register } };
  }
  if (w.length === 9 && w[0] === "how" && w[1] === "many" && w[2] === "distinct"
    && w[3] === "states" && w[4] === "are" && w[5] === "visited" && w[6] === "after"
    && w[7] === "each" && w[8] === "step?") {
    return { kind: "latent-distinct", params: {} };
  }
  if (w.length === 10 && w[0] === "what" && w[1] === "is" && w[2] === "the"
    && (w[3] === "largest" || w[3] === "smallest") && w[4] === "value"
    && w[6] === "reaches" && w[7] === "after" && w[8] === "any" && w[9] === "step?") {
    const register = parseReg(w[5]);
    if (!register) return null;
    return { kind: w[3] === "largest" ? "latent-max" : "latent-min", params: { register } };
  }
  if (w.length === 5 && w[0] === "how" && w[1] === "many" && w[2] === "steps" && w[3] === "change") {
    const regText = questionWord(w[4]);
    if (regText === null) return null;
    const register = parseReg(regText);
    if (!register) return null;
    return { kind: "latent-changes", params: { register } };
  }
  return null;
}

function parsePrompt(prompt) {
  const text = String(prompt ?? "");
  if (!text.length || text.length > MAX_CHARS) return null;
  if (!text.startsWith(HEADER) || !text.endsWith(FOOTER)) return null;
  const marker = text.lastIndexOf(MARKER);
  if (marker < HEADER.length) return null;
  const machineText = text.slice(HEADER.length, marker);
  if (!machineText.length || machineText.includes("\n\n")) return null;
  let question = text.slice(marker + MARKER.length, text.length - FOOTER.length);
  if (!question.length || question.includes("\n")) return null;
  if (!question.toLowerCase().endsWith(` ${INSTRUCTION}`)) return null;
  question = question.slice(0, -(INSTRUCTION.length + 1)).trim();
  if (!question.length) return null;

  const lines = machineText.split("\n");
  let programAt = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i] === "program:") { programAt = i; break; }
  }
  if (programAt < 1) return null;
  const regs = { x: null, y: null, z: null };
  for (let i = 0; i < programAt; i += 1) {
    const line = lines[i];
    if (line.length < 5 || line.slice(1, 4) !== " = ") return null;
    const name = line[0];
    if (name !== "x" && name !== "y" && name !== "z") return null;
    if (regs[name] !== null) return null;
    const value = parseInteger(line.slice(4));
    if (value === null || Math.abs(value) > VALUE_LIMIT) return null;
    regs[name] = value;
  }
  if (regs.x === null || regs.y === null || regs.z === null) return null;
  const initial = [regs.x, regs.y, regs.z];

  const prefix = [];
  const suffix = [];
  let repeat = null;
  let body = null;
  for (let i = programAt + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.length) return null;
    if (line.startsWith("  ")) {
      if (!body) return null;
      const op = parseOpLine(line.slice(2));
      if (!op) return null;
      body.push(op);
      if (body.length > MAX_BODY) return null;
      continue;
    }
    if (line.startsWith(" ") || line.startsWith("\t")) return null;
    if (line.slice(0, 7) === "repeat " && line.endsWith(":")) {
      if (repeat || body) return null;
      const count = parseInteger(line.slice(7, -1));
      if (count === null || count < 1 || count > MAX_REPEAT) return null;
      body = [];
      repeat = { count, body };
      continue;
    }
    const op = parseOpLine(line);
    if (!op) return null;
    if (body) {
      if (body.length === 0) return null;
      body = null;
    }
    if (repeat) suffix.push(op);
    else prefix.push(op);
    if ((repeat ? suffix.length : prefix.length) > MAX_PROGRAM) return null;
  }
  if (body && body.length === 0) return null;
  if (!prefix.length && !(repeat && repeat.body.length) && !suffix.length) return null;
  const totalSteps = prefix.length
    + (repeat ? repeat.count * repeat.body.length : 0)
    + suffix.length;
  if (!Number.isSafeInteger(totalSteps) || totalSteps < 1) return null;

  const q = parseQuestion(question);
  if (!q) return null;
  const family = FAMILIES[q.kind];
  if (!family) return null;
  if (q.kind === "latent-step") {
    if (!Number.isSafeInteger(q.params.step) || q.params.step < 1 || q.params.step > totalSteps) return null;
  }
  return {
    prompt: text,
    initial,
    prefix,
    repeat,
    suffix,
    totalSteps,
    question,
    kind: q.kind,
    contract: family.contract,
    steps: family.steps,
    params: q.params,
  };
}

function trajectoryOf(parsed) {
  const prefixStates = runOps(parsed.initial, parsed.prefix);
  if (!prefixStates) return null;
  const loopEntry = prefixStates.length ? prefixStates[prefixStates.length - 1] : parsed.initial;
  let loop = null;
  let loopFinal = loopEntry;
  if (parsed.repeat) {
    loop = loopWitness(loopEntry, parsed.repeat.body, parsed.repeat.count);
    if (!loop) return null;
    loopFinal = loop.final;
  }
  const suffixStates = runOps(loopFinal, parsed.suffix);
  if (!suffixStates) return null;
  const finalState = suffixStates.length ? suffixStates[suffixStates.length - 1] : loopFinal;
  return { prefixStates, loop, loopFinal, suffixStates, finalState };
}

function boundaryAt(loop, i) {
  if (i < loop.boundaries.length) return loop.boundaries[i];
  if (loop.lambda === null) return null;
  return loop.boundaries[loop.mu + ((i - loop.mu) % loop.lambda)];
}

/** Independent answer derivation. Sums and change counts use BigInt and are
 *  range-checked against the safe-integer contract at every addition. */
function derive(parsed) {
  const traj = trajectoryOf(parsed);
  if (!traj) return null;
  const { prefixStates, loop, loopFinal, suffixStates, finalState } = traj;
  const register = parsed.params.register ? regIndex(parsed.params.register) : 0;
  const repeat = parsed.repeat;
  const count = repeat ? repeat.count : 0;
  const body = repeat ? repeat.body : [];
  const L = body.length;
  const mu = loop && loop.mu !== null ? loop.mu : 0;
  const lambda = loop ? loop.lambda : null;
  const fullCycle = lambda !== null && count > mu + lambda;
  const scan = repeat ? (fullCycle ? mu + lambda : count) : 0;
  const maxSafe = Number.MAX_SAFE_INTEGER;
  const minSafe = -Number.MAX_SAFE_INTEGER;

  const infoAt = (i) => {
    const start = boundaryAt(loop, i);
    if (!start) return null;
    const states = [];
    let cur = start;
    let sum = 0n;
    let changes = 0n;
    let prev = start[register];
    for (const op of body) {
      cur = applyOp(cur, op);
      if (!cur) return null;
      states.push(cur);
      if (cur[register] !== prev) changes += 1n;
      prev = cur[register];
      sum += BigInt(cur[register]);
    }
    return { states, sum, changes };
  };

  if (parsed.kind === "latent-final") return String(finalState[register]);

  if (parsed.kind === "latent-step") {
    const step = parsed.params.step;
    if (!Number.isSafeInteger(step) || step < 1 || step > parsed.totalSteps) return null;
    if (step <= parsed.prefix.length) return String(prefixStates[step - 1][register]);
    if (repeat) {
      const within = step - parsed.prefix.length;
      if (within <= count * L) {
        const iteration = Math.floor((within - 1) / L);
        const opIndex = (within - 1) % L;
        const start = boundaryAt(loop, iteration);
        if (!start) return null;
        const states = runOps(start, body.slice(0, opIndex + 1));
        if (!states || states.length !== opIndex + 1) return null;
        return String(states[opIndex][register]);
      }
    }
    const q = step - parsed.prefix.length - count * L;
    if (q < 1 || q > suffixStates.length) return null;
    return String(suffixStates[q - 1][register]);
  }

  if (parsed.kind === "latent-first-hit") {
    const target = parsed.params.target;
    for (let i = 0; i < prefixStates.length; i += 1) {
      if (prefixStates[i][register] === target) return String(i + 1);
    }
    if (repeat) {
      for (let i = 0; i < scan; i += 1) {
        const info = infoAt(i);
        if (!info) return null;
        for (let j = 0; j < info.states.length; j += 1) {
          if (info.states[j][register] === target) {
            return String(parsed.prefix.length + i * L + j + 1);
          }
        }
      }
    }
    for (let i = 0; i < suffixStates.length; i += 1) {
      if (suffixStates[i][register] === target) {
        return String(parsed.prefix.length + count * L + i + 1);
      }
    }
    return null;
  }

  if (parsed.kind === "latent-sum") {
    let total = 0n;
    const add = (value) => {
      total += value;
      if (total > SAFE || total < -SAFE) return false;
      return true;
    };
    for (const state of prefixStates) {
      if (!add(BigInt(state[register]))) return null;
    }
    if (repeat) {
      if (!fullCycle) {
        for (let i = 0; i < count; i += 1) {
          const info = infoAt(i);
          if (!info || !add(info.sum)) return null;
        }
      } else {
        for (let i = 0; i < mu; i += 1) {
          const info = infoAt(i);
          if (!info || !add(info.sum)) return null;
        }
        let cycleSum = 0n;
        for (let i = mu; i < mu + lambda; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          cycleSum += info.sum;
          if (cycleSum > SAFE || cycleSum < -SAFE) return null;
        }
        const cycles = BigInt(Math.floor((count - mu) / lambda));
        const remainder = (count - mu) % lambda;
        const repeated = cycles * cycleSum;
        if (repeated > SAFE || repeated < -SAFE) return null;
        if (!add(repeated)) return null;
        for (let i = mu; i < mu + remainder; i += 1) {
          const info = infoAt(i);
          if (!info || !add(info.sum)) return null;
        }
      }
    }
    for (const state of suffixStates) {
      if (!add(BigInt(state[register]))) return null;
    }
    return total.toString();
  }

  if (parsed.kind === "latent-distinct") {
    const seen = new Set();
    for (const state of prefixStates) seen.add(keyOf(state));
    if (repeat) {
      for (let i = 0; i < scan; i += 1) {
        const info = infoAt(i);
        if (!info) return null;
        for (const state of info.states) seen.add(keyOf(state));
      }
    }
    for (const state of suffixStates) seen.add(keyOf(state));
    return String(seen.size);
  }

  if (parsed.kind === "latent-max" || parsed.kind === "latent-min") {
    let best = null;
    const consider = (v) => {
      if (best === null) best = v;
      else if (parsed.kind === "latent-max" ? v > best : v < best) best = v;
    };
    for (const state of prefixStates) consider(state[register]);
    if (repeat) {
      for (let i = 0; i < scan; i += 1) {
        const info = infoAt(i);
        if (!info) return null;
        for (const state of info.states) consider(state[register]);
      }
    }
    for (const state of suffixStates) consider(state[register]);
    return best === null ? null : String(best);
  }

  if (parsed.kind === "latent-changes") {
    let changes = 0n;
    const add = (value) => {
      changes += value;
      if (changes > SAFE || changes < -SAFE) return false;
      return true;
    };
    let prev = parsed.initial[register];
    for (const state of prefixStates) {
      if (state[register] !== prev) changes += 1n;
      prev = state[register];
    }
    if (repeat) {
      if (!fullCycle) {
        for (let i = 0; i < count; i += 1) {
          const info = infoAt(i);
          if (!info || !add(info.changes)) return null;
        }
      } else {
        for (let i = 0; i < mu; i += 1) {
          const info = infoAt(i);
          if (!info || !add(info.changes)) return null;
        }
        let cycleChanges = 0n;
        for (let i = mu; i < mu + lambda; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          cycleChanges += info.changes;
          if (cycleChanges > SAFE || cycleChanges < -SAFE) return null;
        }
        const cycles = BigInt(Math.floor((count - mu) / lambda));
        const remainder = (count - mu) % lambda;
        const repeated = cycles * cycleChanges;
        if (repeated > SAFE || repeated < -SAFE) return null;
        if (!add(repeated)) return null;
        for (let i = mu; i < mu + remainder; i += 1) {
          const info = infoAt(i);
          if (!info || !add(info.changes)) return null;
        }
      }
    }
    prev = loopFinal[register];
    for (const state of suffixStates) {
      if (state[register] !== prev) changes += 1n;
      prev = state[register];
    }
    return changes.toString();
  }

  return null;
}

function sameStateObject(value, state) {
  if (!sameKeys(value, STATE_KEYS)) return false;
  return value.x === state[0] && value.y === state[1] && value.z === state[2];
}

function sameStateList(value, states) {
  if (!Array.isArray(value) || value.length !== states.length) return false;
  for (let i = 0; i < states.length; i += 1) {
    if (!sameStateObject(value[i], states[i])) return false;
  }
  return true;
}

function sameOpList(value, ops) {
  if (!Array.isArray(value) || value.length !== ops.length) return false;
  for (let i = 0; i < ops.length; i += 1) {
    if (typeof value[i] !== "string" || value[i] !== opText(ops[i])) return false;
  }
  return true;
}

function checkLoop(proofLoop, parsedLoop, count) {
  if (parsedLoop === null) return proofLoop === null;
  if (!sameKeys(proofLoop, LOOP_KEYS)) return false;
  if (proofLoop.mu !== parsedLoop.mu || proofLoop.lambda !== parsedLoop.lambda) return false;
  if (!sameStateList(proofLoop.boundaries, parsedLoop.boundaries)) return false;
  if (!sameStateObject(proofLoop.final, parsedLoop.final)) return false;
  if (parsedLoop.mu !== null) {
    if (parsedLoop.boundaries.length !== parsedLoop.mu + parsedLoop.lambda + 1) return false;
    if (proofLoop.mu + proofLoop.lambda > count) return false;
  }
  return true;
}

/** Returns null when it verifies, or the reason it refuses. */
export function independentVerifyLatentStep(prompt, cert) {
  const parsed = parsePrompt(prompt);
  if (!parsed) return "latent-step prompt not recognised";
  if (!sameKeys(cert, ["proof", "text"])) return "certificate envelope mismatch";
  const proof = cert.proof;
  if (!sameKeys(proof, PROOF_KEYS)) return "wrong certificate keys";
  if (proof.shape !== "latent-step") return "wrong certificate shape";
  if (proof.prompt !== hash(parsed.prompt)) return "prompt digest mismatch";
  if (proof.kind !== parsed.kind || proof.contract !== parsed.contract) return "family mismatch";
  if (proof.steps !== parsed.steps) return "reasoning-depth mismatch";
  if (!sameParams(proof.params, parsed.params)) return "parameter mismatch";
  if (!sameStateObject(proof.initial, parsed.initial)) return "initial state mismatch";
  if (!sameOpList(proof.prefix, parsed.prefix)) return "prefix ops mismatch";
  if (parsed.repeat === null) {
    if (proof.repeat !== null) return "repeat mismatch";
  } else {
    if (!sameKeys(proof.repeat, REPEAT_KEYS)) return "repeat shape mismatch";
    if (proof.repeat.count !== parsed.repeat.count) return "repeat count mismatch";
    if (!sameOpList(proof.repeat.body, parsed.repeat.body)) return "repeat body mismatch";
  }
  if (!sameOpList(proof.suffix, parsed.suffix)) return "suffix ops mismatch";

  const traj = trajectoryOf(parsed);
  if (!traj) return "machine has no decidable trajectory";
  if (!checkLoop(proof.loop, traj.loop, parsed.repeat ? parsed.repeat.count : 0)) return "loop witness mismatch";
  if (!sameKeys(proof.trace, TRACE_KEYS)) return "trace shape mismatch";
  if (!sameStateList(proof.trace.prefix, traj.prefixStates)) return "prefix trace mismatch";
  if (!sameStateList(proof.trace.suffix, traj.suffixStates)) return "suffix trace mismatch";
  if (!sameStateObject(proof.trace.final, traj.finalState)) return "final state mismatch";

  const mine = derive(parsed);
  if (mine === null) return "no decidable answer";
  if (proof.answer !== mine || cert.text !== mine) return "answer mismatch";
  return null;
}

/** The answer this implementation derives from a prompt, or null. */
export function independentLatentStepAnswer(prompt) {
  const parsed = parsePrompt(prompt);
  if (!parsed) return null;
  return derive(parsed);
}
