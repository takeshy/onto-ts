import { disjointMinima } from "./disjoint-minima.ts";
import { Evidence } from "./evidence.ts";
import {
  alwaysTrueProof,
  covers,
  disjointScopes,
  fillerEvidence,
  fillerExclusion,
  fillerText,
  fillerMatches,
  type Filler,
  isCounted,
  isUniversal,
  maximumOf,
  minimumOf,
  scopeOf,
  universalScope,
} from "./filler.ts";
import type { PropertyScalar } from "./property.ts";
import type { Axiom, ReasoningContext, SchemaLike } from "./types.ts";

const propOf = (rule: Axiom): string => (rule as unknown as { prop: string }).prop;

/**
 * 個体に課された必要条件（型の公理と匿名の制約）から、axiom が成り立つことを示す。
 * 値を一つも特定せずに、存在・個数・全称の条件を引き継ぐ。
 */
export function requirementCover(ctx: ReasoningContext, id: string, axiom: Axiom): Evidence | null {
  const schema = ctx.schema;
  const always = knownAlwaysTrue(schema, axiom);
  if (always) return always;
  const rules = ctx.requiredRules(id);
  for (const [rule, proof] of rules) {
    if (rule === axiom) return proof;
    if (covers(schema, axiom, rule) || impliedByZero(ctx, axiom, rule)) {
      return covered(id, axiom, [proof]);
    }
  }
  if (isCounted(axiom) && maximumOf(axiom) !== null && minimumOf(axiom) === 0) {
    const bound = unionUpperBound(ctx, id, propOf(axiom), scopeOf(axiom));
    if (bound && bound[0] <= maximumOf(axiom)!) return covered(id, axiom, bound[1]);
  }
  if (!isCounted(axiom) || minimumOf(axiom) === 0 || maximumOf(axiom) !== null) return null;
  const prop = propOf(axiom);
  const minimum = minimumOf(axiom);
  const qualifier = scopeOf(axiom);
  // 全称条件は同じ参照先すべてに効くため、必要数を保ったまま対象を絞れる。
  for (const [rule, proof] of rules) {
    if (!isCounted(rule) || minimumOf(rule) < minimum) continue;
    const supers = schema.superPropertiesOf(propOf(rule));
    if (!supers.has(prop)) continue;
    for (const [universal, uproof] of rules) {
      if (!isUniversal(universal) || !supers.has(propOf(universal))) continue;
      if (covers(schema, qualifier, universalScope(universal))) return covered(id, axiom, [proof, uproof]);
    }
  }
  // 和集合の対象のうち、要求外の枝が上限 0 なら、残る枝で必要数を満たす。
  for (const [rule, proof] of rules) {
    if (!isCounted(rule) || minimumOf(rule) < minimum) continue;
    const scope = scopeOf(rule);
    if (scope === null || typeof scope === "string" || scope.kind !== "union_of") continue;
    const child = propOf(rule);
    if (!schema.superPropertiesOf(child).has(prop)) continue;
    const members = (scope as unknown as { members: readonly Filler[] }).members;
    const outside = members.filter((m) => !covers(schema, qualifier, m));
    if (outside.length === members.length) continue;
    const limits = outside.map((m) => zeroBound(ctx, rules, child, m));
    if (limits.every((l) => l !== null)) return covered(id, axiom, [proof, ...(limits as Evidence[])]);
  }
  // 下位の辺が否定された既知の値は、その下位の必要数と重ならない。
  for (const [rule, proof] of rules) {
    if (!isCounted(rule)) continue;
    const count = minimumOf(rule);
    const child = propOf(rule);
    if (count === 0 || count >= minimum || child === prop) continue;
    if (!schema.superPropertiesOf(child).has(prop) || !covers(schema, qualifier, scopeOf(rule))) continue;
    const outside = outsideMinimum(ctx, id, prop, minimum - count, qualifier, child);
    if (outside) return covered(id, axiom, [proof, ...outside]);
  }
  // 互いに排他的な対象への下限は合算できる。
  if (minimum >= 2) {
    const sources = new Map<Axiom, Evidence>();
    for (const [rule, proof] of rules) {
      if (isCounted(rule) && minimumOf(rule) > 0 && scopeOf(rule) !== null && !sources.has(rule)) {
        sources.set(rule, proof);
      }
    }
    const parts = disjointMinima(schema, [...sources.keys()], prop, minimum, qualifier);
    if (parts) return covered(id, axiom, parts.map((r) => sources.get(r)!));
  }
  return null;
}

const alwaysTrue = new WeakMap<SchemaLike, WeakMap<Axiom, Evidence | null>>();

function knownAlwaysTrue(schema: SchemaLike, axiom: Axiom): Evidence | null {
  let known = alwaysTrue.get(schema);
  if (!known) alwaysTrue.set(schema, (known = new WeakMap()));
  let proof = known.get(axiom);
  if (proof === undefined) known.set(axiom, (proof = alwaysTrueProof(schema, axiom)));
  return proof;
}

function covered(id: string, axiom: Axiom, premises: readonly Evidence[]): Evidence {
  return new Evidence("required_rule", id, "satisfies", fillerText(axiom), premises);
}

