import { DataValuesFrom, ComplementOf, IntersectionOf, UnionOf } from "./axioms.ts";
import { InconsistencyError } from "./conflict.ts";
import { worldFromFacts, type FactsJSON } from "./facts-json.ts";
import { english, type LanguageOptions } from "./language.ts";
import { checkOntologyCase, extractOntologyTests, type OntologyCheck, type OntologyTestJSON } from "./okf.ts";
import { dateToDay } from "./property.ts";
import type { Schema } from "./schema.ts";
import type { ClassificationStatus } from "./snapshot.ts";
import type { Axiom } from "./types.ts";

export interface SuiteOptions extends LanguageOptions { readonly coverage?: boolean }

const statuses = ["entailed", "refuted", "unknown"] as const;

function parse(input: unknown): unknown {
  if (typeof input !== "string") return input;
  try { return JSON.parse(input); } catch { return input; }
}

function casesOf(input: unknown): readonly unknown[] {
  const parsed = parse(input);
  if (Array.isArray(parsed)) return parsed;
  if (typeof parsed === "string" && !/^\s*[\[{]/.test(parsed)) return extractOntologyTests(parsed);
  return [parsed];
}

/** Coverage counts outcomes actually checked. A top-level condition counts only when
 * the facts establish or refute it for an individual checked against that concept. */
export function evaluateOntologySuite(schema: Schema, input: unknown, options: SuiteOptions = {}) {
  const inputs = casesOf(input);
  const checks: (OntologyCheck & { caseNumber: number })[] = [];
  const errors: { caseNumber: number; code: "no_expectations" | "invalid_facts" | "inconsistent"; message: string }[] = [];
  const rules = new Map<string, Set<ClassificationStatus>>();
  const key = (name: string, i: number) => name + "[" + i + "]";
  if (options.coverage) for (const meta of schema.concepts.values()) {
    meta.requirements.forEach((_, i) => rules.set(key(meta.name, i), new Set()));
  }
  const missing = english(options.lang) ? "No expected classifications were provided." : "期待する判定が指定されていません。";
  if (!inputs.length) errors.push({ caseNumber: 0, code: "no_expectations", message: missing });
  inputs.forEach((block, index) => {
    const caseNumber = index + 1;
    const result = checkOntologyCase(schema, block, options);
    if (result.status !== "ok") {
      const messages = result.status === "invalid_facts" ? result.issues.map(i => i.path + " " + i.message)
        : result.conflicts.map(c => c.explanation);
      errors.push({ caseNumber, code: result.status, message: messages.join("\n") || result.status });
      return;
    }
    if (!result.checks?.length) {
      errors.push({ caseNumber, code: "no_expectations", message: missing });
      return;
    }
    checks.push(...result.checks.map(c => ({ caseNumber, ...c })));
    if (!options.coverage) return;
    const snap = result.snapshot;
    for (const { individual, concept } of result.checks) {
      schema.conceptMeta(concept).requirements.forEach((rule, i) => {
        const status = rule.satisfied(snap, individual) ? "entailed" : rule.refutation(snap, individual) ? "refuted" : "unknown";
        rules.get(key(concept, i))!.add(status);
      });
    }
  });
  const passed = checks.filter(c => c.actual === c.expected).length;
  const failed = checks.length - passed + errors.length;
  const summary = { cases: inputs.length, passed, failed, checks, errors };
  if (!options.coverage) return { ...summary, coverage: undefined };
  const concepts = [...schema.concepts.keys()];
  const metric = (all: string[], covered: Set<string>) => ({
    covered: covered.size, total: all.length, untested: all.filter(k => !covered.has(k)),
  });
  const byStatus = (status: ClassificationStatus) =>
    metric(concepts, new Set(checks.filter(c => c.actual === status).map(c => c.concept)));
  return { ...summary, coverage: {
    concepts: metric(concepts, new Set(checks.map(c => c.concept))),
    rules: metric([...rules.keys()], new Set([...rules].filter(([, seen]) => seen.has("entailed") || seen.has("refuted")).map(([k]) => k))),
    outcomes: Object.fromEntries(statuses.map(s => [s, byStatus(s)])) as Record<ClassificationStatus, ReturnType<typeof metric>>,
    ruleOutcomes: Object.fromEntries([...rules].map(([k, set]) => [k, [...set]])),
  } };
}

export type OntologySuiteResult = ReturnType<typeof evaluateOntologySuite>;

/** Candidate regression expectations reflect today's engine. Review before adopting. */
export function generateBoundaryTests(schema: Schema, options: {
  readonly concept?: string;
  readonly individual?: string;
  readonly facts?: FactsJSON;
} = {}): OntologyTestJSON[] {
  const id = options.individual ?? "example";
  const tests: OntologyTestJSON[] = [];
  const seen = new Set<string>();
  const concepts = options.concept ? [schema.conceptMeta(options.concept)] : schema.concepts.values();
  for (const meta of concepts) {
    const { expected: _expected, ...seed }: OntologyTestJSON =
      options.facts ?? { individuals: { [id]: { types: [...meta.parents] } } };
    const base = seed.individuals[id];
    if (!base) throw new RangeError("Missing seed individual " + id);
    const visit = (rule: Axiom | string): void => {
      if (typeof rule === "string") return;
      if (rule instanceof UnionOf) return rule.members.forEach(visit);
      if (rule instanceof IntersectionOf) return rule.parts.forEach(visit);
      if (rule instanceof ComplementOf) return visit(rule.target);
      if (!(rule instanceof DataValuesFrom) || rule.range.type === "string") return;
      for (const bound of Object.values(rule.range.options)) {
        const numeric = typeof bound === "string" ? dateToDay(bound)! : bound;
        for (const offset of [-1, 0, 1]) {
          const n = numeric + offset;
          if (!Number.isSafeInteger(n)) continue;
          const value = typeof bound === "string" ? new Date(n * 86400000).toISOString().slice(0, 10) : n;
          if (typeof value === "string" && dateToDay(value) !== n) continue;
          const key = JSON.stringify([meta.name, rule.prop, value]);
          if (seen.has(key)) continue;
          seen.add(key);
          const row = { ...base, values: { ...base.values, [rule.prop]: value } };
          if (row.valueSources) {
            const { [rule.prop]: removed, ...rest } = row.valueSources;
            row.valueSources = rest;
          }
          const facts = { ...seed, individuals: { ...seed.individuals, [id]: row } };
          try {
            const status = worldFromFacts(schema, facts).reason().status(id, meta.name);
            tests.push({ ...facts, expected: { [id]: { [meta.name]: status } } });
          } catch (error) {
            if (!(error instanceof InconsistencyError)) throw error;
          }
        }
      }
    };
    meta.requirements.forEach(visit);
  }
  return tests;
}
