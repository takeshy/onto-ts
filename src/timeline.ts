import type { Contract, ContractViolation } from "./contract.ts";
import { SnapshotDiff } from "./diff.ts";
import { readJSONFile, writeJSONFile } from "./file-io.ts";
import { deserializeWorldRaw, serializeWorldRaw, type SerializedWorldRaw } from "./fact-diff.ts";
import type { SourceInfo } from "./fact-sources.ts";
import type { PropertyScalar, PropertyValue } from "./property.ts";
import type { Schema } from "./schema.ts";
import type { ClassificationStatus, Snapshot } from "./snapshot.ts";
import { conceptName, type ConceptRef } from "./types.ts";
import type { ValidationProfile, ValidationViolation } from "./validation.ts";
import { timelineToTurtle, worldToTurtle } from "./turtle.ts";
import type { World } from "./world.ts";

export type TimePoint = Date | string;

export interface TimeSpanOptions {
  readonly validFrom?: TimePoint | null;
  readonly validUntil?: TimePoint | null;
  readonly source?: string | null;
}

export interface TimelineFact {
  readonly id: string;
  readonly kind: "type" | "not_type" | "value" | "negative";
  readonly target: string;
  readonly value?: PropertyValue | null | undefined;
  readonly closed?: boolean | undefined;
  readonly validFrom: number | null;
  readonly validUntil: number | null;
  readonly source: string | null;
}

export interface TimelineInterval {
  readonly from: Date;
  readonly until: Date;
}

export interface TimelineDiffEvent {
  readonly at: Date;
  readonly diff: SnapshotDiff;
}

export interface TimelineValidationResult {
  readonly valid: boolean;
  readonly firstFailure: {
    readonly at: Date;
    readonly contractViolations: readonly ContractViolation[];
    readonly validationViolations: readonly ValidationViolation[];
  } | null;
}

function toTimestamp(t: TimePoint | null | undefined): number | null {
  if (t === null || t === undefined) return null;
  const ms = t instanceof Date ? t.getTime() : Date.parse(t);
  if (Number.isNaN(ms)) {
    throw new TypeError(`不正な日時です: ${String(t)}`);
  }
  return ms;
}

function isFactActive(fact: TimelineFact, atMs: number): boolean {
  if (fact.validFrom !== null && atMs < fact.validFrom) return false;
  if (fact.validUntil !== null && atMs >= fact.validUntil) return false;
  return true;
}

export class Timeline {
  readonly baseWorld: World;
  private readonly factList: TimelineFact[] = [];

  constructor(baseWorld: World) {
    this.baseWorld = baseWorld.clone();
  }

  get schema(): Schema {
    return this.baseWorld.schema;
  }

  get facts(): readonly TimelineFact[] {
    return Object.freeze([...this.factList]);
  }

  get sources(): ReadonlyMap<string, SourceInfo> {
    return this.baseWorld.sources;
  }

  source(id: string, options: { readonly name: string; readonly url?: string | null }): SourceInfo {
    return this.baseWorld.source(id, options);
  }

  assertType(id: string, concept: ConceptRef, options: TimeSpanOptions = {}): TimelineFact {
    const name = conceptName(concept);
    this.schema.conceptMeta(name);
    const fact: TimelineFact = Object.freeze({
      id,
      kind: "type",
      target: name,
      validFrom: toTimestamp(options.validFrom),
      validUntil: toTimestamp(options.validUntil),
      source: options.source ?? null,
    });
    this.factList.push(fact);
    return fact;
  }

  assertNotType(id: string, concept: ConceptRef, options: TimeSpanOptions = {}): TimelineFact {
    const name = conceptName(concept);
    this.schema.conceptMeta(name);
    const fact: TimelineFact = Object.freeze({
      id,
      kind: "not_type",
      target: name,
      validFrom: toTimestamp(options.validFrom),
      validUntil: toTimestamp(options.validUntil),
      source: options.source ?? null,
    });
    this.factList.push(fact);
    return fact;
  }

  assertNot(
    id: string,
    prop: string,
    rawValue: unknown,
    options: TimeSpanOptions = {},
  ): TimelineFact {
    const val = this.schema.property(prop).normalizeOne(rawValue);
    const fact: TimelineFact = Object.freeze({
      id,
      kind: "negative",
      target: prop,
      value: val,
      validFrom: toTimestamp(options.validFrom),
      validUntil: toTimestamp(options.validUntil),
      source: options.source ?? null,
    });
    this.factList.push(fact);
    return fact;
  }

