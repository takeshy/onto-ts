import { HasValue } from "./axioms.ts";
import type { ConceptMeta } from "./concept.ts";
import type { NegativeRelations } from "./negative-relations.ts";
import type { PropertyScalar } from "./property.ts";
import type { RelationGraph } from "./reasoner.ts";
import type { Schema } from "./schema.ts";

const indexes = new WeakMap<Schema, DefinitionIndex>();

/** Single literal/term equality definitions can be selected by the value itself.
 * Keep parent checks, full refutation checks for functional properties and
 * declaration order, even when a match came from inferred or negative facts.
 */
export class DefinitionIndex {
  private readonly positive: ConceptMeta[] = [];
  private readonly negative: ConceptMeta[] = [];
  private readonly byProperty = new Map<string, Map<PropertyScalar, ConceptMeta[]>>();
  private readonly functional = new Set<string>();
  private readonly order = new Map<ConceptMeta, number>();

  static for(schema: Schema): DefinitionIndex {
    let index = indexes.get(schema);
    if (!index) {
      index = new DefinitionIndex(schema);
      indexes.set(schema, index);
    }
    return index;
  }

  private constructor(schema: Schema) {
    for (const meta of schema.concepts.values()) {
      this.order.set(meta, this.order.size);
      const rule = meta.axioms[0];
      if (meta.requirements.length !== 1 || !(rule instanceof HasValue) ||
          rule.includeNarrower || schema.property(rule.prop).isObject()) {
        if (meta.axioms.length) this.positive.push(meta);
        if (meta.requirements.length || meta.members.length) this.negative.push(meta);
        continue;
      }
      let values = this.byProperty.get(rule.prop);
      if (!values) {
        values = new Map();
        this.byProperty.set(rule.prop, values);
      }
      const group = values.get(rule.value) ?? [];
      group.push(meta);
      values.set(rule.value, group);
      if (schema.property(rule.prop).functional) {
        this.functional.add(rule.prop);
        this.negative.push(meta);
      }
    }
  }

  candidates(id: string, graph: RelationGraph, negatives?: NegativeRelations): readonly ConceptMeta[] {
    const base = negatives ? this.negative : this.positive;
    if (!this.byProperty.size) return base;
    const matches = new Set<ConceptMeta>();
    const select = (prop: string, value: PropertyScalar) => {
      for (const meta of this.byProperty.get(prop)?.get(value) ?? []) matches.add(meta);
    };
    if (negatives) {
      for (const [prop, value] of negatives.literalDenials(id)) {
        // Functional definitions are already in the base list.
        if (!this.functional.has(prop)) select(prop, value);
      }
    } else {
      for (const [prop, values] of graph.values.get(id) ?? []) {
        for (const value of values) select(prop, value);
      }
    }
    return matches.size ? [...base, ...matches].sort((a, b) => this.order.get(a)! - this.order.get(b)!) : base;
  }
}
