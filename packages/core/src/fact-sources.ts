import { Evidence } from "./evidence.ts";
import { assertName } from "./name.ts";
import type { PropertyScalar } from "./property.ts";

export interface SourceInfo {
  readonly id: string;
  readonly name: string;
  readonly url: string | null;
}

export type FactSlotKey = string;

export function typeSlotKey(concept: string): FactSlotKey {
  return `type\0${concept}`;
}

export function negTypeSlotKey(concept: string): FactSlotKey {
  return `neg_type\0${concept}`;
}

export function valueSlotKey(prop: string, value: PropertyScalar): FactSlotKey {
  return `value\0${prop}\0${typeof value}:${String(value)}`;
}

export function negativeSlotKey(prop: string, value: PropertyScalar): FactSlotKey {
  return `negative\0${prop}\0${typeof value}:${String(value)}`;
}

export function closedSlotKey(prop: string): FactSlotKey {
  return `closed\0${prop}`;
}

export class FactSources {
  private readonly slots = new Map<FactSlotKey, Set<string>>();

  add(key: FactSlotKey, sourceId: string | null | undefined): void {
    if (!sourceId) return;
    const valid = assertName(sourceId);
    let set = this.slots.get(key);
    if (!set) {
      set = new Set();
      this.slots.set(key, set);
    }
    set.add(valid);
  }

  clearSlot(key: FactSlotKey): void {
    this.slots.delete(key);
  }

  removeSource(sourceId: string): FactSlotKey[] {
    const emptied: FactSlotKey[] = [];
    for (const [key, set] of this.slots) {
      if (set.delete(sourceId) && set.size === 0) {
        this.slots.delete(key);
        emptied.push(key);
      }
    }
    return emptied;
  }

  get(key: FactSlotKey): readonly string[] {
    const set = this.slots.get(key);
    return set ? Object.freeze([...set].sort()) : Object.freeze([]);
  }

  has(key: FactSlotKey, sourceId: string): boolean {
    return this.slots.get(key)?.has(sourceId) ?? false;
  }

  entries(): ReadonlyMap<FactSlotKey, readonly string[]> {
    const map = new Map<FactSlotKey, readonly string[]>();
    for (const [k, v] of this.slots) {
      map.set(k, Object.freeze([...v].sort()));
    }
    return map;
  }

  get empty(): boolean {
    return this.slots.size === 0;
  }

  evidenceFor(id: string, key: FactSlotKey): readonly Evidence[] {
    const srcs = this.get(key);
    return srcs.map((s) => new Evidence("source", id, "source", s));
  }

  forType(id: string, concept: string): readonly Evidence[] {
    return this.evidenceFor(id, typeSlotKey(concept));
  }

  forNegType(id: string, concept: string): readonly Evidence[] {
    return this.evidenceFor(id, negTypeSlotKey(concept));
  }

  forValue(id: string, prop: string, val: PropertyScalar): readonly Evidence[] {
    return this.evidenceFor(id, valueSlotKey(prop, val));
  }

  forNegative(prop: string, val: PropertyScalar, id = ""): readonly Evidence[] {
    return this.evidenceFor(id, negativeSlotKey(prop, val));
  }

  forClosed(id: string, prop: string): readonly Evidence[] {
    return this.evidenceFor(id, closedSlotKey(prop));
  }

  clone(): FactSources {
    const copy = new FactSources();
    for (const [k, set] of this.slots) {
      copy.slots.set(k, new Set(set));
    }
    return copy;
  }

  freezeCopy(): FactSources {
    return this.clone();
  }
}
