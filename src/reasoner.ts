import { Conflict, InconsistencyError } from "./conflict.ts";
import { Evidence } from "./evidence.ts";
import type { SourceInfo } from "./fact-sources.ts";
import { IdentityGraph } from "./identity.ts";
import { pairKey } from "./name.ts";
import { NegativeRelations, negEdgeKey } from "./negative-relations.ts";
import type { PropertyScalar } from "./property.ts";
import type { RecordSnapshotData } from "./record.ts";
import type { Schema } from "./schema.ts";
import { Snapshot } from "./snapshot.ts";
import { collectRequiredRules } from "./filler.ts";
import type { Axiom, ReasoningContext } from "./types.ts";

export interface RelationGraph {
  readonly values: ReadonlyMap<string, ReadonlyMap<string, readonly PropertyScalar[]>>;
  readonly proofs: ReadonlyMap<string, Evidence>;
  readonly inferred: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<PropertyScalar>>>;
}

export class Reasoner implements ReasoningContext {
  readonly schema: Schema;
  private readonly records: ReadonlyMap<string, RecordSnapshotData>;
  private readonly differentPairs: ReadonlySet<string>;
  private readonly assertedIdentityPairs: readonly (readonly [string, string])[];
  private readonly sources: ReadonlyMap<string, SourceInfo>;
  private readonly typesMap = new Map<string, Set<string>>();
  private readonly proofs = new Map<string, Map<string, Evidence>>();
  private readonly exclusions = new Map<string, Map<string, Evidence>>();
  private readonly identity: IdentityGraph;
  private readonly derivedDifferences = new Map<string, Evidence>();
  private readonly derivedValues = new Map<string, [string, string, PropertyScalar, Evidence]>();
  private relations: RelationGraph;
  private negativeRelations: NegativeRelations;

  constructor(
    schema: Schema,
    records: ReadonlyMap<string, RecordSnapshotData>,
    differentPairs: ReadonlySet<string>,
    assertedIdentityPairs: readonly (readonly [string, string])[],
    sources: ReadonlyMap<string, SourceInfo> = new Map(),
  ) {
    this.schema = schema;
    this.records = records;
    this.differentPairs = differentPairs;
    this.assertedIdentityPairs = assertedIdentityPairs;
    this.sources = sources;
    this.identity = new IdentityGraph(assertedIdentityPairs);

    for (const [id, rec] of records) {
      const types = new Set<string>();
      const proofMap = new Map<string, Evidence>();
      const exclMap = new Map<string, Evidence>();
      this.typesMap.set(id, types);
      this.proofs.set(id, proofMap);
      this.exclusions.set(id, exclMap);

      for (const neg of rec.negativeTypes) {
        const srcPremises = rec.factSources.forNegType(id, neg);
        exclMap.set(neg, new Evidence("negative_type", id, "not_a", neg, srcPremises));
      }
      for (const t of rec.assertedTypes) {
        const srcPremises = rec.factSources.forType(id, t);
        types.add(t);
        proofMap.set(t, new Evidence("asserted", id, "type", t, srcPremises));
      }
      for (const t of rec.assertedTypes) {
        this.inheritAncestors(id, t);
      }
    }

    this.relations = this.buildRelations();
    this.negativeRelations = new NegativeRelations(
      this.schema,
      this.identity,
      this.records,
      this.relations.values,
      this.relations.proofs,
      [...this.records.keys()],
    );
  }

