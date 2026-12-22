import type { Schema } from "./schema.ts";
import { compareOntologySuites, evaluateOntologySuite, type ComparisonOptions } from "./test-suite.ts";

export interface RevisionOptions extends ComparisonOptions {
  readonly candidateTests?: unknown;
  readonly failOnBasisChange?: boolean;
}

/** Replay the original expectations even if a candidate deleted or rewrote its own tests. */
export function checkOntologyRevision(before: Schema, after: Schema, tests: unknown, options: RevisionOptions = {}) {
  const settings = { ...options, coverage: true };
  const comparison = compareOntologySuites(before, after, tests, settings);
  const original = comparison.before;
  const candidate = options.candidateTests === undefined ? comparison.after :
    evaluateOntologySuite(after, options.candidateTests, settings);
  const diff = before.diff(after);
  const { storageCompatible, removedProperties, removedConcepts, removedVocabularies, removedTerms, changedProperties, changedCalculations } = diff;
  const tightened = changedProperties.filter(key => {
    const prev = before.property(key), next = after.property(key);
    return !prev.functional && prev.multiple !== false && (next.functional || next.multiple === false);
  });
  const compatible = storageCompatible && !tightened.length;
  const coverageDrops = [];
  const metrics = (coverage: NonNullable<typeof original.coverage>) => ({
    concepts: coverage.concepts, rules: coverage.rules, conditions: coverage.conditions, mcdc: coverage.mcdc,
    ...coverage.outcomes,
  });
  const oldMetrics = metrics(original.coverage!), newMetrics = metrics(candidate.coverage!);
  for (const metric of Object.keys(oldMetrics) as (keyof typeof oldMetrics)[]) {
    const a = oldMetrics[metric], b = newMetrics[metric];
    if (a.total && (b.total ? b.covered * a.total < a.covered * b.total : a.covered > 0)) {
      coverageDrops.push({ metric, before: { covered: a.covered, total: a.total }, after: { covered: b.covered, total: b.total } });
    }
  }
  const failures = [];
  if (!compatible) failures.push("incompatible");
  if (original.errors.length || comparison.after.errors.length || comparison.uncomparable) failures.push("uncomparable");
  if (comparison.decisions?.errors.length) failures.push("decision_unavailable");
  if (comparison.decisions?.changed) failures.push("decision_change");
  if (comparison.regressions) failures.push("regression");
  if (candidate.failed) failures.push("failed_tests");
  if (coverageDrops.length) failures.push("coverage_drop");
  if (options.failOnBasisChange && (comparison.basisChanges || comparison.decisions?.basisChanges)) failures.push("basis_change");
  return { ok: !failures.length, failures, coverageDrops,
    compatibility: { compatible, storageCompatible, removedConcepts, removedProperties, removedVocabularies, removedTerms, changedProperties, tightened, changedCalculations },
    comparison, ...(candidate === comparison.after ? {} : { candidate }) };
}
