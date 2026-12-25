import {
  FactSources,
  closedSlotKey,
  negTypeSlotKey,
  negativeSlotKey,
  typeSlotKey,
  valueSlotKey,
} from "./fact-sources.ts";
import { assertName } from "./name.ts";
import type { PropertyScalar, PropertyValue } from "./property.ts";
import { conceptName, type ConceptRef, type SchemaLike } from "./types.ts";

export interface SourceOption {
  readonly source?: string | null;
}

export interface RecordSnapshotData {
  readonly id: string;
  readonly assertedTypes: ReadonlySet<string>;
  readonly negativeTypes: ReadonlySet<string>;
  readonly closedProperties: ReadonlySet<string>;
  readonly props: ReadonlyMap<string, PropertyValue | null>;
  readonly negativeAssertions: ReadonlyMap<string, ReadonlySet<PropertyScalar>>;
  readonly factSources: FactSources;
}

export class Record {
  readonly id: string;
  private readonly schema: SchemaLike;
  private _assertedTypes: Set<string>;
  private _negativeTypes: Set<string>;
  private _closedProperties: Set<string>;
  private _props: Map<string, PropertyValue | null>;
  private _negativeAssertions: Map<string, Set<PropertyScalar>>;
  private _factSources: FactSources;

  constructor(
    id: string,
    schema: SchemaLike,
    assertedTypes: ConceptRef | readonly ConceptRef[] = [],
    source?: string | null,
  ) {
    this.id = assertName(id);
    this.schema = schema;
    const list = Array.isArray(assertedTypes)
      ? assertedTypes
      : [assertedTypes as ConceptRef];
    this._assertedTypes = new Set<string>();
    this._factSources = new FactSources();
    for (const t of list) {
      const name = conceptName(t);
      schema.ancestorsOf(name);
      this._assertedTypes.add(name);
      if (source) this._factSources.add(typeSlotKey(name), source);
    }
    this._negativeTypes = new Set();
    this._closedProperties = new Set();
    this._props = new Map();
    this._negativeAssertions = new Map();
  }

  get assertedTypes(): ReadonlySet<string> {
    return this._assertedTypes;
  }

  get negativeTypes(): ReadonlySet<string> {
    return this._negativeTypes;
  }

  get closedProperties(): ReadonlySet<string> {
    return this._closedProperties;
  }

  get props(): ReadonlyMap<string, PropertyValue | null> {
    return this._props;
  }

  get negativeAssertions(): ReadonlyMap<string, ReadonlySet<PropertyScalar>> {
    return this._negativeAssertions;
  }

  get factSources(): FactSources {
    return this._factSources;
  }

  set(prop: string, raw: unknown, options: SourceOption = {}): this {
    const value = this.schema.property(prop).normalize(raw);
    const prev = this._props.get(prop);
    if (prev != null) {
      const prevArr = Array.isArray(prev) ? prev : [prev];
      const nextArr = value == null ? [] : Array.isArray(value) ? value : [value];
      for (const oldVal of prevArr) {
        if (!nextArr.includes(oldVal)) {
          this._factSources.clearSlot(valueSlotKey(prop, oldVal));
        }
      }
    }
    this._props.set(prop, value);
    if (value != null && options.source) {
      const arr = Array.isArray(value) ? value : [value];
      for (const v of arr) {
        this._factSources.add(valueSlotKey(prop, v), options.source);
      }
    }
    return this;
  }

  get(prop: string): PropertyValue | null | undefined {
    this.schema.property(prop);
    return this._props.get(prop);
  }

  assertType(concept: ConceptRef, options: SourceOption = {}): this {
    const name = conceptName(concept);
    this.schema.ancestorsOf(name);
    this._assertedTypes.add(name);
    if (options.source) this._factSources.add(typeSlotKey(name), options.source);
    return this;
  }

  retractType(concept: ConceptRef): this {
    const name = conceptName(concept);
    this._assertedTypes.delete(name);
    this._factSources.clearSlot(typeSlotKey(name));
    return this;
  }

  assertNotType(concept: ConceptRef, options: SourceOption = {}): this {
    const name = conceptName(concept);
    this.schema.ancestorsOf(name);
    this._negativeTypes.add(name);
    if (options.source) this._factSources.add(negTypeSlotKey(name), options.source);
    return this;
  }

  retractNotType(concept: ConceptRef): this {
    const name = conceptName(concept);
    this.schema.ancestorsOf(name);
    this._negativeTypes.delete(name);
    this._factSources.clearSlot(negTypeSlotKey(name));
    return this;
  }