  run(options: { readonly incremental?: boolean; readonly recomputedIds?: readonly string[] } = {}): Snapshot {
    this.shareTypes();

    let changed = true;
    while (changed) {
      changed = false;
      this.relations = this.buildRelations();
      this.negativeRelations = new NegativeRelations(
        this.schema,
        this.identity,
        this.records,
        this.relations.values,
        this.relations.proofs,
        [...this.records.keys()],
      );

      if (this.inferIdentity()) changed = true;
      if (this.inferDifferences()) changed = true;
      if (this.inferDomainAndRange()) changed = true;
      if (this.propagateConsequences()) changed = true;
      if (this.classifyConcepts()) changed = true;
      if (this.propagateExclusions()) changed = true;
      if (this.shareTypes()) changed = true;
    }

    // Final rebuild of relations & negative relations after convergence
    this.relations = this.buildRelations();
    this.negativeRelations = new NegativeRelations(
      this.schema,
      this.identity,
      this.records,
      this.relations.values,
      this.relations.proofs,
      [...this.records.keys()],
    );

    this.checkConsistency();

    return new Snapshot(
      this.schema,
      this.records,
      this.typesMap,
      this.proofs,
      this.exclusions,
      this.relations,
      this.negativeRelations,
      this.identity,
      this.differentPairs,
      this.derivedDifferences,
      this.assertedIdentityPairs,
      this.sources,
      options.incremental ?? false,
      options.recomputedIds ?? [...this.records.keys()],
    );
  }

  // ---------- ReasoningContext implementation ----------

  hasRecord(id: string): boolean {
    return this.records.has(id);
  }

  instanceOf(id: string, concept: string): boolean {
    return this.typesMap.get(id)?.has(concept) ?? false;
  }

  disjointFrom(id: string, concept: string): boolean {
    return this.exclusionEvidence(id, concept) !== null;
  }

  typeEvidence(id: string, concept: string): Evidence {
    const ev = this.proofs.get(id)?.get(concept);
    if (!ev) {
      throw new Error(`証拠が見つかりません: :${id} / :${concept}`);
    }
    return ev;
  }

  exclusionEvidence(id: string, concept: string): Evidence | null {
    const exclMap = this.exclusions.get(id);
    if (exclMap) {
      for (const anc of this.schema.ancestorsOf(concept)) {
        const direct = exclMap.get(anc);
        if (direct) return direct;
      }
    }

    const types = this.typesMap.get(id);
    if (types) {
      const targetAncestors = this.schema.ancestorsOf(concept);
      for (const [a, b] of this.schema.disjointPairs) {
        if (types.has(a) && targetAncestors.has(b)) {
          return new Evidence("disjoint", a, "disjoint_with", b, [
            this.typeEvidence(id, a),
          ]);
        }
        if (types.has(b) && targetAncestors.has(a)) {
          return new Evidence("disjoint", b, "disjoint_with", a, [
            this.typeEvidence(id, b),
          ]);
        }
      }
    }

    const meta = this.schema.conceptMeta(concept);
    return meta.refutation(this, id);
  }

  propertyValues(id: string, prop: string): readonly PropertyScalar[] {
    return this.relations.values.get(id)?.get(prop) ?? Object.freeze([]);
  }

  valueEvidence(
    id: string,
    prop: string,
    value: PropertyScalar,
    premises: readonly Evidence[] = [],
  ): Evidence {
    const key = negEdgeKey(id, prop, value);
    const derived = this.relations.proofs.get(key);
    if (derived && premises.length === 0) return derived;
    const srcPremises = this.records.get(id)?.factSources.forValue(id, prop, value) ?? [];
    const combined = derived
      ? [derived, ...premises]
      : [...srcPremises, ...premises];
    return new Evidence("value", id, prop, value, combined);
  }

  closureOwner(id: string, prop: string): string | null {
    const rec = this.records.get(id);
    if (rec?.closedProperties.has(prop)) return id;
    for (const member of this.identity.members(id)) {
      if (member !== id && this.records.get(member)?.closedProperties.has(prop)) {
        return member;
      }
    }
    return null;
  }

  closureEvidence(id: string, prop: string): Evidence {
    const srcPremises = this.records.get(id)?.factSources.forClosed(id, prop) ?? [];
    return new Evidence("closed", id, prop, true, srcPremises);
  }

  identityEvidence(a: string, b: string): Evidence {
    return this.identity.proof(a, b) ?? new Evidence("identity", a, "same_as", b);
  }

  sameAs(a: string, b: string): boolean {
    return this.identity.same(a, b);
  }

