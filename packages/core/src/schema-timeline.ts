import { dateToDay } from "./property.ts";
import { evaluateFacts, type EvaluateOptions } from "./okf.ts";
import { worldFromFacts } from "./facts-json.ts";
import type { Schema } from "./schema.ts";
import type { TimePoint } from "./timeline.ts";
import type { AuditOptions } from "./audit.ts";

export interface SchemaPeriod {
  readonly validFrom: TimePoint;
  readonly validUntil?: TimePoint;
}

function time(at: TimePoint): number {
  if (typeof at === "string" && dateToDay(at.slice(0, 10)) === null) throw new RangeError("Invalid effective date: " + at);
  // Date.parse reads a date-only string as UTC but an offset-less date-time as local time.
  // Require an explicit offset so every point is compared in UTC.
  if (typeof at === "string" && at.length > 10 && !/(Z|[+-]\d{2}:?\d{2})$/i.test(at)) {
    throw new RangeError("Effective date-time needs Z or a UTC offset: " + at);
  }
  const value = at instanceof Date ? at.getTime() : Date.parse(at);
  if (!Number.isFinite(value)) throw new RangeError("Invalid effective date: " + String(at));
  return value;
}

export class SchemaTimeline {
  private readonly entries: { schema: Schema; from: number; until: number | null }[] = [];

  /** Intervals are [from, until). An omitted end follows the next revision automatically. */
  register(schema: Schema, period: SchemaPeriod): this {
    const from = time(period.validFrom);
    const until = period.validUntil === undefined ? null : time(period.validUntil);
    if (until !== null && until <= from) throw new RangeError("Expected validFrom before validUntil.");
    if (this.entries.length && this.entries[0]!.schema.prefix !== schema.prefix) {
      throw new TypeError("Schema revisions must share a namespace.");
    }
    const rows = [...this.entries, { schema, from, until }].sort((a, b) => a.from - b.from);
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1]!, next = rows[i]!;
      if (prev.from === next.from || (prev.until !== null && prev.until > next.from)) {
        throw new RangeError("Overlapping schema periods.");
      }
    }
    this.entries.splice(0, this.entries.length, ...rows);
    return this;
  }

  get versions() {
    return this.entries.map((row, i) => {
      const end = row.until ?? this.entries[i + 1]?.from;
      return { version: row.schema.version, fingerprint: row.schema.fingerprint,
        validFrom: new Date(row.from).toISOString(), validUntil: end === undefined ? null : new Date(end).toISOString() };
    });
  }

  schemaAt(at: TimePoint): Schema {
    const ms = time(at);
    const row = this.entries.findLast(e => e.from <= ms);
    if (!row || (row.until !== null && row.until <= ms)) throw new RangeError("No schema at " + new Date(ms).toISOString());
    return row.schema;
  }

  evaluate(facts: unknown, options: EvaluateOptions & { readonly at: TimePoint }) {
    const schema = this.schemaAt(options.at);
    return { ...evaluateFacts(schema, facts, options), version: schema.version, fingerprint: schema.fingerprint };
  }

  audit(facts: unknown, options: AuditOptions & { readonly at: TimePoint }) {
    return worldFromFacts(this.schemaAt(options.at), facts).reason().audit(options);
  }

  diff(facts: unknown, period: { readonly from: TimePoint; readonly to: TimePoint }) {
    const before = this.schemaAt(period.from), after = this.schemaAt(period.to);
    return before.diff(after).preview(worldFromFacts(before, facts).reason());
  }
}

export function schemaTimeline(): SchemaTimeline { return new SchemaTimeline(); }
