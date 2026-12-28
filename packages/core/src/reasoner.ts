import { localized } from "./language.ts";
import { Conflict, InconsistencyError } from "./conflict.ts";
import { requirementDenial } from "./requirements.ts";
import { Evidence } from "./evidence.ts";
import type { SourceInfo } from "./fact-sources.ts";
import { DefinitionIndex } from "./definition-index.ts";
import { CASE_LIMITS, alternativesOf, type CaseBudget, type OpenCase } from "./case-split.ts";
import { affectedIds, linkGraph, schemaIsLocal } from "./incremental.ts";
import { IdentityGraph } from "./identity.ts";
import { pairKey } from "./name.ts";
import { NegativeRelations, negEdgeKey } from "./negative-relations.ts";
import type { PropertyScalar } from "./property.ts";
import type { RecordSnapshotData } from "./record.ts";
import type { Schema } from "./schema.ts";
import { Snapshot } from "./snapshot.ts";
import { collectRequiredRules, disjointScopes, isCounted, isUniversal, maximumOf, ruleKey, scopeOf } from "./filler.ts";
import { deriveImplications, describeImplication } from "./cardinality-implications.ts";
import { MaxCardinality, MinCardinality } from "./cardinality.ts";
import { PropertyBounds } from "./property-bounds.ts";
import { closedBounds, fillerEvidence, fillerExclusion, fillerText, fillerMatches, minimumOf, type Filler } from "./filler.ts";
import { ComplementOf, allValuesFrom, excludeFiller } from "./axioms.ts";
import type { Axiom, ReasoningContext } from "./types.ts";

export interface RelationGraph {
  readonly values: ReadonlyMap<string, ReadonlyMap<string, readonly PropertyScalar[]>>;
  readonly proofs: ReadonlyMap<string, Evidence>;
  readonly inferred: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<PropertyScalar>>>;
}

/** ある枝で得た結論。proof はほかの枝での根拠を探し、adopt は元の推論へ採り入れる。 */
interface CommonFact {
  readonly proof: (branch: Reasoner) => Evidence | null;
  readonly adopt: (premises: readonly Evidence[]) => boolean;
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
  /** 個体ごとの匿名の制約。値を特定せずに、入れ子の条件や導出した上下限を保持する。 */
  private readonly restrictions = new Map<string, Map<string, readonly [Axiom, Evidence]>>();
  private relations: RelationGraph;
  private negativeRelations: NegativeRelations;

  // Private state follows the lifetime of its snapshot, never a chain of previous worlds.
  private static readonly states = new WeakMap<Snapshot, Reasoner>();
  private readonly active = new Set<string>();
  private readonly incremental: boolean;

  static reason(
    previous: Snapshot | null,
    schema: Schema,
    records: ReadonlyMap<string, RecordSnapshotData>,
    different: ReadonlySet<string>,
    identities: readonly (readonly [string, string])[],
    sources: ReadonlyMap<string, SourceInfo>,
  ): Snapshot {
    if (previous && previous.schema !== schema) throw new TypeError("Expected a previous snapshot of this schema.");
    const old = previous && !identities.length ? Reasoner.states.get(previous) : undefined;
    const affected = previous && old && affectedIds(previous, records, different, sources);
    if (old && affected) {
      if (!affected.size) return old.project(records, true, []);
      const next = new Reasoner(schema, records, different, identities, sources, { old, affected });
      next.infer();
      next.splitCases();
      // A merge can introduce dependencies not present in the original partition.
      if (next.identity.empty) return next.project(records, true, [...next.active]);
    }
    const full = new Reasoner(schema, records, different, identities, sources);
    full.infer();
    full.splitCases();
    return full.project(records, false, [...records.keys()]);
  }

