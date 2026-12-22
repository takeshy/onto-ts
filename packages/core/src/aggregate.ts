import type { CalculationContext } from "./calculation.ts";
import type { ClassificationStatus } from "./snapshot.ts";

export type AggregateOperation = "sum" | "average" | "min" | "max";
export type AggregateRange = Partial<Record<"gt" | "gte" | "lt" | "lte", number>>;

export interface AggregateOptions {
  readonly op: AggregateOperation;
  readonly property: string;
  readonly via?: string;
  readonly range?: AggregateRange;
  /** Treat the supplied lists as exhaustive, even without an explicit closure. */
  readonly complete?: boolean;
}

/** Application-level checks on known individuals. Never infer an OWL assertion from a subtotal. */
export function aggregate(snapshot: CalculationContext, id: string, options: AggregateOptions) {
  snapshot.get(id);
  const { op, property, via, range = {} } = options;
  if (!["sum", "average", "min", "max"].includes(op)) throw new TypeError("Unknown aggregation " + op);
  if (!range || typeof range !== "object" || Array.isArray(range) ||
      Object.entries(range).some(([key, n]) => !["gt", "gte", "lt", "lte"].includes(key) || !Number.isFinite(n))) {
    throw new TypeError("Expected finite numeric bounds (gt, gte, lt, lte).");
  }
  const field = snapshot.schema.property(property);
  if (field.type !== "integer") throw new TypeError("Expected an integer field for " + property);
  const inputs: { individual: string; value: number; sources: readonly string[] }[] = [];
  const missing: { individual: string; property: string; reason: "open" | "missing" }[] = [];
  let owners = [id];
  if (via !== undefined) {
    const link = snapshot.schema.objectProperty(via);
    const refs = snapshot.propertyValues(id, via) as readonly string[];
    const seen = new Set<string>();
    owners = [];
    for (const ref of refs) {
      if (seen.has(ref)) continue;
      owners.push(ref);
      seen.add(ref);
      for (const alias of snapshot.aliases(ref)) seen.add(alias);
    }
    if (options.complete !== true && !snapshot.closureOwner(id, via) && !(link.functional && owners.length)) {
      missing.push({ individual: id, property: via, reason: "open" });
    }
  }
  for (const individual of owners) {
    const values = new Set(snapshot.propertyValues(individual, property) as readonly number[]);
    if (!values.size) {
      missing.push({ individual, property, reason: "missing" });
      continue;
    }
    if (options.complete !== true && !field.functional && field.multiple !== false) {
      missing.push({ individual, property, reason: "open" });
    }
    for (const value of values) {
      const sources = snapshot.valueEvidence(individual, property, value).sources;
      inputs.push({ individual, value, sources });
    }
  }
  const complete = !missing.length;
  let value: number | null = null;
  if (complete && (inputs.length || op === "sum")) {
    if (op === "min" || op === "max") {
      value = inputs.reduce((a, b) => Math[op](a, b.value), inputs[0]!.value);
    } else {
      const sum = inputs.reduce((a, b) => a + BigInt(b.value), 0n);
      if (!Number.isSafeInteger(Number(sum))) throw new RangeError("Aggregate exceeds the safe integer range.");
      value = Number(sum) / (op === "average" ? inputs.length : 1);
    }
  }
  const status: ClassificationStatus = value === null ? "unknown" :
    (range.gt === undefined || value > range.gt) && (range.gte === undefined || value >= range.gte) &&
    (range.lt === undefined || value < range.lt) && (range.lte === undefined || value <= range.lte)
      ? "entailed" : "refuted";
  return { op, property, via, range, status, value, complete, inputs, missing };
}

export type AggregateResult = ReturnType<typeof aggregate>;