  differentFrom(a: string, b: string): boolean {
    return this.differenceEvidence(a, b) !== null;
  }

  differenceEvidence(a: string, b: string): Evidence | null {
    if (a === b) return null;
    const key = pairKey(a, b);
    if (this.differentPairs.has(key)) {
      return new Evidence("different", a, "different_from", b);
    }
    const derived = this.derivedDifferences.get(key);
    if (derived) return derived;

    const negDiff = this.negativeRelations.difference(a, b);
    if (negDiff) return negDiff;

    const typesA = this.typesMap.get(a);
    const typesB = this.typesMap.get(b);
    if (typesA && typesB) {
      for (const [x, y] of this.schema.disjointPairs) {
        if (typesA.has(x) && typesB.has(y)) {
          return new Evidence("different", a, "different_from", b, [
            new Evidence("disjoint", x, "disjoint_with", y),
            this.typeEvidence(a, x),
            this.typeEvidence(b, y),
          ]);
        }
        if (typesA.has(y) && typesB.has(x)) {
          return new Evidence("different", a, "different_from", b, [
            new Evidence("disjoint", y, "disjoint_with", x),
            this.typeEvidence(a, y),
            this.typeEvidence(b, x),
          ]);
        }
      }
    }
    return null;
  }

requiredRules(id: string): readonly (readonly [Axiom, Evidence])[] {
    const types = this.typesMap.get(id);
    if (!types) return [];
    return collectRequiredRules(this.schema, types, (type) => this.typeEvidence(id, type));
  }

  isNegatedValue(id: string, prop: string, value: PropertyScalar): boolean {
    return this.negativeEvidence(id, prop, value) !== null;
  }

  negativeEvidence(id: string, prop: string, value: PropertyScalar): Evidence | null {
    const direct = this.negativeRelations.proof(id, prop, value);
    if (direct) return direct;

    // Range refutation for object properties
    const spec = this.schema.property(prop);
    if (spec.isObject() && typeof value === "string" && this.records.has(value)) {
      for (const sup of this.schema.superPropertiesOf(prop)) {
        const range = this.schema.property(sup).range;
        if (range) {
          const excl = this.exclusionEvidence(value, range);
          if (excl) {
            return new Evidence("range_refutation", id, prop, value, [
              new Evidence("property_range", sup, "range", range),
              excl,
            ]);
          }
        }
      }
    }

    return null;
  }

  // ---------- Internal inference steps ----------

  private addType(id: string, concept: string, ev: Evidence): boolean {
    const types = this.typesMap.get(id);
    const proofMap = this.proofs.get(id);
    if (!types || !proofMap || types.has(concept)) return false;
    types.add(concept);
    proofMap.set(concept, ev);
    this.inheritAncestors(id, concept);
    return true;
  }

  private addExclusion(id: string, concept: string, ev: Evidence): boolean {
    const exclMap = this.exclusions.get(id);
    if (!exclMap || exclMap.has(concept)) return false;
    exclMap.set(concept, ev);
    return true;
  }

  private inheritAncestors(id: string, concept: string): void {
    const types = this.typesMap.get(id)!;
    const proofMap = this.proofs.get(id)!;
    const baseProof = proofMap.get(concept)!;
    for (const anc of this.schema.ancestorsOf(concept)) {
      if (!types.has(anc)) {
        types.add(anc);
        proofMap.set(anc, new Evidence("inherited", id, "type", anc, [baseProof]));
      }
    }
  }