  private constructor(
    schema: Schema,
    records: ReadonlyMap<string, RecordSnapshotData>,
    differentPairs: ReadonlySet<string>,
    assertedIdentityPairs: readonly (readonly [string, string])[],
    sources: ReadonlyMap<string, SourceInfo>,
    reuse?: { old: Reasoner; affected: ReadonlySet<string> },
  ) {
    this.incremental = !!reuse;
    this.schema = schema;
    this.records = records;
    this.differentPairs = differentPairs;
    this.assertedIdentityPairs = assertedIdentityPairs;
    this.sources = new Map(sources);
    this.identity = new IdentityGraph(assertedIdentityPairs);

    if (reuse) {
      for (const [key, row] of reuse.old.derivedValues) {
        if (!reuse.affected.has(row[0])) this.derivedValues.set(key, row);
      }
      for (const [key, proof] of reuse.old.derivedDifferences) {
        if (!key.split("\0").some(id => reuse.affected.has(id))) this.derivedDifferences.set(key, proof);
      }
    }
    for (const [id, rec] of records) {
      if (reuse && !reuse.affected.has(id)) {
        const { old } = reuse;
        this.typesMap.set(id, new Set(old.typesMap.get(id)));
        this.proofs.set(id, new Map(old.proofs.get(id)));
        this.exclusions.set(id, new Map(old.exclusions.get(id)));
        if (old.restrictions.has(id)) this.restrictions.set(id, new Map(old.restrictions.get(id)));
        continue;
      }
      this.active.add(id);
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

  private infer(): void {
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
      if (this.inferCardinalityRestrictions()) changed = true;
      if (this.inferPartitions()) changed = true;
      if (this.inferRestrictionDifferences()) changed = true;
      if (this.applyDeniedDefinitions()) changed = true;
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
  }

  // ---------- Case analysis ----------

  /**
   * 通常の推論が終わっても決まらない「A か B」の条件を、候補ごとに仮定して調べる。
   * 矛盾しないすべての場合に共通する結論だけを採る。上限に達したら未確定のまま残す。
   */
  private splitCases(): void {
    let groups: { ids: ReadonlySet<string>; budget: CaseBudget }[] = [];
    const seen = new Set<string>();
    let linked: ((id: string) => ReadonlySet<string>) | null = null;
    for (const id of this.active) {
      if (seen.has(id) || !this.openCases([id]).length) continue;
      linked ??= this.linkedIndividuals();
      const ids = linked(id);
      for (const member of ids) seen.add(member);
      if (ids.size <= CASE_LIMITS.individuals) groups.push({ ids, budget: { left: CASE_LIMITS.branches } });
    }
    if (!groups.length) return;
    // 元の事実の矛盾は、場合分けの説明を付けずにそのまま報告する。
    this.checkConsistency();
    while (groups.length) {
      groups = groups.filter(({ ids, budget }) => this.explore(ids, new Set(), CASE_LIMITS.depth, budget).adopted);
      if (groups.length) this.infer();
    }
  }

  /** 関係でつながる個体の組。仮定の影響はこの外へ及ばないので、組ごとに独立して調べられる。 */
  private linkedIndividuals(): (id: string) => ReadonlySet<string> {
    if (!schemaIsLocal(this.schema)) {
      const all = new Set(this.records.keys());
      return () => all;
    }
    const same = this.identity.pairs().map(([a, b]) => pairKey(a, b));
    const graph = linkGraph(this.schema, [this.records], [...this.differentPairs, ...same]);
    return (id) => {
      const ids = new Set([id]);
      for (const current of ids) {
        for (const neighbor of graph.get(current) ?? []) if (this.records.has(neighbor)) ids.add(neighbor);
      }
      return ids;
    };
  }

  /** 個体に課された「どれか」の条件のうち、成り立つ候補が決まっていないもの。 */
  private openCases(ids: Iterable<string>, done: ReadonlySet<string> = new Set()): OpenCase[] {
    const out: OpenCase[] = [];
    const seen = new Set(done);
    for (const id of ids) {
      for (const [rule, proof] of this.requiredRules(id)) {
        const alternatives = alternativesOf(rule);
        if (!alternatives) continue;
        const key = `${id}\0${ruleKey(rule)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (alternatives.some((a) => fillerMatches(this, id, a))) continue;
        const open: Filler[] = [];
        const excluded: Evidence[] = [];
        for (const alternative of alternatives) {
          const exclusion = fillerExclusion(this, id, alternative);
          if (exclusion) excluded.push(exclusion);
          else open.push(alternative);
        }
        out.push({ id, key, open, premises: [proof, ...excluded] });
      }
    }
    return out;
  }

  /** 浅い場合分けから順に試す。unresolved は、さらに深く調べる余地があること。 */
  private explore(
    ids: ReadonlySet<string>,
    done: ReadonlySet<string>,
    depth: number,
    budget: CaseBudget,
  ): { readonly adopted: boolean; readonly unresolved: boolean } {
    const skip = new Set(done);
    // 分ける順序だけが違う組み合わせは一度しか調べない。
    let pending = this.openCases(ids, done).map((target) => ({ target, skip: new Set(skip.add(target.key)) }));
    for (let level = 1; level <= depth && pending.length; level++) {
      let adopted = false;
      pending = pending.filter(({ target, skip }) => {
        const result = this.splitCase(target, ids, skip, level - 1, budget);
        if (result === "adopted") adopted = true;
        return result === "unresolved";
      });
      if (adopted) return { adopted, unresolved: true };
    }
    return { adopted: false, unresolved: pending.length > 0 };
  }

  private splitCase(
    target: OpenCase,
    ids: ReadonlySet<string>,
    skip: ReadonlySet<string>,
    depth: number,
    budget: CaseBudget,
  ): "adopted" | "unresolved" | "done" {
    const { id, open } = target;
    const premises = [...target.premises];
    const survivors: { readonly alternative: Filler; readonly branch: Reasoner }[] = [];
    let facts: CommonFact[] = [];
    let unresolved = false;
    const adoptOnly = (alternative: Filler) => {
      const text = typeof alternative === "string" ? alternative : fillerText(alternative);
      return this.assume(id, alternative, new Evidence("union_member", id, "type", text, premises)) ? "adopted" : "done";
    };
    if (open.length === 1) return adoptOnly(open[0]!);
    for (const alternative of open) {
      if (budget.left <= 0) return "done";
      budget.left--;
      const branch = this.fork(ids);
      branch.assume(id, alternative, new Evidence("case_assumption", id, "type", fillerText(alternative)));
      try {
        for (;;) {
          branch.infer();
          branch.checkConsistency();
          if (depth === 0) {
            if (branch.openCases(ids, skip).length) unresolved = true;
            break;
          }
          const nested = branch.explore(ids, skip, depth, budget);
          if (nested.adopted) continue;
          if (nested.unresolved) unresolved = true;
          break;
        }
      } catch (error) {
        if (!(error instanceof InconsistencyError)) throw error;
        premises.push(new Evidence("case_impossible", id, "not_a", fillerText(alternative), error.conflicts.slice(0, 1).map((c) => c.evidence)));
        continue;
      }
      facts = survivors.length ? facts.filter((fact) => fact.proof(branch)) : this.newFacts(branch, ids);
      survivors.push({ alternative, branch });
      if (!facts.length) return unresolved ? "unresolved" : "done";
    }
    if (!survivors.length) {
      throw new InconsistencyError([
        Conflict.build("cases", id, localized(`:${id} に課された条件のどの候補も矛盾します。`, `Every alternative required of :${id} is contradictory.`), premises),
      ]);
    }
    if (survivors.length === 1) return adoptOnly(survivors[0]!.alternative);
    let adopted = false;
    for (const fact of facts) {
      const cases = survivors.map(({ alternative, branch }) =>
        new Evidence("case_branch", id, "type", fillerText(alternative), [fact.proof(branch)!]));
      if (fact.adopt([...premises, ...cases])) adopted = true;
    }
    return adopted ? "adopted" : unresolved ? "unresolved" : "done";
  }

  /** この時点の推論結果を引き継ぎ、ids だけを対象にする写しを作る。 */
  private fork(ids: ReadonlySet<string>): Reasoner {
    const inside = (key: string) => key.split("\0").every((id) => ids.has(id));
    const copy = new Reasoner(
      this.schema,
      new Map([...ids].map((id) => [id, this.records.get(id)!])),
      new Set([...this.differentPairs].filter(inside)),
      this.assertedIdentityPairs.filter(([a, b]) => ids.has(a) && ids.has(b)),
      this.sources,
    );
    for (const id of ids) {
      copy.typesMap.set(id, new Set(this.typesMap.get(id)));
      copy.proofs.set(id, new Map(this.proofs.get(id)));
      copy.exclusions.set(id, new Map(this.exclusions.get(id)));
      const restrictions = this.restrictions.get(id);
      if (restrictions) copy.restrictions.set(id, new Map(restrictions));
    }
    for (const [key, row] of this.derivedValues) if (ids.has(row[0])) copy.derivedValues.set(key, row);
    for (const [key, proof] of this.derivedDifferences) if (inside(key)) copy.derivedDifferences.set(key, proof);
    return copy;
  }

  private assume(id: string, alternative: Filler, evidence: Evidence): boolean {
    return typeof alternative === "string"
      ? this.addType(id, alternative, evidence)
      : this.addRestriction(id, alternative, evidence);
  }

  /** 仮定した枝で新しく分かった事実。ほかの枝でも proof が得られるものが共通の結論になる。 */
  private newFacts(branch: Reasoner, ids: ReadonlySet<string>): CommonFact[] {
    const facts: CommonFact[] = [];
    const conclude = (subject: string, predicate: string, object: unknown, premises: readonly Evidence[]) =>
      new Evidence("case_conclusion", subject, predicate, object, premises);
    for (const id of ids) {
      const types = branch.typesMap.get(id)!;
      for (const name of types) {
        if (this.instanceOf(id, name)) continue;
        facts.push({
          proof: (r) => r.proofs.get(id)?.get(name) ?? null,
          adopt: (premises) => this.addType(id, name, conclude(id, "type", name, premises)),
        });
      }
      const size = (r: Reasoner) => r.typesMap.get(id)!.size + r.exclusions.get(id)!.size + (r.restrictions.get(id)?.size ?? 0);
      if (size(branch) === size(this)) continue;
      for (const name of this.schema.concepts.keys()) {
        if (types.has(name) || this.disjointFrom(id, name) || !branch.disjointFrom(id, name)) continue;
        facts.push({
          proof: (r) => r.exclusionEvidence(id, name),
          adopt: (premises) => this.addExclusion(id, name, conclude(id, "not_a", name, premises)),
        });
      }
    }
    for (const [key, [id, prop, value]] of branch.derivedValues) {
      if (this.derivedValues.has(key)) continue;
      facts.push({
        proof: (r) => r.derivedValues.get(key)?.[3] ?? null,
        adopt: (premises) => {
          this.derivedValues.set(key, [id, prop, value, conclude(id, prop, value, premises)]);
          return true;
        },
      });
    }
    for (const key of branch.derivedDifferences.keys()) {
      const [a, b] = key.split("\0") as [string, string];
      if (this.differenceEvidence(a, b)) continue;
      facts.push({
        proof: (r) => r.differenceEvidence(a, b),
        adopt: (premises) => {
          this.derivedDifferences.set(key, conclude(a, "different_from", b, premises));
          return true;
        },
      });
    }
    return facts;
  }

  /** 匿名の制約のうち、分かっている事実で反証されるもの。 */
  private restrictionConflicts(): Conflict[] {
    const conflicts: Conflict[] = [];
    for (const [id, rules] of this.restrictions) {
      for (const [rule, proof] of rules.values()) {
        const refutation = rule.refutation(this, id);
        if (refutation) conflicts.push(Conflict.build("requirement", id, localized(refutation.label({ lang: "ja" }), refutation.label()), [proof, refutation]));
      }
    }
    return conflicts;
  }

  private project(records: ReadonlyMap<string, RecordSnapshotData>, incremental: boolean, ids: string[]): Snapshot {
    this.checkConsistency();
    const snapshot = new Snapshot(
      this.schema,
      records,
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
      incremental,
      ids,
      this.restrictions,
    );
    Reasoner.states.set(snapshot, this);
    return snapshot;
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

    const empty = this.schema.emptyConceptProof(concept);
    if (empty) return new Evidence("empty_class", id, "not_a", concept, [empty]);
    // 匿名の必要条件（和集合・補集合など）と両立しない概念には属せない。
    for (const [rule, proof] of this.requiredRules(id)) {
      if (rule.kind === "parent" || isCounted(rule) || isUniversal(rule)) continue;
      if (disjointScopes(this.schema, rule, concept)) {
        return new Evidence("requirement_conflict", id, "conflicts", concept, [proof]);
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
    return collectRequiredRules(
      this.schema,
      types,
      (type) => this.typeEvidence(id, type),
      this.restrictions.get(id),
    );
  }

  private addRestriction(id: string, rule: Axiom, ev: Evidence): boolean {
    if (!this.records.has(id)) return false;
    let map = this.restrictions.get(id);
    if (!map) {
      map = new Map();
      this.restrictions.set(id, map);
    }
    const key = ruleKey(rule);
    if (map.has(key)) return false;
    map.set(key, Object.freeze([rule, ev] as const));
    return true;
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

    return requirementDenial(this, id, prop, value);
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

    // 3. An individual of an enumerated concept is the one member it can still be
    for (const meta of this.schema.enumerations()) {
      for (const id of this.records.keys()) {
        if (!this.instanceOf(id, meta.name) || meta.members.some((m) => this.identity.same(id, m))) continue;
        const premises = [this.typeEvidence(id, meta.name)];
        const left = meta.members.filter((m) => {
          const diff = this.differenceEvidence(id, m);
          if (diff) premises.push(diff);
          return !diff;
        });
        if (left.length === 1 && this.identity.connect(id, left[0]!, premises)) changed = true;
      }
    }

    // 4. Concept hasKey declarations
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
        for (const [rule, proof] of [...(this.restrictions.get(from)?.values() ?? [])]) {
          for (const to of members) {
            if (to === from) continue;
            const shared = new Evidence("nested_requirement", to, "satisfies", proof.localizedObject() ?? rule.kind, [
              this.identityEvidence(to, from),
              proof,
            ]);
            if (this.addRestriction(to, rule, shared)) changed = true;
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
      if (!this.active.has(id)) continue;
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
    for (const id of this.active) {
      for (const [rule, membership] of this.requiredRules(id)) {
        if (rule.kind === "parent") {
          const name = (rule as unknown as { name: string }).name;
          const ev = new Evidence("inherited", id, "type", name, [membership]);
          if (this.addType(id, name, ev)) changed = true;
          continue;
        }
        {
          if (!rule.consequences) continue;
          for (const c of rule.consequences(this, id, membership)) {
            switch (c.kind) {
              case "restrict":
                if (this.addRestriction(c.targetId, c.rule, c.evidence)) changed = true;
                break;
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

  /**
   * 値が一つまでのプロパティに値が必要なら、必要条件はすべてその一つの値に課される。
   * 「上限 1」と、値の条件を全称にしたものを制約として加え、互いの矛盾や値の型を導く。
   */
  private applyFunctionalLimits(id: string): boolean {
    const rules = this.requiredRules(id).filter(([rule]) => isCounted(rule) || isUniversal(rule));
    const propOf = (rule: Axiom) => (rule as unknown as { prop: string }).prop;
    let changed = false;
    for (const [lower, proof] of rules) {
      if (minimumOf(lower) === 0) continue;
      const supers = this.schema.superPropertiesOf(propOf(lower));
      for (const prop of supers) {
        if (!this.schema.property(prop).functional) continue;
        const limit = new Evidence("functional", id, prop, 1);
        if (this.addRestriction(id, new MaxCardinality(prop, 1), limit)) changed = true;
        const apply = (scope: Filler, premises: readonly Evidence[]) => {
          const rule = allValuesFrom(prop, { isA: scope });
          const ev = new Evidence("nested_requirement", id, "satisfies", fillerText(rule), [...premises, limit]);
          if (this.addRestriction(id, rule, ev)) changed = true;
        };
        const scope = scopeOf(lower);
        if (scope !== null) apply(scope, [proof]);
        for (const [universal, reason] of rules) {
          if (isUniversal(universal) && propOf(universal) !== prop && supers.has(propOf(universal))) {
            const target = (universal as unknown as { target: Filler }).target;
            apply(universal.kind === "all_values_from_not" ? new ComplementOf(target) : target, [proof, reason]);
          }
        }
      }
    }
    return changed;
  }

  /** 型の個数制約・全称制約と観測した値の個数から、新しい匿名の制約を導く。 */
  private inferCardinalityRestrictions(): boolean {
    let changed = false;
    for (const id of this.active) {
      if (this.applyFunctionalLimits(id)) changed = true;
      const sources = new Map<Axiom, Evidence>();
      for (const [rule, proof] of this.requiredRules(id)) {
        if ((isCounted(rule) || isUniversal(rule)) && !sources.has(rule)) sources.set(rule, proof);
      }
      if (sources.size === 0) continue;
      const props = new Set<string>();
      for (const rule of sources.keys()) {
        if (isCounted(rule) && maximumOf(rule) !== null && scopeOf(rule) === null) {
          props.add((rule as unknown as { prop: string }).prop);
        }
      }
      for (const prop of props) this.observedMinima(id, prop, sources);
      if (this.schema.disjointPropertyPairs.length > 0) {
        // 下位プロパティの既知の値の個数も、排他的な下位との合算に使う。
        for (const prop of this.relations.values.get(id)?.keys() ?? []) {
          const spec = this.schema.property(prop);
          if (spec.isObject() && spec.superProperties.length > 0) this.observedMinima(id, prop, sources);
        }
        // 閉鎖と機能性による上限も、明示した上限と同じ計算に渡す。
        const parents = new Set<string>();
        for (const rule of sources.keys()) {
          if (!isCounted(rule) || minimumOf(rule) === 0) continue;
          const prop = (rule as unknown as { prop: string }).prop;
          if (this.schema.property(prop).superProperties.length === 0) continue;
          for (const sup of this.schema.superPropertiesOf(prop)) parents.add(sup);
        }
        for (const prop of parents) {
          const bound = this.upperBound(id, prop, Number.POSITIVE_INFINITY);
          if (bound && bound.evidence.kind !== "required_rule") {
            sources.set(new MaxCardinality(prop, bound.count), bound.evidence);
          }
        }
      }
      for (const imp of deriveImplications(this.schema, [...sources.keys()])) {
        const facts = imp.reasons.map((r) => sources.get(r)!).filter((e) => e !== undefined);
        const prop = (imp.rule as unknown as { prop: string }).prop;
        const ev = new Evidence("derived_bound", id, prop, describeImplication(imp.kind, imp.rule), facts);
        sources.set(imp.rule, ev);
        if (this.addRestriction(id, imp.rule, ev)) changed = true;
      }
    }
    return changed;
  }

  /**
   * 定義された概念に属さないと分かり、定義の他の条件がすべて成り立つなら、残る条件は成り立たない。
   * 否定を表せる条件（制約・和集合・補集合・概念名）だけを個体の制約として引き継ぐ。
   */
  private applyDeniedDefinitions(): boolean {
    let changed = false;
    for (const id of this.active) {
      const excluded = this.exclusions.get(id)!;
      for (const name of [...excluded.keys()]) {
        const meta = this.schema.conceptMeta(name);
        for (const rule of meta.axioms) {
          const facts = meta.deniedConditionFacts(this, id, rule);
          if (!facts) continue;
          const reason = new Evidence("denied_definition", id, "not_a", fillerText(rule), facts);
          for (const c of excludeFiller(id, rule, reason)) {
            if (c.kind === "exclude" && this.addExclusion(c.targetId, c.concept, c.evidence)) changed = true;
            else if (c.kind === "type" && this.addType(c.targetId, c.concept, c.evidence)) changed = true;
            else if (c.kind === "restrict" && this.addRestriction(c.targetId, c.rule, c.evidence)) changed = true;
          }
        }
      }
    }
    return changed;
  }

  /** 片方に課された条件をもう片方が満たせないなら、二者は別個体。 */
  private inferRestrictionDifferences(): boolean {
    let changed = false;
    const ids = [...this.records.keys()];
    const excludedIds = ids.filter(id => this.exclusions.get(id)!.size > 0);
    if (!excludedIds.length && !this.restrictions.size) return false;
    const record = (a: string, b: string, ev: Evidence): void => {
      const key = pairKey(a, b);
      if (this.differentPairs.has(key) || this.derivedDifferences.has(key)) return;
      this.derivedDifferences.set(key, ev);
      changed = true;
    };
    for (const a of ids) {
      const rules = [...(this.restrictions.get(a)?.values() ?? [])];
      const types = this.typesMap.get(a)!;
      // Negative evidence and functional relations may imply differences across components.
      const targets = this.incremental && !this.active.has(a) ? this.active : rules.length ? ids : excludedIds;
      for (const b of targets) {
        if (a === b || this.identity.same(a, b)) continue;
        const key = pairKey(a, b);
        if (this.differentPairs.has(key) || this.derivedDifferences.has(key)) continue;
        let found: Evidence | null = null;
        for (const [type, excl] of this.exclusions.get(b) ?? []) {
          if (types.has(type)) {
            found = new Evidence("different", a, "different_from", b, [this.typeEvidence(a, type), excl]);
            break;
          }
        }
        for (const [rule, proof] of rules) {
          if (found) break;
          const ref = rule.refutation(this, b);
          if (ref) found = new Evidence("different", a, "different_from", b, [proof, ref]);
        }
        if (found) record(a, b, found);
      }
    }
    return changed;
  }

  /**
   * prop の値の個数の上限。機能性、閉鎖した一覧、必要条件の上限のうち最小のもの。
   * threshold を超える上限は返さない。
   */
  private upperBound(id: string, prop: string, threshold: number): { count: number; evidence: Evidence } | null {
    let best: { count: number; evidence: Evidence } | null = null;
    const offer = (count: number, evidence: Evidence): void => {
      if (count <= threshold && (!best || count < best.count)) best = { count, evidence };
    };
    for (const sup of this.schema.superPropertiesOf(prop)) {
      if (this.schema.property(sup).functional) offer(1, new Evidence("functional", id, sup, 1));
    }
    for (const bound of closedBounds(this, id, prop, null)) {
      offer(bound.candidates.length, new Evidence("max_cardinality", id, prop, bound.candidates.length, bound.facts));
    }
    const supers = this.schema.superPropertiesOf(prop);
    for (const [rule, proof] of this.requiredRules(id)) {
      if (!isCounted(rule) || scopeOf(rule) !== null) continue;
      const max = maximumOf(rule);
      if (max === null || !supers.has((rule as unknown as { prop: string }).prop)) continue;
      offer(max, proof);
    }
    return best;
  }

  /**
   * 上位プロパティの枠を排他的な下位プロパティの必要数が占めるとき、
   * どの下位にも入れない値を除いて、残る一つの下位プロパティの辺を補う。
   */
  private inferPartitions(): boolean {
    if (this.schema.disjointPropertyPairs.length === 0) return false;
    let changed = false;
    for (const id of this.active) {
      const sources = new Map<Axiom, Evidence>();
      const limits: [Axiom, Evidence][] = [];
      for (const [rule, proof] of this.requiredRules(id)) {
        if (!isCounted(rule)) continue;
        const prop = (rule as unknown as { prop: string }).prop;
        if (minimumOf(rule) > 0 && this.schema.property(prop).superProperties.length > 0 && !sources.has(rule)) {
          sources.set(rule, proof);
        }
        const max = maximumOf(rule);
        if (max !== null && max > 0 && scopeOf(rule) !== null) limits.push([rule, proof]);
      }
      const propMap = this.relations.values.get(id);
      for (const prop of propMap?.keys() ?? []) {
        const spec = this.schema.property(prop);
        if (spec.isObject() && spec.superProperties.length > 0) this.observedMinima(id, prop, sources);
      }
      if (sources.size === 0) continue;
      const bounds = new PropertyBounds(this.schema, [...sources.keys()]);
      const results: Evidence[] = [];
      bounds.eachGroup((parent, parts, total) => {
        const values = this.objectValues(id, parent);
        if (values.length === 0) return;
        let limit = this.upperBound(id, parent, total);
        if (!limit && parts.length === 1 && values.length > 1) {
          limit = this.upperBound(id, parent, total + values.length - 1);
        }
        if (!limit || limit.count < total) return;
        this.partitionValues(id, parent, parts, sources, values, limit.evidence, limit.count - total, null, results);
      });
      for (const [rule, proof] of limits) {
        const q = scopeOf(rule)!;
        const prop = (rule as unknown as { prop: string }).prop;
        const values = this.objectValues(id, prop).filter((v) => this.records.has(v));
        if (values.length === 0) continue;
        bounds.forScope(q)?.eachGroup((parent, parts, total) => {
          if (parent !== prop || total !== maximumOf(rule)) return;
          this.partitionValues(id, parent, parts, sources, values, proof, 0, q, results);
        });
      }
      for (const ev of results) {
        if (ev.kind === "partition_exclusion") {
          if (this.addExclusion(ev.subject, String(ev.object), ev)) changed = true;
        } else {
          const key = negEdgeKey(ev.subject, ev.predicate, ev.object as string);
          if (!this.derivedValues.has(key) && !this.propertyValues(ev.subject, ev.predicate).includes(ev.object as string)) {
            this.derivedValues.set(key, [ev.subject, ev.predicate, ev.object as string, ev]);
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  private objectValues(id: string, prop: string): string[] {
    return [...new Set(this.propertyValues(id, prop))].filter((v): v is string => typeof v === "string");
  }

  private partitionValues(
    id: string,
    parent: string,
    parts: readonly Axiom[],
    sources: ReadonlyMap<Axiom, Evidence>,
    values: readonly string[],
    limit: Evidence,
    remaining: number,
    qualifier: string | Axiom | null,
    out: Evidence[],
  ): void {
    const partProp = (r: Axiom): string => (r as unknown as { prop: string }).prop;
    const known = new Set(parts.flatMap((r) => this.propertyValues(id, partProp(r))));
    for (const value of values) {
      if (known.has(value)) continue;
      let outside: Evidence[] = [];
      if (remaining > 0) {
        const found = this.outsideMinimum(id, parent, remaining, partProp(parts[0]!), value);
        if (!found) continue;
        outside = found;
      }
      const denials = new Map<Axiom, Evidence>();
      for (const r of parts) {
        const proof = this.negativeEvidence(id, partProp(r), value);
        if (proof) denials.set(r, proof);
      }
      const possible = parts.filter((r) => !denials.has(r));
      if (possible.length > 1) continue;
      const facts = [this.valueEvidence(id, parent, value), limit, ...outside];
      if (qualifier !== null && fillerMatches(this, value, qualifier)) facts.push(fillerEvidence(this, value, qualifier));
      for (const r of parts) facts.push(sources.get(r)!);
      // 型付きの全枠が埋まり、そのどれにも入れない値は対象の型に属せない。
      if (qualifier !== null && !fillerMatches(this, value, qualifier)) {
        if (possible.length > 0 || typeof qualifier !== "string" || this.disjointFrom(value, qualifier)) continue;
        out.push(new Evidence("partition_exclusion", value, "not_a", qualifier, [...facts, ...denials.values()]));
        continue;
      }
      // 全枝が否定された場合も、他の枝の否定から最後の辺が必須になる。衝突は不動点で検査する。
      const chosen = possible[0] ?? parts[0]!;
      for (const [r, d] of denials) if (r !== chosen) facts.push(d);
      out.push(new Evidence("property_partition", id, partProp(chosen), value, facts));
    }
  }

  // 下位の辺が否定された既知の値は、その下位の必須数と重ならない。値同士の相異性も必要。
  private outsideMinimum(id: string, parent: string, needed: number, child: string, distinctFrom: string): Evidence[] | null {
    const denied: [string, Evidence[]][] = [];
    for (const v of this.objectValues(id, parent)) {
      if (v === distinctFrom) continue;
      const proof = this.negativeEvidence(id, child, v);
      if (!proof) continue;
      const diff = this.differenceEvidence(v, distinctFrom);
      if (!diff) continue;
      denied.push([v, [this.valueEvidence(id, parent, v), proof, diff]]);
    }
    const chosen: [string, Evidence[]][] = [];
    const search = (start: number): boolean => {
      if (chosen.length === needed) return true;
      for (let i = start; i < denied.length; i++) {
        const cand = denied[i]!;
        if (!chosen.every(([c]) => this.differentFrom(c, cand[0]))) continue;
        chosen.push(cand);
        if (search(i + 1)) return true;
        chosen.pop();
      }
      return false;
    };
    if (!search(0)) return null;
    const facts = chosen.flatMap(([, f]) => f);
    for (let i = 0; i < chosen.length; i++) {
      for (let j = i + 1; j < chosen.length; j++) facts.push(this.differenceEvidence(chosen[i]![0], chosen[j]![0])!);
    }
    return facts;
  }

  // 確認できた値の個数（相異性の証明できた数）を、型の下限と同じく上限との比較に使う。
  private observedMinima(id: string, prop: string, sources: Map<Axiom, Evidence>): void {
    const values = [...new Set(this.propertyValues(id, prop))].filter((v): v is string => typeof v === "string");
    if (values.length === 0) return;
    const groups = new Map<string | null, string[]>([[null, values]]);
    for (const v of values) {
      for (const type of this.typesMap.get(v) ?? []) {
        const list = groups.get(type) ?? [];
        list.push(v);
        groups.set(type, list);
      }
    }
    for (const [type, targets] of groups) {
      let best: MinCardinality | null = null;
      for (let n = targets.length; n >= 1; n--) {
        const rule = type === null ? new MinCardinality(prop, n) : new MinCardinality(prop, n, { isA: type });
        if (rule.satisfied(this, id)) {
          best = rule;
          break;
        }
      }
      if (best) sources.set(best, best.evidence(this, id));
    }
  }

  private classifyConcepts(): boolean {
    const index = DefinitionIndex.for(this.schema);
    let changed = false;
    for (const id of this.active) {
      for (const meta of index.candidates(id, this.relations)) {
        const name = meta.name;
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
    const index = DefinitionIndex.for(this.schema);
    let changed = false;
    for (const id of this.active) {
      for (const meta of index.candidates(id, this.relations, this.negativeRelations)) {
        const name = meta.name;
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
            localized(`:${left} と :${right} は別個体と明示されていますが、同一個体です。`, `:${left} and :${right} are asserted to be different but refer to the same individual.`),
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
            localized(`:${left} と :${right} は別個体と推論されましたが、同一個体です。`, `:${left} and :${right} are inferred to be different but refer to the same individual.`),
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
              localized(`:${id} の :${spec.name} は functional ですが、異なる値 ${JSON.stringify(vals)} があります。`, `The functional property :${spec.name} has distinct values ${JSON.stringify(vals)} for :${id}.`),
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
          const vocabulary = this.schema.property(prop).vocabulary;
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
              if (vocabulary) {
                if (!this.schema.vocabulary(vocabulary).differ(val, candidate)) {
                  outside = false;
                  break;
                }
                facts.push(this.valueEvidence(id, prop, candidate));
                continue;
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
                  localized(`:${id} の :${prop} は閉鎖済みで、推論された :${val} を含められません。`, `The closed set of :${prop} values for :${id} excludes the inferred value :${val}.`),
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
              localized(`:${id} に排他な型 :${a} と :${b} が共存しています。`, `:${id} belongs to disjoint classes :${a} and :${b}.`),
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
              localized(`:${id} が :${type} に属することと矛盾します。${excl.label({ lang: "ja" })}`, `Membership of :${id} in :${type} is inconsistent. ${excl.label()}`),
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
                localized(`:${id} (:${type}) の ${v.messageJa ?? v.evidence.label({ lang: "ja" })}`, `For :${id} (:${type}), ${v.message}`),
                [this.typeEvidence(id, type), v.evidence],
              ),
            );
          }
        }
      }
    }

    // 型の条件から直接説明できる矛盾を優先する。
    if (conflicts.length === 0) conflicts.push(...this.restrictionConflicts());
    if (conflicts.length > 0) {
      throw new InconsistencyError(conflicts);
    }
  }
}
