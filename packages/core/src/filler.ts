import { english, localized } from "./language.ts";
import { Evidence } from "./evidence.ts";
import { assertName } from "./name.ts";
import {
  conceptName,
  type Axiom,
  type ConceptRef,
  type Consequence,
  type ReasoningContext,
  type SchemaLike,
} from "./types.ts";

// 存在制約・個数制約の対象（filler）。概念名か、入れ子のクラス式を取る。
export type Filler = string | Axiom;
export type FillerInput = ConceptRef | Axiom;

function isConceptRef(f: FillerInput): f is ConceptRef {
  return typeof f === "string" || ("kind" in f && f.kind === "concept");
}

export function normalizeFiller(f: FillerInput): Filler {
  return isConceptRef(f) ? assertName(conceptName(f)) : f;
}

export function validateFiller(schema: SchemaLike, f: Filler | null): void {
  if (f === null) return;
  if (typeof f === "string") schema.ancestorsOf(f);
  else f.validate(schema);
}

export function fillerMatches(ctx: ReasoningContext, id: string, f: Filler | null): boolean {
  if (f === null) return true;
  if (!ctx.hasRecord(id)) return false;
  return typeof f === "string" ? ctx.instanceOf(id, f) : f.satisfied(ctx, id);
}

export function fillerEvidence(ctx: ReasoningContext, id: string, f: Filler): Evidence {
  return typeof f === "string" ? ctx.typeEvidence(id, f) : f.evidence(ctx, id);
}

export function fillerExclusion(ctx: ReasoningContext, id: string, f: Filler | null): Evidence | null {
  if (f === null || !ctx.hasRecord(id)) return null;
  return typeof f === "string" ? ctx.exclusionEvidence(id, f) : f.refutation(ctx, id);
}

export function fillerKey(f: Filler | null): unknown {
  if (f === null) return null;
  if (typeof f === "string") return f;
  return f.schemaKey ? f.schemaKey() : f.kind;
}

export function fillerTurtle(f: Filler, schema?: SchemaLike): string {
  if (typeof f === "string") return `:${f}`;
  return f.toTurtleExpr ? f.toTurtleExpr(schema) : "owl:Thing";
}

/** 説明文で使う表記。概念名は :Name、式は「:prop に … の値が存在」などの文。 */
export function fillerLabel(f: Filler | null, lang: string | null = null): string {
  if (f === null) return english(lang) ? "any individual" : "任意の個体";
  if (typeof f === "string") return `:${f}`;
  const described = (f as { describe?(lang: string | null): string }).describe?.(lang);
  return described ?? JSON.stringify(fillerKey(f));
}

export function fillerText(f: Filler | null) {
  return localized(fillerLabel(f, "ja"), fillerLabel(f, "en"));
}

/**
 * left に属する個体は必ず right にも属するか（スキーマだけで判定できる範囲）。
 * right が null なら任意の個体を表し、常に成り立つ。
 */
export function fillerSubsumes(schema: SchemaLike, left: Filler | null, right: Filler | null): boolean {
  return covers(schema, right, left);
}

/** 構造の同じ制約を一つにまとめるための鍵。 */
export function ruleKey(rule: Axiom): string {
  return JSON.stringify(fillerKey(rule));
}

/** 個体の型が課す必要条件と匿名の制約を、積集合を展開して根拠と組にして返す。 */
export function collectRequiredRules(
  schema: { conceptMeta(name: string): { readonly requirements: readonly Axiom[] } },
  types: Iterable<string>,
  membership: (concept: string) => Evidence,
  restrictions?: ReadonlyMap<string, readonly [Axiom, Evidence]>,
): readonly (readonly [Axiom, Evidence])[] {
  const out: (readonly [Axiom, Evidence])[] = [];
  const visit = (rule: Axiom, proof: Evidence): void => {
    const parts = (rule as { parts?: readonly Axiom[] }).parts;
    if (rule.kind === "intersection_of" && parts) {
      for (const part of parts) visit(part, proof);
      return;
    }
    out.push([rule, proof]);
  };
  for (const type of types) {
    const rules = schema.conceptMeta(type).requirements;
    if (rules.length === 0) continue;
    const proof = membership(type);
    for (const rule of rules) visit(rule, proof);
  }
  if (restrictions) for (const [rule, proof] of restrictions.values()) visit(rule, proof);
  return out;
}

// ---------- 制約同士の包含と排他（Ruby 版 Filler.covers? / disjoint?） ----------