  private inferIdentity(): boolean {
    let changed = false;

    // 1. Functional object properties: same subject -> targets must be same
    for (const spec of this.schema.properties.values()) {
      if (!spec.isObject()) continue;
      if (spec.functional) {
        for (const [id, propMap] of this.relations.values) {
          const vals = propMap.get(spec.name);
          if (!vals || vals.length < 2) continue;
          const first = vals[0]!;
          if (typeof first !== "string") continue;
          for (let i = 1; i < vals.length; i++) {
            const other = vals[i]!;
            if (typeof other !== "string" || this.identity.same(first, other)) continue;
            const premises = [
              new Evidence("functional", id, spec.name, 1),
              this.valueEvidence(id, spec.name, first),
              this.valueEvidence(id, spec.name, other),
            ];
            if (this.identity.connect(first, other, premises)) changed = true;
          }
        }
      }

      // 2. Inverse-functional object properties: same target -> subjects must be same
      if (spec.inverseFunctional) {
        const byTarget = new Map<string, string[]>();
        for (const [id, propMap] of this.relations.values) {
          const vals = propMap.get(spec.name);
          if (!vals) continue;
          for (const v of vals) {
            if (typeof v !== "string") continue;
            let list = byTarget.get(v);
            if (!list) {
              list = [];
              byTarget.set(v, list);
            }
            list.push(id);
          }
        }
        for (const [target, subjects] of byTarget) {
          if (subjects.length < 2) continue;
          const first = subjects[0]!;
          for (let i = 1; i < subjects.length; i++) {
            const other = subjects[i]!;
            if (this.identity.same(first, other)) continue;
            const premises = [
              new Evidence("inverse_functional", first, spec.name, other),
              this.valueEvidence(first, spec.name, target),
              this.valueEvidence(other, spec.name, target),
            ];
            if (this.identity.connect(first, other, premises)) changed = true;
          }
        }
      }
    }

    // 3. Concept hasKey declarations
    for (const meta of this.schema.concepts.values()) {
      if (meta.keys.length === 0) continue;
      const instances = [...this.records.keys()].filter((id) => this.instanceOf(id, meta.name));
      if (instances.length < 2) continue;

      for (const keyProps of meta.keys) {
        for (let i = 0; i < instances.length; i++) {
          const a = instances[i]!;
          for (let j = i + 1; j < instances.length; j++) {
            const b = instances[j]!;
            if (this.identity.same(a, b)) continue;
            const matchPremises: Evidence[] = [
              this.typeEvidence(a, meta.name),
              this.typeEvidence(b, meta.name),
            ];
            let matchedAll = true;
            for (const prop of keyProps) {
              const spec = this.schema.property(prop);
              const valsA = this.propertyValues(a, prop);
              const valsB = this.propertyValues(b, prop);
              let sharedPair: [PropertyScalar, PropertyScalar] | null = null;
              for (const va of valsA) {
                for (const vb of valsB) {
                  if (va === vb) {
                    sharedPair = [va, vb];
                    break;
                  }
                  if (
                    spec.isObject() &&
                    typeof va === "string" &&
                    typeof vb === "string" &&
                    this.identity.same(va, vb)
                  ) {
                    sharedPair = [va, vb];
                    break;
                  }
                }
                if (sharedPair) break;
              }
              if (!sharedPair) {
                matchedAll = false;
                break;
              }
              matchPremises.push(
                this.valueEvidence(a, prop, sharedPair[0]),
                this.valueEvidence(b, prop, sharedPair[1]),
              );
              if (sharedPair[0] !== sharedPair[1]) {
                matchPremises.push(
                  this.identityEvidence(String(sharedPair[0]), String(sharedPair[1])),
                );
              }
            }
            if (matchedAll) {
              const keyEv = new Evidence("has_key", meta.name, "has_key", keyProps, matchPremises);
              if (this.identity.connect(a, b, [keyEv])) changed = true;
            }
          }
        }
      }
    }

    return changed;
  }

