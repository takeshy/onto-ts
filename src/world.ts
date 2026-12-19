import { InputError } from "./language.ts";
import type { Contract } from "./contract.ts";
import { FactDiff } from "./fact-diff.ts";
import type { SourceInfo } from "./fact-sources.ts";
import { mergeWorlds, type MergeOptions, type MergeResult } from "./merge.ts";
import { assertName, pairKey, sortedPair } from "./name.ts";
import { runWhatIf, type Preview } from "./preview.ts";
import { Reasoner } from "./reasoner.ts";
import { Record, type RecordSnapshotData, type SourceOption } from "./record.ts";
import { findRepairs, findRepairsFor, type RepairOptions, type RepairReport } from "./repairs.ts";
import type { Schema } from "./schema.ts";
import type { Snapshot } from "./snapshot.ts";
import { saveWorld, worldToJSON, type SerializedWorldDocument } from "./storage.ts";
import { Timeline } from "./timeline.ts";
import { runTransaction, type TransactionOptions, type TransactionResult } from "./transaction.ts";
import { worldToTurtle } from "./turtle.ts";
import type { ConceptRef } from "./types.ts";

export interface IndividualOptions {
  readonly type?: ConceptRef | readonly ConceptRef[];
  readonly source?: string | null;
}

export interface ReasonOptions {
  readonly strictMethods?: boolean;
  readonly previous?: Snapshot | null;
}

export class World {
  readonly schema: Schema;
  private readonly records = new Map<string, Record>();
  private readonly differentPairs = new Set<string>();
  private readonly identityPairKeys = new Set<string>();
  private readonly identityPairs: [string, string][] = [];
  private readonly sourceMap = new Map<string, SourceInfo>();

  constructor(schema: Schema) {
    this.schema = schema;
  }

  static fromSnapshot(snapshot: Snapshot): World {
    const world = new World(snapshot.schema);
    for (const info of snapshot.sources.values()) {
      world.source(info.id, { name: info.name, url: info.url });
    }
    for (const [id, data] of snapshot.records) {
      const rec = new Record(id, snapshot.schema, [...data.assertedTypes]);
      for (const neg of data.negativeTypes) rec.assertNotType(neg);
      for (const prop of data.closedProperties) rec.closeProperty(prop);
      for (const [prop, val] of data.props) {
        if (val !== null) rec.set(prop, val);
      }
      for (const [prop, vals] of data.negativeAssertions) {
        for (const v of vals) rec.assertNot(prop, v);
      }
      for (const [slotKey, srcs] of data.factSources.entries()) {
        for (const s of srcs) rec.factSources.add(slotKey, s);
      }
      world.records.set(id, rec);
    }
    for (const key of snapshot.differentPairs) {
      world.differentPairs.add(key);
    }
    for (const [a, b] of snapshot.assertedIdentityPairs) {
      world.assertSame(a, b);
    }
    return world;
  }

  get recordMap(): ReadonlyMap<string, Record> {
    return this.records;
  }

  get sources(): ReadonlyMap<string, SourceInfo> {
    return this.sourceMap;
  }

  get assertedIdentityPairs(): readonly (readonly [string, string])[] {
    return Object.freeze(this.identityPairs.map(([a, b]) => Object.freeze([a, b] as const)));
  }

  get differentPairKeys(): ReadonlySet<string> {
    return this.differentPairs;
  }

  source(id: string, options: { readonly name: string; readonly url?: string | null }): SourceInfo {
    const validId = assertName(id);
    const info: SourceInfo = Object.freeze({
      id: validId,
      name: options.name,
      url: options.url ?? null,
    });
    this.sourceMap.set(validId, info);
    return info;
  }

  retractSource(sourceId: string): this {
    for (const rec of this.records.values()) {
      rec.retractSource(sourceId);
    }
    return this;
  }

