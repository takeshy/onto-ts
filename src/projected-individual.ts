import type { PropertyScalar } from "./property.ts";
import type { RecordSnapshotData } from "./record.ts";
import type { Schema } from "./schema.ts";
import { conceptName, type ConceptRef } from "./types.ts";

export interface SnapshotResolver {
  readonly schema: Schema;
  propertyValues(id: string, prop: string): readonly PropertyScalar[];
  resolve(value: PropertyScalar): unknown;
}

export class MethodResolution {
  readonly providers: Readonly<Record<string, readonly string[]>>;
  readonly owners: Readonly<Record<string, string>>;
  readonly conflicts: Readonly<Record<string, readonly string[]>>;

  constructor(allTypes: readonly string[], schema: Schema) {
    // Same priority order as Ruby Onto: more specific concepts before parents.
    const parentSet = new Set<string>();
    for (const type of allTypes) {
      for (const p of schema.conceptMeta(type).parents) {
        parentSet.add(p);
      }
    }
    const leaves = allTypes.filter((t) => !parentSet.has(t)).sort();
    const parents = allTypes.filter((t) => parentSet.has(t)).sort();
    const order = [...leaves, ...parents];

    const providers: Record<string, string[]> = {};
    for (const type of order) {
      const meta = schema.conceptMeta(type);
      for (const name of Object.keys(meta.methods)) {
        (providers[name] ??= []).push(type);
      }
      for (const prop of meta.propertyReaders) {
        if (!(prop in meta.methods)) {
          (providers[prop] ??= []).push(type);
        }
      }
    }

    const frozenProviders: Record<string, readonly string[]> = {};
    const owners: Record<string, string> = {};
    const conflicts: Record<string, readonly string[]> = {};

    for (const name of Object.keys(providers).sort()) {
      const list = [...new Set(providers[name]!)];
      frozenProviders[name] = Object.freeze(list);
      owners[name] = list[0]!;

      if (list.length > 1) {
        const remaining = list.filter(
          (type) =>
            !list.some((other) => other !== type && schema.ancestorsOf(other).has(type)),
        );
        const allReaders = remaining.every((type) =>
          schema.conceptMeta(type).isPropertyReader(name),
        );
        if (remaining.length > 1 && !allReaders) {
          conflicts[name] = Object.freeze(remaining);
        }
      }
    }

    this.providers = Object.freeze(frozenProviders);
    this.owners = Object.freeze(owners);
    this.conflicts = Object.freeze(conflicts);
    Object.freeze(this);
  }
}

export class ProjectedIndividual {
  readonly id: string;
  readonly assertedTypes: readonly string[];
  readonly inferredTypes: readonly string[];
  readonly allTypes: readonly string[];

  private readonly snapshot: SnapshotResolver;

  constructor(
    record: RecordSnapshotData,
    allTypesSet: ReadonlySet<string>,
    snapshot: SnapshotResolver,
  ) {
    this.id = record.id;
    this.snapshot = snapshot;
    this.assertedTypes = Object.freeze([...record.assertedTypes].sort());
    this.allTypes = Object.freeze([...allTypesSet].sort());
    this.inferredTypes = Object.freeze(
      this.allTypes.filter((t) => !record.assertedTypes.has(t)),
    );

    const resolution = new MethodResolution(this.allTypes, snapshot.schema);

    // Attach concept methods & property getters onto the projected individual.
    for (const [name, ownerType] of Object.entries(resolution.owners)) {
      const meta = snapshot.schema.conceptMeta(ownerType);
      const fn = meta.methods[name];
      if (fn) {
        Object.defineProperty(this, name, {
          value: fn,
          enumerable: true,
          configurable: false,
          writable: false,
        });
      } else if (meta.propertyReaders.has(name)) {
        Object.defineProperty(this, name, {
          get: () => this.get(name),
          enumerable: true,
          configurable: false,
        });
      }
    }

    Object.freeze(this);
  }

  get(prop: string): unknown {
    const spec = this.snapshot.schema.property(prop);
    const values = this.snapshot.propertyValues(this.id, prop);
    if (spec.multiple === false) {
      const first = values[0];
      if (first === undefined) return undefined;
      return spec.isObject() ? this.snapshot.resolve(first) : first;
    }
    const resolved = values.map((v) =>
      spec.isObject() ? this.snapshot.resolve(v) : v,
    );
    return Object.freeze(resolved);
  }

  hasType(concept: ConceptRef): boolean {
    return this.allTypes.includes(conceptName(concept));
  }
}