/** 必要条件のいずれかが axiom と両立しなければ、その反例を返す。 */
export function requirementConflict(ctx: ReasoningContext, id: string, axiom: Axiom): Evidence | null {
  const schema = ctx.schema;
  for (const [rule, proof] of ctx.requiredRules(id)) {
    if (rule === axiom) continue;
    if (disjointScopes(schema, rule, axiom)) {
      return new Evidence("requirement_conflict", id, "conflicts", fillerText(axiom), [proof]);
    }
  }
  if (isCounted(axiom) && minimumOf(axiom) > 0) {
    const bound = unionUpperBound(ctx, id, propOf(axiom), scopeOf(axiom));
    if (bound && bound[0] < minimumOf(axiom)) {
      return new Evidence("requirement_conflict", id, "conflicts", fillerText(axiom), bound[1]);
    }
  }
  return null;
}

// 和集合の枝が重なっていても、枝ごとの上限の和は安全な上限になる。下限には使えない。
function unionUpperBound(
  ctx: ReasoningContext,
  id: string,
  prop: string,
  qualifier: Filler | null,
): [number, Evidence[]] | null {
  if (qualifier === null || typeof qualifier === "string" || qualifier.kind !== "union_of") return null;
  const members = (qualifier as unknown as { members: readonly Filler[] }).members;
  const supers = ctx.schema.superPropertiesOf(prop);
  const rules = ctx.requiredRules(id);
  let total = 0;
  const facts: Evidence[] = [];
  for (const member of members) {
    let best: [number, Evidence] | null = null;
    for (const [rule, proof] of rules) {
      const max = isCounted(rule) ? maximumOf(rule) : null;
      if (max === null || !supers.has(propOf(rule)) || !covers(ctx.schema, scopeOf(rule), member)) continue;
      if (!best || max < best[0]) best = [max, proof];
    }
    if (!best) return null;
    total += best[0];
    if (!facts.includes(best[1])) facts.push(best[1]);
  }
  return [total, facts];
}

// 上位プロパティに値が一つもなければ、下位プロパティの全称条件はすべて成り立つ。
// 型付きの上限 0 なら、その型の補集合を含む全称条件が成り立つ。
function impliedByZero(ctx: ReasoningContext, axiom: Axiom, rule: Axiom): boolean {
  if (!isUniversal(axiom) || !isCounted(rule) || maximumOf(rule) !== 0) return false;
  if (!ctx.schema.superPropertiesOf(propOf(axiom)).has(propOf(rule))) return false;
  const q = scopeOf(rule);
  if (q === null) return true;
  const outside = { kind: "complement_of", target: q } as unknown as Filler;
  return covers(ctx.schema, universalScope(axiom), outside);
}

/** 必要条件（上限 0 や全称条件）から、prop に value がないことを示す。 */
export function requirementDenial(
  ctx: ReasoningContext,
  id: string,
  prop: string,
  value: PropertyScalar,
): Evidence | null {
  if (!ctx.schema.property(prop).isObject() || typeof value !== "string") return null;
  const empty = ctx.schema.emptyPropertyProof(prop);
  if (empty) return new Evidence("value_refutation", id, prop, value, [empty]);
  const limit = referenceLimit(ctx, id, prop, value);
  if (limit) return limit;
  const supers = ctx.schema.superPropertiesOf(prop);
  const registered = ctx.hasRecord(value);
  for (const [rule, proof] of ctx.requiredRules(id)) {
    if (isCounted(rule) && maximumOf(rule) === 0 && supers.has(propOf(rule))) {
      const q = scopeOf(rule);
      if (q === null) return new Evidence("value_refutation", id, prop, value, [proof]);
      if (registered && fillerMatches(ctx, value, q)) {
        return new Evidence("value_refutation", id, prop, value, [proof, fillerEvidence(ctx, value, q)]);
      }
    }
    if (!registered || !isUniversal(rule) || !supers.has(propOf(rule))) continue;
    const target = (rule as unknown as { target: Filler }).target;
    if (rule.kind === "all_values_from_not") {
      const t = target as string;
      if (ctx.instanceOf(value, t)) {
        return new Evidence("value_refutation", id, prop, value, [proof, ctx.typeEvidence(value, t)]);
      }
      continue;
    }
    const excl = fillerExclusion(ctx, value, target);
    if (excl) return new Evidence("value_refutation", id, prop, value, [proof, excl]);
  }
  return null;
}