/** 個数として扱える制約。存在制約は同じ対象への下限 1 とみなす。 */
const COUNTED = new Set(["min_cardinality", "max_cardinality", "exact_cardinality", "some_values_from"]);
const UNIVERSAL = new Set(["all_values_from", "all_values_from_not"]);

interface Shaped {
  readonly kind: string;
  readonly prop?: string;
  readonly target?: Filler;
  readonly qualifier?: Filler | null;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly count?: number;
  readonly members?: readonly Filler[];
  readonly parts?: readonly Axiom[];
  readonly name?: string;
}

/** 補集合を表す軽量な式。AllValuesFromNot の対象に使う。 */
interface ComplementScope {
  readonly kind: "complement_of";
  readonly target: Filler;
}
type Scope = Filler | ComplementScope;

function shape(f: unknown): Shaped | null {
  return typeof f === "object" && f !== null ? (f as Shaped) : null;
}

export function isCounted(rule: unknown): boolean {
  const s = shape(rule);
  return s !== null && COUNTED.has(s.kind);
}

export function isUniversal(rule: unknown): boolean {
  const s = shape(rule);
  return s !== null && UNIVERSAL.has(s.kind);
}

/** 制約、または概念名以外の条件（has_value、データ制約など）か。 */
export function isCondition(rule: unknown): boolean {
  const s = shape(rule);
  if (s === null) return false;
  return COUNTED.has(s.kind) || UNIVERSAL.has(s.kind) || s.kind === "has_value" || s.kind.startsWith("data_");
}

export function minimumOf(rule: unknown): number {
  const s = shape(rule)!;
  switch (s.kind) {
    case "some_values_from":
      return 1;
    case "min_cardinality":
      return s.minimum!;
    case "exact_cardinality":
      return s.count!;
    default:
      return 0;
  }
}

export function maximumOf(rule: unknown): number | null {
  const s = shape(rule)!;
  if (s.kind === "max_cardinality") return s.maximum!;
  if (s.kind === "exact_cardinality") return s.count!;
  return null;
}

/** 個数制約の対象。null は任意の個体。 */
export function scopeOf(rule: unknown): Filler | null {
  const s = shape(rule)!;
  return s.kind === "some_values_from" ? s.target! : (s.qualifier ?? null);
}

export function universalScope(rule: unknown): Filler {
  return universalScopeOf(shape(rule)!) as Filler;
}

function universalScopeOf(rule: Shaped): Scope {
  return rule.kind === "all_values_from_not"
    ? { kind: "complement_of", target: rule.target as string }
    : rule.target!;
}

function scopeKey(f: Scope | null): string {
  if (f === null) return "null";
  if (typeof f === "string") return f;
  const s = f as Shaped;
  if (s.kind === "complement_of") return JSON.stringify(["complement_of", scopeKey(s.target!)]);
  if (s.kind === "parent") return s.name!;
  // negation が組み立てた式には schemaKey がない。種類だけで比べると別の式を同一視してしまう。
  return JSON.stringify((f as Axiom).schemaKey ? fillerKey(f as Axiom) : f);
}

function includesScope(schema: SchemaLike, wide: Shaped, narrow: Shaped): boolean {
  if (!schema.superPropertiesOf(narrow.prop!).has(wide.prop!)) return false;
  const scope = scopeOf(wide);
  return covers(schema, scope, scopeOf(narrow)) || alwaysTrueProof(schema, scope) !== null;
}

/** lower の下限が upper の上限を超えるか（同じ対象・プロパティの範囲内で）。 */
export function exceeds(schema: SchemaLike, lower: unknown, upper: unknown): boolean {
  const limit = maximumOf(upper);
  return limit !== null && minimumOf(lower) > limit && includesScope(schema, shape(upper)!, shape(lower)!);
}

/**
 * specific を満たす個体は必ず general も満たすか（specific ⊑ general）。
 * null は任意の個体を表す。スキーマだけで判定できる範囲に限る。
 */
