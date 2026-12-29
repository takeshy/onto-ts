import { DataRange, type DataRangeOptions } from "./axioms.ts";
import { worldFromFacts, type FactsJSON } from "./facts-json.ts";
import type { LanguageOptions } from "./language.ts";
import { assertName } from "./name.ts";
import type { PropertyScalar } from "./property.ts";
import { schemaFromJSON, schemaToJSON, type ConceptJSON, type FillerJSON } from "./schema-json.ts";
import type { Snapshot } from "./snapshot.ts";
import type { Schema } from "./schema.ts";
import { neighbors } from "./suite-analysis.ts";

export type DecisionStatus = "decided" | "unknown" | "notApplicable" | "conflict" | "noMatch";
export type DecisionCell = PropertyScalar | Pick<DataRangeOptions, "lt" | "lte" | "gt" | "gte">;
export interface DecisionRow {
  readonly id: string;
  readonly priority: number;
  readonly when: Readonly<Record<string, DecisionCell>>;
  /** null is an explicit exclusion. A blank condition object is a fallback for the subject. */
  readonly outcome: string | null;
  readonly sources?: readonly string[];
}
export interface DecisionTable {
  readonly subject: string;
  readonly rows: readonly DecisionRow[];
}
export interface TableIssue {
  readonly code: "duplicate" | "overlap" | "conflict" | "unreachable" | "gap" | "truncated";
  readonly rows: readonly string[];
  readonly example?: Readonly<Record<string, PropertyScalar>>;
}

function requireObject(value: unknown, keys?: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    (keys && Object.keys(value).some(k => !keys.includes(k)))) throw new TypeError("Invalid decision table object or key.");
}

function condition(schema: Schema, property: string, cell: DecisionCell, samples: Set<PropertyScalar>) {
  const spec = schema.property(property);
  if (!spec.functional || spec.isObject() || spec.type === "term") throw new TypeError("Expected a functional data property: " + property);
  const add = (v: PropertyScalar) => {
    spec.normalizeOne(v);
    if (typeof v === "number" && !Number.isSafeInteger(v)) throw new TypeError("Unsafe integer for " + property);
    if (typeof v === "number" || spec.type === "date") {
      for (const n of neighbors(v as string | number)) samples.add(n);
    } else if (typeof v === "boolean") {
      samples.add(true);
      samples.add(false);
    } else samples.add(v);
  };
  if (typeof cell !== "object") {
    add(cell);
    return { rule: { op: "hasValue", property, value: cell } as const, matches: (v: PropertyScalar) => v === cell };
  }
  requireObject(cell, ["lt", "lte", "gt", "gte"]);
  if (spec.type !== "integer" && spec.type !== "date") throw new TypeError("Expected a date or integer for " + property);
  Object.values(cell).forEach(add);
  const range = new DataRange(cell);
  return { rule: { op: "dataSome", property, range: range.options } as const, matches: (v: PropertyScalar) => range.includes(v) };
}

// Priorities are application data. They must travel with the predicates, without changing OWL fingerprints.
const policies = new WeakMap<Schema, ReturnType<typeof buildPolicy>>();

/** Pass the table exported with the schema as previous to replace its rows with an edited table. */
export function policyFor(schema: Schema, table?: DecisionTable, previous?: DecisionTable) {
  if (table === undefined) return policies.get(schema);
  const replaced = new Set(previous?.rows.map(row => row.id).filter(id => schema.concepts.has(id)));
  // Never overwrite a row concept that no longer comes from that table.
  if (replaced.size) buildPolicy(schema, previous!, true);
  return buildPolicy(schema, table, true, replaced);
}

export function bindDocumentTable(schema: Schema, table: DecisionTable) {
  const policy = buildPolicy(schema, table, true);
  policies.set(schema, policy);
}

