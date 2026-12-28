import { AllValuesFrom, AllValuesFromNot, ComplementOf, DataValuesFrom, HasValue,
  IntersectionOf, ParentAxiom, SomeValuesFrom, UnionOf } from "./axioms.ts";
import { DataCardinality, ExactCardinality, MaxCardinality, MinCardinality } from "./cardinality.ts";
import type { SourceInfo } from "./fact-sources.ts";
import type { RecordSnapshotData } from "./record.ts";
import type { Schema } from "./schema.ts";
import type { Snapshot } from "./snapshot.ts";
import type { Axiom } from "./types.ts";

// Fixed object references and custom axioms can depend on records outside the
// asserted graph. Check nested expressions as well as top-level restrictions.
function local(schema: Schema, rule: Axiom | string): boolean {
  if (typeof rule === "string" || rule instanceof ParentAxiom ||
      rule instanceof DataValuesFrom || rule instanceof DataCardinality) return true;
  if (rule instanceof HasValue) return !schema.property(rule.prop).isObject();
  if (rule instanceof UnionOf) return rule.members.every(r => local(schema, r));
  if (rule instanceof IntersectionOf) return rule.parts.every(r => local(schema, r));
  if (rule instanceof SomeValuesFrom || rule instanceof AllValuesFrom ||
      rule instanceof AllValuesFromNot || rule instanceof ComplementOf) return local(schema, rule.target);
  if (rule instanceof MinCardinality || rule instanceof MaxCardinality || rule instanceof ExactCardinality) {
    return rule.qualifier === null || local(schema, rule.qualifier);
  }
  return false;
}

const localSchemas = new WeakMap<Schema, boolean>();

/** Whether every rule reaches only individuals linked by asserted facts. */
export function schemaIsLocal(schema: Schema): boolean {
  let result = localSchemas.get(schema);
  if (result === undefined) {
    // An enumerated individual can be reached from any record.
    result = [...schema.concepts.values()].every(meta =>
      !meta.members.length && !meta.keys.length && meta.requirements.every(r => local(schema, r)));
    localSchemas.set(schema, result);
  }
  return result;
}

/** Individuals adjacent through asserted relations or the given pairs. */
export function linkGraph(
  schema: Schema, groups: readonly ReadonlyMap<string, RecordSnapshotData>[], pairs: Iterable<string>,
): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    if (!graph.has(a)) graph.set(a, []);
    if (!graph.has(b)) graph.set(b, []);
    graph.get(a)!.push(b);
    graph.get(b)!.push(a);
  };
  for (const key of pairs) {
    const [a, b] = key.split("\0");
    link(a!, b!);
  }
  for (const group of groups) {
    for (const [id, rec] of group) {
      for (const [prop, value] of rec.props) {
        if (value == null || !schema.property(prop).isObject()) continue;
        for (const v of Array.isArray(value) ? value : [value]) link(id, v);
      }
      for (const [prop, values] of rec.negativeAssertions) {
        if (schema.property(prop).isObject()) for (const v of values) link(id, String(v));
      }
    }
  }
  return graph;
}

function signature(r: RecordSnapshotData): string {
  return JSON.stringify([[...r.assertedTypes], [...r.negativeTypes], [...r.closedProperties], [...r.props],
    [...r.negativeAssertions].map(([p, vs]) => [p, [...vs]]), [...r.factSources.entries()]]);
}

export function affectedIds(
  previous: Snapshot, records: ReadonlyMap<string, RecordSnapshotData>, different: ReadonlySet<string>,
  sources: ReadonlyMap<string, SourceInfo>,
): Set<string> | null {
  const { schema, records: old } = previous;
  if (previous.assertedIdentityPairs.length || previous.identityPairs().length ||
      JSON.stringify([...previous.sources]) !== JSON.stringify([...sources])) return null;
  if (!schemaIsLocal(schema)) return null;

  const affected = new Set<string>();
  for (const [id, rec] of records) {
    const before = old.get(id);
    if (!before || signature(before) !== signature(rec)) affected.add(id);
  }
  for (const id of old.keys()) if (!records.has(id)) affected.add(id);
  const pairs = new Set([...different, ...previous.differentPairs]);
  for (const key of pairs) {
    if (different.has(key) !== previous.differentPairs.has(key)) {
      for (const id of key.split("\0")) affected.add(id);
    }
  }
  if (!affected.size) return affected;

  const graph = linkGraph(schema, [old, records], pairs);
  // Set iteration also visits the vertices discovered while walking the graph.
  for (const id of affected) for (const neighbor of graph.get(id) ?? []) affected.add(neighbor);
  return [...records.keys()].every(id => affected.has(id)) ? null : affected;
}