export function covers(schema: SchemaLike, general: Scope | null, specific: Scope | null): boolean {
  if (general === null) return true;
  const g = shape(general);
  const sp = shape(specific);
  if (g?.kind === "min_cardinality" && g.minimum === 0) return true;
  if (specific === null) return false;
  if (general === specific) return true;
  if (g?.kind === "parent") return covers(schema, g.name!, specific);
  if (sp?.kind === "parent") return covers(schema, general, sp.name!);
  if (g?.kind === "union_of" && isCondition(specific)) {
    return g.members!.some((part) => covers(schema, part, specific));
  }
  // 対象の空な全称条件は値を一つも許さない。上限 0 を満たす。
  if (isCounted(general) && maximumOf(general) === 0 && isUniversal(specific)) {
    return (
      schema.superPropertiesOf(g!.prop!).has(sp!.prop!) &&
      emptyFillerProof(schema, universalScopeOf(sp!) as Filler) !== null
    );
  }
  if (isCounted(general) || isCounted(specific)) {
    if (!isCounted(general) || !isCounted(specific)) return false;
    // 下限は広い範囲へ、上限は狭い範囲へ引き継げる。厳密個数には両方が必要。
    const lower = minimumOf(general);
    const upper = maximumOf(general);
    if (lower > 0 && (minimumOf(specific) < lower || !includesScope(schema, g!, sp!))) return false;
    if (upper === null) return true;
    const limit = maximumOf(specific);
    return limit !== null && limit <= upper && includesScope(schema, sp!, g!);
  }
  if (isUniversal(general) || isUniversal(specific)) {
    // 上位プロパティの全値を制限すれば、下位の全値も同じ制限を満たす。
    return (
      isUniversal(general) &&
      isUniversal(specific) &&
      schema.superPropertiesOf(g!.prop!).has(sp!.prop!) &&
      covers(schema, universalScopeOf(g!), universalScopeOf(sp!))
    );
  }
  if (scopeKey(general) === scopeKey(specific)) return true;
  if (sp?.kind === "union_of") return sp.members!.every((part) => covers(schema, general, part));
  if (g?.kind === "intersection_of") return g.parts!.every((part) => covers(schema, part, specific));
  if (sp?.kind === "intersection_of" && sp.parts!.some((part) => covers(schema, general, part))) return true;
  if (g?.kind === "union_of" && g.members!.some((part) => covers(schema, part, specific))) return true;
  if (g?.kind === "complement_of") return disjointScopes(schema, specific, g.target!);
  if (sp?.kind === "complement_of" && shape(sp.target)?.kind === "complement_of") {
    return covers(schema, general, (sp.target as unknown as ComplementScope).target);
  }
  return typeof general === "string" && typeof specific === "string" && schema.ancestorsOf(specific).has(general);
}

/** 全称制約が対象 q と排他的な値しか許さないか。対象が空なら値そのものを許さない。 */
function universalExcludes(schema: SchemaLike, universal: Shaped, q: Filler | null): boolean {
  const scope = universalScopeOf(universal);
  if (emptyFillerProof(schema, scope as Filler)) return true;
  return q !== null && disjointScopes(schema, scope, q);
}

/** 値が一つまでのプロパティ（上位も含む）に minimum 個は置けないことの証拠。 */
export function functionalLimit(schema: SchemaLike, prop: string, minimum: number): Evidence | null {
  if (minimum <= 1) return null;
  for (const sup of schema.superPropertiesOf(prop)) {
    if (schema.property(sup).functional) return new Evidence("functional", prop, sup, 1);
  }
  return null;
}

/** 対象 f を満たす個体が存在し得ないことの証拠（スキーマだけで判定できる範囲）。 */
export function emptyFillerProof(schema: SchemaLike, f: Filler | null): Evidence | null {
  if (f === null) return null;
  if (typeof f === "string") return schema.emptyConceptProof(f);
  const s = shape(f)!;
  const label = () => fillerText(f);
  switch (s.kind) {
    case "parent":
      return schema.emptyConceptProof(s.name!);
    case "intersection_of": {
      const parts = s.parts!;
      for (const part of parts) {
        const proof = emptyFillerProof(schema, part);
        if (proof) return new Evidence("empty_scope", label(), "empty", null, [proof]);
      }
      for (let i = 0; i < parts.length; i++) {
        for (let j = i + 1; j < parts.length; j++) {
          if (disjointScopes(schema, parts[i]!, parts[j]!)) return new Evidence("empty_scope", label(), "empty", null);
        }
      }
      return null;
    }
    case "union_of": {
      const proofs: Evidence[] = [];
      for (const m of s.members!) {
        const proof = emptyFillerProof(schema, m);
        if (!proof) return null;
        proofs.push(proof);
      }
      return new Evidence("empty_scope", label(), "empty", null, proofs);
    }
    case "some_values_from":
    case "min_cardinality":
    case "exact_cardinality": {
      if (minimumOf(f) === 0) return null;
      const proof = schema.emptyPropertyProof(s.prop!) ?? functionalLimit(schema, s.prop!, minimumOf(f)) ??
        emptyFillerProof(schema, scopeOf(f));
      return proof ? new Evidence("empty_scope", label(), "empty", null, [proof]) : null;
    }
    case "data_min_cardinality":
    case "data_exact_cardinality":
      return s.minimum! > 1 && schema.property(s.prop!).functional
        ? new Evidence("empty_scope", label(), "empty", null, [new Evidence("functional", s.prop!, s.prop!, 1)])
        : null;
    case "complement_of": {
      const proof = alwaysTrueProof(schema, s.target!);
      return proof ? new Evidence("empty_scope", label(), "empty", null, [proof]) : null;
    }
    default:
      return null;
  }
}