  assertNot(prop: string, raw: unknown, options: SourceOption = {}): this {
    const value = this.schema.property(prop).normalizeOne(raw);
    let set = this._negativeAssertions.get(prop);
    if (!set) {
      set = new Set();
      this._negativeAssertions.set(prop, set);
    }
    set.add(value);
    if (options.source) this._factSources.add(negativeSlotKey(prop, value), options.source);
    return this;
  }

  retractNot(prop: string, raw: unknown): this {
    const value = this.schema.property(prop).normalizeOne(raw);
    const set = this._negativeAssertions.get(prop);
    if (set) {
      set.delete(value);
      if (set.size === 0) this._negativeAssertions.delete(prop);
    }
    this._factSources.clearSlot(negativeSlotKey(prop, value));
    return this;
  }

  // 値の一覧を閉じられるのは、個体か語彙の語を指すプロパティ。
  private closable(prop: string): void {
    if (!this.schema.property(prop).vocabulary) this.schema.objectProperty(prop);
  }

  closeProperty(prop: string, options: SourceOption = {}): this {
    this.closable(prop);
    this._closedProperties.add(prop);
    if (options.source) this._factSources.add(closedSlotKey(prop), options.source);
    return this;
  }

  openProperty(prop: string): this {
    this.closable(prop);
    this._closedProperties.delete(prop);
    this._factSources.clearSlot(closedSlotKey(prop));
    return this;
  }

  isClosed(prop: string): boolean {
    return this._closedProperties.has(prop);
  }

  retractValue(prop: string, raw: unknown): this {
    const value = this.schema.property(prop).normalizeOne(raw);
    const current = this._props.get(prop);
    if (current == null) return this;
    if (Array.isArray(current)) {
      if (!current.includes(value)) return this;
      this._props.set(prop, Object.freeze(current.filter((item) => item !== value)));
    } else {
      if (current !== value) return this;
      this._props.set(prop, null);
    }
    this._factSources.clearSlot(valueSlotKey(prop, value));
    if (this.isClosed(prop)) {
      this.openProperty(prop);
    }
    return this;
  }

  retractSource(sourceId: string): void {
    const emptied = this._factSources.removeSource(sourceId);
    for (const key of emptied) {
      const parts = key.split("\0");
      const kind = parts[0];
      if (kind === "type") {
        this._assertedTypes.delete(parts[1]!);
      } else if (kind === "neg_type") {
        this._negativeTypes.delete(parts[1]!);
      } else if (kind === "closed") {
        this._closedProperties.delete(parts[1]!);
      } else if (kind === "value") {
        const prop = parts[1]!;
        const val = parseTypedScalar(parts[2]!);
        this.retractValue(prop, val);
      } else if (kind === "negative") {
        const prop = parts[1]!;
        const val = parseTypedScalar(parts[2]!);
        this.retractNot(prop, val);
      }
    }
  }

  freezeCopy(): RecordSnapshotData {
    const negCopy = new Map<string, ReadonlySet<PropertyScalar>>();
    for (const [k, v] of this._negativeAssertions) {
      negCopy.set(k, new Set(v));
    }
    const propsCopy = new Map<string, PropertyValue | null>();
    for (const [k, v] of this._props) {
      propsCopy.set(k, Array.isArray(v) ? Object.freeze([...v]) : v);
    }
    return Object.freeze({
      id: this.id,
      assertedTypes: new Set(this._assertedTypes),
      negativeTypes: new Set(this._negativeTypes),
      closedProperties: new Set(this._closedProperties),
      props: propsCopy,
      negativeAssertions: negCopy,
      factSources: this._factSources.freezeCopy(),
    });
  }

  clone(): Record {
    const copy = new Record(this.id, this.schema, [...this._assertedTypes]);
    copy._negativeTypes = new Set(this._negativeTypes);
    copy._closedProperties = new Set(this._closedProperties);
    for (const [k, v] of this._props) {
      copy._props.set(k, Array.isArray(v) ? Object.freeze([...v]) : v);
    }
    for (const [k, v] of this._negativeAssertions) {
      copy._negativeAssertions.set(k, new Set(v));
    }
    copy._factSources = this._factSources.clone();
    return copy;
  }
}

function parseTypedScalar(encoded: string): PropertyScalar {
  const colon = encoded.indexOf(":");
  const type = encoded.slice(0, colon);
  const raw = encoded.slice(colon + 1);
  if (type === "number") return Number(raw);
  if (type === "boolean") return raw === "true";
  return raw;
}
