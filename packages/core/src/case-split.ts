import { ComplementOf, IntersectionOf, ParentAxiom, UnionOf } from "./axioms.ts";
import type { Evidence } from "./evidence.ts";
import { fillerKey, type Filler } from "./filler.ts";
import type { Axiom } from "./types.ts";

/**
 * 場合分けの上限。関係でつながる個体の組ごとに数えるので、無関係な個体が増えても結果は変わらない。
 * 上限に達した判定は誤って確定せず、未確定のまま残る。
 */
export const CASE_LIMITS = {
  /** 一組で仮定する候補の総数。 */
  branches: 64,
  /** 重ねて分ける条件の数。 */
  depth: 3,
  /** 一組に含まれる個体の数。 */
  individuals: 100,
} as const;

export interface CaseBudget {
  left: number;
}

/** どの候補が成り立つか決まっていない条件。 */
export interface OpenCase {
  readonly id: string;
  readonly key: string;
  readonly open: readonly Filler[];
  /** 条件が課される根拠と、除外済みの候補の反証。 */
  readonly premises: readonly Evidence[];
}

const alternatives = new WeakMap<Axiom, readonly Filler[] | null>();

/**
 * 「どれかが成り立つ」条件の候補。入れ子の和集合は一列に並べる。
 * 積集合の否定は、各成分の否定のどれかとして扱う。
 */
export function alternativesOf(rule: Axiom): readonly Filler[] | null {
  let found = alternatives.get(rule);
  if (found === undefined) {
    const members = expand(rule);
    found = members && [...new Map(members.map((m) => [JSON.stringify(fillerKey(m)), m])).values()];
    alternatives.set(rule, found);
  }
  return found;
}

function expand(rule: Axiom): readonly Filler[] | null {
  const flat = (filler: Filler): readonly Filler[] => {
    if (typeof filler === "string") return [filler];
    if (filler instanceof ComplementOf && filler.target instanceof ComplementOf) return flat(filler.target.target);
    return expand(filler) ?? [filler];
  };
  if (rule instanceof UnionOf) return rule.members.flatMap(flat);
  if (!(rule instanceof ComplementOf) || !(rule.target instanceof IntersectionOf)) return null;
  return rule.target.parts.flatMap((part) => flat(new ComplementOf(part instanceof ParentAxiom ? part.name : part)));
}
