import { localized } from "./language.ts";
import { Conflict } from "./conflict.ts";
import { Evidence, type EvidenceKind } from "./evidence.ts";
import type { IdentityGraph } from "./identity.ts";
import { pairKey } from "./name.ts";
import type { PropertyScalar } from "./property.ts";
import type { RecordSnapshotData } from "./record.ts";
import type { Schema } from "./schema.ts";

export function negEdgeKey(id: string, prop: string, value: PropertyScalar): string {
  return `${id}\0${prop}\0${typeof value}:${String(value)}`;
}

export class NegativeRelations {
  readonly conflicts: readonly Conflict[];
  private readonly proofs = new Map<string, Evidence>();
  private readonly denials = new Map<string, [string, PropertyScalar][]>();
  private readonly differences = new Map<string, Evidence>();

  constructor(
    schema: Schema,
    identity: IdentityGraph,
    records: ReadonlyMap<string, RecordSnapshotData>,
    positiveValues: ReadonlyMap<string, ReadonlyMap<string, readonly PropertyScalar[]>>,
    positiveProofs: ReadonlyMap<string, Evidence>,
    ids: readonly string[],
  ) {
    const conflicts: Conflict[] = [];
    const queue: Evidence[] = [];

    const add = (
      id: string,
      prop: string,
      value: PropertyScalar,
      kind: EvidenceKind,
      premises: readonly Evidence[] = [],
    ): void => {
      const key = negEdgeKey(id, prop, value);
      if (this.proofs.has(key)) return;
      const ev = new Evidence(kind, id, prop, value, premises);
      this.proofs.set(key, ev);
      if (!schema.property(prop).isObject()) {
        const list = this.denials.get(id) ?? [];
        list.push([prop, value]);
        this.denials.set(id, list);
      }
      queue.push(ev);
    };

    const positiveEdge = (id: string, prop: string, val: PropertyScalar): Evidence | null => {
      const list = positiveValues.get(id)?.get(prop);
      if (!list || !list.includes(val)) return null;
      return positiveProofs.get(negEdgeKey(id, prop, val)) ?? new Evidence("value", id, prop, val);
    };

    // 0. Check reflexive vs irreflexive / asymmetric / disjoint when no records exist
    if (ids.length === 0) {
      const required = new Map<string, Evidence>();
      for (const spec of schema.properties.values()) {
        if (!spec.reflexive) continue;
        for (const sup of schema.superPropertiesOf(spec.name)) {
          if (!required.has(sup)) {
            required.set(
              sup,
              new Evidence(
                "reason",
                spec.name,
                "reflexive",
                localized(`:${spec.name} の反射性により :${sup} に自己参照が必要です。`, `Reflexivity of :${spec.name} requires a self-reference through :${sup}.`),
              ),
            );
          }
        }
      }
      for (const [prop, proof] of required) {
        const spec = schema.property(prop);
        if (spec.irreflexive || spec.asymmetric) {
          const cause = spec.irreflexive ? "非反射性" : "非対称性";
          const denial = new Evidence(
            "reason",
            prop,
            "negative_property",
            localized(`:${prop} の${cause}は自己参照を禁じます。`, `The ${spec.irreflexive ? "irreflexive" : "asymmetric"} property :${prop} forbids self-references.`),
          );
          conflicts.push(
            Conflict.build("negative_property", prop, localized(`:${prop} の自己参照が矛盾します。`, `Self-reference through :${prop} is both required and forbidden.`), [
              proof,
              denial,
            ]),
          );
        }
      }
      for (const [a, b] of schema.disjointPropertyPairs) {
        const pa = required.get(a);
        const pb = required.get(b);
        if (pa && pb) {
          conflicts.push(
            Conflict.build(
              "negative_property",
              a,
              localized(`排他な :${a} と :${b} がともに自己参照を要求します。`, `Disjoint properties :${a} and :${b} both require self-references.`),
              [pa, pb],
            ),
          );
        }
      }
    }

    // 1. Seed asserted negative assertions
    for (const rec of records.values()) {
      for (const [prop, vals] of rec.negativeAssertions) {
        for (const val of vals) {
          const srcPremises = rec.factSources?.forNegative(prop, val) ?? [];
          add(rec.id, prop, val, "negative_assertion", srcPremises);
        }
      }
    }

    // 2. Seed irreflexive & asymmetric
    for (const spec of schema.properties.values()) {
      if (!spec.irreflexive && !spec.asymmetric) continue;
      const prop = spec.name;
      const kind: EvidenceKind = spec.irreflexive ? "irreflexive" : "asymmetric";
      for (const id of ids) {
        add(id, prop, id, kind);
      }
      if (spec.asymmetric) {
        for (const [id, propMap] of positiveValues) {
          const targets = propMap.get(prop);
          if (!targets) continue;
          for (const val of targets) {
            if (typeof val !== "string") continue;
            const edge = positiveEdge(id, prop, val)!;
            add(val, prop, id, "asymmetric", [edge]);
          }
        }
      }
    }

    // 3. Seed disjoint properties
    for (const [a, b] of schema.disjointPropertyPairs) {
      for (const [prop, other] of [
        [a, b],
        [b, a],
      ] as const) {
        for (const [id, propMap] of positiveValues) {
          const targets = propMap.get(prop);
          if (!targets) continue;
          for (const val of targets) {
            const edge = positiveEdge(id, prop, val)!;
            add(id, other, val, "disjoint_property", [edge]);
          }
        }
      }
    }

    // 4. Propagate negatives along identity, sub-property (top-down), symmetric, inverse
    const subProps = new Map<string, string[]>();
    for (const spec of schema.properties.values()) {
      for (const sup of spec.superProperties) {
        let list = subProps.get(sup);
        if (!list) {
          list = [];
          subProps.set(sup, list);
        }
        list.push(spec.name);
      }
    }

    for (let i = 0; i < queue.length; i++) {
      const edge = queue[i]!;
      const id = edge.subject;
      const prop = edge.predicate;
      const val = edge.object as PropertyScalar;

      const idNeighbors = identity.neighbors(id);
      if (idNeighbors) {
        for (const [other, sameEv] of idNeighbors) {
          add(other, prop, val, "negative_property", [edge, sameEv]);
        }
      }

      const spec = schema.property(prop);
      if (!spec.isObject() || typeof val !== "string") continue;

      const valNeighbors = identity.neighbors(val);
      if (valNeighbors) {
        for (const [other, sameEv] of valNeighbors) {
          add(id, prop, other, "negative_property", [edge, sameEv]);
        }
      }

      const children = subProps.get(prop);
      if (children) {
        for (const child of children) {
          add(id, child, val, "negative_property", [edge]);
        }
      }

      if (spec.symmetric) {
        add(val, prop, id, "negative_property", [edge]);
      }

      const inv = schema.inverses.get(prop);
      if (inv) {
        add(val, inv, id, "negative_inverse", [edge]);
      }
    }

    // 5. Compare against positive edges: detect conflicts & infer property_difference
    const incoming = new Map<string, Map<PropertyScalar, [string, Evidence][]>>();
    const getIncoming = (prop: string): Map<PropertyScalar, [string, Evidence][]> => {
      let map = incoming.get(prop);
      if (map) return map;
      map = new Map();
      for (const [subj, propMap] of positiveValues) {
        const list = propMap.get(prop);
        if (!list) continue;
        for (const val of list) {
          let arr = map.get(val);
          if (!arr) {
            arr = [];
            map.set(val, arr);
          }
          arr.push([subj, positiveEdge(subj, prop, val)!]);
        }
      }
      incoming.set(prop, map);
      return map;
    };

    const distinguish = (a: string, b: string, positive: Evidence, negative: Evidence): void => {
      if (a === b) return;
      const key = pairKey(a, b);
      if (!this.differences.has(key)) {
        this.differences.set(
          key,
          new Evidence("different", a, "different_from", b, [positive, negative]),
        );
      }
    };

    for (const negative of queue) {
      const id = negative.subject;
      const prop = negative.predicate;
      const val = negative.object as PropertyScalar;
      const pos = positiveEdge(id, prop, val);
      if (pos) {
        conflicts.push(
          Conflict.build(
            "negative_property",
            id,
            localized(`:${id} の :${prop} に ${JSON.stringify(val)} が含まれることと否定が矛盾します。`, `The :${prop} value ${JSON.stringify(val)} for :${id} is both asserted and denied.`),
            [pos, negative],
          ),
        );
        continue;
      }

      const spec = schema.property(prop);
      if (spec.isObject() && typeof val === "string") {
        const targets = positiveValues.get(id)?.get(prop);
        if (targets) {
          for (const other of targets) {
            if (typeof other === "string") {
              distinguish(val, other, positiveEdge(id, prop, other)!, negative);
            }
          }
        }
      }
      const inc = getIncoming(prop).get(val);
      if (inc) {
        for (const [otherSubj, edge] of inc) {
          distinguish(id, otherSubj, edge, negative);
        }
      }
    }

    this.conflicts = Object.freeze(conflicts);
    Object.freeze(this);
  }

  literalDenials(id: string): readonly (readonly [string, PropertyScalar])[] {
    return this.denials.get(id) ?? [];
  }

  proof(id: string, prop: string, value: PropertyScalar): Evidence | null {
    return this.proofs.get(negEdgeKey(id, prop, value)) ?? null;
  }

  difference(a: string, b: string): Evidence | null {
    if (a === b) return null;
    return this.differences.get(pairKey(a, b)) ?? null;
  }
}
