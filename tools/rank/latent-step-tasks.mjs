#!/usr/bin/env node
/**
 * latent-step-tasks.mjs — the ONE generator for certified LATENT-STEP machines.
 *
 * A machine declares three integer registers (`x`, `y`, `z`), straight-line
 * operations around at most one `repeat N` block, and asks about a latent
 * state the prompt does not contain. On huge `N` the answer depends on more
 * reasoning steps than any token window can hold; the generator builds the
 * machine, the question AND its own gold from an in-memory program table. It
 * never calls the page's parser or arithmetic. Every gold here is computed by
 * this file's own array-state simulator and cycle arithmetic.
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { numericAnswerOk } from "./rival-fairness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "..", "..", "apps", "web", "public");
const { LATENT_STEP_FAMILIES } = await import(pathToFileURL(join(WEB, "entangled.js")).href);

export const FAMILIES = LATENT_STEP_FAMILIES.map((family) => ({
  kind: family.kind,
  contract: family.contract,
  steps: family.steps,
  variants: family.variants.length,
}));

const REGISTERS = ["x", "y", "z"];
const RIDX = { x: 0, y: 1, z: 2 };
const GEN_LIMIT = 100000; // stricter than the page's limit, so accepted tasks keep margin
const CONTRACT = "answer with only the number.";
const SCALE_COUNT = 1000000000000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ri = (rnd, lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = (rnd, xs) => xs[Math.floor(rnd() * xs.length)];

// ── the generator's own array-state machine ────────────────────────────────

const safe = (n) => Number.isSafeInteger(n);

function applyOp(state, op) {
  const next = state.slice();
  switch (op.name) {
    case "inc": next[op.a] = state[op.a] + 1; break;
    case "dec": next[op.a] = state[op.a] - 1; break;
    case "double": next[op.a] = state[op.a] * 2; break;
    case "negate": next[op.a] = -state[op.a]; break;
    case "add": next[op.a] = state[op.a] + state[op.b]; break;
    case "sub": next[op.a] = state[op.a] - state[op.b]; break;
    case "swap":
      next[op.a] = state[op.b];
      next[op.b] = state[op.a];
      break;
    case "copy": next[op.b] = state[op.a]; break;
    case "set": next[op.a] = op.value; break;
    default: return null;
  }
  for (const v of next) {
    if (!safe(v) || Math.abs(v) > GEN_LIMIT) return null;
  }
  return next;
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

function opText(op) {
  if (op.name === "set") return `set ${REGISTERS[op.a]} ${op.value}`;
  if (op.name === "inc" || op.name === "dec" || op.name === "double" || op.name === "negate") {
    return `${op.name} ${REGISTERS[op.a]}`;
  }
  return `${op.name} ${REGISTERS[op.a]} ${REGISTERS[op.b]}`;
}

function findCycle(entry, body, count) {
  const seen = new Map();
  const boundaries = [];
  let cur = entry;
  let i = 0;
  let mu = null;
  let lambda = null;
  const SCAN = 2000;
  while (true) {
    const key = cur.join(",");
    if (seen.has(key)) {
      mu = seen.get(key);
      lambda = i - mu;
      boundaries.push(cur.slice());
      break;
    }
    seen.set(key, i);
    boundaries.push(cur.slice());
    if (i === count) break;
    const states = runOps(cur, body);
    if (!states) return null;
    cur = states[states.length - 1];
    i += 1;
    if (i > SCAN) return null;
  }
  let final;
  if (mu === null) final = boundaries[count];
  else if (count < boundaries.length) final = boundaries[count];
  else final = boundaries[mu + ((count - mu) % lambda)];
  return { mu, lambda, boundaries, final };
}

function boundaryAt(loop, i) {
  if (!loop) return null;
  if (i < loop.boundaries.length) return loop.boundaries[i];
  if (loop.lambda === null) return null;
  return loop.boundaries[loop.mu + ((i - loop.mu) % loop.lambda)];
}

function trajectoryOf(machine) {
  const prefixStates = runOps(machine.initial, machine.prefix);
  if (!prefixStates) return null;
  const loopEntry = prefixStates.length ? prefixStates[prefixStates.length - 1] : machine.initial;
  let loop = null;
  let loopFinal = loopEntry;
  if (machine.repeat) {
    loop = findCycle(loopEntry, machine.repeat.body, machine.repeat.count);
    if (!loop) return null;
    loopFinal = loop.final;
  }
  const suffixStates = runOps(loopFinal, machine.suffix);
  if (!suffixStates) return null;
  const finalState = suffixStates.length ? suffixStates[suffixStates.length - 1] : loopFinal;
  return { prefixStates, loopEntry, loop, loopFinal, suffixStates, finalState };
}

function totalStepsOf(machine) {
  return machine.prefix.length
    + (machine.repeat ? machine.repeat.count * machine.repeat.body.length : 0)
    + machine.suffix.length;
}

function iterationInfo(start, body, reg) {
  const states = [];
  let cur = start;
  let sum = 0;
  let changes = 0;
  let prev = start[reg];
  for (const op of body) {
    cur = applyOp(cur, op);
    if (!cur) return null;
    states.push(cur);
    if (cur[reg] !== prev) changes += 1;
    prev = cur[reg];
    sum += cur[reg];
    if (!safe(sum)) return null;
  }
  return { states, sum, changes };
}

/** The generator's OWN gold arithmetic, never the shipped module's. */
function goldFor(kind, machine, params, traj) {
  const reg = RIDX[params.register ?? "x"];
  const { prefixStates, loop, loopFinal, suffixStates, finalState } = traj;
  const repeat = machine.repeat;
  const count = repeat ? repeat.count : 0;
  const body = repeat ? repeat.body : [];
  const L = body.length;
  const mu = loop ? loop.mu : 0;
  const lambda = loop ? loop.lambda : null;
  const fullCycle = lambda !== null && count > mu + lambda;
  const scan = repeat ? (fullCycle ? mu + lambda : count) : 0;
  const infoAt = (i) => iterationInfo(boundaryAt(loop, i), body, reg);

  if (kind === "latent-final") return String(finalState[reg]);
  if (kind === "latent-step") {
    const step = params.step;
    if (!safe(step) || step < 1 || step > totalStepsOf(machine)) return null;
    if (step <= machine.prefix.length) return String(prefixStates[step - 1][reg]);
    if (repeat) {
      const within = step - machine.prefix.length;
      if (within <= count * L) {
        const it = Math.floor((within - 1) / L);
        const j = (within - 1) % L;
        const start = boundaryAt(loop, it);
        if (!start) return null;
        const states = runOps(start, body.slice(0, j + 1));
        if (!states) return null;
        return String(states[j][reg]);
      }
    }
    const q = step - machine.prefix.length - count * L;
    if (q < 1 || q > suffixStates.length) return null;
    return String(suffixStates[q - 1][reg]);
  }
  if (kind === "latent-first-hit") {
    const target = params.target;
    for (let i = 0; i < prefixStates.length; i += 1) {
      if (prefixStates[i][reg] === target) return String(i + 1);
    }
    if (repeat) {
      for (let i = 0; i < scan; i += 1) {
        const info = infoAt(i);
        if (!info) return null;
        for (let j = 0; j < info.states.length; j += 1) {
          if (info.states[j][reg] === target) {
            return String(machine.prefix.length + i * L + j + 1);
          }
        }
      }
    }
    for (let i = 0; i < suffixStates.length; i += 1) {
      if (suffixStates[i][reg] === target) {
        return String(machine.prefix.length + count * L + i + 1);
      }
    }
    return null;
  }
  if (kind === "latent-sum") {
    let total = 0;
    for (const state of prefixStates) {
      total += state[reg];
      if (!safe(total)) return null;
    }
    if (repeat) {
      if (!fullCycle) {
        for (let i = 0; i < count; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          total += info.sum;
          if (!safe(total)) return null;
        }
      } else {
        for (let i = 0; i < mu; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          total += info.sum;
          if (!safe(total)) return null;
        }
        let cycleSum = 0;
        for (let i = mu; i < mu + lambda; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          cycleSum += info.sum;
          if (!safe(cycleSum)) return null;
        }
        const q = Math.floor((count - mu) / lambda);
        const r = (count - mu) % lambda;
        const repeated = q * cycleSum;
        if (!safe(repeated)) return null;
        total += repeated;
        if (!safe(total)) return null;
        for (let i = mu; i < mu + r; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          total += info.sum;
          if (!safe(total)) return null;
        }
      }
    }
    for (const state of suffixStates) {
      total += state[reg];
      if (!safe(total)) return null;
    }
    return String(total);
  }
  if (kind === "latent-distinct") {
    const seen = new Set();
    for (const state of prefixStates) seen.add(state.join(","));
    if (repeat) {
      for (let i = 0; i < scan; i += 1) {
        const info = infoAt(i);
        if (!info) return null;
        for (const state of info.states) seen.add(state.join(","));
      }
    }
    for (const state of suffixStates) seen.add(state.join(","));
    return String(seen.size);
  }
  if (kind === "latent-max" || kind === "latent-min") {
    let best = null;
    const consider = (v) => {
      if (best === null) best = v;
      else if (kind === "latent-max" ? v > best : v < best) best = v;
    };
    for (const state of prefixStates) consider(state[reg]);
    if (repeat) {
      for (let i = 0; i < scan; i += 1) {
        const info = infoAt(i);
        if (!info) return null;
        for (const state of info.states) consider(state[reg]);
      }
    }
    for (const state of suffixStates) consider(state[reg]);
    return best === null ? null : String(best);
  }
  if (kind === "latent-changes") {
    let changes = 0;
    let prev = machine.initial[reg];
    for (const state of prefixStates) {
      if (state[reg] !== prev) changes += 1;
      prev = state[reg];
    }
    if (repeat) {
      if (!fullCycle) {
        for (let i = 0; i < count; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          changes += info.changes;
          if (!safe(changes)) return null;
        }
      } else {
        for (let i = 0; i < mu; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          changes += info.changes;
          if (!safe(changes)) return null;
        }
        let cycleChanges = 0;
        for (let i = mu; i < mu + lambda; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          cycleChanges += info.changes;
          if (!safe(cycleChanges)) return null;
        }
        const q = Math.floor((count - mu) / lambda);
        const r = (count - mu) % lambda;
        const repeated = q * cycleChanges;
        if (!safe(repeated)) return null;
        changes += repeated;
        if (!safe(changes)) return null;
        for (let i = mu; i < mu + r; i += 1) {
          const info = infoAt(i);
          if (!info) return null;
          changes += info.changes;
          if (!safe(changes)) return null;
        }
      }
    }
    prev = loopFinal[reg];
    for (const state of suffixStates) {
      if (state[reg] !== prev) changes += 1;
      prev = state[reg];
    }
    return String(changes);
  }
  return null;
}

