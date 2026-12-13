import type {
  Bit,
  Circuit,
  Component,
  InputValues,
  SimulationResult,
  Values,
} from "./types.ts";

const MAX_ITERATIONS = 64;

const ARITY: Record<Component["type"], number> = {
  INPUT: 0,
  OUTPUT: 1,
  NAND: 2,
  LATCH: 2,
};

export function validateCircuit(circuit: Circuit): void {
  const ids = new Map<string, number>();

  for (const [index, component] of circuit.components.entries()) {
    if (ids.has(component.id)) {
      throw new Error(
        `duplicate component id: ${component.id} (gate ${index} ${component.type}; first defined at gate ${ids.get(component.id)})`,
      );
    }
    ids.set(component.id, index);
  }

  for (const [index, component] of circuit.components.entries()) {
    const inputs = component.inputs ?? [];
    const expected = ARITY[component.type];

    if (inputs.length !== expected) {
      throw new Error(
        `${component.id} (${component.type}) expects ${expected} inputs, got ${inputs.length} (gate ${index}; input wires: ${JSON.stringify(inputs)})`,
      );
    }

    for (const [wire, input] of inputs.entries()) {
      if (!ids.has(input)) {
        throw new Error(
          `${component.id} references unknown input: ${input} (gate ${index} ${component.type}, wire ${wire}; expected an existing component id)`,
        );
      }
    }
  }
}

function evaluate(component: Component, values: Values): Bit {
  const inputs = component.inputs ?? [];

  if (component.type === "INPUT") {
    return values[component.id] ?? 0;
  }

  if (component.type === "OUTPUT") {
    return values[inputs[0] ?? ""] ?? 0;
  }

  if (component.type === "NAND") {
    const a = values[inputs[0] ?? ""] ?? 0;
    const b = values[inputs[1] ?? ""] ?? 0;
    return a === 1 && b === 1 ? 0 : 1;
  }

  const data = values[inputs[0] ?? ""] ?? 0;
  const enable = values[inputs[1] ?? ""] ?? 0;
  return enable === 1 ? data : values[component.id] ?? 0;
}

export function simulate(
  circuit: Circuit,
  inputs: InputValues,
  initial: Values = {},
): SimulationResult {
  validateCircuit(circuit);

  const values: Values = {};

  for (const [index, component] of circuit.components.entries()) {
    if (component.type === "INPUT") {
      const value = inputs[component.id];
      if (value !== 0 && value !== 1) {
        throw new Error(
          `missing or invalid input: ${component.id} (gate ${index} INPUT; expected 0 or 1, got ${JSON.stringify(value)})`,
        );
      }
      values[component.id] = value;
    } else {
      values[component.id] = initial[component.id] ?? 0;
    }
  }

  let iterations = 0;
  let settled = false;
  const trace: Values[] = [];

  for (let pass = 0; pass < MAX_ITERATIONS; pass++) {
    iterations = pass + 1;
    let changed = false;

    for (const component of circuit.components) {
      if (component.type === "INPUT") continue;

      const next = evaluate(component, values);
      if (next !== values[component.id]) {
        values[component.id] = next;
        changed = true;
      }
    }

    trace.push({ ...values });

    if (!changed) {
      settled = true;
      break;
    }
  }

  const outputs: Values = {};

  for (const component of circuit.components) {
    if (component.type === "OUTPUT") {
      outputs[component.id] = values[component.id] ?? 0;
    }
  }

  return { outputs, values, settled, iterations, trace };
}
