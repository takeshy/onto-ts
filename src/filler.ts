import { Evidence } from "./evidence.ts";
import { assertName } from "./name.ts";
import { conceptName, type Axiom, type ConceptRef, type ReasoningContext, type SchemaLike } from "./types.ts";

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

export function fillerTurtle(f: Filler): string {
  if (typeof f === "string") return `:${f}`;
  return f.toTurtleExpr ? f.toTurtleExpr() : "owl:Thing";
}

/** 説明文で使う表記。概念名は :Name、式は「:prop に … の値が存在」などの文。 */
export function fillerLabel(f: Filler | null): string {
  if (f === null) return "任意の個体";
  if (typeof f === "string") return `:${f}`;
  const described = (f as { describe?(): string }).describe?.();
  return described ?? JSON.stringify(fillerKey(f));
}

/**
 * left に属する個体は必ず right にも属するか（スキーマだけで判定できる範囲）。
 * right が null なら任意の個体を表し、常に成り立つ。
 */
export function fillerSubsumes(schema: SchemaLike, left: Filler | null, right: Filler | null): boolean {
  if (right === null) return true;
  if (left === null) return false;
  if (typeof left === "string" && typeof right === "string") {
    return schema.ancestorsOf(left).has(right);
  }
  return JSON.stringify(fillerKey(left)) === JSON.stringify(fillerKey(right));
}

/** 個体の型が課す必要条件を、積集合を展開して所属の証拠と組にして返す。 */
export function collectRequiredRules(
  schema: { conceptMeta(name: string): { readonly requirements: readonly Axiom[] } },
  types: Iterable<string>,
  membership: (concept: string) => Evidence,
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
  return out;
}