// ── random machine construction ─────────────────────────────────────────────

function randomOp(rnd, pool) {
  return pool[Math.floor(rnd() * pool.length)](rnd);
}

function unary(name, a) { return { name, a }; }
function binary(name, a, b) { return { name, a, b }; }

function randomUnaryOrBinary(rnd) {
  const a = ri(rnd, 0, 2);
  let b = ri(rnd, 0, 2);
  if (rnd() < 0.6) b = (a + 1 + ri(rnd, 0, 1)) % 3;
  const r = rnd();
  if (r < 0.18) return unary("inc", a);
  if (r < 0.36) return unary("dec", a);
  if (r < 0.46) return unary("negate", a);
  if (r < 0.54) return unary("double", a);
  if (r < 0.66) return { name: "set", a, value: ri(rnd, -9, 9) };
  if (r < 0.78) return binary("add", a, b);
  if (r < 0.90) return binary("sub", a, b);
  if (r < 0.95) return binary("swap", a, b);
  return binary("copy", a, b);
}

function randomPrefix(rnd, maxLen = 3) {
  const ops = [];
  const len = ri(rnd, 0, maxLen);
  for (let i = 0; i < len; i += 1) ops.push(randomUnaryOrBinary(rnd));
  return ops;
}

/** A body built from cancellation/reset motifs, so it closes a cycle fast. */
function cycleBody(rnd) {
  const a = ri(rnd, 0, 2);
  let b = (a + 1 + ri(rnd, 0, 1)) % 3;
  if (b === a) b = (a + 1) % 3;
  const motif = () => {
    const r = rnd();
    const v = ri(rnd, -5, 5);
    if (r < 0.14) return [unary("inc", a), unary("dec", a)];
    if (r < 0.28) return [unary("dec", a), unary("inc", a)];
    if (r < 0.42) return [unary("negate", a), unary("negate", a)];
    if (r < 0.56) return [binary("swap", a, b), binary("swap", a, b)];
    if (r < 0.70) return [binary("swap", a, b), { name: "set", a, value: v }, binary("add", b, a)];
    if (r < 0.84) return [unary("double", a), { name: "set", a, value: v }];
    return [binary("copy", a, b), unary("inc", b), unary("dec", b)];
  };
  const body = motif();
  if (rnd() < 0.6) {
    const second = motif();
    if (body.length + second.length <= 8) body.push(...second);
  }
  return body;
}

