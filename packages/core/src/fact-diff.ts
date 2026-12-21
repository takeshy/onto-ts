import { compactDiff, restoreCompact } from "./compact-diff.ts";
import { StaleWorldError } from "./conflict.ts";
import { readJSONFile, writeJSONFile } from "./file-io.ts";
import type { Contract } from "./contract.ts";
import type { PropertyScalar, PropertyValue } from "./property.ts";
import type { Schema } from "./schema.ts";
import type { Snapshot } from "./snapshot.ts";
import type { ValidationProfile } from "./validation.ts";
import { World } from "./world.ts";
import type { FactSources } from "./fact-sources.ts";

/** Order-independent, like World.factsSignature. */
function sourceSignature(sources: FactSources): string {
  return JSON.stringify([...sources.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export const UNSET: unique symbol = Symbol("onto.unset");

export interface RecordFactChange {
  readonly id: string;
  readonly added: boolean;
  readonly removed: boolean;
  readonly addedTypes: readonly string[];
  readonly removedTypes: readonly string[];
  readonly addedNegativeTypes: readonly string[];
  readonly removedNegativeTypes: readonly string[];
  readonly closedProperties: readonly string[];
  readonly openedProperties: readonly string[];
  readonly changedProps: Readonly<
    Record<string, readonly [PropertyValue | null | typeof UNSET, PropertyValue | null | typeof UNSET]>
  >;
}

export interface FactCitationChange {
  readonly individual: string;
  readonly kind: "type" | "neg_type" | "value" | "negative" | "closed";
  readonly name: string;
  readonly value?: PropertyScalar;
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

function changedCitations(individual: string, before?: FactSources, after?: FactSources) {
  const a = before?.entries(), b = after?.entries();
  const changes: FactCitationChange[] = [];
  for (const slot of [...new Set([...a?.keys() ?? [], ...b?.keys() ?? []])].sort()) {
    const left = a?.get(slot) ?? [], right = b?.get(slot) ?? [];
    const added = right.filter(s => !left.includes(s)), removed = left.filter(s => !right.includes(s));
    if (!added.length && !removed.length) continue;
    const [kind, name, ...tail] = slot.split("\0");
    const raw = tail.join("\0");
    const text = raw.slice(raw.indexOf(":") + 1);
    const value = raw.startsWith("number:") ? Number(text) : raw.startsWith("boolean:") ? text === "true" : text;
    changes.push(Object.freeze({ individual, kind: kind as FactCitationChange["kind"], name: name!,
      ...(tail.length ? { value } : {}), added: Object.freeze(added), removed: Object.freeze(removed) }));
  }
  return Object.freeze(changes);
}

export interface FactDiffApplyOptions {
  readonly validate?: ValidationProfile | null;
  readonly ensureContract?: Contract | null;
  readonly strictMethods?: boolean;
}

export class FactDiff {
  readonly schema: Schema;
  readonly beforeWorld: World;
  readonly afterWorld: World;
  readonly changedIds: readonly string[];
  readonly sourceChanges: readonly string[];
  private readonly changesById = new Map<string, RecordFactChange>();

  constructor(before: World, after: World) {
    if (before.schema !== after.schema) {
      throw new TypeError("同じスキーマの World 同士のみ比較できます");
    }
    this.schema = before.schema;
    this.beforeWorld = before.clone();
    this.afterWorld = after.clone();

    const allIds = new Set([...before.recordMap.keys(), ...after.recordMap.keys()]);
    const changed: string[] = [];

    for (const id of [...allIds].sort()) {
      const bRec = before.recordMap.get(id);
      const aRec = after.recordMap.get(id);

      if (!bRec && aRec) {
        const changedProps: Record<
          string,
          readonly [PropertyValue | null | typeof UNSET, PropertyValue | null | typeof UNSET]
        > = {};
        for (const [p, v] of aRec.props) {
          changedProps[p] = Object.freeze([UNSET, v] as const);
        }
        this.changesById.set(
          id,
          Object.freeze({
            id,
            added: true,
            removed: false,
            addedTypes: Object.freeze([...aRec.assertedTypes].sort()),
            removedTypes: Object.freeze([]),
            addedNegativeTypes: Object.freeze([...aRec.negativeTypes].sort()),
            removedNegativeTypes: Object.freeze([]),
            closedProperties: Object.freeze([...aRec.closedProperties].sort()),
            openedProperties: Object.freeze([]),
            changedProps: Object.freeze(changedProps),
          }),
        );
        changed.push(id);
        continue;
      }

      if (bRec && !aRec) {
        const changedProps: Record<
          string,
          readonly [PropertyValue | null | typeof UNSET, PropertyValue | null | typeof UNSET]
        > = {};
        for (const [p, v] of bRec.props) {
          changedProps[p] = Object.freeze([v, UNSET] as const);
        }
        this.changesById.set(
          id,
          Object.freeze({
            id,
            added: false,
            removed: true,
            addedTypes: Object.freeze([]),
            removedTypes: Object.freeze([...bRec.assertedTypes].sort()),
            addedNegativeTypes: Object.freeze([]),
            removedNegativeTypes: Object.freeze([...bRec.negativeTypes].sort()),
            closedProperties: Object.freeze([]),
            openedProperties: Object.freeze([...bRec.closedProperties].sort()),
            changedProps: Object.freeze(changedProps),
          }),
        );
        changed.push(id);
        continue;
      }

      if (bRec && aRec) {
        const addedTypes = [...aRec.assertedTypes].filter((t) => !bRec.assertedTypes.has(t)).sort();
        const removedTypes = [...bRec.assertedTypes].filter((t) => !aRec.assertedTypes.has(t)).sort();
        const addedNegativeTypes = [...aRec.negativeTypes]
          .filter((t) => !bRec.negativeTypes.has(t))
          .sort();
        const removedNegativeTypes = [...bRec.negativeTypes]
          .filter((t) => !aRec.negativeTypes.has(t))
          .sort();
        const closedProperties = [...aRec.closedProperties]
          .filter((p) => !bRec.closedProperties.has(p))
          .sort();
        const openedProperties = [...bRec.closedProperties]
          .filter((p) => !aRec.closedProperties.has(p))
          .sort();

        const propNames = new Set([...bRec.props.keys(), ...aRec.props.keys()]);
        const changedProps: Record<
          string,
          readonly [PropertyValue | null | typeof UNSET, PropertyValue | null | typeof UNSET]
        > = {};
        for (const p of [...propNames].sort()) {
          const bv = bRec.props.has(p) ? bRec.props.get(p)! : UNSET;
          const av = aRec.props.has(p) ? aRec.props.get(p)! : UNSET;
          if (JSON.stringify(bv) !== JSON.stringify(av)) {
            changedProps[p] = Object.freeze([bv, av] as const);
          }
        }

        const hasNegChange =
          JSON.stringify(
            [...bRec.negativeAssertions.entries()].map(([k, s]) => [k, [...s].sort()]),
          ) !==
          JSON.stringify(
            [...aRec.negativeAssertions.entries()].map(([k, s]) => [k, [...s].sort()]),
          );

        const hasChange =
          addedTypes.length > 0 ||
          removedTypes.length > 0 ||
          addedNegativeTypes.length > 0 ||
          removedNegativeTypes.length > 0 ||
          closedProperties.length > 0 ||
          openedProperties.length > 0 ||
          Object.keys(changedProps).length > 0 ||
          hasNegChange ||
          sourceSignature(bRec.factSources) !== sourceSignature(aRec.factSources);

        if (hasChange) {
          this.changesById.set(
            id,
            Object.freeze({
              id,
              added: false,
              removed: false,
              addedTypes: Object.freeze(addedTypes),
              removedTypes: Object.freeze(removedTypes),
              addedNegativeTypes: Object.freeze(addedNegativeTypes),
              removedNegativeTypes: Object.freeze(removedNegativeTypes),
              closedProperties: Object.freeze(closedProperties),
              openedProperties: Object.freeze(openedProperties),
              changedProps: Object.freeze(changedProps),
            }),
          );
          changed.push(id);
        }
      }
    }

    const srcChanges = new Set<string>();
    for (const [id, info] of after.sources) {
      const old = before.sources.get(id);
      if (!old || old.name !== info.name || old.url !== info.url) srcChanges.add(id);
    }
    for (const id of before.sources.keys()) {
      if (!after.sources.has(id)) srcChanges.add(id);
    }
    this.sourceChanges = Object.freeze([...srcChanges].sort());
    this.changedIds = Object.freeze(changed);
    Object.freeze(this);
  }

  get(id: string): RecordFactChange | undefined {
    return this.changesById.get(id);
  }

  /** Added and removed source IDs on each fact, separate from source catalog changes. */
  citationChanges(id?: string): readonly FactCitationChange[] {
    const changes = (key: string) => changedCitations(key,
      this.beforeWorld.has(key) ? this.beforeWorld.get(key).factSources : undefined,
      this.afterWorld.has(key) ? this.afterWorld.get(key).factSources : undefined);
    return id === undefined ? Object.freeze(this.changedIds.flatMap(changes)) : changes(id);
  }

  get empty(): boolean {
    return this.beforeWorld.sameFacts(this.afterWorld);
  }

  reverse(): FactDiff {
    return new FactDiff(this.afterWorld, this.beforeWorld);
  }

  explain(): string {
    if (this.empty) return "明示事実に差分はありません。";
    const lines: string[] = [];
    for (const id of this.changedIds) {
      const c = this.changesById.get(id)!;
      if (c.added) {
        lines.push(`+ :${id} を追加`);
      } else if (c.removed) {
        lines.push(`- :${id} を削除`);
      } else {
        const parts: string[] = [];
        if (c.addedTypes.length > 0) parts.push(`型追加: ${c.addedTypes.join(", ")}`);
        if (c.removedTypes.length > 0) parts.push(`型削除: ${c.removedTypes.join(", ")}`);
        if (Object.keys(c.changedProps).length > 0) {
          parts.push(`プロパティ変更: ${Object.keys(c.changedProps).join(", ")}`);
        }
        if (c.closedProperties.length > 0) parts.push(`閉鎖: ${c.closedProperties.join(", ")}`);
        if (c.openedProperties.length > 0) parts.push(`閉鎖解除: ${c.openedProperties.join(", ")}`);
        for (const change of this.citationChanges(id)) {
          const refs = [...change.removed.map(s => "-" + s), ...change.added.map(s => "+" + s)];
          parts.push("出典 " + change.name + ": " + refs.join(", "));
        }
        lines.push(`~ :${id} (${parts.join("; ")})`);
      }
    }
    return lines.join("\n");
  }

  applyTo(world: World, options: FactDiffApplyOptions = {}): Snapshot {
    if (!world.sameFacts(this.beforeWorld)) {
      throw new StaleWorldError();
    }
    const candidate = this.afterWorld.clone();
    const snap = candidate.reason({ strictMethods: options.strictMethods ?? false });
    if (options.validate) {
      const violations = options.validate.validate(snap);
      if (violations.length > 0) {
        throw new Error(violations.map((v) => v.message).join("\n"));
      }
    }
    if (options.ensureContract) {
      const violations = options.ensureContract.validate(snap);
      if (violations.length > 0) {
        throw new Error(violations.map((v) => v.message).join("\n"));
      }
    }
    world.replaceStateFrom(candidate);
    return snap;
  }

  toJSON(options: { readonly compact?: boolean } = {}): unknown {
    if (options.compact) return compactDiff(this.beforeWorld, this.afterWorld);
    return {
      format: "onto/fact-diff/1",
      schemaFingerprint: this.schema.fingerprint,
      before: serializeWorldRaw(this.beforeWorld),
      after: serializeWorldRaw(this.afterWorld),
    };
  }

  save(path: string, options: { readonly compact?: boolean } = {}): void {
    writeJSONFile(path, this.toJSON(options));
  }

  static load(schema: Schema, path: string, options: { readonly base?: World | null } = {}): FactDiff {
    const raw = readJSONFile(path);
    return FactDiff.fromJSON(schema, raw, options);
  }

  static fromJSON(
    schema: Schema,
    raw: Record<string, unknown>,
    options: { readonly base?: World | null } = {},
  ): FactDiff {
    const format = raw["format"];
    if (raw.schemaFingerprint !== undefined && raw.schemaFingerprint !== schema.fingerprint) {
      throw new TypeError("Schema fingerprint does not match this fact diff.");
    }
    if (format === "onto/fact-diff/3") {
      if (!options.base || options.base.schema !== schema) throw new TypeError("Expected a base world of this schema.");
      return new FactDiff(options.base, restoreCompact(options.base, raw));
    }
    if (format === "onto/fact-diff/1") {
      const before = deserializeWorldRaw(schema, raw["before"] as SerializedWorldRaw);
      const after = deserializeWorldRaw(schema, raw["after"] as SerializedWorldRaw);
      return new FactDiff(before, after);
    }
    if (format === "onto/fact-diff/2") {
      if (!options.base) {
        throw new TypeError("軽量版 fact-diff の復元には base World が必要です");
      }
      if (options.base.factsSignature() !== raw["beforeSignature"]) {
        throw new StaleWorldError("base World が保存時の状態と一致しません。");
      }
      const after = deserializeWorldRaw(schema, raw["after"] as SerializedWorldRaw);
      return new FactDiff(options.base, after);
    }
    throw new TypeError(`未対応の fact-diff 形式です: ${String(format)}`);
  }
}

export interface SerializedWorldRaw {
  readonly sources: readonly { readonly id: string; readonly name: string; readonly url: string | null }[];
  readonly records: readonly {
    readonly id: string;
    readonly types: readonly string[];
    readonly negativeTypes: readonly string[];
    readonly closed: readonly string[];
    readonly props: Readonly<Record<string, PropertyValue | null>>;
    readonly negative: Readonly<Record<string, readonly (string | number | boolean)[]>>;
    readonly factSources: Readonly<Record<string, readonly string[]>>;
  }[];
  readonly different: readonly (readonly [string, string])[];
  readonly same: readonly (readonly [string, string])[];
}

export function serializeWorldRaw(world: World): SerializedWorldRaw {
  const sources = [...world.sources.values()].map((s) => ({
    id: s.id,
    name: s.name,
    url: s.url,
  }));
  const records = [...world.recordMap.values()].map((rec) => {
    const props: Record<string, PropertyValue | null> = {};
    for (const [k, v] of rec.props) props[k] = v;
    const negative: Record<string, readonly (string | number | boolean)[]> = {};
    for (const [k, s] of rec.negativeAssertions) negative[k] = [...s];
    const factSources: Record<string, readonly string[]> = {};
    for (const [k, v] of rec.factSources.entries()) factSources[k] = v;
    return {
      id: rec.id,
      types: [...rec.assertedTypes].sort(),
      negativeTypes: [...rec.negativeTypes].sort(),
      closed: [...rec.closedProperties].sort(),
      props,
      negative,
      factSources,
    };
  });
  const different = [...world.differentPairKeys]
    .sort()
    .map((k) => k.split("\0") as [string, string]);
  const same = world.assertedIdentityPairs.map(([a, b]) => [a, b] as const);
  return { sources, records, different, same };
}

export function deserializeWorldRaw(schema: Schema, raw: SerializedWorldRaw): World {
  const world = new World(schema);
  for (const s of raw.sources ?? []) {
    world.source(s.id, { name: s.name, url: s.url });
  }
  for (const r of raw.records ?? []) {
    const rec = world.individual(r.id, { type: r.types });
    for (const nt of r.negativeTypes ?? []) rec.assertNotType(nt);
    for (const c of r.closed ?? []) rec.closeProperty(c);
    for (const [k, v] of Object.entries(r.props ?? {})) {
      rec.set(k, v);
    }
    for (const [k, vals] of Object.entries(r.negative ?? {})) {
      for (const v of vals) rec.assertNot(k, v);
    }
    for (const [slot, srcs] of Object.entries(r.factSources ?? {})) {
      for (const s of srcs) rec.factSources.add(slot, s);
    }
  }
  for (const [a, b] of raw.different ?? []) {
    world.assertDifferent(a, b);
  }
  for (const [a, b] of raw.same ?? []) {
    world.assertSame(a, b);
  }
  return world;
}
