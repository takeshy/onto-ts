import { localized } from "./language.ts";
import { AllValuesFrom, ComplementOf, UnionOf } from "./axioms.ts";
import { MaxCardinality, MinCardinality } from "./cardinality.ts";
import {
  covers,
  disjointScopes,
  exceeds,
  fillerKey,
  fillerLabel,
  isCounted,
  isUniversal,
  maximumOf,
  minimumOf,
  ruleKey,
  scopeOf,
  type Filler,
} from "./filler.ts";
import { disjointMinima } from "./disjoint-minima.ts";
import { PropertyBounds } from "./property-bounds.ts";
import type { Axiom, SchemaLike } from "./types.ts";

export type ImplicationKind =
  | "range_minimum"
  | "filled_total"
  | "remaining_maximum"
  | "remaining_minimum"
  | "filled_union"
  | "combined_minimum"
  | "property_minimum"
  | "property_maximum";

export interface Implication {
  readonly kind: ImplicationKind;
  readonly rule: Axiom;
  readonly reasons: readonly Axiom[];
}

export function describeImplication(kind: ImplicationKind, rule: Axiom) {
  const label = fillerLabel(rule, "ja");
  const en = fillerLabel(rule, "en");
  switch (kind) {
    case "range_minimum":
      return localized(`値域（range）と必要数から、${label}が成立します。`, `the range and the required count imply ${en}.`);
    case "property_minimum":
      return localized(`排他的な下位プロパティの必要数を合計すると、${label}が成立します。`, `the total required count of disjoint subproperties implies ${en}.`);
    case "property_maximum":
      return localized(`上位の上限から排他的なプロパティの必要数を引くと、${label}が成立します。`, `subtracting the required count of disjoint properties from the parent limit gives ${en}.`);
    case "filled_total":
      return localized(`型の必要数が全体の上限に達するため、${label}が成立します。`, `the required count for the type fills the overall limit, implying ${en}.`);
    case "remaining_maximum":
      return localized(`全体の上限から型の必要数を引くと、${label}が成立します。`, `subtracting the required count for the type from the overall limit gives ${en}.`);
    case "remaining_minimum":
      return localized(`和集合の必要数から他の候補の上限を引くと、${label}が成立します。`, `subtracting the other alternatives’ limits from the required union count gives ${en}.`);
    case "filled_union":
      return localized(`排他的な型の必要数の合計が上限に達するため、${label}が成立します。`, `the required counts of disjoint types fill the limit, implying ${en}.`);
    case "combined_minimum":
      return localized(`排他的な型の個数を合計すると、${label}が成立します。`, `adding the counts of disjoint types gives ${en}.`);
  }
}

interface Shaped {
  readonly prop: string;
  readonly qualifier?: Filler | null;
  readonly target?: Filler;
}
const propOf = (rule: Axiom): string => (rule as unknown as Shaped).prop;

function includes(schema: SchemaLike, parent: string, child: string): boolean {
  return schema.superPropertiesOf(child).has(parent);
}