function randomBody(rnd) {
  const len = ri(rnd, 2, 4);
  const body = [];
  for (let i = 0; i < len; i += 1) body.push(randomUnaryOrBinary(rnd));
  return body;
}

function makeMachine(rnd, huge) {
  const initial = [ri(rnd, -5, 5), ri(rnd, -5, 5), ri(rnd, -5, 5)];
  const prefix = randomPrefix(rnd);
  const suffix = randomPrefix(rnd);
  const count = huge ? 1000000000 + Math.floor(rnd() * 899000000000) : 2 + Math.floor(rnd() * 10);
  const body = huge ? cycleBody(rnd) : randomBody(rnd);
  const machine = { initial, prefix, repeat: { count, body }, suffix };
  const totalSteps = totalStepsOf(machine);
  if (!safe(totalSteps) || totalSteps < 1) return null;
  if (machine.prefix.length + machine.suffix.length > 5) return null;
  const traj = trajectoryOf(machine);
  if (!traj) return null;
  if (huge) {
    if (!traj.loop || traj.loop.lambda === null) return null;
    if (traj.loop.boundaries.length > 40) return null;
  }
  return { machine, traj, totalSteps };
}

// ── question text and candidate states ──────────────────────────────────────

function questionFor(kind, params) {
  switch (kind) {
    case "latent-final": return `What is ${params.register} after all steps?`;
    case "latent-step": return `What is ${params.register} after step ${params.step}?`;
    case "latent-first-hit": return `At which step does ${params.register} first equal ${params.target}?`;
    case "latent-sum": return `What is the sum of ${params.register} after each step?`;
    case "latent-distinct": return "How many distinct states are visited after each step?";
    case "latent-max": return `What is the largest value ${params.register} reaches after any step?`;
    case "latent-min": return `What is the smallest value ${params.register} reaches after any step?`;
    case "latent-changes": return `How many steps change ${params.register}?`;
    default: return null;
  }
}