  individual(
    id: string,
    options: IndividualOptions = {},
    setup?: (rec: Record) => void,
  ): Record {
    if (options.source && !this.sourceMap.has(options.source)) {
      throw new InputError(`未登録の出典 :${options.source}`, `Unregistered source :${options.source}.`);
    }
    const rec = new Record(id, this.schema, options.type ?? [], options.source ?? null);
    if (setup) setup(rec);
    this.records.set(rec.id, rec);
    return rec;
  }

  has(id: string): boolean {
    return this.records.has(id);
  }

  get(id: string): Record {
    const rec = this.records.get(id);
    if (!rec) throw new RangeError(`未登録の個体 :${id}`);
    return rec;
  }

  removeIndividual(id: string): boolean {
    return this.records.delete(id);
  }

  assertNotType(id: string, concept: ConceptRef, options?: SourceOption): this {
    this.get(id).assertNotType(concept, options);
    return this;
  }

  retractNotType(id: string, concept: ConceptRef): this {
    this.get(id).retractNotType(concept);
    return this;
  }

  assertNot(id: string, prop: string, value: unknown, options?: SourceOption): this {
    this.get(id).assertNot(prop, value, options);
    return this;
  }

  retractNot(id: string, prop: string, value: unknown): this {
    this.get(id).retractNot(prop, value);
    return this;
  }

  assertDifferent(left: string, right: string): this {
    const a = assertName(left);
    const b = assertName(right);
    if (a === b) {
      throw new InputError(`同じ ID :${a} の相異性は明示できません`, `Individual :${a} cannot be declared different from itself.`);
    }
    this.differentPairs.add(pairKey(a, b));
    return this;
  }

  retractDifferent(left: string, right: string): this {
    this.differentPairs.delete(pairKey(assertName(left), assertName(right)));
    return this;
  }

  assertSame(left: string, right: string): this {
    const [a, b] = sortedPair(assertName(left), assertName(right));
    const key = pairKey(a, b);
    if (!this.identityPairKeys.has(key)) {
      this.identityPairKeys.add(key);
      this.identityPairs.push([a, b]);
    }
    return this;
  }

  retractSame(left: string, right: string): this {
    const key = pairKey(assertName(left), assertName(right));
    if (this.identityPairKeys.delete(key)) {
      const idx = this.identityPairs.findIndex(([a, b]) => pairKey(a, b) === key);
      if (idx >= 0) this.identityPairs.splice(idx, 1);
    }
    return this;
  }

  sameFacts(other: World): boolean {
    if (this.schema !== other.schema) return false;
    return this.factsSignature() === other.factsSignature();
  }