  /**
   * 同一視すると機能性・逆機能性に反する個体の組を別個体とする。
   * functional: 同じ主語にはならないので、目的語が別個体なら主語も別個体。
   * inverseFunctional: 同じ目的語にはならないので、主語が別個体なら目的語も別個体。
   */
  private inferDifferences(): boolean {
    let changed = false;
    const record = (a: string, b: string, ev: Evidence): void => {
      if (a === b || this.identity.same(a, b)) return;
      const key = pairKey(a, b);
      if (this.differentPairs.has(key) || this.derivedDifferences.has(key)) return;
      this.derivedDifferences.set(key, ev);
      changed = true;
    };

    for (const spec of this.schema.properties.values()) {
      if (!spec.isObject() || (!spec.functional && !spec.inverseFunctional)) continue;
      const edges: [string, string][] = [];
      for (const [id, propMap] of this.relations.values) {
        for (const v of propMap.get(spec.name) ?? []) {
          if (typeof v === "string") edges.push([id, v]);
        }
      }
      for (let i = 0; i < edges.length; i++) {
        const [s1, o1] = edges[i]!;
        for (let j = i + 1; j < edges.length; j++) {
          const [s2, o2] = edges[j]!;
          if (spec.functional && s1 !== s2 && o1 !== o2) {
            const diff = this.differenceEvidence(o1, o2);
            if (diff) {
              record(s1, s2, new Evidence("functional_difference", s1, spec.name, s2, [
                new Evidence("functional", s1, spec.name, 1),
                this.valueEvidence(s1, spec.name, o1),
                this.valueEvidence(s2, spec.name, o2),
                diff,
              ]));
            }
          }
          if (spec.inverseFunctional && o1 !== o2 && s1 !== s2) {
            const diff = this.differenceEvidence(s1, s2);
            if (diff) {
              record(o1, o2, new Evidence("inverse_difference", o1, spec.name, o2, [
                this.valueEvidence(s1, spec.name, o1),
                this.valueEvidence(s2, spec.name, o2),
                diff,
              ]));
            }
          }
        }
      }
    }
    return changed;
  }

  private shareTypes(): boolean {
    let changed = false;
    for (const members of this.identity.groups()) {
      if (members.length < 2) continue;
      for (const from of members) {
        const fromTypes = this.typesMap.get(from);
        const fromExcls = this.exclusions.get(from);
        if (!fromTypes || !fromExcls) continue;
        for (const type of [...fromTypes]) {
          for (const to of members) {
            if (to === from) continue;
            if (!this.typesMap.get(to)?.has(type)) {
              const proof = new Evidence("inferred", to, "type", type, [
                this.identityEvidence(to, from),
                this.typeEvidence(from, type),
              ]);
              if (this.addType(to, type, proof)) changed = true;
            }
          }
        }
        for (const [exclType, exclProof] of [...fromExcls]) {
          for (const to of members) {
            if (to === from) continue;
            if (!this.exclusions.get(to)?.has(exclType)) {
              const proof = new Evidence("excluded", to, "not_a", exclType, [
                this.identityEvidence(to, from),
                exclProof,
              ]);
              if (this.addExclusion(to, exclType, proof)) changed = true;
            }
          }
        }
      }
    }
    return changed;
  }

