import { ComplementOf, DataValuesFrom, HasValue, IntersectionOf, ParentAxiom, UnionOf } from "./axioms.ts";
import { InconsistencyError } from "./conflict.ts";
import { calculationInputs } from "./document-calculations.ts";
import { worldFromFacts, type FactsJSON } from "./facts-json.ts";
import type { OntologyTestJSON } from "./okf.ts";
import { dateToDay, type PropertyScalar } from "./property.ts";
import type { Schema } from "./schema.ts";
import type { Snapshot } from "./snapshot.ts";
import type { Axiom } from "./types.ts";

function leaves(rule: Axiom | string, visit: (leaf: Axiom) => void): void {
  if (typeof rule === "string") return visit(new ParentAxiom(rule));
  if (rule instanceof UnionOf) return rule.members.forEach(r => leaves(r, visit));
  if (rule instanceof IntersectionOf) return rule.parts.forEach(r => leaves(r, visit));
  if (rule instanceof ComplementOf) return leaves(rule.target, visit);
  visit(rule);
}

export function neighbors(bound: number | string): PropertyScalar[] {
  const numeric = typeof bound === "string" ? dateToDay(bound) : bound;
  if (numeric == null) return [];
  const result = [];
  for (const n of [numeric - 1, numeric, numeric + 1]) {
    if (!Number.isSafeInteger(n)) continue;
    if (typeof bound === "number") result.push(n);
    else {
      const value = new Date(n * 86_400_000).toISOString().slice(0, 10);
      if (dateToDay(value) === n) result.push(value);
    }
  }
  return result;
}

export interface CombinationOptions {
  readonly concept?: string;
  readonly individual?: string;
  readonly facts?: FactsJSON;
  readonly limit?: number;
  readonly includeMissing?: boolean;
  /** Explicit alternatives replace generated candidates for the named input. null means omit it. */
  readonly values?: Readonly<Record<string, readonly (PropertyScalar | null)[]>>;
}

/** Enumerate mixed-radix rows lazily. The cap counts attempts, even if inconsistent. */
export function generateCombinationTests(schema: Schema, options: CombinationOptions = {}) {
  const tests: OntologyTestJSON[] = [];
  const id = options.individual ?? "example";
  const limit = options.limit ?? 256;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("Expected a positive combination limit.");
  const { expected: _expected, ...seed }: OntologyTestJSON = options.facts ?? { individuals: { [id]: {} } };
  if (!Object.hasOwn(seed.individuals, id)) throw new RangeError("Missing seed individual " + id);
  const base = seed.individuals[id]!;
  let trials = 0, skipped = 0;
  for (const meta of options.concept ? [schema.conceptMeta(options.concept)] : schema.concepts.values()) {
    const inputs = new Map<string, Set<PropertyScalar | null>>();
    function add(key: string, value: PropertyScalar) {
      const set = inputs.get(key) ?? new Set<PropertyScalar | null>();
      set.add(value);
      inputs.set(key, set);
    }
    const visited = new Set<string>();
    function visit(rule: Axiom): void {
      if (rule instanceof ParentAxiom && !visited.has(rule.name)) {
        visited.add(rule.name);
        schema.conceptMeta(rule.name).axioms.forEach(r => leaves(r, visit));
      } else if (rule instanceof DataValuesFrom && rule.range.type !== "string") {
        for (const bound of Object.values(rule.range.options)) for (const value of neighbors(bound)) add(rule.prop, value);
      } else if (rule instanceof HasValue && !schema.property(rule.prop).isObject()) {
        const spec = schema.property(rule.prop);
        if (typeof rule.value === "number" || (spec.type === "date" && typeof rule.value === "string")) {
          for (const value of neighbors(rule.value)) add(rule.prop, value);
        } else add(rule.prop, rule.value);
        if (typeof rule.value === "boolean") add(rule.prop, !rule.value);
        const vocab = spec.vocabulary;
        if (vocab) for (const term of schema.vocabulary(vocab).terms.keys()) add(rule.prop, term);
      }
    }
    meta.requirements.forEach(r => leaves(r, visit));
    for (const [key, set] of inputs) {
      if (Object.hasOwn(base.values ?? {}, key)) inputs.delete(key);
      else if (options.includeMissing !== false) set.add(null);
    }
    for (const [key, alternatives] of Object.entries(options.values ?? {})) {
      if (!alternatives.length) throw new RangeError("Empty candidate list: " + key);
      const prop = schema.property(key);
      for (const v of alternatives) if (v !== null) prop.normalizeOne(v);
      inputs.set(key, new Set(alternatives));
    }
    // Vary the inputs of a calculation or its result, but not both.
    for (const key of inputs.keys()) {
      const source = calculationInputs(schema, key);
      if (source && !Object.hasOwn(options.values ?? {}, key) && [...source.fields, ...source.related.map(r => r.via)]
        .some(name => inputs.has(name) || Object.hasOwn(base.values ?? {}, name))) inputs.delete(key);
    }
    if (!inputs.size || !meta.requirements.length) continue;
    const axes = [...inputs].map(([key, set]) => ({ key, values: [...set], position: 0 }));
    const refs = Object.fromEntries(Object.entries(base.valueSources ?? {}).filter(([k]) => !inputs.has(k)));
    for (;;) {
      if (trials >= limit) return { tests, trials, skipped, truncated: true };
      trials++;
      const values = new Map(Object.entries(base.values ?? {}));
      for (const axis of axes) {
        const v = axis.values[axis.position]!;
        if (v == null) values.delete(axis.key);
        else values.set(axis.key, v);
      }
      const row = { ...(!options.facts ? { types: [...meta.parents] } : {}), ...base,
        values: Object.fromEntries(values), ...(base.valueSources ? { valueSources: refs } : {}) };
      const facts = { ...seed, individuals: { ...seed.individuals, [id]: row } };
      try {
        const status = worldFromFacts(schema, facts).reason().status(id, meta.name);
        tests.push({ ...facts, expected: { [id]: { [meta.name]: status } } });
      } catch (error) {
        if (!(error instanceof InconsistencyError)) throw error;
        skipped++;
      }
      let i = axes.length - 1;
      while (i >= 0 && ++axes[i]!.position === axes[i]!.values.length) axes[i--]!.position = 0;
      if (i < 0) break;
    }
  }
  return { tests, trials, skipped, truncated: false };
}

