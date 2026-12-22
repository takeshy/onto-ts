import { aggregate } from "./aggregate.ts";
import { valueSlotKey } from "./fact-sources.ts";
import { assertName } from "./name.ts";
import { dateToDay } from "./property.ts";
import type { PropertyScalar } from "./property.ts";
import type { Evidence } from "./evidence.ts";
import type { Schema } from "./schema.ts";
import type { Snapshot } from "./snapshot.ts";

/** What formulas may read. Snapshots and the running reasoner both provide it. */
export interface CalculationContext {
  readonly schema: Schema;
  /** Throws for an unknown individual. */
  get(id: string): unknown;
  propertyValues(id: string, property: string): readonly PropertyScalar[];
  valueEvidence(id: string, property: string, value: PropertyScalar): Evidence;
  closureOwner(id: string, property: string): string | null;
  aliases(id: string): readonly string[];
}

export type Rounding = "floor" | "ceil" | "trunc" | "nearest";
export type Expression =
  | number
  | { readonly field: string }
  | { readonly ref: string }
  | { readonly op: "add" | "subtract" | "multiply" | "min" | "max"; readonly left: Expression; readonly right: Expression }
  | { readonly op: "divide"; readonly left: Expression; readonly right: Expression; readonly rounding: Rounding }
  | { readonly op: "daysBetween"; readonly start: string; readonly end: string }
  | { readonly op: "aggregate"; readonly property: string; readonly via?: string; readonly method: "min" | "max" | "sum" };
export type Formulas = Readonly<Record<string, Expression>>;
export interface CalculationStep {
  readonly operation: string;
  /** Decimal strings keep even very large intermediate integers exact. */
  readonly inputs: readonly (string | null)[];
  readonly result: string | null;
}
export interface Calculation {
  readonly steps: readonly CalculationStep[];
  readonly value: number | null;
  readonly missing: readonly { individual: string; property: string; reason: "missing" | "open" }[];
  readonly sources: readonly string[];
}

function divide(a: bigint, b: bigint, mode: Rounding) {
  if (!b) throw new RangeError("Division by zero.");
  if (b < 0n) return rounded(-a, -b, mode);
  return rounded(a, b, mode);
}

function rounded(a: bigint, b: bigint, mode: Rounding) {
  const q = a / b, r = a % b;
  switch (mode) {
    case "trunc": return q;
    case "floor": return r < 0n ? q - 1n : q;
    case "ceil": return r > 0n ? q + 1n : q;
    case "nearest": return r * 2n >= b ? q + 1n : r * 2n <= -b ? q - 1n : q;
    default: throw new TypeError("Specify floor, ceil, trunc or nearest.");
  }
}