  private buildRelations(): RelationGraph {
    const values = new Map<string, Map<string, PropertyScalar[]>>();
    const proofs = new Map<string, Evidence>();
    const inferred = new Map<string, Map<string, Set<PropertyScalar>>>();

    const addEdge = (
      id: string,
      prop: string,
      val: PropertyScalar,
      proof: Evidence | null,
      isInferred: boolean,
    ): boolean => {
      let propMap = values.get(id);
      if (!propMap) {
        propMap = new Map();
        values.set(id, propMap);
      }
      let list = propMap.get(prop);
      if (!list) {
        list = [];
        propMap.set(prop, list);
      }
      if (list.includes(val)) return false;
      list.push(val);
      if (proof) proofs.set(negEdgeKey(id, prop, val), proof);
      if (isInferred) {
        let infMap = inferred.get(id);
        if (!infMap) {
          infMap = new Map();
          inferred.set(id, infMap);
        }
        let infSet = infMap.get(prop);
        if (!infSet) {
          infSet = new Set();
          infMap.set(prop, infSet);
        }
        infSet.add(val);
      }
      return true;
    };

    // Seed asserted values
    for (const [id, rec] of this.records) {
      for (const [prop, raw] of rec.props) {
        if (raw === null) continue;
        const arr = Array.isArray(raw) ? raw : [raw];
        for (const v of arr) {
          const srcPremises = rec.factSources.forValue(id, prop, v);
          const ev = srcPremises.length > 0 ? new Evidence("value", id, prop, v, srcPremises) : null;
          addEdge(id, prop, v, ev, false);
        }
      }
    }

    // Seed derived values (from hasValue / data cardinality consequences)
    for (const [id, prop, val, ev] of this.derivedValues.values()) {
      addEdge(id, prop, val, ev, true);
    }

    // Seed reflexive properties
    for (const spec of this.schema.properties.values()) {
      if (!spec.reflexive) continue;
      for (const id of this.records.keys()) {
        addEdge(id, spec.name, id, new Evidence("reflexive", id, spec.name, id), true);
      }
    }

    // Closure loop for object properties & identity sharing
    let changed = true;
    while (changed) {
      changed = false;
      const snapshotEntries: [string, string, PropertyScalar][] = [];
      for (const [id, propMap] of values) {
        for (const [prop, list] of propMap) {
          for (const v of list) {
            snapshotEntries.push([id, prop, v]);
          }
        }
      }

      for (const [id, prop, v] of snapshotEntries) {
        const spec = this.schema.property(prop);
        const baseEv =
          proofs.get(negEdgeKey(id, prop, v)) ?? new Evidence("value", id, prop, v);

        // Share property values across sameAs aliases
        const idNeighbors = this.identity.neighbors(id);
        if (idNeighbors) {
          for (const [other, sameEv] of idNeighbors) {
            const ev = new Evidence("value", other, prop, v, [sameEv, baseEv]);
            if (addEdge(other, prop, v, ev, true)) changed = true;
          }
        }

        if (!spec.isObject() || typeof v !== "string") continue;

        // Share target aliases
        const valNeighbors = this.identity.neighbors(v);
        if (valNeighbors) {
          for (const [other, sameEv] of valNeighbors) {
            const ev = new Evidence("value", id, prop, other, [baseEv, sameEv]);
            if (addEdge(id, prop, other, ev, true)) changed = true;
          }
        }

        // Sub-property propagation
        for (const sup of this.schema.superPropertiesOf(prop)) {
          if (sup !== prop) {
            const ev = new Evidence("sub_property", id, sup, v, [baseEv]);
            if (addEdge(id, sup, v, ev, true)) changed = true;
          }
        }

        // Inverse
        const inv = this.schema.inverses.get(prop);
        if (inv && this.records.has(v)) {
          const ev = new Evidence("inverse", v, inv, id, [baseEv]);
          if (addEdge(v, inv, id, ev, true)) changed = true;
        }

        // Symmetric
        if (spec.symmetric && this.records.has(v)) {
          const ev = new Evidence("symmetric", v, prop, id, [baseEv]);
          if (addEdge(v, prop, id, ev, true)) changed = true;
        }

        // Transitive
        if (spec.transitive) {
          const nextList = values.get(v)?.get(prop);
          if (nextList) {
            for (const w of nextList) {
              if (typeof w !== "string") continue;
              const nextEv =
                proofs.get(negEdgeKey(v, prop, w)) ?? new Evidence("value", v, prop, w);
              const ev = new Evidence("transitive", id, prop, w, [baseEv, nextEv]);
              if (addEdge(id, prop, w, ev, true)) changed = true;
            }
          }
        }
      }

      // Property chains
      for (const [chain, targetProp] of this.schema.propertyChains) {
        for (const startId of values.keys()) {
          let frontier: [string, Evidence[]][] = [[startId, []]];
          for (const stepProp of chain) {
            const nextFrontier: [string, Evidence[]][] = [];
            for (const [cur, pathEvs] of frontier) {
              const nextVals = values.get(cur)?.get(stepProp);
              if (!nextVals) continue;
              for (const nv of nextVals) {
                if (typeof nv !== "string") continue;
                const stepEv =
                  proofs.get(negEdgeKey(cur, stepProp, nv)) ??
                  new Evidence("value", cur, stepProp, nv);
                nextFrontier.push([nv, [...pathEvs, stepEv]]);
              }
            }
            frontier = nextFrontier;
            if (frontier.length === 0) break;
          }
          for (const [endId, pathEvs] of frontier) {
            const ev = new Evidence("property_chain", startId, targetProp, endId, pathEvs);
            if (addEdge(startId, targetProp, endId, ev, true)) changed = true;
          }
        }
      }
    }

    return { values, proofs, inferred };
  }

