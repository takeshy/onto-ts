import { MaxCardinality, MinCardinality } from "./cardinality.ts";
import { covers, fillerKey, minimumOf, scopeOf, type Filler } from "./filler.ts";
import type { Axiom, SchemaLike } from "./types.ts";

const propOf = (rule: Axiom): string => (rule as unknown as { prop: string }).prop;

export type PropertyBoundKind = "property_minimum" | "property_maximum";

/**
 * 同じ主語の辺について、共通の上位プロパティごとに下位プロパティの必要数を比べる。
 * 互いに排他的な下位プロパティの必要数は合算でき、上位の上限から差し引ける。
 */
export class PropertyBounds {
  private readonly schema: SchemaLike;
  private readonly minima: readonly Axiom[];
  private readonly byParent = new Map<string, Map<string, Axiom>>();

  constructor(schema: SchemaLike, minima: readonly Axiom[]) {
    this.schema = schema;
    this.minima = minima;
    for (const rule of minima) {
      const child = propOf(rule);
      if (schema.emptyPropertyProof(child)) continue;
      for (const parent of schema.superPropertiesOf(child)) {
        if (schema.superPropertiesOf(parent).has(child)) continue; // 同値なプロパティ
        let entries = this.byParent.get(parent);
        if (!entries) {
          entries = new Map();
          this.byParent.set(parent, entries);
        }
        const old = entries.get(child);
        if (!old || minimumOf(old) < minimumOf(rule)) entries.set(child, rule);
      }
    }
  }

  disjoint(left: string, right: string): boolean {
    const l = this.schema.superPropertiesOf(left);
    const r = this.schema.superPropertiesOf(right);
    return this.schema.disjointPropertyPairs.some(
      ([a, b]) => (l.has(a) && r.has(b)) || (l.has(b) && r.has(a)),
    );
  }

  /** 全値と型ごとに下限を選び直す。同じ枝の「商品 5 個」が「飲料 2 個」を隠さないようにする。 */
  eachConsequence(
    maxima: readonly Axiom[],
    yieldRule: (kind: PropertyBoundKind, rule: Axiom, parts: readonly Axiom[]) => void,
  ): void {
    this.eachBound(
      maxima.filter((r) => scopeOf(r) === null),
      null,
      yieldRule,
    );
    const scopes = new Map<string, Filler>();
    const addScope = (s: Filler | null): void => {
      if (s === null) return;
      const key = JSON.stringify(fillerKey(s));
      if (!scopes.has(key)) scopes.set(key, s);
    };
    for (const rule of this.minima) {
      const scope = scopeOf(rule);
      if (typeof scope === "string") for (const anc of this.schema.ancestorsOf(scope)) addScope(anc);
      else addScope(scope);
    }
    for (const rule of maxima) addScope(scopeOf(rule));
    for (const [key, scope] of scopes) {
      const limits = maxima.filter((r) => {
        const q = scopeOf(r);
        return q !== null && JSON.stringify(fillerKey(q)) === key;
      });
      this.forScope(scope, limits.length === 0 ? 2 : 1)?.eachBound(limits, scope, yieldRule);
    }
  }

  forScope(scope: Filler, minimum = 1): PropertyBounds | null {
    const covered = this.minima.filter((r) => covers(this.schema, scope, scopeOf(r)));
    return covered.length >= minimum ? new PropertyBounds(this.schema, covered) : null;
  }

  private eachBound(
    maxima: readonly Axiom[],
    scope: Filler | null,
    yieldRule: (kind: PropertyBoundKind, rule: Axiom, parts: readonly Axiom[]) => void,
  ): void {
    const options = scope === null ? {} : { isA: scope };
    const limits = new Map<string, Axiom>();
    for (const r of maxima) {
      const old = limits.get(propOf(r));
      if (!old || (r as MaxCardinality).maximum < maxOf(old)) limits.set(propOf(r), r);
    }
    this.eachGroup((parent, parts, total) => {
      if (parts.length > 1) yieldRule("property_minimum", new MinCardinality(parent, total, options), parts);
      const limit = limits.get(parent);
      if (!limit || total > maxOf(limit)) return;
      for (const spec of this.schema.properties.values()) {
        if (!spec.isObject() || !this.schema.superPropertiesOf(spec.name).has(parent)) continue;
        // 差し引く条件同士に加え、上限を求める側との排他性も必要。
        const outside = parts.filter((r) => this.disjoint(propOf(r), spec.name));
        if (outside.length === 0) continue;
        const remaining = maxOf(limit) - outside.reduce((s, r) => s + minimumOf(r), 0);
        yieldRule("property_maximum", new MaxCardinality(spec.name, remaining, options), [limit, ...outside]);
      }
    });
  }

  eachGroup(yieldGroup: (parent: string, parts: readonly Axiom[], total: number) => void): void {
    for (const [parent, entries] of this.byParent) {
      const names = [...entries.keys()].sort();
      const neighbors = new Map<string, Set<string>>(names.map((n) => [n, new Set()]));
      for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) {
          if (!this.disjoint(names[i]!, names[j]!)) continue;
          neighbors.get(names[i]!)!.add(names[j]!);
          neighbors.get(names[j]!)!.add(names[i]!);
        }
      }
      maximalGroups(neighbors, [], names, [], (group) => {
        const parts = group.map((n) => entries.get(n)!);
        yieldGroup(parent, parts, parts.reduce((s, r) => s + minimumOf(r), 0));
      });
    }
  }
}

function maxOf(rule: Axiom): number {
  const r = rule as unknown as { maximum?: number; count?: number };
  return r.maximum ?? r.count!;
}

// Bron–Kerbosch 法で互いに排他的な極大集合だけを列挙する。
// A と B、B と C が排他的でも、A と C は重なる可能性がある。
function maximalGroups(
  neighbors: ReadonlyMap<string, ReadonlySet<string>>,
  selected: readonly string[],
  candidates: string[],
  visited: string[],
  yieldGroup: (group: readonly string[]) => void,
): void {
  if (candidates.length === 0) {
    if (visited.length === 0) yieldGroup(selected);
    return;
  }
  const pivot = candidates[0]!;
  const pivotNeighbors = neighbors.get(pivot)!;
  for (const name of candidates.filter((c) => !pivotNeighbors.has(c))) {
    const adjacent = neighbors.get(name)!;
    maximalGroups(
      neighbors,
      [...selected, name],
      candidates.filter((c) => adjacent.has(c)),
      visited.filter((v) => adjacent.has(v)),
      yieldGroup,
    );
    candidates.splice(candidates.indexOf(name), 1);
    visited.push(name);
  }
}