function programText(machine) {
  const lines = [
    "machine:",
    `x = ${machine.initial[0]}`,
    `y = ${machine.initial[1]}`,
    `z = ${machine.initial[2]}`,
    "program:",
  ];
  for (const op of machine.prefix) lines.push(opText(op));
  if (machine.repeat) {
    lines.push(`repeat ${machine.repeat.count}:`);
    for (const op of machine.repeat.body) lines.push(`  ${opText(op)}`);
  }
  for (const op of machine.suffix) lines.push(opText(op));
  return lines.join("\n");
}

/** Every state the machine visits that is needed to picture the trajectory,
 *  as `{step, state}` pairs; used to pick an attainable first-hit target. */
function sampledStates(machine, traj) {
  const out = [];
  let step = 0;
  for (const state of traj.prefixStates) {
    step += 1;
    out.push({ step, state });
  }
  const repeat = machine.repeat;
  if (repeat) {
    const count = repeat.count;
    const body = repeat.body;
    const L = body.length;
    const loop = traj.loop;
    const mu = loop ? loop.mu : 0;
    const lambda = loop ? loop.lambda : null;
    const fullCycle = lambda !== null && count > mu + lambda;
    const scan = fullCycle ? mu + lambda : count;
    for (let i = 0; i < scan; i += 1) {
      const start = boundaryAt(loop, i);
      let cur = start;
      for (let j = 0; j < L; j += 1) {
        const next = applyOp(cur, body[j]);
        if (!next) break;
        out.push({ step: step + 1, state: next });
        step += 1;
        cur = next;
      }
    }
    step = machine.prefix.length + count * L;
  }
  for (const state of traj.suffixStates) {
    step += 1;
    out.push({ step, state });
  }
  return out;
}