/** 式の否定。covers と disjointScopes が読める形だけを使う。 */
function negation(f: Filler): Filler {
  const s = shape(f);
  const make = (value: Shaped) => value as unknown as Filler;
  switch (s?.kind) {
    case "parent":
      return make({ kind: "complement_of", target: s.name! });
    case "complement_of":
      return s.target!;
    case "intersection_of":
      return make({ kind: "union_of", members: s.parts!.map(negation) });
    case "union_of":
      return make({ kind: "intersection_of", parts: s.members!.map(negation) as Axiom[] });
    case "some_values_from":
    case "min_cardinality":
      return make({ kind: "max_cardinality", prop: s.prop!, maximum: minimumOf(f) - 1, qualifier: scopeOf(f) });
    case "max_cardinality":
      return make({ kind: "min_cardinality", prop: s.prop!, minimum: s.maximum! + 1, qualifier: scopeOf(f) });
    case "all_values_from":
      return make({ kind: "some_values_from", prop: s.prop!, target: negation(s.target!) });
    case "all_values_from_not":
      return make({ kind: "some_values_from", prop: s.prop!, target: s.target! });
    default:
      return make({ kind: "complement_of", target: f });
  }
}

/** どの個体も f を満たすことの証拠（スキーマだけで判定できる範囲）。「A か A でない」など。 */
export function alwaysTrueProof(schema: SchemaLike, f: Filler | null): Evidence | null {
  const s = shape(f);
  if (f === null || !s) return null;
  const proven = (premises: readonly Evidence[] = []) => new Evidence("always_true", fillerText(f), "holds", null, premises);
  switch (s.kind) {
    case "complement_of": {
      const proof = emptyFillerProof(schema, s.target!);
      return proof && proven([proof]);
    }
    case "intersection_of": {
      const proofs: Evidence[] = [];
      for (const part of s.parts!) {
        const proof = alwaysTrueProof(schema, part);
        if (!proof) return null;
        proofs.push(proof);
      }
      return proven(proofs);
    }
    case "union_of": {
      const members = flatMembers(s);
      for (const m of members) {
        const proof = alwaysTrueProof(schema, m);
        if (proof) return proven([proof]);
      }
      // 一つの候補が成り立たないとき、残りのどれかが必ず成り立つか。
      const holds = members.some((m, i) =>
        covers(schema, { kind: "union_of", members: members.filter((_, j) => j !== i) } as unknown as Filler, negation(m)));
      return holds ? proven() : null;
    }
    case "min_cardinality":
      return s.minimum === 0 ? proven() : null;
    case "max_cardinality": {
      if (s.maximum! >= 1 && schema.property(s.prop!).functional) return proven([new Evidence("functional", s.prop!, s.prop!, 1)]);
      const proof = schema.emptyPropertyProof(s.prop!) ?? emptyFillerProof(schema, scopeOf(f));
      return proof ? proven([proof]) : null;
    }
    case "all_values_from":
    case "all_values_from_not": {
      const empty = schema.emptyPropertyProof(s.prop!);
      if (empty) return proven([empty]);
      const scope = universalScopeOf(s) as Filler;
      const proof = alwaysTrueProof(schema, scope);
      if (proof) return proven([proof]);
      for (const sup of schema.superPropertiesOf(s.prop!)) {
        const range = schema.property(sup).range;
        if (range && covers(schema, scope, range)) return proven([new Evidence("property_range", sup, "range", range)]);
      }
      return null;
    }
    default:
      return null;
  }
}

function flatMembers(s: Shaped): Filler[] {
  return s.members!.flatMap((m) => {
    const inner = shape(m);
    return inner?.kind === "union_of" ? flatMembers(inner) : [m];
  });
}