/** 既知の個数制約・全称制約から、新しい上下限や全称制約を導く。 */
export function deriveImplications(schema: SchemaLike, rules: readonly Axiom[]): readonly Implication[] {
  if (!rules.some((r) => isCounted(r) && minimumOf(r) > 0)) return [];
  const known = new Map<string, Axiom>();
  for (const rule of rules) {
    if (!isCounted(rule) && !isUniversal(rule)) continue;
    const key = ruleKey(rule);
    if (!known.has(key)) known.set(key, rule);
  }
  const out: Implication[] = [];
  const add = (kind: ImplicationKind, rule: Axiom, reasons: readonly Axiom[]): void => {
    const key = ruleKey(rule);
    if (known.has(key)) return;
    known.set(key, rule);
    out.push({ kind, rule, reasons });
  };

  for (;;) {
    const before = known.size;
    const counts = [...known.values()].filter((r) => isCounted(r));
    const minima = counts.filter((r) => minimumOf(r) > 0);
    const maxima = counts.filter((r) => maximumOf(r) !== null);
    // 既に反例のある上下限から、さらに強い条件を連鎖的に作らない。
    if (minima.some((lo) => maxima.some((hi) => exceeds(schema, lo, hi)))) return out;
    if (schema.disjointPropertyPairs.length > 0) {
      new PropertyBounds(schema, minima).eachConsequence(maxima, (kind, rule, parts) => add(kind, rule, parts));
    }

    const universalUnions = [...known.values()].filter(
      (r) => r instanceof AllValuesFrom && typeof r.target !== "string" && r.target.kind === "union_of",
    ) as AllValuesFrom[];

    for (const limit of maxima) {
      const max = maximumOf(limit)!;
      if (scopeOf(limit) !== null || max === 0) continue;
      const prop = propOf(limit);
      const named = minima.filter((r) => typeof scopeOf(r) === "string" && includes(schema, prop, propOf(r)));
      const overflow = disjointMinima(schema, named, prop, max + 1);
      if (overflow) {
        const total = overflow.reduce((s, r) => s + minimumOf(r), 0);
        add("combined_minimum", new MinCardinality(prop, total), overflow);
        continue;
      }
      for (const lower of named) {
        const scope = scopeOf(lower) as string;
        const remaining = max - minimumOf(lower);
        if (remaining === 0) {
          add("filled_total", new AllValuesFrom(prop, scope), [limit, lower]);
        } else if (remaining > 0) {
          // 補集合への上限なら、排他的な型をすべて列挙する必要がない。
          add("remaining_maximum", new MaxCardinality(prop, remaining, { isA: new ComplementOf(scope) }), [
            limit,
            lower,
          ]);
        }
      }
      disjointMinima(schema, named, prop, max, null, (parts) => {
        if (parts.reduce((s, r) => s + minimumOf(r), 0) !== max) return;
        const union = new UnionOf(parts.map((r) => scopeOf(r) as string));
        add("filled_union", new AllValuesFrom(prop, union), [limit, ...parts]);
      });
    }

    for (const lower of minima) {
      const scope = scopeOf(lower);
      for (const sup of schema.superPropertiesOf(propOf(lower))) {
        const range = schema.property(sup).range;
        if (!range || range === scope) continue;
        add("range_minimum", new MinCardinality(propOf(lower), minimumOf(lower), { isA: range }), [lower]);
      }
      for (const cover of universalUnions) {
        if (!includes(schema, cover.prop, propOf(lower))) continue;
        eachRemainder(schema, lower, cover.target as UnionOf, maxima, known, (rule, limits) =>
          add("remaining_minimum", rule, [lower, cover, ...limits]),
        );
      }
      if (scope !== null && typeof scope !== "string" && scope.kind === "union_of") {
        eachRemainder(schema, lower, scope as UnionOf, maxima, known, (rule, limits) =>
          add("remaining_minimum", rule, [lower, ...limits]),
        );
      }
    }
    if (known.size === before) return out;
  }
}

// 和集合の枝が重なっても、他の枝の上限の和は安全な上限になる。
function eachRemainder(
  schema: SchemaLike,
  lower: Axiom,
  union: UnionOf,
  maxima: readonly Axiom[],
  known: ReadonlyMap<string, Axiom>,
  yieldRule: (rule: Axiom, limits: readonly Axiom[]) => void,
): void {
  if (!union.members.every((m) => typeof m === "string")) return;
  const names = union.members as readonly string[];
  const bounds = new Map<string, Axiom | null>();
  for (const name of names) {
    let best: Axiom | null = null;
    for (const rule of maxima) {
      const q = scopeOf(rule);
      if (q === null || !includes(schema, propOf(rule), propOf(lower)) || !covers(schema, q, name)) continue;
      if (!best || maximumOf(rule)! < maximumOf(best)!) best = rule;
    }
    bounds.set(name, best);
  }
  for (const name of names) {
    const limits = names.filter((n) => n !== name).map((n) => bounds.get(n) ?? null);
    if (limits.includes(null)) continue;
    const unique = [...new Set(limits as Axiom[])];
    const count = minimumOf(lower) - unique.reduce((s, r) => s + maximumOf(r)!, 0);
    if (count <= 0) continue;
    const already = [...known.values()].some(
      (k) => isCounted(k) && propOf(k) === propOf(lower) && scopeOf(k) === name && minimumOf(k) >= count,
    );
    if (already) continue;
    yieldRule(new MinCardinality(propOf(lower), count, { isA: name }), unique);
  }
}