/** Integer expressions over a snapshot. Never assert computed values or execute user code. */
export function calculate(snapshot: CalculationContext, individual: string, formulas: Formulas) {
  snapshot.get(individual);
  if (!formulas || typeof formulas !== "object" || Array.isArray(formulas)) throw new TypeError("Expected named formulas.");
  const results = new Map<string, Calculation>();
  const stack = new Set<string>();
  function resolve(key: string): Calculation {
    const known = results.get(key);
    if (known) return known;
    assertName(key);
    if (!Object.hasOwn(formulas, key)) throw new TypeError("Unknown formula: " + key);
    if (stack.has(key)) throw new TypeError("Circular calculation: " + [...stack, key].join(" -> "));
    if (stack.size >= 100) throw new RangeError("Too many nested formula references.");
    stack.add(key);
    const steps: CalculationStep[] = [];
    function step(operation: string, args: (bigint | number | null)[], value: bigint | null) {
      steps.push({ operation, inputs: args.map(n => n === null ? null : String(n)), result: value === null ? null : String(value) });
      return value;
    }
    const sources = new Set<string>();
    const missing = new Map<string, Calculation["missing"][number]>();
    function collect(items: Calculation["missing"]) {
      for (const item of items) missing.set(JSON.stringify(item), item);
    }
    function read(field: string, type: "integer" | "date") {
      const spec = snapshot.schema.property(field);
      if (spec.type !== type || (!spec.functional && spec.multiple !== false)) throw new TypeError("Expected a single " + type + ": " + field);
      const values = snapshot.propertyValues(individual, field);
      if (!values.length) {
        collect([{ individual, property: field, reason: "missing" }]);
        return null;
      }
      if (values.length !== 1) throw new TypeError("Ambiguous field: " + field);
      const value = values[0]!;
      for (const src of snapshot.valueEvidence(individual, field, value).sources) sources.add(src);
      const n = type === "date" ? dateToDay(value) : value;
      if (typeof n !== "number" || !Number.isSafeInteger(n)) throw new TypeError("Invalid input: " + field);
      return BigInt(n);
    }
    function evaluate(expr: Expression, depth: number): bigint | null {
      if (depth > 100) throw new RangeError("Expression is too deep.");
      if (typeof expr === "number" && Number.isSafeInteger(expr)) return BigInt(expr);
      if (!expr || typeof expr !== "object" || Array.isArray(expr)) throw new TypeError("Invalid expression: " + key);
      const keys = Object.keys(expr);
      function shape(...allowed: string[]) {
        if (keys.some(k => !allowed.includes(k)) || allowed.some(k => !keys.includes(k))) {
          throw new TypeError("Invalid expression keys for " + key + ". Expected " + allowed.join(", "));
        }
      }
      if ("field" in expr) shape("field");
      else if ("ref" in expr) shape("ref");
      else if (expr.op === "daysBetween") shape("op", "start", "end");
      else if (expr.op === "aggregate") shape("op", "method", "property", ...("via" in expr ? ["via"] : []));
      else shape("op", "left", "right", ...(expr.op === "divide" ? ["rounding"] : []));
      if ("field" in expr) return step(expr.field, [], read(expr.field, "integer"));
      if ("ref" in expr) {
        const result = resolve(expr.ref);
        result.sources.forEach(s => sources.add(s));
        collect(result.missing);
        return step(expr.ref, [], result.value === null ? null : BigInt(result.value));
      }
      if (expr.op === "daysBetween") {
        const start = read(expr.start, "date"), end = read(expr.end, "date");
        return step(expr.op, [start, end], start === null || end === null ? null : end - start);
      }
      if (expr.op === "aggregate") {
        if (!["min", "max", "sum"].includes(expr.method)) throw new TypeError("Invalid aggregate method.");
        const result = aggregate(snapshot, individual, { op: expr.method, property: expr.property,
          ...(expr.via !== undefined ? { via: expr.via } : {}) });
        for (const input of result.inputs) input.sources.forEach(s => sources.add(s));
        collect(result.missing);
        return step(expr.method, result.inputs.map(i => i.value), result.value === null ? null : BigInt(result.value));
      }
      if (!["add", "subtract", "multiply", "divide", "min", "max"].includes(expr.op)) throw new TypeError("Invalid operator.");
      if (expr.op === "divide" && !["floor", "ceil", "trunc", "nearest"].includes(expr.rounding)) throw new TypeError("Missing or invalid rounding.");
      const a = evaluate(expr.left, depth + 1), b = evaluate(expr.right, depth + 1);
      if (expr.op === "divide" && b === 0n) throw new RangeError("Division by zero.");
      const finish = (result: bigint | null) => step(expr.op === "divide" ? "divide " + expr.rounding : expr.op, [a, b], result);
      if (a === null || b === null) return finish(null);
      switch (expr.op) {
        case "add": return finish(a + b);
        case "subtract": return finish(a - b);
        case "multiply": return finish(a * b);
        case "divide": return finish(divide(a, b, expr.rounding));
        case "min": return finish(a < b ? a : b);
        case "max": return finish(a > b ? a : b);
      }
    }
    const raw = evaluate(formulas[key]!, 0);
    const value = raw === null ? null : Number(raw);
    if (value !== null && !Number.isSafeInteger(value)) throw new RangeError("Unsafe integer result: " + key);
    stack.delete(key);
    const result = { value, steps, sources: [...sources].sort(), missing: [...missing.values()] };
    results.set(key, result);
    return result;
  }
  const values = new Map<string, number>();
  for (const key of Object.keys(formulas)) {
    const result = resolve(key);
    if (result.value !== null) values.set(key, result.value);
  }
  return { values: Object.fromEntries(values), results: Object.fromEntries(results),
    formulas: JSON.parse(JSON.stringify(formulas)) as Formulas };
}

export type Calculations = ReturnType<typeof calculate>;

/** Explicit one-way handoff. All expressions see the original snapshot. Never overwrite a known fact. */
export function derive(snapshot: Snapshot, individual: string, formulas: Formulas,
  bindings: Readonly<Record<string, string>>) {
  if (!bindings || typeof bindings !== "object" || Array.isArray(bindings)) throw new TypeError("Expected property to formula bindings.");
  const calculations = calculate(snapshot, individual, formulas);
  const world = snapshot.toWorld();
  const record = world.get(individual);
  const applied = new Map<string, number>();
  const skipped: string[] = [];
  for (const [property, key] of Object.entries(bindings)) {
    const spec = snapshot.schema.property(property);
    if (spec.type !== "integer" || (!spec.functional && spec.multiple !== false)) {
      throw new TypeError("Expected a single integer target: " + property);
    }
    if (typeof key !== "string" || !Object.hasOwn(calculations.results, key)) throw new TypeError("Unknown formula: " + key);
    if (snapshot.propertyValues(individual, property).length || snapshot.closureOwner(individual, property)) {
      throw new TypeError("Already known or closed: " + property);
    }
    const result = calculations.results[key]!;
    if (result.value === null) { skipped.push(property); continue; }
    record.set(property, result.value);
    for (const id of result.sources) record.factSources.add(valueSlotKey(property, result.value), id);
    applied.set(property, result.value);
  }
  return { snapshot: world.reason({ previous: snapshot }), calculations, applied: Object.fromEntries(applied), skipped };
}