  set(
    id: string,
    prop: string,
    rawValue: unknown,
    options: TimeSpanOptions & { readonly closed?: boolean } = {},
  ): TimelineFact {
    const val = this.schema.property(prop).normalize(rawValue);
    const fact: TimelineFact = Object.freeze({
      id,
      kind: "value",
      target: prop,
      value: val,
      closed: options.closed ?? false,
      validFrom: toTimestamp(options.validFrom),
      validUntil: toTimestamp(options.validUntil),
      source: options.source ?? null,
    });
    this.factList.push(fact);
    return fact;
  }

  remove(fact: TimelineFact): boolean {
    const idx = this.factList.indexOf(fact);
    if (idx < 0) return false;
    this.factList.splice(idx, 1);
    return true;
  }

  retractSource(sourceId: string): this {
    this.baseWorld.retractSource(sourceId);
    for (let i = this.factList.length - 1; i >= 0; i--) {
      if (this.factList[i]!.source === sourceId) {
        this.factList.splice(i, 1);
      }
    }
    return this;
  }

  withoutSource(sourceId: string): Timeline {
    const copy = this.clone();
    copy.retractSource(sourceId);
    return copy;
  }

  activeFacts(at: TimePoint): readonly TimelineFact[] {
    const ms = toTimestamp(at)!;
    return Object.freeze(this.factList.filter((f) => isFactActive(f, ms)));
  }

  worldAt(at: TimePoint): World {
    const world = this.baseWorld.clone();
    for (const fact of this.activeFacts(at)) {
      const rec = world.has(fact.id) ? world.get(fact.id) : world.individual(fact.id);
      const srcOpt = fact.source ? { source: fact.source } : {};
      switch (fact.kind) {
        case "type":
          rec.assertType(fact.target, srcOpt);
          break;
        case "not_type":
          rec.assertNotType(fact.target, srcOpt);
          break;
        case "negative":
          rec.assertNot(fact.target, fact.value as PropertyScalar, srcOpt);
          break;
        case "value":
          if (fact.value !== undefined) {
            rec.set(fact.target, fact.value, srcOpt);
          }
          if (fact.closed) {
            rec.closeProperty(fact.target, srcOpt);
          }
          break;
      }
    }
    return world;
  }

  reason(options: {
    readonly at: TimePoint;
    readonly previous?: Snapshot | null;
    readonly strictMethods?: boolean;
  }): Snapshot {
    return this.worldAt(options.at).reason({
      previous: options.previous ?? null,
      strictMethods: options.strictMethods ?? false,
    });
  }

  private changePointsBetween(fromMs: number, toMs: number): number[] {
    const pts = new Set<number>([fromMs]);
    for (const fact of this.factList) {
      if (fact.validFrom !== null && fact.validFrom > fromMs && fact.validFrom <= toMs) {
        pts.add(fact.validFrom);
      }
      if (fact.validUntil !== null && fact.validUntil > fromMs && fact.validUntil <= toMs) {
        pts.add(fact.validUntil);
      }
    }
    return [...pts].sort((a, b) => a - b);
  }

  diff(options: {
    readonly from: TimePoint;
    readonly to: TimePoint;
  }): { readonly events: readonly TimelineDiffEvent[] } {
    const fromMs = toTimestamp(options.from)!;
    const toMs = toTimestamp(options.to)!;
    const points = this.changePointsBetween(fromMs, toMs);
    const events: TimelineDiffEvent[] = [];
    let prevSnap = this.reason({ at: new Date(points[0]!) });

    for (let i = 1; i < points.length; i++) {
      const at = new Date(points[i]!);
      const curSnap = this.reason({ at, previous: prevSnap });
      const d = new SnapshotDiff(prevSnap, curSnap);
      if (!d.empty) {
        events.push(Object.freeze({ at, diff: d }));
      }
      prevSnap = curSnap;
    }

    return Object.freeze({ events: Object.freeze(events) });
  }

  validate(
    contract: Contract,
    options: {
      readonly during: readonly [TimePoint, TimePoint];
      readonly validate?: ValidationProfile | null;
      readonly strictMethods?: boolean;
    },
  ): TimelineValidationResult {
    const fromMs = toTimestamp(options.during[0])!;
    const toMs = toTimestamp(options.during[1])!;
    const points = this.changePointsBetween(fromMs, toMs);
    let prevSnap: Snapshot | null = null;

    for (const ms of points) {
      if (ms === toMs && points.length > 1) break;
      const at = new Date(ms);
      const snap = this.reason({
        at,
        previous: prevSnap,
        strictMethods: options.strictMethods ?? false,
      });
      prevSnap = snap;
      const cv = contract.validate(snap);
      const vv = options.validate ? options.validate.validate(snap) : [];
      if (cv.length > 0 || vv.length > 0) {
        return Object.freeze({
          valid: false,
          firstFailure: Object.freeze({
            at,
            contractViolations: cv,
            validationViolations: vv,
          }),
        });
      }
    }

    return Object.freeze({ valid: true, firstFailure: null });
  }

