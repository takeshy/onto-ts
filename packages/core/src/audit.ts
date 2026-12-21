import type { ConceptReport, ReportOptions } from "./report.ts";
import type { Schema } from "./schema.ts";
import type { Snapshot } from "./snapshot.ts";
import { worldFromJSON } from "./storage.ts";

export interface AuditOptions extends ReportOptions {
  readonly at?: string | Date;
  readonly individuals?: readonly string[];
}

/** Self-contained facts and decision evidence for replay with the original schema. */
export function auditSnapshot(snapshot: Snapshot, options: AuditOptions = {}) {
  const { schema } = snapshot;
  const at = new Date(options.at ?? Date.now()).toISOString();
  const ids = options.individuals ?? [...snapshot.records.keys()];
  const reportOptions = { ...options, evidence: true };
  return {
    format: "onto/audit/1" as const,
    at, ...(options.lang ? { lang: options.lang } : {}), schema: { prefix: schema.prefix, version: schema.version, fingerprint: schema.fingerprint },
    world: snapshot.toWorld().toJSON(),
    reports: ids.map(id => snapshot.report(id, reportOptions)),
  };
}

export type AuditRecord = ReturnType<typeof auditSnapshot>;

// Ignore presentation and traversal order. Keep rule operands, proof structure and full source metadata.
export function decisionBasis(report: ConceptReport) {
  return { evidence: report.evidence, citations: report.citations, factSources: report.factSources ?? [] };
}

export function sameBasis(a: ReturnType<typeof decisionBasis>, b: ReturnType<typeof decisionBasis>) {
  function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical).sort((x, y) => {
      const left = JSON.stringify(x), right = JSON.stringify(y);
      return left < right ? -1 : left > right ? 1 : 0;
    });
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
      .sort(([x], [y]) => x < y ? -1 : x > y ? 1 : 0).map(([k, v]) => [k, canonical(v)]));
    return value;
  }
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** Compare stored decisions to a new run. The original world is never modified. */
export function replayAudit(schema: Schema, record: AuditRecord) {
  if (record.format !== "onto/audit/1" || record.schema.fingerprint !== schema.fingerprint ||
      record.world.schemaFingerprint !== schema.fingerprint || record.schema.prefix !== schema.prefix ||
      record.world.prefix !== schema.prefix || record.schema.version !== schema.version) {
    throw new TypeError("The audit record requires its original schema.");
  }
  const snapshot = worldFromJSON(schema, { ...record.world }).reason();
  const checks = record.reports.flatMap(report => report.concepts.map(c => {
    const rerun = (lang: string) => snapshot.report(report.individual, { concepts: [c.concept], lang, missing: false }).concepts[0]!;
    const actual = rerun(record.lang ?? "en");
    // Early onto/audit/1 records could store a Japanese proof without recording the locale.
    const basisChanged = !sameBasis(decisionBasis(c), decisionBasis(actual)) &&
      (!!record.lang || !sameBasis(decisionBasis(c), decisionBasis(rerun("ja"))));
    return { individual: report.individual, concept: c.concept, expected: c.status, actual: actual.status, basisChanged };
  }));
  return { matched: checks.length > 0 && checks.every(c => c.expected === c.actual && !c.basisChanged), checks };
}
