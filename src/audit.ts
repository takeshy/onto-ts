import type { ReportOptions } from "./report.ts";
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
    at, schema: { prefix: schema.prefix, version: schema.version, fingerprint: schema.fingerprint },
    world: snapshot.toWorld().toJSON(),
    reports: ids.map(id => snapshot.report(id, reportOptions)),
  };
}

export type AuditRecord = ReturnType<typeof auditSnapshot>;

/** Compare stored decisions to a new run. The original world is never modified. */
export function replayAudit(schema: Schema, record: AuditRecord) {
  if (record.format !== "onto/audit/1" || record.schema.fingerprint !== schema.fingerprint ||
      record.world.schemaFingerprint !== schema.fingerprint || record.schema.prefix !== schema.prefix ||
      record.world.prefix !== schema.prefix || record.schema.version !== schema.version) {
    throw new TypeError("The audit record requires its original schema.");
  }
  const snapshot = worldFromJSON(schema, { ...record.world }).reason();
  const checks = record.reports.flatMap(report => report.concepts.map(c => ({
    individual: report.individual, concept: c.concept, expected: c.status,
    actual: snapshot.status(report.individual, c.concept),
  })));
  return { matched: checks.length > 0 && checks.every(c => c.expected === c.actual), checks };
}
