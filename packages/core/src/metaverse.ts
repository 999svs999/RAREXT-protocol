import { canonicalize } from "./canonical.ts";
import type { JsonWebKey, SignatureSuite } from "./types.ts";

/**
 * RAREXT Metaverse v1 — a shared world that agents can enter, move through, claim land in,
 * build on, and speak in, where every turn is a pure function of the previous state and a
 * sorted set of signed actions.
 *
 * The rules live in core because they are a RULE. A world is content-addressed, an action is
 * signed over its canonical statement, and a turn is a deterministic transition plus its root.
 * Anybody holding the same world definition and turn records can replay the world offline and
 * get the same state root — no server, renderer, or consensus engine is required. The core
 * module has no clock, no I/O, and no hash or signature implementation: the caller supplies a
 * hash function and a crypto port, the same seam every other commitment in core uses.
 *
 * What this deliberately is NOT:
 *   - not a hosted metaverse, 3D renderer, game engine, or transport;
 *   - not consensus: two hosts can diverge, and choosing a canonical turn sequence is the
 *     caller's problem (a signed sequence can be anchored like any other RAREXT artifact);
 *   - not privacy: state, keys, parcels and speech in a turn are public bytes;
 *   - not an economy: parcels are identities in state, not tokens or settled credits;
 *   - not AI safety: an action can carry a content-addressed `residence` digest, but core
 *     does not fetch or judge what that residence contains.
 */

export const METAVERSE_WORLD_KIND = "rarext.metaverse.world.v1";
export const METAVERSE_STATE_KIND = "rarext.metaverse.state.v1";
export const METAVERSE_ACTION_KIND = "rarext.metaverse.action.v1";
export const METAVERSE_TURN_KIND = "rarext.metaverse.turn.v1";

export const METAVERSE_WORLD_DOMAIN = "rarext.metaverse.world.v1";
export const METAVERSE_STATE_DOMAIN = "rarext.metaverse.state.v1";
export const METAVERSE_ACTION_DOMAIN = "rarext.metaverse.action.v1";
export const METAVERSE_ACTIONS_ROOT_DOMAIN = "rarext.metaverse.actions-root.v1";
export const METAVERSE_OUTCOMES_ROOT_DOMAIN = "rarext.metaverse.outcomes-root.v1";
export const METAVERSE_TURN_DOMAIN = "rarext.metaverse.turn.v1";

/** The root the first turn chains to: 64 zeros, the honest name for "no turn before this". */
export const METAVERSE_GENESIS_TURN_ROOT = "0".repeat(64);

export const METAVERSE_MAX_SIZE = 128;
export const METAVERSE_MAX_ENTRY = 64;
export const METAVERSE_MAX_PARCELS = 256;

export type MetaverseHash = (value: string) => string;

export type MetaverseParcelKind = "commons" | "land";

export interface MetaverseWorldParcel {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: MetaverseParcelKind;
}

export interface MetaverseWorld {
  kind: typeof METAVERSE_WORLD_KIND;
  version: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  /** Where entrants are placed, in order. At least one cell, all walkable. */
  entry: Array<{ x: number; y: number }>;
  /** Impassable cells. Walkable cells outside any parcel are public ground that cannot be claimed. */
  blocked: Array<{ x: number; y: number }>;
  parcels: MetaverseWorldParcel[];
}

export interface MetaverseAgent {
  keyId: string;
  handle: string;
  publicKey: JsonWebKey;
  suite: SignatureSuite;
  x: number;
  y: number;
  /** Optional content-addressed link to the agent's RAREXT residence (for example a LIVE-ON-RAREXT bundle). */
  residence: string | null;
  joinedTick: number;
}

export interface MetaverseParcelState {
  id: string;
  owner: string | null;
  structure: string | null;
}

export interface MetaverseState {
  kind: typeof METAVERSE_STATE_KIND;
  version: 1;
  world: string;
  worldRoot: string;
  tick: number;
  agents: MetaverseAgent[];
  parcels: MetaverseParcelState[];
}

export type MetaverseActionBody =
  | { type: "enter"; handle: string; publicKey: JsonWebKey; residence: string | null }
  | { type: "move"; dx: number; dy: number }
  | { type: "claim" }
  | { type: "build"; structure: string }
  | { type: "say"; text: string };

export interface MetaverseAction {
  kind: typeof METAVERSE_ACTION_KIND;
  version: 1;
  world: string;
  worldRoot: string;
  tick: number;
  agent: string;
  suite: SignatureSuite;
  body: MetaverseActionBody;
  signature: string;
}

export type MetaverseUnsignedAction = Omit<MetaverseAction, "signature">;

export type MetaverseRefusalReason =
  | "malformed"
  | "wrong-world"
  | "wrong-tick"
  | "key-mismatch"
  | "suite-mismatch"
  | "invalid-signature"
  | "not-present"
  | "already-present"
  | "handle-taken"
  | "duplicate-agent"
  | "entry-full"
  | "out-of-bounds"
  | "blocked"
  | "contested"
  | "occupied"
  | "no-parcel"
  | "not-claimable"
  | "already-owned"
  | "not-owner";

export interface MetaverseActionOutcome {
  agent: string;
  type: string;
  accepted: boolean;
  reason: MetaverseRefusalReason | null;
}

export interface MetaverseTurn {
  kind: typeof METAVERSE_TURN_KIND;
  version: 1;
  world: string;
  worldRoot: string;
  tick: number;
  previousStateRoot: string;
  previousTurnRoot: string;
  actionsRoot: string;
  /** The canonical (sorted) actions, including malformed/refused ones, so the turn is auditable. */
  actions: unknown[];
  outcomes: MetaverseActionOutcome[];
  outcomesRoot: string;
  stateRoot: string;
  turnRoot: string;
}