function totalSteps(machine) {
  return totalStepsOf(machine);
}

function promptFor(machine, question) {
  return `${programText(machine)}\nq: ${question} ${CONTRACT}\na: `;
}

function taskFrom(id, family, machine, traj, params) {
  const question = questionFor(family.kind, params);
  if (!question) return null;
  const gold = goldFor(family.kind, machine, params, traj);
  if (gold === null) return null;
  const total = totalSteps(machine);
  const prompt = promptFor(machine, question);
  return {
    id,
    family: family.kind,
    contract: family.contract,
    steps: family.steps,
    kind: family.kind,
    params: { ...params },
    machine: {
      initial: machine.initial.slice(),
      prefixLength: machine.prefix.length,
      repeatCount: machine.repeat ? machine.repeat.count : 0,
      bodyLength: machine.repeat ? machine.repeat.body.length : 0,
      suffixLength: machine.suffix.length,
      totalSteps: total,
    },
    repeatCount: machine.repeat ? machine.repeat.count : 0,
    bodyLength: machine.repeat ? machine.repeat.body.length : 0,
    prefixLength: machine.prefix.length,
    suffixLength: machine.suffix.length,
    totalSteps: total,
    loop: traj.loop ? {
      mu: traj.loop.mu,
      lambda: traj.loop.lambda,
      boundaries: traj.loop.boundaries.length,
    } : null,
    prompt,
    gold,
  };
}

/** Choose family parameters for a machine, retrying until the gold exists. */
function paramsFor(family, machine, traj, rnd) {
  const kind = family.kind;
  const register = pick(rnd, REGISTERS);
  if (kind === "latent-final" || kind === "latent-sum" || kind === "latent-max"
    || kind === "latent-min" || kind === "latent-changes") {
    return { register };
  }
  if (kind === "latent-distinct") return {};
  if (kind === "latent-step") {
    const total = totalSteps(machine);
    let step;
    if (machine.repeat && machine.repeat.count > 1000000) {
      const P = machine.prefix.length;
      const N = machine.repeat.count;
      const L = machine.repeat.body.length;
      const Q = machine.suffix.length;
      const mode = ri(rnd, 0, 2);
      if (mode === 0 && Q > 0) {
        step = P + N * L + 1 + Math.floor(rnd() * Q);
      } else if (mode === 1 && P > 0) {
        step = 1 + Math.floor(rnd() * P);
      } else {
        const it = Math.max(0, N - 1 - Math.floor(rnd() * 3));
        const j = Math.floor(rnd() * L);
        step = P + it * L + j + 1;
      }
      if (!safe(step) || step < 1 || step > total) return null;
    } else {
      step = 1 + Math.floor(rnd() * total);
    }
    return { register, step };
  }
  if (kind === "latent-first-hit") {
    const states = sampledStates(machine, traj);
    if (!states.length) return null;
    const sample = states[Math.floor(rnd() * states.length)];
    const target = sample.state[RIDX[register]];
    if (!safe(target)) return null;
    return { register, target };
  }
  return null;
}