  factsSignature(): string {
    const recs = [...this.records.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, rec]) => [
        id,
        [...rec.assertedTypes].sort(),
        [...rec.negativeTypes].sort(),
        [...rec.closedProperties].sort(),
        [...rec.props.entries()].sort(([a], [b]) => a.localeCompare(b)),
        [...rec.negativeAssertions.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([p, s]) => [p, [...s].sort()]),
        [...rec.factSources.entries()].sort(([a], [b]) => a.localeCompare(b)),
      ]);
    const diffs = [...this.differentPairs].sort();
    const sames = [...this.identityPairs].sort((a, b) =>
      a[0] !== b[0] ? a[0].localeCompare(b[0]) : a[1].localeCompare(b[1]),
    );
    const srcs = [...this.sourceMap.entries()].sort(([a], [b]) => a.localeCompare(b));
    return JSON.stringify([recs, diffs, sames, srcs]);
  }

  replaceStateFrom(other: World): void {
    this.records.clear();
    for (const [id, rec] of other.records) {
      this.records.set(id, rec.clone());
    }
    this.differentPairs.clear();
    for (const key of other.differentPairs) {
      this.differentPairs.add(key);
    }
    this.identityPairKeys.clear();
    this.identityPairs.length = 0;
    for (const [a, b] of other.identityPairs) {
      this.assertSame(a, b);
    }
    this.sourceMap.clear();
    for (const [id, info] of other.sourceMap) {
      this.sourceMap.set(id, info);
    }
  }

  withTermReplacements(): World {
    const copy = this.clone();
    for (const rec of copy.records.values()) {
      for (const [prop, raw] of [...rec.props.entries()]) {
        if (raw == null) continue;
        const spec = this.schema.property(prop);
        if (!spec.vocabulary) continue;
        const vocab = this.schema.vocabulary(spec.vocabulary);
        const replaceOne = (v: unknown): unknown => {
          if (typeof v !== "string") return v;
          const repl = vocab.replacements.get(v);
          return repl ? repl.name : v;
        };
        if (Array.isArray(raw)) {
          rec.set(prop, raw.map(replaceOne));
        } else {
          rec.set(prop, replaceOne(raw));
        }
      }
    }
    return copy;
  }

  reason(options: ReasonOptions = {}): Snapshot {
    const frozenRecords = new Map<string, RecordSnapshotData>();
    for (const [id, rec] of this.records) {
      frozenRecords.set(id, rec.freezeCopy());
    }

    let incremental = false;
    let recomputedIds: string[] = [...frozenRecords.keys()];
    const prev = options.previous;
    if (prev && prev.schema === this.schema) {
      const changed: string[] = [];
      for (const [id, cur] of frozenRecords) {
        const old = prev.records.get(id);
        if (!old || recordDataSig(cur) !== recordDataSig(old)) {
          changed.push(id);
        }
      }
      for (const id of prev.records.keys()) {
        if (!frozenRecords.has(id)) changed.push(id);
      }
      if (
        changed.length < frozenRecords.size &&
        prev.differentPairs.size === this.differentPairs.size &&
        prev.assertedIdentityPairs.length === this.identityPairs.length
      ) {
        incremental = true;
        recomputedIds = changed;
      }
    }

    const snapshot = new Reasoner(
      this.schema,
      frozenRecords,
      new Set(this.differentPairs),
      Object.freeze(this.identityPairs.map(([a, b]) => Object.freeze([a, b] as const))),
      this.sourceMap,
    ).run({ incremental, recomputedIds });
    return options.strictMethods ? snapshot.checkMethodConflicts() : snapshot;
  }

  clone(): World {
    const copy = new World(this.schema);
    for (const info of this.sourceMap.values()) {
      copy.source(info.id, { name: info.name, url: info.url });
    }
    for (const [id, rec] of this.records) {
      copy.records.set(id, rec.clone());
    }
    for (const key of this.differentPairs) {
      copy.differentPairs.add(key);
    }
    for (const [a, b] of this.identityPairs) {
      copy.assertSame(a, b);
    }
    return copy;
  }

  whatIf(edit: (copy: World) => void, options?: { readonly strictMethods?: boolean }): Preview {
    return runWhatIf(this, edit, options);
  }

  transaction(options: TransactionOptions = {}, edit?: (copy: World) => void): TransactionResult {
    return runTransaction(this, options, edit);
  }

  factDiff(other: World): FactDiff {
    return new FactDiff(this, other);
  }

  merge(local: World, remote: World, options?: MergeOptions): MergeResult {
    return mergeWorlds(this, local, remote, options);
  }

  repairs(options?: RepairOptions): RepairReport {
    return findRepairs(this, options);
  }

  repairsFor(goalContract: Contract, options?: RepairOptions): RepairReport {
    return findRepairsFor(this, goalContract, options);
  }

  timeline(): Timeline {
    return new Timeline(this);
  }

  toJSON(): SerializedWorldDocument {
    return worldToJSON(this);
  }

  save(path: string): void {
    saveWorld(this, path);
  }

  toTurtle(): string {
    return worldToTurtle(this);
  }

  factsToTurtle(): string {
    return worldToTurtle(this);
  }
}

function recordDataSig(data: RecordSnapshotData): string {
  return JSON.stringify([
    [...data.assertedTypes].sort(),
    [...data.negativeTypes].sort(),
    [...data.closedProperties].sort(),
    [...data.props.entries()].sort(([a], [b]) => a.localeCompare(b)),
    [...data.negativeAssertions.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([p, s]) => [p, [...s].sort()]),
  ]);
}