  intervals(
    id: string,
    options: {
      readonly type?: ConceptRef;
      readonly status?: ClassificationStatus;
      readonly respondsTo?: string;
      readonly providedBy?: ConceptRef | null;
      readonly during: readonly [TimePoint, TimePoint];
    },
  ): readonly TimelineInterval[] {
    const fromMs = toTimestamp(options.during[0])!;
    const toMs = toTimestamp(options.during[1])!;
    const points = this.changePointsBetween(fromMs, toMs);
    if (points[points.length - 1] !== toMs) points.push(toMs);

    const targetType = options.type ? conceptName(options.type) : null;
    const expectedStatus = options.status ?? "entailed";
    const expectedProvider = options.providedBy ? conceptName(options.providedBy) : null;

    const out: TimelineInterval[] = [];
    let currentStart: number | null = null;

    for (let i = 0; i < points.length - 1; i++) {
      const segStart = points[i]!;
      const segEnd = points[i + 1]!;
      const snap = this.reason({ at: new Date(segStart) });

      let matches = false;
      if (snap.hasRecord(id)) {
        if (targetType) {
          matches = snap.status(id, targetType) === expectedStatus;
        } else if (options.respondsTo) {
          const providers = snap.methodProviders(id, options.respondsTo);
          matches =
            providers.length > 0 &&
            (expectedProvider === null || providers[0] === expectedProvider);
        }
      }

      if (matches) {
        if (currentStart === null) currentStart = segStart;
      } else if (currentStart !== null) {
        out.push(Object.freeze({ from: new Date(currentStart), until: new Date(segStart) }));
        currentStart = null;
      }

      if (i === points.length - 2 && currentStart !== null) {
        out.push(Object.freeze({ from: new Date(currentStart), until: new Date(segEnd) }));
      }
    }

    return Object.freeze(out);
  }

  clone(): Timeline {
    const copy = new Timeline(this.baseWorld);
    for (const f of this.factList) copy.factList.push(f);
    return copy;
  }

  toJSON(): unknown {
    return {
      format: "onto/timeline/1",
      schemaFingerprint: this.schema.fingerprint,
      base: serializeWorldRaw(this.baseWorld),
      facts: this.factList.map((f) => ({
        ...f,
        validFrom: f.validFrom !== null ? new Date(f.validFrom).toISOString() : null,
        validUntil: f.validUntil !== null ? new Date(f.validUntil).toISOString() : null,
      })),
    };
  }

  save(path: string): void {
    writeJSONFile(path, this.toJSON());
  }

  toTurtle(options?: { readonly at?: TimePoint }): string {
    return timelineToTurtle(this, options);
  }

  factsToTurtle(options: { readonly at: TimePoint }): string {
    return worldToTurtle(this.worldAt(options.at));
  }

  static load(schema: Schema, path: string): Timeline {
    const raw = readJSONFile(path);
    return Timeline.fromJSON(schema, raw);
  }

  static fromJSON(schema: Schema, raw: Record<string, unknown>): Timeline {
    if (raw["format"] !== "onto/timeline/1") {
      throw new TypeError(`未対応の timeline 形式です: ${String(raw["format"])}`);
    }
    const base = deserializeWorldRaw(schema, raw["base"] as SerializedWorldRaw);
    const tl = new Timeline(base);
    const facts = raw["facts"] as readonly Record<string, unknown>[];
    for (const f of facts ?? []) {
      tl.factList.push(
        Object.freeze({
          id: String(f["id"]),
          kind: f["kind"] as TimelineFact["kind"],
          target: String(f["target"]),
          value: f["value"] as PropertyValue | null | undefined,
          closed: Boolean(f["closed"]),
          validFrom: toTimestamp(f["validFrom"] as string | null | undefined),
          validUntil: toTimestamp(f["validUntil"] as string | null | undefined),
          source: (f["source"] as string | null | undefined) ?? null,
        }),
      );
    }
    return tl;
  }
}