  private inferDomainAndRange(): boolean {
    let changed = false;
    for (const [id, propMap] of this.relations.values) {
      for (const [prop, list] of propMap) {
        if (list.length === 0) continue;
        const spec = this.schema.property(prop);
        if (spec.domain) {
          const ev = new Evidence("domain", id, prop, spec.domain, [
            this.valueEvidence(id, prop, list[0]!),
          ]);
          if (this.addType(id, spec.domain, ev)) changed = true;
        }
        if (spec.range && spec.isObject()) {
          for (const v of list) {
            if (typeof v !== "string" || !this.records.has(v)) continue;
            const ev = new Evidence("range", v, prop, spec.range, [
              this.valueEvidence(id, prop, v),
            ]);
            if (this.addType(v, spec.range, ev)) changed = true;
          }
        }
      }
    }
    return changed;
  }

  private propagateConsequences(): boolean {
    let changed = false;
    for (const [id, types] of this.typesMap) {
      for (const type of [...types]) {
        const meta = this.schema.conceptMeta(type);
        const membership = this.typeEvidence(id, type);
        for (const rule of meta.requirements) {
          if (!rule.consequences) continue;
          for (const c of rule.consequences(this, id, membership)) {
            switch (c.kind) {
              case "type":
                if (this.addType(c.targetId, c.concept, c.evidence)) changed = true;
                break;
              case "exclude":
                if (this.addExclusion(c.targetId, c.concept, c.evidence)) changed = true;
                break;
              case "value": {
                const key = negEdgeKey(c.targetId, c.prop, c.value);
                if (!this.derivedValues.has(key)) {
                  this.derivedValues.set(key, [c.targetId, c.prop, c.value, c.evidence]);
                  changed = true;
                }
                break;
              }
              case "same":
                if (this.identity.connect(c.leftId, c.rightId, [c.evidence])) changed = true;
                break;
              case "different": {
                const key = pairKey(c.leftId, c.rightId);
                if (!this.derivedDifferences.has(key)) {
                  this.derivedDifferences.set(key, c.evidence);
                  changed = true;
                }
                break;
              }
            }
          }
        }
      }
    }
    return changed;
  }

  private classifyConcepts(): boolean {
    let changed = false;
    for (const id of this.records.keys()) {
      for (const [name, meta] of this.schema.concepts) {
        if (this.instanceOf(id, name)) continue;
        if (!meta.satisfied(this, id)) continue;
        const premises = meta.conditions.map((c) => c.evidence(this, id));
        const ev = new Evidence("inferred", id, "type", name, premises);
        if (this.addType(id, name, ev)) changed = true;
      }
    }
    return changed;
  }

  private propagateExclusions(): boolean {
    let changed = false;
    for (const id of this.records.keys()) {
      for (const [name, meta] of this.schema.concepts) {
        if (this.exclusions.get(id)?.has(name)) continue;
        const ref = meta.refutation(this, id);
        if (ref && this.addExclusion(id, name, ref)) {
          changed = true;
        }
      }
    }
    return changed;
  }

