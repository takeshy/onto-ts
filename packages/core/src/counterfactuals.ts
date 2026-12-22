import { AllValuesFrom, AllValuesFromNot, ComplementOf, DataValuesFrom, HasValue, IntersectionOf,
  ParentAxiom, SomeValuesFrom, UnionOf } from "./axioms.ts";
import { InconsistencyError } from "./conflict.ts";
import { dateToDay, type PropertyScalar } from "./property.ts";
import type { Snapshot } from "./snapshot.ts";
import type { Axiom } from "./types.ts";

export interface CounterfactualInput {
  readonly individual: string;
  readonly property: string;
  readonly suggested: PropertyScalar;
}

export interface CounterfactualChange extends CounterfactualInput {
  readonly current: PropertyScalar | null;
  /** Integer units, or days for dates. */
  readonly difference?: number;
}

export interface CounterfactualOptions {
  readonly target?: "entailed" | "refuted";
  readonly maxChanges?: number;
  readonly maxTrials?: number;
  readonly limit?: number;
  /** Additional single-value assignments, for example a specific string or an object ID. */
  readonly inputs?: readonly CounterfactualInput[];
}

export interface Counterfactual {
  readonly changes: readonly CounterfactualChange[];
  readonly affectedIds: readonly string[];
}

export interface CounterfactualReport {
  readonly target: "entailed" | "refuted";
  readonly candidates: readonly Counterfactual[];
  readonly trials: number;
  readonly truncated: boolean;
}

function positive(n: number, key: string): number {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError(key + " must be a positive integer.");
  return n;
}

/** Enumerate rule boundaries and test them on copies of the asserted facts.
 * Suggestions are examples, never additional facts or a proof of optimality.
 */
export function counterfactuals(
  snapshot: Snapshot, id: string, concept: string, options: CounterfactualOptions = {},
): CounterfactualReport {
  const { schema } = snapshot;
  snapshot.get(id);
  schema.conceptMeta(concept);
  const target = options.target ?? "entailed";
  if (target !== "entailed" && target !== "refuted") throw new TypeError("Invalid target.");
  const maxChanges = positive(options.maxChanges ?? 2, "maxChanges");
  const maxTrials = positive(options.maxTrials ?? 100, "maxTrials");
  const limit = positive(options.limit ?? 10, "limit");
  const candidates: Counterfactual[] = [];
  let trials = 0, truncated = false;
  if (snapshot.status(id, concept) === target) return { target, candidates, trials, truncated };

  const pool = new Map<string, CounterfactualChange>();
  const offer = (individual: string, property: string, suggested: PropertyScalar) => {
    const rec = snapshot.records.get(individual);
    if (!rec) throw new RangeError("Unknown individual " + individual);
    const spec = schema.property(property);
    const raw = rec.props.get(property);
    // A calculated value follows from other inputs. It cannot be changed on its own.
    if (raw == null && schema.calculationTargets.some(t => t.property === property && snapshot.instanceOf(individual, t.subject))) return;
    if (spec.multiple || Array.isArray(raw)) return;
    const current = (raw ?? null) as PropertyScalar | null;
    if (current === suggested) return;
    const a = spec.type === "date" ? dateToDay(current) : current;
    const b = spec.type === "date" ? dateToDay(suggested) : suggested;
    const delta = typeof a === "number" && typeof b === "number" ? { difference: b - a } : {};
    pool.set(JSON.stringify([individual, property, suggested]), { individual, property, current, suggested, ...delta });
  };
  for (const input of options.inputs ?? []) {
    offer(input.individual, input.property, schema.property(input.property).normalizeOne(input.suggested));
  }

  const visited = new Set<string>();
  const visit = (subject: string, rule: Axiom | string): void => {
    if (typeof rule === "string" || rule instanceof ParentAxiom) {
      const name = typeof rule === "string" ? rule : rule.name;
      const key = subject + "\0" + name;
      if (visited.has(key)) return;
      visited.add(key);
      for (const r of schema.conceptMeta(name).conditions) visit(subject, r);
    } else if (rule instanceof UnionOf || rule instanceof IntersectionOf) {
      for (const r of rule instanceof UnionOf ? rule.members : rule.parts) visit(subject, r);
    } else if (rule instanceof ComplementOf) {
      visit(subject, rule.target);
    } else if (rule instanceof SomeValuesFrom || rule instanceof AllValuesFrom || rule instanceof AllValuesFromNot) {
      for (const value of snapshot.propertyValues(subject, rule.prop)) {
        if (typeof value === "string" && snapshot.hasRecord(value)) visit(value, rule.target);
      }
    } else if (rule instanceof HasValue) {
      const spec = schema.property(rule.prop);
      if (spec.isObject() && !snapshot.hasRecord(String(rule.value))) return;
      offer(subject, rule.prop, rule.value);
      if (typeof rule.value === "boolean") offer(subject, rule.prop, !rule.value);
      if (spec.vocabulary) {
        for (const value of schema.vocabulary(spec.vocabulary).terms.keys()) offer(subject, rule.prop, value);
      }
    } else if (rule instanceof DataValuesFrom) {
      const { lower, upper, type } = rule.range;
      if (type === "string") return;
      const boundary = (n: number) => {
        if (!Number.isSafeInteger(n)) return;
        if (type === "integer") offer(subject, rule.prop, n);
        else {
          const date = new Date(n * 86_400_000).toISOString().slice(0, 10);
          if (dateToDay(date) === n) offer(subject, rule.prop, date);
        }
      };
      if (lower !== null) { boundary(lower); boundary(lower - 1); }
      if (upper !== null) { boundary(upper); boundary(upper + 1); }
    }
  };
  visit(id, concept);
  const changes = [...pool.values()].sort((a, b) => Math.abs(a.difference ?? 0) - Math.abs(b.difference ?? 0));
  const chosen: CounterfactualChange[] = [];
  const search = (start: number, size: number): void => {
    if (candidates.some(c => c.changes.every(change => chosen.includes(change)))) return;
    if (chosen.length < size) {
      for (let i = start; i <= changes.length - (size - chosen.length) && !truncated; i++) {
        const change = changes[i]!;
        if (chosen.some(c => c.individual === change.individual && c.property === change.property)) continue;
        chosen.push(change);
        search(i + 1, size);
        chosen.pop();
      }
      return;
    }
    if (trials >= maxTrials || candidates.length >= limit) { truncated = true; return; }
    trials++;
    const world = snapshot.toWorld();
    for (const c of chosen) world.get(c.individual).set(c.property, c.suggested);
    try {
      const after = world.reason({ previous: snapshot });
      if (after.status(id, concept) === target) {
        candidates.push({ changes: [...chosen], affectedIds: snapshot.diff(after).changedIds });
      }
    } catch (error) {
      if (!(error instanceof InconsistencyError)) throw error;
    }
  };
  const fields = new Set(changes.map(c => c.individual + "\0" + c.property));
  for (let size = 1; size <= Math.min(fields.size, maxChanges) && !truncated; size++) search(0, size);
  return { target, candidates, trials, truncated };
}