/** Compile the monotonic predicates only. Priority and exclusion are resolved after classification. */
export function compileDecisionTable(base: Schema, table: DecisionTable) {
  const policy = buildPolicy(base, table, false);
  policies.set(policy.schema, policy);
  const { schema, evaluate, diagnose } = policy;
  return { schema, evaluate, diagnose } as const;
}

function buildPolicy(base: Schema, table: DecisionTable, allowExisting: boolean, replaced: ReadonlySet<string> = new Set()) {
  requireObject(table, ["subject", "rows"]);
  const { subject } = table;
  base.conceptMeta(subject);
  if (!Array.isArray(table.rows) || !table.rows.length) throw new TypeError("Provide decision rows.");
  const draft = schemaToJSON(base);
  const concepts = new Map<string, ConceptJSON>();
  const samples = new Map<string, Set<PropertyScalar>>();
  const rows = table.rows.map((row: DecisionRow) => {
    // Reject malformed cells even if a higher-priority row would win.
    requireObject(row, ["id", "priority", "when", "outcome", "sources"]);
    const { id, priority, outcome, when, sources } = row;
    assertName(id);
    if (subject === id || (!allowExisting && base.concepts.has(id)) || base.properties.has(id) || concepts.has(id) || id === "__proto__") {
      throw new TypeError("Duplicate decision name: " + id);
    }
    if (!Number.isSafeInteger(priority) || (outcome !== null && (typeof outcome !== "string" || !outcome.trim()))) {
      throw new TypeError("Invalid priority or outcome: " + id);
    }
    if (sources !== undefined && (!Array.isArray(sources) || sources.some(id => typeof id !== "string" || !base.sources.has(id)))) {
      throw new TypeError("Unknown source in decision row: " + id);
    }
    requireObject(when);
    const predicates: FillerJSON[] = [subject];
    const tests = Object.entries(when).map(([property, cell]) => {
      const values = samples.get(property) ?? new Set<PropertyScalar>();
      samples.set(property, values);
      const { rule, matches } = condition(base, property, cell, values);
      predicates.push(rule);
      return { property, matches };
    });
    const { sources: _, ...annotations } = replaced.has(id) ? draft.concepts[id]! : {};
    concepts.set(id, { ...annotations, equivalentTo: predicates, ...(sources !== undefined ? { sources } : {}) });
    return { id, priority, outcome, tests };
  });
  for (const [property, values] of samples) {
    if (base.property(property).type !== "string") continue;
    let other = "other";
    while (values.has(other)) other += "_";
    values.add(other);
  }
  const kept = Object.entries(draft.concepts).filter(([id]) => !replaced.has(id));
  const compiled = schemaFromJSON({ ...draft, concepts: { ...Object.fromEntries(kept), ...Object.fromEntries(concepts) } });
  // Studio exports the row predicates too. Reuse them only when all definitions agree.
  const existing = rows.filter(row => base.concepts.has(row.id) && !replaced.has(row.id));
  const sourcesOf = (schema: Schema, id: string) => JSON.stringify([...schema.conceptMeta(id).allSources()].sort());
  if (existing.length && (existing.length !== rows.length || compiled.fingerprint !== base.fingerprint ||
      existing.some(({ id }) => sourcesOf(base, id) !== sourcesOf(compiled, id)))) {
    throw new TypeError("Decision table disagrees with the exported row predicates.");
  }
  const schema = existing.length ? base : compiled;

  function reason(facts: FactsJSON) {
    // Row concepts are conclusions only. Prevent input from asserting or denying a decision directly.
    for (const item of Object.values(facts.individuals)) {
      for (const name of [...(item.types ?? []), ...(item.notTypes ?? [])]) {
        if (concepts.has(name)) throw new TypeError("Cannot assert a decision row: " + name);
      }
    }
    return worldFromFacts(schema, facts).reason();
  }

  function prepare(facts: FactsJSON) {
    const snapshot = reason(facts);
    return (individual: string, options: LanguageOptions = {}) => decide(snapshot, individual, options);
  }

  function evaluate(facts: FactsJSON, individual: string, options: LanguageOptions = {}) {
    return prepare(facts)(individual, options);
  }

  // The page asks about pending rows using the same snapshot as the priority decision.
  function evaluateWithSnapshot(facts: FactsJSON, individual: string, options: LanguageOptions) {
    const snapshot = reason(facts);
    return { snapshot, decision: decide(snapshot, individual, options) };
  }

  function decide(snapshot: Snapshot, individual: string, options: LanguageOptions) {
    const report = snapshot.report(individual, { ...options, concepts: [...concepts.keys()] });
    const trace = rows.map(({ id, priority, outcome }) => ({ id, priority, outcome, status: snapshot.status(individual, id) }));
    const matched = trace.filter(r => r.status === "entailed");
    const top = Math.max(...matched.map(r => r.priority));
    const winners = matched.filter(r => r.priority === top);
    const pending = trace.filter(r => r.status === "unknown" && r.priority >= top);
    const outcome = winners[0]?.outcome ?? null;
    const scope = snapshot.status(individual, subject);
    const status: DecisionStatus = scope === "refuted" ? "notApplicable" : scope === "unknown" ? "unknown" :
      pending.some(r => r.priority > top) ? "unknown" :
      winners.some(r => r.outcome !== outcome) ? "conflict" :
      pending.some(r => r.outcome !== outcome) ? "unknown" :
      !winners.length ? "noMatch" : outcome === null ? "notApplicable" : "decided";
    return { status, outcome: status === "decided" ? outcome : null, trace, report,
      selected: status === "unknown" || status === "conflict" ? [] : winners.map(r => r.id), pending: pending.map(r => r.id) };
  }

  // Examine the partitions of the typed columns, independent of other OWL restrictions.
  function diagnose(limit = 4096) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("Expected a positive diagnosis limit.");
    const issues = new Map<string, TableIssue>();
    const possible = new Set<string>();
    const dimensions = [...samples].map(([property, values]) => [property, [...values]] as const);
    const example: Record<string, PropertyScalar> = Object.create(null);
    function add(code: TableIssue["code"], ids: string[], witness = true) {
      const key = JSON.stringify([code, ...ids]);
      if (!issues.has(key)) issues.set(key, { code, rows: ids, ...(witness ? { example: { ...example } } : {}) });
    }
    const signatures = rows.map(row => JSON.stringify(dimensions.map(([name, values]) => {
      const test = row.tests.find(t => t.property === name);
      return values.map(v => !test || test.matches(v));
    })));
    const seen = new Map<string, string>();
    signatures.forEach((key, i) => {
      if (seen.has(key)) add("duplicate", [seen.get(key)!, rows[i]!.id], false);
      else seen.set(key, rows[i]!.id);
    });
    let examined = 0, truncated = false;
    function visit(index: number) {
      if (examined === limit) { truncated = true; return; }
      if (index < dimensions.length) {
        const [property, values] = dimensions[index]!;
        for (const v of values) {
          example[property] = v;
          visit(index + 1);
          if (truncated) return;
        }
        return;
      }
      examined++;
      const matches = rows.filter(r => r.tests.every(t => t.matches(example[t.property]!)));
      if (!matches.length) add("gap", []);
      const top = Math.max(...matches.map(r => r.priority));
      for (const [i, a] of matches.entries()) {
        if (a.priority === top) possible.add(a.id);
        for (const b of matches.slice(i + 1)) {
          if (a.priority === top && b.priority === top && a.outcome !== b.outcome) add("conflict", [a.id, b.id]);
          else if (a.priority === b.priority) add("overlap", [a.id, b.id]);
        }
      }
    }
    visit(0);
    if (truncated) add("truncated", [], false);
    else for (const row of rows) if (!possible.has(row.id)) add("unreachable", [row.id], false);
    return { examined, truncated, issues: [...issues.values()] };
  }
  return { schema, evaluate, evaluateWithSnapshot, diagnose, prepare, json: JSON.stringify(table, null, 2) };
}
