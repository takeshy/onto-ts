import { policyFor, type DecisionTable } from "./decision-table.ts";
import { decisionBasis, sameBasis } from "./audit.ts";
import { DataValuesFrom, ComplementOf, IntersectionOf, UnionOf } from "./axioms.ts";
import { InconsistencyError } from "./conflict.ts";
import { worldFromFacts, type FactsJSON } from "./facts-json.ts";
import { english, type LanguageOptions } from "./language.ts";
import { checkOntologyCase, extractOntologyTests, type OntologyCheck, type OntologyTestJSON } from "./okf.ts";
import { conditionTracker, neighbors } from "./suite-analysis.ts";
import type { Schema } from "./schema.ts";
import type { ClassificationStatus } from "./snapshot.ts";
import type { Axiom } from "./types.ts";

export interface SuiteOptions extends LanguageOptions { readonly coverage?: boolean; readonly basis?: boolean }

export interface ComparisonOptions extends SuiteOptions {
  readonly beforeTable?: DecisionTable;
  readonly afterTable?: DecisionTable;
}

const statuses = ["entailed", "refuted", "unknown"] as const;

export function parse(input: unknown): unknown {
  if (typeof input !== "string") return input;
  try { return JSON.parse(input); } catch { return input; }
}

/** Test cases from Markdown, a JSON string, one case or an array. */
export function casesOf(input: unknown): readonly unknown[] {
  const parsed = parse(input);
  if (Array.isArray(parsed)) return parsed;
  if (typeof parsed === "string" && !/^\s*[\[{]/.test(parsed)) return extractOntologyTests(parsed);
  return [parsed];
}

/** Coverage counts outcomes actually checked. A top-level condition counts only when
 * the facts establish or refute it for an individual checked against that concept. */
export function evaluateOntologySuite(schema: Schema, input: unknown, options: SuiteOptions = {}) {
  return runCases(schema, casesOf(input), options, block => checkOntologyCase(schema, block, options));
}

/** Interactive rechecks of serialized JSON blocks. Retain only bounded, successful
 * snapshots from the last run of this schema and language, never user-owned objects. */
export function createSuiteRunner(schema: Schema, options: SuiteOptions = {}) {
  const settings = { ...options };
  type Run = ReturnType<typeof checkOntologyCase>;
  let previous = new Map<string, Run>();
  return (blocks: readonly string[]) => {
    const next = new Map<string, Run>();
    let reused = 0, size = 0;
    const suite = runCases(schema, blocks, settings, block => {
      if (typeof block !== "string") throw new TypeError("Expected serialized JSON test blocks.");
      const cached = next.get(block) ?? previous.get(block);
      if (cached) reused++;
      const result = cached ?? checkOntologyCase(schema, block, settings);
      if (result.status === "ok" && !next.has(block) && next.size < 128 && size + block.length <= 524288) {
        next.set(block, result);
        size += block.length;
      }
      return result;
    });
    previous = next;
    return { ...suite, reused };
  };
}

function runCases(schema: Schema, inputs: readonly unknown[], options: SuiteOptions,
  check: (input: unknown) => ReturnType<typeof checkOntologyCase>) {
  const checks: (OntologyCheck & { caseNumber: number; basis?: ReturnType<typeof decisionBasis> })[] = [];
  const errors: { caseNumber: number; code: "no_expectations" | "invalid_facts" | "inconsistent"; message: string }[] = [];
  const tracker = options.coverage ? conditionTracker(schema) : null;
  const rules = new Map<string, Set<ClassificationStatus>>();
  const key = (name: string, i: number) => name + "[" + i + "]";
  if (options.coverage) for (const meta of schema.concepts.values()) {
    meta.requirements.forEach((_, i) => rules.set(key(meta.name, i), new Set()));
  }
  const missing = english(options.lang) ? "No expected classifications were provided." : "期待する判定が指定されていません。";
  if (!inputs.length) errors.push({ caseNumber: 0, code: "no_expectations", message: missing });
  inputs.forEach((block, index) => {
    const caseNumber = index + 1;
    const result = check(block);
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
    for (const c of result.checks) {
      const basis = options.basis ? decisionBasis(result.snapshot.report(c.individual, {
        concepts: [c.concept], missing: false,
      }).concepts[0]!) : undefined;
      checks.push({ caseNumber, ...c, ...(basis ? { basis } : {}) });
    }
    if (!options.coverage) return;
    const snap = result.snapshot;
    for (const { individual, concept } of result.checks) {
      tracker!.observe(snap, concept, { individual, caseNumber });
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
    ...tracker!.report(),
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
        for (const value of neighbors(bound)) {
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

type Policy = NonNullable<ReturnType<typeof policyFor>>;
type Decision = ReturnType<Policy["evaluate"]>;

function decisionSummary({ status, outcome, selected, pending }: Decision) {
  return { status, outcome, selected: [...selected].sort(), pending: [...pending].sort() };
}

function sameDecisionBasis(a: Decision, b: Decision) {
  // Only the winning tier and unanswered exceptions can determine the choice.
  // If no rule matched, keep the refutations that explain why.
  const relevant = (d: Decision) => {
    const top = Math.max(...d.trace.filter(r => r.status === "entailed").map(r => r.priority));
    const rows = d.trace.filter(r => d.status === "noMatch" || (r.status !== "refuted" && r.priority >= top));
    return new Map(rows.map(r => [r.id, r]));
  };
  const prior = relevant(a), next = relevant(b);
  if (prior.size !== next.size) return false;
  const proofs = new Map(a.report.concepts.map(c => [c.concept, decisionBasis(c)]));
  return b.report.concepts.every(c => {
    const row = next.get(c.concept);
    if (!row) return true;
    const old = prior.get(c.concept);
    return old && old.priority === row.priority && old.outcome === row.outcome && old.status === row.status &&
      sameBasis(proofs.get(c.concept)!, decisionBasis(c));
  });
}

// The original test block is a single world. Reason once per side, then compare every individual,
// including ones without a saved OWL expectation. A missing table must never silently disable CI.
function compareDecisions(before: Policy | undefined, after: Policy | undefined, cases: readonly unknown[]) {
  if (!before && !after) return undefined;
  type Summary = ReturnType<typeof decisionSummary>;
  const comparisons: { caseNumber: number; individual: string; before: Summary; after: Summary;
    changed: boolean; basisChanged: boolean }[] = [];
  const errors: { caseNumber: number; message: string }[] = [];
  if (!before || !after) errors.push({ caseNumber: 0, message: "Decision table missing from " + (!before ? "baseline" : "candidate") });
  else cases.forEach((block, index) => {
    const caseNumber = index + 1;
    try {
      const { expected, ...facts } = parse(block) as OntologyTestJSON;
      const ids = Object.keys(facts.individuals);
      if (!ids.length) throw new TypeError("No individuals to compare.");
      const oldDecision = before.prepare(facts), nextDecision = after.prepare(facts);
      for (const individual of ids) {
        const a = oldDecision(individual), b = nextDecision(individual);
        comparisons.push({ caseNumber, individual, before: decisionSummary(a), after: decisionSummary(b),
          changed: a.status !== b.status || a.outcome !== b.outcome, basisChanged: !sameDecisionBasis(a, b) });
      }
    } catch (error) {
      errors.push({ caseNumber, message: error instanceof Error ? error.message : String(error) });
    }
  });
  if (!cases.length) errors.push({ caseNumber: 0, message: "No decision cases to compare." });
  return { comparisons, errors, changed: comparisons.filter(c => c.changed).length,
    basisChanges: comparisons.filter(c => c.basisChanged).length };
}

/** Keep the original expectations fixed across revisions. Never use the new schema's
 * own test blocks as the baseline. Retain errors on each side for incompatible inputs. */
export function compareOntologySuites(before: Schema, after: Schema, input: unknown, options: ComparisonOptions = {}) {
  const cases = casesOf(input);
  const oldSuite = evaluateOntologySuite(before, cases, { ...options, basis: true });
  const newSuite = evaluateOntologySuite(after, cases, { ...options, basis: true });
  const decisions = compareDecisions(policyFor(before, options.beforeTable), policyFor(after, options.afterTable), cases);
  return { ...compareResults(oldSuite, newSuite), decisions };
}

export function compareResults(oldSuite: OntologySuiteResult, newSuite: OntologySuiteResult) {
  type Check = typeof oldSuite.checks[number];
  const key = (c: Check) => JSON.stringify([c.caseNumber, c.individual, c.concept]);
  const oldChecks = new Map(oldSuite.checks.map(c => [key(c), c]));
  const newChecks = new Map(newSuite.checks.map(c => [key(c), c]));
  const comparisons = [...new Set([...oldChecks.keys(), ...newChecks.keys()])].map(k => {
    const a = oldChecks.get(k), b = newChecks.get(k);
    const { caseNumber, individual, concept, expected } = (a ?? b)!;
    const comparable = !!a && !!b;
    const basisChanged = !!a?.basis && !!b?.basis && !sameBasis(a.basis, b.basis);
    return { caseNumber, individual, concept, expected, comparable, basisChanged, before: a?.actual ?? null, after: b?.actual ?? null,
      changed: comparable && a.actual !== b.actual, regression: comparable && a.actual === expected && b.actual !== expected,
      fixed: comparable && a.actual !== expected && b.actual === expected };
  });
  return { before: oldSuite, after: newSuite, comparisons, changed: comparisons.filter(c => c.changed).length,
    uncomparable: comparisons.filter(c => !c.comparable).length,
    basisChanges: comparisons.filter(c => c.basisChanged).length,
    regressions: comparisons.filter(c => c.regression).length, fixed: comparisons.filter(c => c.fixed).length };
}