/** left と right を同時に満たす個体が存在しないか。 */
export function disjointScopes(schema: SchemaLike, left: Scope | null, right: Scope | null): boolean {
  if (left === null || right === null) return false;
  const l = shape(left);
  const r = shape(right);
  if (l?.kind === "parent") return disjointScopes(schema, l.name!, right);
  if (r?.kind === "parent") return disjointScopes(schema, left, r.name!);
  if (isCounted(left) && isCounted(right)) {
    return exceeds(schema, left, right) || exceeds(schema, right, left);
  }
  // 存在条件は別々の値で満たせるが、全称条件は必要な値すべてに適用される。
  if (isUniversal(left) && isCounted(right)) {
    return (
      minimumOf(right) > 0 &&
      schema.superPropertiesOf(r!.prop!).has(l!.prop!) &&
      universalExcludes(schema, l!, scopeOf(right))
    );
  }
  if (isUniversal(right) && isCounted(left)) return disjointScopes(schema, right, left);
  if (isCondition(left) || isCondition(right)) return false;
  if (l?.kind === "union_of") return l.members!.every((m) => disjointScopes(schema, m, right));
  if (r?.kind === "union_of") return r.members!.every((m) => disjointScopes(schema, left, m));
  if (l?.kind === "intersection_of" && l.parts!.some((p) => disjointScopes(schema, p, right))) return true;
  if (r?.kind === "intersection_of" && r.parts!.some((p) => disjointScopes(schema, left, p))) return true;
  if (l?.kind === "complement_of") return covers(schema, l.target!, right);
  if (r?.kind === "complement_of") return covers(schema, r.target!, left);
  if (typeof left !== "string" || typeof right !== "string") return false;
  return schema.conceptsDisjoint(left, right) || schema.emptyConceptProof(left) !== null || schema.emptyConceptProof(right) !== null;
}

// ---------- 閉鎖した一覧からの上限 ----------

export interface ClosedBound {
  /** 閉鎖を宣言した個体（本人か同一個体）。 */
  readonly owner: string;
  /** 閉鎖されたプロパティ（prop 自身か上位プロパティ）。 */
  readonly parent: string;
  /** 対象になり得る値。同一個体は一つにまとめる。 */
  readonly candidates: readonly string[];
  readonly facts: readonly Evidence[];
}

/**
 * prop と上位プロパティの閉鎖した一覧から、prop で q を満たす値になり得る候補を数える。
 * 下位の辺が否定された値や、q と排他的な値は候補から除く。
 */
export function closedBounds(
  ctx: ReasoningContext,
  id: string,
  prop: string,
  q: Filler | null,
): readonly ClosedBound[] {
  const out: ClosedBound[] = [];
  for (const parent of ctx.schema.superPropertiesOf(prop)) {
    const owner = ctx.closureOwner(id, parent);
    if (!owner) continue;
    const facts: Evidence[] = [ctx.closureEvidence(owner, parent)];
    if (owner !== id) facts.push(ctx.identityEvidence(id, owner));
    const candidates: string[] = [];
    for (const v of new Set(ctx.propertyValues(owner, parent))) {
      if (typeof v !== "string") continue;
      const edge = ctx.valueEvidence(owner, parent, v);
      if (parent !== prop) {
        const denial = ctx.negativeEvidence?.(id, prop, v) ?? null;
        if (denial) {
          facts.push(edge, denial);
          continue;
        }
      }
      const excl = fillerExclusion(ctx, v, q);
      if (excl) {
        facts.push(edge, excl);
        continue;
      }
      facts.push(edge);
      if (!candidates.some((c) => ctx.sameAs(c, v))) candidates.push(v);
    }
    out.push({ owner, parent, candidates, facts });
  }
  return out;
}

/** 個体 id に匿名の条件 rule を課す帰結。 */
export function restrictTo(id: string, rule: Axiom, reason: Evidence): Consequence {
  return {
    kind: "restrict",
    targetId: id,
    rule,
    evidence: new Evidence("nested_requirement", id, "satisfies", fillerText(rule), [reason]),
  };
}


/** 上位プロパティの値域（range）が対象 q と排他的なら、prop に q の値は存在し得ない。 */
export function rangeConflict(schema: SchemaLike, prop: string, q: Filler | null): Evidence | null {
  if (q === null) return null;
  for (const sup of schema.superPropertiesOf(prop)) {
    const range = schema.property(sup).range;
    if (range && disjointScopes(schema, range, q)) return new Evidence("property_range", sup, "range", range);
  }
  return null;
}