// prop の既知の値のうち、child の辺が否定され、互いに別個体と分かるものを needed 個選ぶ。
function outsideMinimum(
  ctx: ReasoningContext,
  id: string,
  prop: string,
  needed: number,
  qualifier: Filler | null,
  child: string,
): Evidence[] | null {
  const denied: [string, Evidence[]][] = [];
  for (const v of new Set(ctx.propertyValues(id, prop))) {
    if (typeof v !== "string" || !fillerMatches(ctx, v, qualifier)) continue;
    const proof = ctx.negativeEvidence?.(id, child, v) ?? null;
    if (!proof) continue;
    const facts = [ctx.valueEvidence(id, prop, v), proof];
    if (qualifier !== null) facts.push(fillerEvidence(ctx, v, qualifier));
    denied.push([v, facts]);
  }
  const chosen: [string, Evidence[]][] = [];
  const search = (start: number): boolean => {
    if (chosen.length === needed) return true;
    for (let i = start; i < denied.length; i++) {
      const cand = denied[i]!;
      if (!chosen.every(([c]) => ctx.differentFrom(c, cand[0]))) continue;
      chosen.push(cand);
      if (search(i + 1)) return true;
      chosen.pop();
    }
    return false;
  };
  if (!search(0)) return null;
  const facts = chosen.flatMap(([, f]) => f);
  for (let i = 0; i < chosen.length; i++) {
    for (let j = i + 1; j < chosen.length; j++) {
      const diff = ctx.differenceEvidence(chosen[i]![0], chosen[j]![0]);
      if (diff) facts.push(diff);
    }
  }
  return facts;
}

/**
 * 上位プロパティの機能性・閉鎖、逆プロパティ側の機能性・閉鎖から、辺がないことを示す。
 * 既知の値との相異性が証明できる場合に限る。
 */
function referenceLimit(ctx: ReasoningContext, id: string, prop: string, value: string): Evidence | null {
  const schema = ctx.schema;
  const filled = (subject: string, p: string, object: string): Evidence | null => {
    const values = [...new Set(ctx.propertyValues(subject, p))].filter((v): v is string => typeof v === "string");
    const owner = ctx.closureOwner(subject, p);
    const functional = schema.property(p).functional;
    if (!owner && !(functional && values.length > 0)) return null;
    const facts: Evidence[] = owner
      ? [ctx.closureEvidence(owner, p)]
      : [new Evidence("functional", subject, p, 1)];
    const listed = owner ? [...new Set(ctx.propertyValues(owner, p))] : values;
    for (const other of listed) {
      if (typeof other !== "string") return null;
      const diff = ctx.differenceEvidence(other, object);
      if (!diff) return null;
      facts.push(ctx.valueEvidence(owner ?? subject, p, other), diff);
    }
    return new Evidence("value_refutation", id, prop, value, facts);
  };
  for (const sup of schema.superPropertiesOf(prop)) {
    if (sup !== prop) {
      const direct = filled(id, sup, value);
      if (direct) return direct;
    } else if (schema.property(sup).functional) {
      const direct = filled(id, sup, value);
      if (direct) return direct;
    }
    const inverse = schema.inverses.get(sup);
    if (inverse && ctx.hasRecord(value)) {
      const reverse = filled(value, inverse, id);
      if (reverse) return reverse;
    }
  }
  return null;
}

/**
 * 全称条件 universal を仮定すると、必要な下限を満たせないことを示す。
 * 対象の各候補の型付き上限を合計し、下限に届かなければ反例になる。
 */
export function capacityConflict(ctx: ReasoningContext, id: string, universal: Axiom): Evidence | null {
  const schema = ctx.schema;
  const target = (universal as unknown as { target: Filler }).target;
  const members: readonly Filler[] =
    typeof target !== "string" && target.kind === "union_of"
      ? (target as unknown as { members: readonly Filler[] }).members
      : [target];
  if (!members.every((m) => typeof m === "string")) return null;
  const rules = ctx.requiredRules(id);
  for (const [rule, proof] of rules) {
    if (!isCounted(rule)) continue;
    const needed = minimumOf(rule);
    const child = propOf(rule);
    if (needed === 0 || !schema.superPropertiesOf(child).has(propOf(universal))) continue;
    const limits: Evidence[] = [];
    let total = 0;
    for (const member of members) {
      let best: [number, Evidence] | null = null;
      for (const [limit, lproof] of rules) {
        const max = maximumOf(limit);
        const q = isCounted(limit) ? scopeOf(limit) : null;
        if (max === null || q === null) continue;
        if (!schema.superPropertiesOf(child).has(propOf(limit)) || !covers(schema, q, member)) continue;
        if (!best || max < best[0]) best = [max, lproof];
      }
      if (!best) {
        total = Number.POSITIVE_INFINITY;
        break;
      }
      total += best[0];
      limits.push(best[1]);
    }
    if (total < needed) {
      return new Evidence("requirement_conflict", id, "conflicts", fillerText(universal), [proof, ...limits]);
    }
  }
  return null;
}

// prop の値に member を満たすものがないことを、全称条件か上限 0 から示す。
function zeroBound(
  ctx: ReasoningContext,
  rules: readonly (readonly [Axiom, Evidence])[],
  prop: string,
  member: Filler,
): Evidence | null {
  const supers = ctx.schema.superPropertiesOf(prop);
  for (const [rule, proof] of rules) {
    if (!supers.has(propOf(rule))) continue;
    if (isUniversal(rule) && disjointScopes(ctx.schema, universalScope(rule), member)) return proof;
    if (isCounted(rule) && maximumOf(rule) === 0 && covers(ctx.schema, scopeOf(rule), member)) return proof;
  }
  return null;
}
