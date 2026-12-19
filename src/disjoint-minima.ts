import { covers, disjointScopes, fillerKey, isCounted, minimumOf, scopeOf, type Filler } from "./filler.ts";
import type { Axiom, SchemaLike } from "./types.ts";

const propOf = (rule: Axiom): string => (rule as unknown as { prop: string }).prop;

function includes(schema: SchemaLike, parent: string, child: string): boolean {
  return schema.superPropertiesOf(child).has(parent);
}

/**
 * 互いに排他的な対象への下限だけを合算し、minimum 個以上を保証する組を探す。
 * 単独で閾値に届く条件は除く。onEach を渡すと条件を満たす組をすべて列挙する。
 */
export function disjointMinima(
  schema: SchemaLike,
  rules: readonly Axiom[],
  prop: string,
  minimum: number,
  qualifier: Filler | null = null,
  onEach?: (parts: readonly Axiom[]) => void,
): readonly Axiom[] | null {
  if (minimum < 2 || rules.length < 2) return null;
  const strongest = new Map<string, Axiom>();
  for (const rule of rules) {
    if (!isCounted(rule) || minimumOf(rule) <= 0) continue;
    if (minimumOf(rule) >= minimum) continue;
    const scope = scopeOf(rule);
    if (scope === null || !includes(schema, prop, propOf(rule))) continue;
    if (!covers(schema, qualifier, scope)) continue;
    const key = JSON.stringify(fillerKey(scope));
    const old = strongest.get(key);
    if (!old || minimumOf(old) < minimumOf(rule)) strongest.set(key, rule);
  }
  if (strongest.size < 2) return null;

  const choices = [...strongest.values()].sort((a, b) => minimumOf(b) - minimumOf(a));
  const pending: [Axiom[], Axiom[], number][] = [[[], choices, minimum]];
  while (pending.length > 0) {
    const [selected, candidates, needed] = pending.pop()!;
    const total = candidates.reduce((sum, r) => sum + minimumOf(r), 0);
    if (total < needed) continue;
    const [first, ...rest] = candidates as [Axiom, ...Axiom[]];
    const count = minimumOf(first);
    if (total - count >= needed) pending.push([selected, rest, needed]);
    if (count >= needed) {
      const parts = [...selected, first];
      if (!onEach) return parts;
      onEach(parts);
      continue;
    }
    const compatible = rest.filter((r) => disjointScopes(schema, scopeOf(first), scopeOf(r)));
    if (compatible.length > 0) pending.push([[...selected, first], compatible, needed - count]);
  }
  return null;
}