  private checkConsistency(): void {
    const conflicts: Conflict[] = [...this.negativeRelations.conflicts];

    // 1. Identity vs difference conflicts (asserted & derived)
    for (const key of this.differentPairs) {
      const [left, right] = key.split("\0") as [string, string];
      if (this.sameAs(left, right)) {
        conflicts.push(
          Conflict.build(
            "identity",
            left,
            `:${left} と :${right} は別個体と明示されていますが、同一個体です。`,
            [this.identityEvidence(left, right), new Evidence("different", left, "different_from", right)],
          ),
        );
      }
    }
    for (const [key, diffEv] of this.derivedDifferences) {
      const [left, right] = key.split("\0") as [string, string];
      if (this.sameAs(left, right)) {
        conflicts.push(
          Conflict.build(
            "identity",
            left,
            `:${left} と :${right} は別個体と推論されましたが、同一個体です。`,
            [this.identityEvidence(left, right), diffEv],
          ),
        );
      }
    }

    // 2. Functional literal properties
    const functionalLiterals = [...this.schema.properties.values()].filter(
      (p) => p.isLiteral() && p.functional,
    );

    for (const [id, types] of this.typesMap) {
      const rec = this.records.get(id)!;

      for (const spec of functionalLiterals) {
        const vals = [...new Set(this.propertyValues(id, spec.name))];
        if (vals.length > 1) {
          conflicts.push(
            Conflict.build(
              "functional",
              id,
              `:${id} の :${spec.name} は functional ですが、異なる値 ${JSON.stringify(vals)} があります。`,
              [
                new Evidence("functional", id, spec.name, 1),
                ...vals.map((v) => this.valueEvidence(id, spec.name, v)),
              ],
            ),
          );
        }
      }

      // 3. Closed property violations by inferred edges
      const inferredForId = this.relations.inferred.get(id);
      if (inferredForId) {
        for (const [prop, infVals] of inferredForId) {
          if (!rec.closedProperties.has(prop)) continue;
          const rawListed = rec.props.get(prop);
          const listed = rawListed == null ? [] : Array.isArray(rawListed) ? rawListed : [rawListed];
          for (const val of infVals) {
            if (typeof val !== "string") continue;
            const facts: Evidence[] = [
              this.closureEvidence(id, prop),
              this.valueEvidence(id, prop, val),
            ];
            let outside = true;
            for (const candidate of listed) {
              if (typeof candidate !== "string") {
                outside = false;
                break;
              }
              const diff = this.differenceEvidence(val, candidate);
              if (!diff) {
                outside = false;
                break;
              }
              facts.push(this.valueEvidence(id, prop, candidate), diff);
            }
            if (outside) {
              conflicts.push(
                Conflict.build(
                  "closure",
                  id,
                  `:${id} の :${prop} は閉鎖済みで、推論された :${val} を含められません。`,
                  facts,
                ),
              );
            }
          }
        }
      }

      // 4. Disjoint pairs coexistence
      for (const [a, b] of this.schema.disjointPairs) {
        if (types.has(a) && types.has(b)) {
          conflicts.push(
            Conflict.build(
              "disjoint",
              id,
              `:${id} に排他な型 :${a} と :${b} が共存しています。`,
              [
                new Evidence("disjoint", a, "disjoint_with", b),
                this.typeEvidence(id, a),
                this.typeEvidence(id, b),
              ],
            ),
          );
        }
      }

      // 5. Exclusion vs membership & requirement violations
      for (const type of types) {
        const excl = this.exclusions.get(id)?.get(type);
        if (excl) {
          conflicts.push(
            Conflict.build(
              "exclusion",
              id,
              `:${id} が :${type} に属することと矛盾します。${excl.label()}`,
              [this.typeEvidence(id, type), excl],
            ),
          );
        }
        const meta = this.schema.conceptMeta(type);
        for (const rule of meta.requirements) {
          if (!rule.violations) continue;
          for (const v of rule.violations(this, id)) {
            conflicts.push(
              Conflict.build(
                "requirement",
                id,
                `:${id} (:${type}) の ${v.message}`,
                [this.typeEvidence(id, type), v.evidence],
              ),
            );
          }
        }
      }
    }

    if (conflicts.length > 0) {
      throw new InconsistencyError(conflicts);
    }
  }
}