type Witness = { caseNumber: number; individual: string };
type Pair = readonly [Witness, Witness];

/** Unique-cause MC/DC for the leaves of each equivalent definition. A witness changes
 * just one boolean leaf and the decision. Unknowns and asserted conclusions cannot prove independence. */
export function conditionTracker(schema: Schema) {
  const groups = new Map<string, Axiom[]>();
  const conditions = new Map<string, Set<string>>();
  const rows = new Map<string, Map<string, Witness>>();
  const pairs = new Map<string, Pair>();
  const key = (name: string, i: number) => name + "[" + i + "]";
  for (const meta of schema.concepts.values()) {
    const atoms: Axiom[] = [];
    meta.axioms.forEach(rule => leaves(rule, atom => atoms.push(atom)));
    atoms.forEach((_, i) => conditions.set(key(meta.name, i), new Set()));
    groups.set(meta.name, atoms);
  }
  function observe(snapshot: Snapshot, concept: string, point: Witness) {
    const id = point.individual;
    const meta = schema.conceptMeta(concept);
    const atoms = groups.get(concept)!;
    if (!atoms.length) return;
    const bits = atoms.map((a, i) => {
      const bit = a.satisfied(snapshot, id) ? "1" : a.refutation(snapshot, id) ? "0" : "?";
      conditions.get(key(concept, i))!.add(bit);
      return bit;
    });
    const actual = snapshot.status(id, concept);
    if (actual === "unknown" || bits.includes("?") || meta.parents.some(p => snapshot.status(id, p) !== "entailed")) return;
    const record = snapshot.records.get(id)!;
    if (record.assertedTypes.has(concept) || record.negativeTypes.has(concept)) return;
    const decision = meta.axioms.every(a => a.satisfied(snapshot, id));
    if (decision !== (actual === "entailed")) return;
    const seen = rows.get(concept) ?? new Map<string, Witness>();
    rows.set(concept, seen);
    const vector = bits.join("");
    const signature = vector + String(decision);
    if (seen.has(signature)) return;
    for (let i = 0; i < bits.length; i++) {
      const name = key(concept, i);
      if (pairs.has(name)) continue;
      const opposite = vector.slice(0, i) + (bits[i] === "1" ? "0" : "1") + vector.slice(i + 1);
      const other = seen.get(opposite + String(!decision));
      if (other) pairs.set(name, [other, point]);
    }
    seen.set(signature, point);
  }
  function report() {
    const missing = [...conditions.keys()].filter(k => !pairs.has(k));
    const partial = [...conditions].filter(([, bits]) => !bits.has("0") || !bits.has("1")).map(([name]) => name);
    return {
      conditions: { total: conditions.size, covered: conditions.size - partial.length, untested: partial },
      mcdc: { total: conditions.size, covered: pairs.size, untested: missing, witnesses: Object.fromEntries(pairs) },
    };
  }
  return { observe, report };
}