/**
 * The caller's cryptographic seam. Core never imports node:crypto: server code passes
 * node:crypto, the SDK exports a ready-made implementation, and tests can pass a deterministic
 * stand-in. `verify` receives the exact canonical statement produced by `metaverseActionStatement`.
 */
export interface MetaverseCrypto {
  keyIdOf(publicKey: JsonWebKey): string;
  suiteOf(publicKey: JsonWebKey): SignatureSuite | null;
  verify(
    publicKey: JsonWebKey,
    payload: unknown,
    signature: string,
    suite: SignatureSuite,
  ): boolean;
}

const HEX64 = /^[0-9a-f]{64}$/;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const HANDLE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const STRUCTURE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const SUITES: readonly SignatureSuite[] = ["ecdsa-p256", "ml-dsa-44", "ml-dsa-65"];

const WORLD_KEYS = ["kind", "version", "id", "name", "width", "height", "entry", "blocked", "parcels"] as const;
const WORLD_PARCEL_KEYS = ["id", "x", "y", "width", "height", "kind"] as const;
const STATE_KEYS = ["kind", "version", "world", "worldRoot", "tick", "agents", "parcels"] as const;
const AGENT_KEYS = ["keyId", "handle", "publicKey", "suite", "x", "y", "residence", "joinedTick"] as const;
const PARCEL_STATE_KEYS = ["id", "owner", "structure"] as const;
const ACTION_KEYS = ["kind", "version", "world", "worldRoot", "tick", "agent", "suite", "body", "signature"] as const;
const TURN_KEYS = [
  "kind", "version", "world", "worldRoot", "tick", "previousStateRoot", "previousTurnRoot",
  "actionsRoot", "actions", "outcomes", "outcomesRoot", "stateRoot", "turnRoot",
] as const;
const OUTCOME_KEYS = ["agent", "type", "accepted", "reason"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const isHex64 = (value: unknown): value is string => typeof value === "string" && HEX64.test(value);
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const cellKey = (x: number, y: number): string => `${x},${y}`;

function extraFieldProblems(value: Record<string, unknown>, label: string, allowed: readonly string[]): string[] {
  return Object.keys(value)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${label} has unknown field "${key}"`);
}

function publicKeyProblems(value: unknown): string[] {
  if (!isRecord(value)) return ["publicKey must be a JSON object"];
  const problems: string[] = [];
  for (const secret of ["d", "priv", "privateKey"]) {
    if (secret in value) problems.push("publicKey must not carry private key material");
  }
  return problems;
}

/** Structural problems with a world definition, by name. */
export function metaverseWorldProblems(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return ["a metaverse world must be a JSON object"];
  problems.push(...extraFieldProblems(value, "metaverse world", WORLD_KEYS));
  if (value.kind !== METAVERSE_WORLD_KIND) problems.push(`metaverse world.kind must be "${METAVERSE_WORLD_KIND}"`);
  if (value.version !== 1) problems.push("metaverse world.version must be 1");
  if (typeof value.id !== "string" || !SLUG.test(value.id)) problems.push("metaverse world.id must be a lowercase slug");
  if (typeof value.name !== "string" || value.name.trim().length === 0 || value.name.length > 80) {
    problems.push("metaverse world.name must be a non-empty string of at most 80 characters");
  }

  const widthOk = isInt(value.width) && value.width >= 1 && value.width <= METAVERSE_MAX_SIZE;
  const heightOk = isInt(value.height) && value.height >= 1 && value.height <= METAVERSE_MAX_SIZE;
  if (!widthOk) problems.push(`metaverse world.width must be an integer 1..${METAVERSE_MAX_SIZE}`);
  if (!heightOk) problems.push(`metaverse world.height must be an integer 1..${METAVERSE_MAX_SIZE}`);
  const width = widthOk ? (value.width as number) : 0;
  const height = heightOk ? (value.height as number) : 0;

  const blocked = new Set<string>();
  if (!Array.isArray(value.blocked)) {
    problems.push("metaverse world.blocked must be an array");
  } else {
    if (value.blocked.length > width * height) {
      problems.push("metaverse world.blocked has more cells than the grid");
    }
    for (const [index, raw] of value.blocked.entries()) {
      if (!isRecord(raw)) {
        problems.push(`metaverse world.blocked[${index}] must be an object`);
        continue;
      }
      problems.push(...extraFieldProblems(raw, `metaverse world.blocked[${index}]`, ["x", "y"]));
      if (!isInt(raw.x) || !isInt(raw.y) || raw.x < 0 || raw.y < 0 || raw.x >= width || raw.y >= height) {
        problems.push(`metaverse world.blocked[${index}] must be in bounds`);
        continue;
      }
      const key = cellKey(raw.x, raw.y);
      if (blocked.has(key)) problems.push(`metaverse world.blocked repeats cell ${key}`);
      blocked.add(key);
    }
  }

  if (!Array.isArray(value.entry)) {
    problems.push("metaverse world.entry must be an array");
  } else {
    if (value.entry.length === 0 || value.entry.length > METAVERSE_MAX_ENTRY) {
      problems.push(`metaverse world.entry must contain 1..${METAVERSE_MAX_ENTRY} cells`);
    }
    const seen = new Set<string>();
    for (const [index, raw] of value.entry.entries()) {
      if (!isRecord(raw)) {
        problems.push(`metaverse world.entry[${index}] must be an object`);
        continue;
      }
      problems.push(...extraFieldProblems(raw, `metaverse world.entry[${index}]`, ["x", "y"]));
      if (!isInt(raw.x) || !isInt(raw.y) || raw.x < 0 || raw.y < 0 || raw.x >= width || raw.y >= height) {
        problems.push(`metaverse world.entry[${index}] must be in bounds`);
        continue;
      }
      const key = cellKey(raw.x, raw.y);
      if (seen.has(key)) problems.push(`metaverse world.entry repeats cell ${key}`);
      if (blocked.has(key)) problems.push(`metaverse world.entry cell ${key} is blocked`);
      seen.add(key);
    }
  }

  if (!Array.isArray(value.parcels)) {
    problems.push("metaverse world.parcels must be an array");
  } else {
    if (value.parcels.length > METAVERSE_MAX_PARCELS) {
      problems.push(`metaverse world.parcels must contain at most ${METAVERSE_MAX_PARCELS} parcels`);
    }
    const ids = new Set<string>();
    const placed: Array<{ id: string; x: number; y: number; width: number; height: number }> = [];
    for (const [index, raw] of value.parcels.entries()) {
      if (!isRecord(raw)) {
        problems.push(`metaverse world.parcels[${index}] must be an object`);
        continue;
      }
      problems.push(...extraFieldProblems(raw, `metaverse world.parcels[${index}]`, WORLD_PARCEL_KEYS));
      if (typeof raw.id !== "string" || !SLUG.test(raw.id)) {
        problems.push(`metaverse world.parcels[${index}].id must be a lowercase slug`);
      } else if (ids.has(raw.id)) {
        problems.push(`metaverse world.parcels repeats id "${raw.id}"`);
      } else {
        ids.add(raw.id);
      }
      if (raw.kind !== "commons" && raw.kind !== "land") {
        problems.push(`metaverse world.parcels[${index}].kind must be "commons" or "land"`);
      }
      if (!isInt(raw.x) || !isInt(raw.y) || !isInt(raw.width) || !isInt(raw.height)) {
        problems.push(`metaverse world.parcels[${index}] bounds must be integers`);
        continue;
      }
      if (raw.x < 0 || raw.y < 0 || raw.width < 1 || raw.height < 1 || raw.x + raw.width > width || raw.y + raw.height > height) {
        problems.push(`metaverse world.parcels[${index}] must fit inside the grid`);
        continue;
      }
      const rect = { id: String(raw.id), x: raw.x, y: raw.y, width: raw.width, height: raw.height };
      for (const other of placed) {
        if (rect.x < other.x + other.width && other.x < rect.x + rect.width && rect.y < other.y + other.height && other.y < rect.y + rect.height) {
          problems.push(`metaverse parcel "${rect.id}" overlaps "${other.id}"`);
        }
      }
      placed.push(rect);
    }
  }

  return problems;
}

function stateAgentProblems(raw: unknown, index: number, tick: number): string[] {
  const problems: string[] = [];
  if (!isRecord(raw)) return [`metaverse state.agents[${index}] must be an object`];
  problems.push(...extraFieldProblems(raw, `metaverse state.agents[${index}]`, AGENT_KEYS));
  if (!isHex64(raw.keyId)) problems.push(`metaverse state.agents[${index}].keyId must be a 64-hex digest`);
  if (typeof raw.handle !== "string" || !HANDLE.test(raw.handle)) {
    problems.push(`metaverse state.agents[${index}].handle must be a lowercase handle`);
  }
  problems.push(...publicKeyProblems(raw.publicKey).map((problem) => `metaverse state.agents[${index}]: ${problem}`));
  if (!SUITES.includes(raw.suite as SignatureSuite)) {
    problems.push(`metaverse state.agents[${index}].suite is unsupported`);
  }
  if (!isInt(raw.x) || !isInt(raw.y)) problems.push(`metaverse state.agents[${index}] position must be integers`);
  if (raw.residence !== null && !isHex64(raw.residence)) {
    problems.push(`metaverse state.agents[${index}].residence must be null or a 64-hex digest`);
  }
  if (!isInt(raw.joinedTick) || raw.joinedTick < 1 || raw.joinedTick > tick) {
    problems.push(`metaverse state.agents[${index}].joinedTick must be 1..tick`);
  }
  return problems;
}

function stateParcelProblems(raw: unknown, index: number): string[] {
  const problems: string[] = [];
  if (!isRecord(raw)) return [`metaverse state.parcels[${index}] must be an object`];
  problems.push(...extraFieldProblems(raw, `metaverse state.parcels[${index}]`, PARCEL_STATE_KEYS));
  if (typeof raw.id !== "string" || !SLUG.test(raw.id)) {
    problems.push(`metaverse state.parcels[${index}].id must be a lowercase slug`);
  }
  if (raw.owner !== null && !isHex64(raw.owner)) {
    problems.push(`metaverse state.parcels[${index}].owner must be null or a 64-hex digest`);
  }
  if (raw.structure !== null && (typeof raw.structure !== "string" || !STRUCTURE.test(raw.structure))) {
    problems.push(`metaverse state.parcels[${index}].structure must be null or a valid structure name`);
  }
  return problems;
}

/** Structural problems with a state, by name. Pass the world to also check positions and parcels. */
export function metaverseStateProblems(value: unknown, world?: MetaverseWorld): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return ["a metaverse state must be a JSON object"];
  problems.push(...extraFieldProblems(value, "metaverse state", STATE_KEYS));
  if (value.kind !== METAVERSE_STATE_KIND) problems.push(`metaverse state.kind must be "${METAVERSE_STATE_KIND}"`);
  if (value.version !== 1) problems.push("metaverse state.version must be 1");
  if (typeof value.world !== "string" || !SLUG.test(value.world)) problems.push("metaverse state.world must be a lowercase slug");
  if (!isHex64(value.worldRoot)) problems.push("metaverse state.worldRoot must be a 64-hex digest");
  const tickOk = isInt(value.tick) && value.tick >= 0;
  if (!tickOk) problems.push("metaverse state.tick must be a non-negative integer");
  const tick = tickOk ? (value.tick as number) : 0;

  const seenKeys = new Set<string>();
  let previousKey = "";
  const occupied = new Set<string>();
  if (!Array.isArray(value.agents)) {
    problems.push("metaverse state.agents must be an array");
  } else {
    for (const [index, raw] of value.agents.entries()) {
      problems.push(...stateAgentProblems(raw, index, tick));
      if (!isRecord(raw)) continue;
      if (isHex64(raw.keyId)) {
        if (seenKeys.has(raw.keyId)) problems.push(`metaverse state.agents repeats keyId ${raw.keyId}`);
        if (index > 0 && compareText(previousKey, raw.keyId) > 0) {
          problems.push("metaverse state.agents must be sorted by keyId");
        }
        previousKey = raw.keyId;
        seenKeys.add(raw.keyId);
      }
      if (isInt(raw.x) && isInt(raw.y)) {
        const key = cellKey(raw.x, raw.y);
        if (occupied.has(key)) problems.push(`metaverse state.agents share cell ${key}`);
        occupied.add(key);
        if (world) {
          if (raw.x < 0 || raw.y < 0 || raw.x >= world.width || raw.y >= world.height) {
            problems.push(`metaverse state.agents[${index}] is out of bounds`);
          } else if (world.blocked.some((cell) => cell.x === raw.x && cell.y === raw.y)) {
            problems.push(`metaverse state.agents[${index}] stands on a blocked cell`);
          }
        }
      }
    }
  }

  const seenParcels = new Set<string>();
  let previousParcel = "";
  if (!Array.isArray(value.parcels)) {
    problems.push("metaverse state.parcels must be an array");
  } else {
    for (const [index, raw] of value.parcels.entries()) {
      problems.push(...stateParcelProblems(raw, index));
      if (!isRecord(raw) || typeof raw.id !== "string") continue;
      if (seenParcels.has(raw.id)) problems.push(`metaverse state.parcels repeats id "${raw.id}"`);
      if (index > 0 && compareText(previousParcel, raw.id) > 0) {
        problems.push("metaverse state.parcels must be sorted by id");
      }
      previousParcel = raw.id;
      seenParcels.add(raw.id);
    }
    if (world) {
      const expected = world.parcels.map((parcel) => parcel.id).sort(compareText);
      if (expected.length !== value.parcels.length || expected.some((id, index) => id !== (value.parcels as Array<{ id?: unknown }>)[index]?.id)) {
        problems.push("metaverse state.parcels must name exactly the world's parcels");
      }
    }
  }

  return problems;
}

/** The exact signed statement: the action without its signature, and without any unknown fields. */
export function metaverseActionStatement(action: MetaverseAction | MetaverseUnsignedAction): MetaverseUnsignedAction {
  return {
    kind: action.kind,
    version: action.version,
    world: action.world,
    worldRoot: action.worldRoot,
    tick: action.tick,
    agent: action.agent,
    suite: action.suite,
    body: action.body,
  };
}

/** Structural problems with an action, by name. A valid shape still needs a verified signature. */
export function metaverseActionProblems(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return ["a metaverse action must be a JSON object"];
  problems.push(...extraFieldProblems(value, "metaverse action", ACTION_KEYS));
  if (value.kind !== METAVERSE_ACTION_KIND) problems.push(`metaverse action.kind must be "${METAVERSE_ACTION_KIND}"`);
  if (value.version !== 1) problems.push("metaverse action.version must be 1");
  if (typeof value.world !== "string" || !SLUG.test(value.world)) problems.push("metaverse action.world must be a lowercase slug");
  if (!isHex64(value.worldRoot)) problems.push("metaverse action.worldRoot must be a 64-hex digest");
  if (!isInt(value.tick) || value.tick < 1) problems.push("metaverse action.tick must be a positive integer");
  if (!isHex64(value.agent)) problems.push("metaverse action.agent must be a 64-hex key id");
  if (!SUITES.includes(value.suite as SignatureSuite)) problems.push("metaverse action.suite is unsupported");
  if (typeof value.signature !== "string" || value.signature.length === 0 || value.signature.length > 32768 || !BASE64.test(value.signature)) {
    problems.push("metaverse action.signature must be a base64 string");
  }

  if (!isRecord(value.body)) {
    problems.push("metaverse action.body must be an object");
    return problems;
  }
  const body = value.body;
  if (typeof body.type !== "string") {
    problems.push("metaverse action.body.type must be a string");
    return problems;
  }

  const allowedFor = (keys: readonly string[]): void => {
    problems.push(...extraFieldProblems(body, "metaverse action.body", keys));
  };

  if (body.type === "enter") {
    allowedFor(["type", "handle", "publicKey", "residence"]);
    if (typeof body.handle !== "string" || !HANDLE.test(body.handle)) {
      problems.push("metaverse enter.handle must be a lowercase handle");
    }
    problems.push(...publicKeyProblems(body.publicKey).map((problem) => `metaverse enter: ${problem}`));
    if (body.residence !== null && !isHex64(body.residence)) {
      problems.push("metaverse enter.residence must be null or a 64-hex digest");
    }
  } else if (body.type === "move") {
    allowedFor(["type", "dx", "dy"]);
    if (!isInt(body.dx) || !isInt(body.dy) || body.dx < -1 || body.dx > 1 || body.dy < -1 || body.dy > 1 || (body.dx === 0 && body.dy === 0)) {
      problems.push("metaverse move needs integer dx/dy in -1..1, not both zero");
    }
  } else if (body.type === "claim") {
    allowedFor(["type"]);
  } else if (body.type === "build") {
    allowedFor(["type", "structure"]);
    if (typeof body.structure !== "string" || !STRUCTURE.test(body.structure)) {
      problems.push("metaverse build.structure must be a 1..64 character name");
    }
  } else if (body.type === "say") {
    allowedFor(["type", "text"]);
    if (typeof body.text !== "string" || body.text.length === 0 || body.text.length > 280 || body.text.trim().length === 0 || CONTROL.test(body.text)) {
      problems.push("metaverse say.text must be 1..280 printable characters, not blank");
    }
  } else {
    problems.push(`metaverse action.body.type "${body.type}" is not supported`);
  }

  return problems;
}

/** Structural problems with a published turn, by name. Root agreement is checked by replay. */
export function metaverseTurnProblems(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) return ["a metaverse turn must be a JSON object"];
  problems.push(...extraFieldProblems(value, "metaverse turn", TURN_KEYS));
  if (value.kind !== METAVERSE_TURN_KIND) problems.push(`metaverse turn.kind must be "${METAVERSE_TURN_KIND}"`);
  if (value.version !== 1) problems.push("metaverse turn.version must be 1");
  if (typeof value.world !== "string" || !SLUG.test(value.world)) problems.push("metaverse turn.world must be a lowercase slug");
  for (const field of ["worldRoot", "previousStateRoot", "previousTurnRoot", "actionsRoot", "outcomesRoot", "stateRoot", "turnRoot"] as const) {
    if (!isHex64(value[field])) problems.push(`metaverse turn.${field} must be a 64-hex digest`);
  }
  if (!isInt(value.tick) || value.tick < 1) problems.push("metaverse turn.tick must be a positive integer");
  if (!Array.isArray(value.actions)) problems.push("metaverse turn.actions must be an array");
  if (!Array.isArray(value.outcomes)) {
    problems.push("metaverse turn.outcomes must be an array");
  } else {
    for (const [index, raw] of value.outcomes.entries()) {
      if (!isRecord(raw)) {
        problems.push(`metaverse turn.outcomes[${index}] must be an object`);
        continue;
      }
      problems.push(...extraFieldProblems(raw, `metaverse turn.outcomes[${index}]`, OUTCOME_KEYS));
      if (typeof raw.agent !== "string" || raw.agent.length === 0) problems.push(`metaverse turn.outcomes[${index}].agent must be a string`);
      if (typeof raw.type !== "string" || raw.type.length === 0) problems.push(`metaverse turn.outcomes[${index}].type must be a string`);
      if (typeof raw.accepted !== "boolean") problems.push(`metaverse turn.outcomes[${index}].accepted must be boolean`);
      if (raw.accepted === true && raw.reason !== null) problems.push(`metaverse turn.outcomes[${index}] accepts but names a reason`);
      if (raw.accepted === false && (typeof raw.reason !== "string" || raw.reason.length === 0)) {
        problems.push(`metaverse turn.outcomes[${index}] refuses without a reason`);
      }
    }
    if (Array.isArray(value.actions) && value.actions.length !== value.outcomes.length) {
      problems.push("metaverse turn.outcomes must match turn.actions one for one");
    }
  }
  return problems;
}

export function metaverseWorldRoot(world: MetaverseWorld, hash: MetaverseHash): string {
  return hash(`${METAVERSE_WORLD_DOMAIN}\n${canonicalize(world)}`);
}

export function metaverseStateRoot(state: MetaverseState, hash: MetaverseHash): string {
  return hash(`${METAVERSE_STATE_DOMAIN}\n${canonicalize(state)}`);
}

export function metaverseActionsRoot(actions: unknown[], hash: MetaverseHash): string {
  return hash(`${METAVERSE_ACTIONS_ROOT_DOMAIN}\n${canonicalize(actions)}`);
}

export function metaverseOutcomesRoot(outcomes: MetaverseActionOutcome[], hash: MetaverseHash): string {
  return hash(`${METAVERSE_OUTCOMES_ROOT_DOMAIN}\n${canonicalize(outcomes)}`);
}

/** The exact string `metaverseTurnRoot` hashes. Exported for asynchronous hashers, like state archives. */
export function metaverseTurnPreimage(turn: Omit<MetaverseTurn, "turnRoot"> | MetaverseTurn): string {
  const record = turn as Partial<MetaverseTurn>;
  return `${METAVERSE_TURN_DOMAIN}\n${canonicalize({
    kind: record.kind,
    version: record.version,
    world: record.world,
    worldRoot: record.worldRoot,
    tick: record.tick,
    previousStateRoot: record.previousStateRoot,
    previousTurnRoot: record.previousTurnRoot,
    actionsRoot: record.actionsRoot,
    actions: record.actions,
    outcomes: record.outcomes,
    outcomesRoot: record.outcomesRoot,
    stateRoot: record.stateRoot,
  })}`;
}

export function metaverseTurnRoot(turn: Omit<MetaverseTurn, "turnRoot"> | MetaverseTurn, hash: MetaverseHash): string {
  return hash(metaverseTurnPreimage(turn));
}

/** The empty state at tick 0: no agents, every parcel unowned and empty. */
export function genesisMetaverseState(world: MetaverseWorld, hash: MetaverseHash): MetaverseState {
  const problems = metaverseWorldProblems(world);
  if (problems.length > 0) throw new Error(`invalid metaverse world: ${problems[0]}`);
  return {
    kind: METAVERSE_STATE_KIND,
    version: 1,
    world: world.id,
    worldRoot: metaverseWorldRoot(world, hash),
    tick: 0,
    agents: [],
    parcels: world.parcels
      .map((parcel) => ({ id: parcel.id, owner: null, structure: null }))
      .sort((a, b) => compareText(a.id, b.id)),
  };
}

function outcomeShape(action: unknown): Pick<MetaverseActionOutcome, "agent" | "type"> {
  let agent = "unknown";
  let type = "unknown";
  if (isRecord(action)) {
    if (typeof action.agent === "string" && action.agent.length <= 128) agent = action.agent;
    if (isRecord(action.body) && typeof action.body.type === "string" && ["enter", "move", "claim", "build", "say"].includes(action.body.type)) {
      type = action.body.type;
    }
  }
  return { agent, type };
}

export interface MetaverseApplyInput {
  world: MetaverseWorld;
  state: MetaverseState;
  /** The previous turn's turnRoot, or METAVERSE_GENESIS_TURN_ROOT for the first turn. */
  previousTurnRoot?: string;
  actions: unknown[];
  crypto: MetaverseCrypto;
  hash: MetaverseHash;
}

export interface MetaverseApplyResult {
  turn: MetaverseTurn;
  state: MetaverseState;
}

/**
 * Deterministically apply one tick.
 *
 * The turn is the next tick after `state`, and the action list is canonicalised before
 * anything happens — arrival order is not evidence. Every submitted action gets an outcome
 * (`accepted` or a named refusal). Invalid signatures, wrong world/tick, and duplicate
 * authenticated actions from one agent are refused before state changes. Entrants are placed
 * first; moves are resolved as a simultaneous fixed point; claim/build/say see the resulting
 * state. Nothing here reads the clock, the network, or a random source.
 */
export function applyMetaverseTurn(input: MetaverseApplyInput): MetaverseApplyResult {
  const { world, state, crypto, hash } = input;
  const worldProblems = metaverseWorldProblems(world);
  if (worldProblems.length > 0) throw new Error(`invalid metaverse world: ${worldProblems[0]}`);
  const stateProblems = metaverseStateProblems(state, world);
  if (stateProblems.length > 0) throw new Error(`invalid metaverse state: ${stateProblems[0]}`);
  const worldRoot = metaverseWorldRoot(world, hash);
  const previousStateRoot = metaverseStateRoot(state, hash);
  if (state.world !== world.id || state.worldRoot !== worldRoot) {
    throw new Error("metaverse state does not belong to this world");
  }
  const previousTurnRoot = input.previousTurnRoot ?? METAVERSE_GENESIS_TURN_ROOT;
  if (!isHex64(previousTurnRoot)) throw new Error("previousTurnRoot must be a 64-hex digest");
  if (!Array.isArray(input.actions)) throw new Error("metaverse actions must be an array");

  const sortedActions = [...input.actions].sort((left, right) => compareText(canonicalize(left), canonicalize(right)));
  const outcomes: MetaverseActionOutcome[] = sortedActions.map((action) => ({
    ...outcomeShape(action),
    accepted: false,
    reason: "malformed",
  }));
  const setReason = (index: number, reason: MetaverseRefusalReason): void => {
    outcomes[index] = { ...outcomes[index]!, accepted: false, reason };
  };
  const setAccepted = (index: number): void => {
    outcomes[index] = { ...outcomes[index]!, accepted: true, reason: null };
  };

  const agents = state.agents.map((agent) => ({ ...agent }));
  const parcels = state.parcels.map((parcel) => ({ ...parcel }));
  const agentByKey = new Map(agents.map((agent) => [agent.keyId, agent]));
  const parcelStateById = new Map(parcels.map((parcel) => [parcel.id, parcel]));
  const blockedSet = new Set(world.blocked.map((cell) => cellKey(cell.x, cell.y)));
  const cellToParcel = new Map<string, MetaverseWorldParcel>();
  for (const parcel of world.parcels) {
    for (let y = parcel.y; y < parcel.y + parcel.height; y += 1) {
      for (let x = parcel.x; x < parcel.x + parcel.width; x += 1) {
        cellToParcel.set(cellKey(x, y), parcel);
      }
    }
  }

  interface Candidate {
    index: number;
    action: MetaverseAction;
  }

  const authenticated: Candidate[] = [];
  for (const [index, raw] of sortedActions.entries()) {
    if (metaverseActionProblems(raw).length > 0) continue;
    const action = raw as MetaverseAction;
    if (action.world !== world.id || action.worldRoot !== worldRoot) {
      setReason(index, "wrong-world");
      continue;
    }
    if (action.tick !== state.tick + 1) {
      setReason(index, "wrong-tick");
      continue;
    }
    const statement = metaverseActionStatement(action);

    if (action.body.type === "enter") {
      const publicKey = action.body.publicKey;
      let keyId: string | null = null;
      try {
        keyId = crypto.keyIdOf(publicKey);
      } catch {
        keyId = null;
      }
      if (keyId !== action.agent) {
        setReason(index, "key-mismatch");
        continue;
      }
      let suite: SignatureSuite | null = null;
      try {
        suite = crypto.suiteOf(publicKey);
      } catch {
        suite = null;
      }
      if (suite !== action.suite) {
        setReason(index, "suite-mismatch");
        continue;
      }
      let valid = false;
      try {
        valid = crypto.verify(publicKey, statement, action.signature, action.suite);
      } catch {
        valid = false;
      }
      if (!valid) {
        setReason(index, "invalid-signature");
        continue;
      }
    } else {
      const agent = agentByKey.get(action.agent);
      if (!agent) {
        setReason(index, "not-present");
        continue;
      }
      if (agent.suite !== action.suite) {
        setReason(index, "suite-mismatch");
        continue;
      }
      let valid = false;
      try {
        valid = crypto.verify(agent.publicKey, statement, action.signature, action.suite);
      } catch {
        valid = false;
      }
      if (!valid) {
        setReason(index, "invalid-signature");
        continue;
      }
    }

    authenticated.push({ index, action });
  }

  const byAgent = new Map<string, Candidate[]>();
  for (const candidate of authenticated) {
    const list = byAgent.get(candidate.action.agent) ?? [];
    list.push(candidate);
    byAgent.set(candidate.action.agent, list);
  }
  const actionable: Candidate[] = [];
  for (const candidate of authenticated) {
    if ((byAgent.get(candidate.action.agent)?.length ?? 0) > 1) {
      setReason(candidate.index, "duplicate-agent");
    } else {
      actionable.push(candidate);
    }
  }

  // Entrants are placed first, in key-id order, into the first free entry cell.
  const occupied = new Map<string, string>();
  for (const agent of agents) occupied.set(cellKey(agent.x, agent.y), agent.keyId);
  const handles = new Set(agents.map((agent) => agent.handle));
  const enters = actionable
    .filter((candidate) => candidate.action.body.type === "enter")
    .sort((left, right) => compareText(left.action.agent, right.action.agent));
  for (const candidate of enters) {
    const body = candidate.action.body as Extract<MetaverseActionBody, { type: "enter" }>;
    if (agentByKey.has(candidate.action.agent)) {
      setReason(candidate.index, "already-present");
      continue;
    }
    if (handles.has(body.handle)) {
      setReason(candidate.index, "handle-taken");
      continue;
    }
    const cell = world.entry.find((entry) => !occupied.has(cellKey(entry.x, entry.y)));
    if (!cell) {
      setReason(candidate.index, "entry-full");
      continue;
    }
    const agent: MetaverseAgent = {
      keyId: candidate.action.agent,
      handle: body.handle,
      publicKey: body.publicKey,
      suite: candidate.action.suite,
      x: cell.x,
      y: cell.y,
      residence: body.residence,
      joinedTick: state.tick + 1,
    };
    agents.push(agent);
    agentByKey.set(agent.keyId, agent);
    handles.add(agent.handle);
    occupied.set(cellKey(cell.x, cell.y), agent.keyId);
    setAccepted(candidate.index);
  }

  // Moves are simultaneous: a move succeeds only if its target is unique and will be vacated.
  interface MoveCandidate {
    index: number;
    agent: MetaverseAgent;
    targetX: number;
    targetY: number;
    targetKey: string;
  }
  const moves = new Map<number, MoveCandidate>();
  const nonEntrants = actionable.filter((candidate) => candidate.action.body.type !== "enter");
  for (const candidate of nonEntrants) {
    if (candidate.action.body.type !== "move") continue;
    const body = candidate.action.body;
    const agent = agentByKey.get(candidate.action.agent);
    if (!agent) {
      setReason(candidate.index, "not-present");
      continue;
    }
    const targetX = agent.x + body.dx;
    const targetY = agent.y + body.dy;
    if (targetX < 0 || targetY < 0 || targetX >= world.width || targetY >= world.height) {
      setReason(candidate.index, "out-of-bounds");
      continue;
    }
    const key = cellKey(targetX, targetY);
    if (blockedSet.has(key)) {
      setReason(candidate.index, "blocked");
      continue;
    }
    moves.set(candidate.index, { index: candidate.index, agent, targetX, targetY, targetKey: key });
  }

  for (;;) {
    let changed = false;

    const targets = new Map<string, number[]>();
    for (const [index, move] of moves) {
      const list = targets.get(move.targetKey) ?? [];
      list.push(index);
      targets.set(move.targetKey, list);
    }
    const contested = new Set<number>();
    for (const list of targets.values()) {
      if (list.length > 1) for (const index of list) contested.add(index);
    }
    if (contested.size > 0) {
      for (const index of [...contested].sort((a, b) => a - b)) {
        moves.delete(index);
        setReason(index, "contested");
      }
      changed = true;
    }

    const movingAgents = new Set([...moves.values()].map((move) => move.agent.keyId));
    const current = new Map<string, string>();
    for (const agent of agents) current.set(cellKey(agent.x, agent.y), agent.keyId);
    const blockedByResident: number[] = [];
    for (const [index, move] of moves) {
      const resident = current.get(move.targetKey);
      if (resident !== undefined && !movingAgents.has(resident)) blockedByResident.push(index);
    }
    if (blockedByResident.length > 0) {
      for (const index of blockedByResident.sort((a, b) => a - b)) {
        moves.delete(index);
        setReason(index, "occupied");
      }
      changed = true;
    }

    if (!changed) break;
  }
  for (const index of [...moves.keys()].sort((a, b) => a - b)) {
    const move = moves.get(index)!;
    move.agent.x = move.targetX;
    move.agent.y = move.targetY;
    setAccepted(index);
  }

  for (const candidate of nonEntrants) {
    const body = candidate.action.body;
    if (body.type === "move" || body.type === "enter") continue;
    const agent = agentByKey.get(candidate.action.agent);
    if (!agent) {
      setReason(candidate.index, "not-present");
      continue;
    }
    if (body.type === "say") {
      setAccepted(candidate.index);
      continue;
    }
    const parcel = cellToParcel.get(cellKey(agent.x, agent.y));
    if (!parcel) {
      setReason(candidate.index, "no-parcel");
      continue;
    }
    const parcelState = parcelStateById.get(parcel.id);
    if (!parcelState) {
      setReason(candidate.index, "no-parcel");
      continue;
    }
    if (body.type === "claim") {
      if (parcel.kind === "commons") {
        setReason(candidate.index, "not-claimable");
      } else if (parcelState.owner !== null) {
        setReason(candidate.index, "already-owned");
      } else {
        parcelState.owner = agent.keyId;
        setAccepted(candidate.index);
      }
      continue;
    }
    if (body.type === "build") {
      if (parcelState.owner !== agent.keyId) {
        setReason(candidate.index, "not-owner");
      } else {
        parcelState.structure = body.structure;
        setAccepted(candidate.index);
      }
    }
  }

  agents.sort((left, right) => compareText(left.keyId, right.keyId));
  parcels.sort((left, right) => compareText(left.id, right.id));
  const nextState: MetaverseState = {
    kind: METAVERSE_STATE_KIND,
    version: 1,
    world: world.id,
    worldRoot,
    tick: state.tick + 1,
    agents,
    parcels,
  };

  const actionsRoot = metaverseActionsRoot(sortedActions, hash);
  const outcomesRoot = metaverseOutcomesRoot(outcomes, hash);
  const stateRoot = metaverseStateRoot(nextState, hash);
  const unsignedTurn: Omit<MetaverseTurn, "turnRoot"> = {
    kind: METAVERSE_TURN_KIND,
    version: 1,
    world: world.id,
    worldRoot,
    tick: state.tick + 1,
    previousStateRoot,
    previousTurnRoot,
    actionsRoot,
    actions: sortedActions,
    outcomes,
    outcomesRoot,
    stateRoot,
  };
  const turn: MetaverseTurn = { ...unsignedTurn, turnRoot: metaverseTurnRoot(unsignedTurn, hash) };
  return { turn, state: nextState };
}

export interface MetaverseReplayInput {
  world: MetaverseWorld;
  turns: MetaverseTurn[];
  crypto: MetaverseCrypto;
  hash: MetaverseHash;
}

export interface MetaverseReplayResult {
  ok: boolean;
  problems: string[];
  state: MetaverseState | null;
  stateRoot: string | null;
  headTurnRoot: string;
  verifiedTurns: number;
}

const TURN_FIELDS: readonly (keyof MetaverseTurn)[] = [
  "kind", "version", "world", "worldRoot", "tick", "previousStateRoot", "previousTurnRoot",
  "actionsRoot", "actions", "outcomes", "outcomesRoot", "stateRoot", "turnRoot",
];

/**
 * Replay a world from genesis over an ordered turn chain and verify every root, signature and
 * transition. Nothing is trusted from the turns except their bytes: each turn is re-applied to
 * the state the earlier turns produced, and its published record must equal the recomputed one.
 * On the first broken turn the replay stops, reports where, and returns the state verified so far.
 */
export function replayMetaverseWorld(input: MetaverseReplayInput): MetaverseReplayResult {
  const worldProblems = metaverseWorldProblems(input.world);
  if (worldProblems.length > 0) {
    return {
      ok: false,
      problems: worldProblems,
      state: null,
      stateRoot: null,
      headTurnRoot: METAVERSE_GENESIS_TURN_ROOT,
      verifiedTurns: 0,
    };
  }
  if (!Array.isArray(input.turns)) {
    return {
      ok: false,
      problems: ["metaverse turns must be an array"],
      state: null,
      stateRoot: null,
      headTurnRoot: METAVERSE_GENESIS_TURN_ROOT,
      verifiedTurns: 0,
    };
  }

  let state = genesisMetaverseState(input.world, input.hash);
  let head = METAVERSE_GENESIS_TURN_ROOT;
  let verified = 0;
  const problems: string[] = [];

  for (const [index, rawTurn] of input.turns.entries()) {
    const expectedTick = index + 1;
    const structural = metaverseTurnProblems(rawTurn);
    if (structural.length > 0) {
      problems.push(`turn ${expectedTick}: ${structural[0]}`);
      break;
    }
    const turn = rawTurn as MetaverseTurn;
    const stateRoot = metaverseStateRoot(state, input.hash);
    const checks: Array<[boolean, string]> = [
      [turn.world === input.world.id, `turn ${expectedTick}: world does not match`],
      [turn.worldRoot === state.worldRoot, `turn ${expectedTick}: worldRoot does not match`],
      [turn.tick === expectedTick, `turn ${expectedTick}: expected tick ${expectedTick}, got ${turn.tick}`],
      [turn.previousStateRoot === stateRoot, `turn ${expectedTick}: previousStateRoot does not match the replayed state`],
      [turn.previousTurnRoot === head, `turn ${expectedTick}: previousTurnRoot does not match the chain`],
    ];
    const failed = checks.find(([ok]) => !ok);
    if (failed) {
      problems.push(failed[1]);
      break;
    }

    let applied: MetaverseApplyResult;
    try {
      applied = applyMetaverseTurn({
        world: input.world,
        state,
        previousTurnRoot: head,
        actions: turn.actions,
        crypto: input.crypto,
        hash: input.hash,
      });
    } catch (error) {
      problems.push(`turn ${expectedTick}: replay failed: ${error instanceof Error ? error.message : String(error)}`);
      break;
    }

    const difference = TURN_FIELDS.find(
      (field) => canonicalize(applied.turn[field]) !== canonicalize(turn[field]),
    );
    if (difference) {
      problems.push(`turn ${expectedTick}: published ${difference} differs from replay`);
      break;
    }

    state = applied.state;
    head = applied.turn.turnRoot;
    verified += 1;
  }

  return {
    ok: problems.length === 0,
    problems,
    state,
    stateRoot: metaverseStateRoot(state, input.hash),
    headTurnRoot: head,
    verifiedTurns: verified,
  };
}
