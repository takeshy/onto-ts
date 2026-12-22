import type { Evidence } from "./evidence.ts";
import { pairKey } from "./name.ts";
import type { Schema, SourceInfo } from "./schema.ts";

/** 根拠ツリーから集めた出典。via はその出典を持つ概念・プロパティ・排他宣言。 */
export interface Citation extends SourceInfo {
  readonly via: readonly string[];
}

/**
 * 根拠ツリーに現れる概念・プロパティ・排他宣言の出典を、現れた順に重複なく集める。
 * 概念の出典には、その概念の親・公理に付けた出典も含む。
 */
export function collectCitations(
  schema: Schema,
  evidence: Evidence | readonly Evidence[],
  names: readonly string[] = [],
): readonly Citation[] {
  const found = new Map<string, string[]>();
  const add = (ids: readonly string[], via: string): void => {
    for (const id of ids) {
      const list = found.get(id);
      if (!list) found.set(id, [via]);
      else if (!list.includes(via)) list.push(via);
    }
  };
  const seenNames = new Set<string>();
  const visitName = (name: string): void => {
    if (seenNames.has(name)) return;
    seenNames.add(name);
    const meta = schema.concepts.get(name);
    if (meta) add(meta.allSources(), `:${name}`);
    const spec = schema.properties.get(name);
    if (spec) add(spec.sources, `:${name}`);
  };
  const visitValue = (value: unknown): void => {
    if (typeof value === "string") visitName(value);
    else if (Array.isArray(value)) value.forEach(visitValue);
  };
  const seen = new Set<Evidence>();
  const visit = (node: Evidence): void => {
    if (seen.has(node)) return;
    seen.add(node);
    visitName(node.predicate);
    visitValue(node.object);
    if (node.kind === "disjoint" && typeof node.object === "string") {
      const key = pairKey(node.subject, node.object);
      const ids = schema.disjointSources.get(key);
      if (ids) add(ids, `:${node.subject} ⊥ :${node.object}`);
    }
    if (node.kind === "calculated") {
      const subject = node.premises[0]?.object;
      for (const target of schema.calculationTargets) {
        if (target.property === node.predicate && target.subject === subject) add(target.sources, `:${target.property}`);
      }
    }
    node.premises.forEach(visit);
  };
  for (const node of Array.isArray(evidence) ? evidence : [evidence as Evidence]) visit(node);
  names.forEach(visitName);
  return Object.freeze(
    [...found].map(([id, via]) => Object.freeze({ ...schema.sources.get(id)!, via: Object.freeze(via) })),
  );
}