/** A balanced suite: every latent-step family, small and huge loops. */
export function latentStepTasks(perFamily = 5, seed = 0x1a7e57c0) {
  const tasks = [];
  for (let fi = 0; fi < LATENT_STEP_FAMILIES.length; fi += 1) {
    const family = LATENT_STEP_FAMILIES[fi];
    for (let i = 0; i < perFamily; i += 1) {
      // Alternate huge (10^9..10^12) and small repeats across the suite.
      const huge = i % 2 === 0;
      let made = null;
      for (let attempt = 0; attempt < 60 && !made; attempt += 1) {
        const rnd = mulberry32((seed ^ Math.imul(fi + 1, 0x9e3779b1)
          ^ Math.imul(i + 1, 0x85ebca6b) ^ Math.imul(attempt + 1, 0xc2b2ae35)) >>> 0);
        const built = makeMachine(rnd, huge);
        if (!built) continue;
        const params = paramsFor(family, built.machine, built.traj, rnd);
        if (!params) continue;
        const task = taskFrom(`${family.kind}-${i + 1}`, family, built.machine, built.traj, params);
        if (task) made = task;
      }
      if (!made) throw new Error(`could not build ${family.kind}-${i + 1}`);
      tasks.push(made);
    }
  }
  return tasks;
}

/** The scale machine: 10^12 repetitions of a 3-op body => 3,000,000,000,002
 *  total steps, with a one-op prefix and suffix. */
export function latentStepScaleMachine() {
  const machine = {
    initial: [0, 0, 0],
    prefix: [unary("inc", 2)],
    repeat: {
      count: SCALE_COUNT,
      body: [binary("swap", 0, 1), { name: "set", a: 0, value: 2 }, binary("add", 1, 0)],
    },
    suffix: [binary("add", 2, 0)],
  };
  const traj = trajectoryOf(machine);
  if (!traj) throw new Error("scale machine has no trajectory");
  return { machine, traj, totalSteps: totalStepsOf(machine) };
}

/** All eight families over one 3,000,000,000,002-step machine. */
export function latentStepScaleTasks() {
  const { machine, traj } = latentStepScaleMachine();
  const total = totalStepsOf(machine);
  const specs = [
    ["latent-final", { register: "z" }],
    ["latent-step", { register: "x", step: machine.prefix.length + (SCALE_COUNT - 2) * 3 + 2 }],
    ["latent-first-hit", { register: "y", target: 4 }],
    ["latent-sum", { register: "y" }],
    ["latent-distinct", {}],
    ["latent-max", { register: "x" }],
    ["latent-min", { register: "y" }],
    ["latent-changes", { register: "y" }],
  ];
  const tasks = [];
  for (const [kind, params] of specs) {
    const family = LATENT_STEP_FAMILIES.find((entry) => entry.kind === kind);
    if (!family) throw new Error(`missing family ${kind}`);
    const task = taskFrom(`latent-scale-${kind}`, family, machine, traj, params);
    if (!task) throw new Error(`scale task refused for ${kind}`);
    if (task.totalSteps !== total) throw new Error("scale total steps mismatch");
    tasks.push(task);
  }
  return tasks;
}

/** The same final-value rule as every other live comparison. */
export function latentStepAnswerOk(got, gold) {
  return numericAnswerOk(got, gold);
}
