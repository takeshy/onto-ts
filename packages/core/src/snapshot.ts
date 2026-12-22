import { english, localized, type LanguageOptions } from "./language.ts";
import { MethodConflictError } from "./conflict.ts";
import { requirementDenial } from "./requirements.ts";
import { calculate, derive, type Formulas } from "./calculation.ts";
import { calculationsFor, type CalculatedValue } from "./document-calculations.ts";
import { aggregate, type AggregateOptions, type AggregateResult } from "./aggregate.ts";
import { questions, type Question, type QuestionOptions } from "./questions.ts";
import { auditSnapshot, type AuditOptions, type AuditRecord } from "./audit.ts";
import { counterfactuals, type CounterfactualOptions, type CounterfactualReport } from "./counterfactuals.ts";
import { SnapshotDiff } from "./diff.ts";
import { Evidence } from "./evidence.ts";
import type { SourceInfo } from "./fact-sources.ts";
import type { IdentityGraph } from "./identity.ts";
import { pairKey } from "./name.ts";
import { negEdgeKey, type NegativeRelations } from "./negative-relations.ts";
import { runWhatIf, type Preview } from "./preview.ts";
import {
  MethodResolution,
  ProjectedIndividual,
  type SnapshotResolver,
} from "./projected-individual.ts";
import type { PropertyScalar } from "./property.ts";
import type { RelationGraph } from "./reasoner.ts";
import type { RecordSnapshotData } from "./record.ts";
import type { Schema } from "./schema.ts";
import {
  executeSparql,
  snapshotToRdfGraph,
  type RdfTriple,
  type SparqlBinding,
} from "./sparql.ts";
import { snapshotToTurtle } from "./turtle.ts";
import {
  conceptName,
  individualId,
  type ConceptRef,
  type ConceptToken,
  type IndividualRef,
  type MethodMap,
  type Axiom,
  type ReasoningContext,
} from "./types.ts";
import { collectRequiredRules, disjointScopes, isCounted, isUniversal } from "./filler.ts";
import { World } from "./world.ts";
import { collectCitations, type Citation } from "./citations.ts";
import { individualReport, missingFacts, type FactNeed, type IndividualReport, type ReportOptions, type MissingFactsOptions } from "./report.ts";

export type ClassificationStatus = "entailed" | "refuted" | "unknown";

export type ClassificationResult<M extends MethodMap = MethodMap> =
  | {
      readonly status: "entailed";
      readonly value: ProjectedIndividual & M;
      readonly evidence: Evidence;
    }
  | {
      readonly status: "refuted";
      readonly evidence: Evidence;
    }
  | {
      readonly status: "unknown";
      readonly evidence: Evidence;
      explain(options?: LanguageOptions): string;
    };

export type MatchResult<Tokens extends readonly ConceptToken<string, MethodMap>[]> =
  | {
      [K in keyof Tokens]: Tokens[K] extends ConceptToken<infer N, infer M>
        ? {
            readonly concept: N;
            readonly value: ProjectedIndividual & M;
            readonly evidence: Evidence;
          }
        : never;
    }[number]
  | {
      readonly concept: "unknown";
      readonly candidates: readonly string[];
    }
  | {
      readonly concept: "ambiguous";
      readonly matched: readonly string[];
    };

export interface ProofSet {
  readonly proofs: readonly Evidence[];
  readonly complete: boolean;
  readonly trials: number;
}

export interface FactReference {
  readonly id: string;
  readonly kind: "type" | "neg_type" | "value" | "negative" | "closed";
  readonly detail: string;
}

export class Snapshot implements ReasoningContext, SnapshotResolver {
  readonly schema: Schema;
  readonly records: ReadonlyMap<string, RecordSnapshotData>;
  readonly individuals: ReadonlyMap<string, ProjectedIndividual>;
  readonly differentPairs: ReadonlySet<string>;
  readonly assertedIdentityPairs: readonly (readonly [string, string])[];
  readonly sources: ReadonlyMap<string, SourceInfo>;
  readonly incremental: boolean;
  readonly recomputedIds: readonly string[];

  private readonly typesMap: ReadonlyMap<string, ReadonlySet<string>>;
  private readonly proofsMap: ReadonlyMap<string, ReadonlyMap<string, Evidence>>;
  private readonly exclusions: ReadonlyMap<string, ReadonlyMap<string, Evidence>>;
  private readonly relations: RelationGraph;
  private readonly negativeRelations: NegativeRelations;
  private readonly identity: IdentityGraph;
  private readonly derivedDifferences: ReadonlyMap<string, Evidence>;
  private readonly restrictions: ReadonlyMap<string, ReadonlyMap<string, readonly [Axiom, Evidence]>>;

  constructor(
    schema: Schema,
    records: ReadonlyMap<string, RecordSnapshotData>,
    typesMap: ReadonlyMap<string, ReadonlySet<string>>,
    proofsMap: ReadonlyMap<string, ReadonlyMap<string, Evidence>>,
    exclusions: ReadonlyMap<string, ReadonlyMap<string, Evidence>>,
    relations: RelationGraph,
    negativeRelations: NegativeRelations,
    identity: IdentityGraph,
    differentPairs: ReadonlySet<string>,
    derivedDifferences: ReadonlyMap<string, Evidence>,
    assertedIdentityPairs: readonly (readonly [string, string])[],
    sources: ReadonlyMap<string, SourceInfo> = new Map(),
    incremental = false,
    recomputedIds: readonly string[] = [],
    restrictions: ReadonlyMap<string, ReadonlyMap<string, readonly [Axiom, Evidence]>> = new Map(),
  ) {
    this.restrictions = restrictions;
    this.schema = schema;
    this.records = records;
    this.typesMap = typesMap;
    this.proofsMap = proofsMap;
    this.exclusions = exclusions;
    this.relations = relations;
    this.negativeRelations = negativeRelations;
    this.identity = identity;
    this.differentPairs = differentPairs;
    this.derivedDifferences = derivedDifferences;
    this.assertedIdentityPairs = assertedIdentityPairs;
    this.sources = new Map(sources);
    this.incremental = incremental;
    this.recomputedIds = Object.freeze([...recomputedIds].sort());

    const indMap = new Map<string, ProjectedIndividual>();
    for (const [id, rec] of records) {
      indMap.set(id, new ProjectedIndividual(rec, typesMap.get(id)!, this));
    }
    this.individuals = indMap;
    Object.freeze(this);
  }

  get(id: string): ProjectedIndividual {
    const item = this.individuals.get(id);
    if (!item) {
      throw new RangeError(`未登録の個体 :${id}`);
    }
    return item;
  }

  resolve(value: PropertyScalar): unknown {
    if (typeof value === "string") {
      return this.individuals.get(value) ?? value;
    }
    return value;
  }

  // ---------- Discriminated-union & type-guard API ----------

  classify<Name extends string, M extends MethodMap>(
    target: IndividualRef,
    concept: ConceptToken<Name, M>,
  ): ClassificationResult<M>;
  classify(target: IndividualRef, concept: string): ClassificationResult<MethodMap>;
  classify(target: IndividualRef, concept: ConceptRef): ClassificationResult<MethodMap> {
    const id = individualId(target);
    const name = conceptName(concept);
    this.schema.conceptMeta(name);
    const item = this.get(id);
    const ev = this.evidence(id, name);

    if (this.instanceOf(id, name)) {
      return {
        status: "entailed",
        value: item as ProjectedIndividual & MethodMap,
        evidence: ev,
      };
    }
    if (this.disjointFrom(id, name)) {
      return {
        status: "refuted",
        evidence: ev,
      };
    }
    return {
      status: "unknown",
      evidence: ev,
      explain: (options) => ev.explainNot(options),
    };
  }

  classification(
    target: IndividualRef,
    concept: ConceptRef,
  ): { readonly status: ClassificationStatus; readonly evidence: Evidence } {
    const res = this.classify(target, conceptName(concept));
    return Object.freeze({ status: res.status, evidence: res.evidence });
  }

  status(target: IndividualRef, concept: ConceptRef): ClassificationStatus {
    return this.classify(target, conceptName(concept)).status;
  }

  classifyValue(target: IndividualRef, prop: string, rawValue: unknown): ClassificationStatus {
    const id = individualId(target);
    this.get(id);
    const spec = this.schema.property(prop);
    const value = spec.normalizeOne(rawValue);
    const vals = this.propertyValues(id, prop);
    if (vals.includes(value)) return "entailed";
    if (spec.isObject() && typeof value === "string") {
      for (const v of vals) {
        if (typeof v === "string" && this.sameAs(v, value)) return "entailed";
      }
    }
    if (this.negativeEvidence(id, prop, value) !== null) return "refuted";
    if (spec.isLiteral() && spec.functional && vals.length > 0 && !vals.includes(value)) {
      return "refuted";
    }
    if (spec.isObject() && typeof value === "string") {
      const owner = this.closureOwner(id, prop);
      if (owner) {
        const closedVals = this.propertyValues(owner, prop);
        if (
          closedVals.every((v) => typeof v === "string" && this.differentFrom(v, value))
        ) {
          return "refuted";
        }
      }
    }
    return "unknown";
  }

  match<const Tokens extends readonly ConceptToken<string, MethodMap>[]>(
    target: IndividualRef,
    concepts: Tokens,
  ): MatchResult<Tokens> {
    const id = individualId(target);
    const item = this.get(id);
    const matched: ConceptToken<string, MethodMap>[] = [];
    for (const token of concepts) {
      this.schema.conceptMeta(token.name);
      if (this.instanceOf(id, token.name)) {
        matched.push(token);
      }
    }
    if (matched.length === 1) {
      const winner = matched[0]!;
      return {
        concept: winner.name,
        value: item,
        evidence: this.evidence(id, winner.name),
      } as MatchResult<Tokens>;
    }
    if (matched.length > 1) {
      return {
        concept: "ambiguous",
        matched: Object.freeze(matched.map((t) => t.name)),
      };
    }
    return {
      concept: "unknown",
      candidates: Object.freeze(concepts.map((t) => t.name)),
    };
  }

  is<Name extends string, M extends MethodMap>(
    individual: ProjectedIndividual,
    concept: ConceptToken<Name, M>,
  ): individual is ProjectedIndividual & M {
    this.schema.conceptMeta(concept.name);
    return this.instanceOf(individual.id, concept.name);
  }

  as<Name extends string, M extends MethodMap>(
    target: IndividualRef,
    concept: ConceptToken<Name, M>,
  ): (ProjectedIndividual & M) | undefined {
    const id = individualId(target);
    this.schema.conceptMeta(concept.name);
    if (!this.instanceOf(id, concept.name)) return undefined;
    return this.get(id) as ProjectedIndividual & M;
  }

  // ---------- Querying ----------

  instancesOf<Name extends string, M extends MethodMap>(
    concept: ConceptToken<Name, M>,
  ): readonly (ProjectedIndividual & M)[];
  instancesOf(concept: string): readonly ProjectedIndividual[];
  instancesOf(concept: ConceptRef): readonly ProjectedIndividual[] {
    const name = conceptName(concept);
    this.schema.conceptMeta(name);
    const out: ProjectedIndividual[] = [];
    for (const [id, item] of this.individuals) {
      if (this.instanceOf(id, name)) out.push(item);
    }
    return Object.freeze(out);
  }

  subjects(prop: string, rawValue: unknown): readonly ProjectedIndividual[] {
    const spec = this.schema.property(prop);
    const value = spec.normalizeOne(rawValue);
    const out: ProjectedIndividual[] = [];
    for (const [id, item] of this.individuals) {
      const vals = this.propertyValues(id, prop);
      if (
        vals.includes(value) ||
        (spec.isObject() &&
          typeof value === "string" &&
          vals.some((v) => typeof v === "string" && this.sameAs(v, value)))
      ) {
        out.push(item);
      }
    }
    return Object.freeze(out);
  }

  shortestPath(
    from: IndividualRef,
    to: IndividualRef,
    prop?: string,
  ): readonly { readonly from: string; readonly prop: string; readonly to: string }[] | null {
    const start = individualId(from);
    const goal = individualId(to);
    this.get(start);
    this.get(goal);
    if (prop !== undefined) this.schema.objectProperty(prop);
    if (start === goal) return Object.freeze([]);

    const prev = new Map<string, { readonly from: string; readonly prop: string; readonly to: string } | null>([
      [start, null],
    ]);
    const queue: string[] = [start];

    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i]!;
      const propMap = this.relations.values.get(cur);
      if (!propMap) continue;
      for (const [p, vals] of propMap) {
        if (prop !== undefined && p !== prop) continue;
        if (!this.schema.property(p).isObject()) continue;
        for (const v of vals) {
          if (typeof v !== "string" || prev.has(v)) continue;
          const step = Object.freeze({ from: cur, prop: p, to: v });
          prev.set(v, step);
          if (v === goal) {
            const path: { readonly from: string; readonly prop: string; readonly to: string }[] = [];
            let node = goal;
            while (node !== start) {
              const s = prev.get(node)!;
              path.push(s);
              node = s.from;
            }
            path.reverse();
            return Object.freeze(path);
          }
          queue.push(v);
        }
      }
    }

    return null;
  }

  // ---------- Evidence & Explanation ----------

  evidence(target: IndividualRef, concept: ConceptRef): Evidence {
    const id = individualId(target);
    const name = conceptName(concept);
    const meta = this.schema.conceptMeta(name);
    if (this.instanceOf(id, name)) {
      return this.typeEvidence(id, name);
    }
    const excl = this.exclusionEvidence(id, name);
    if (excl) {
      return new Evidence("refuted", id, "not_a", name, [excl]);
    }
    const ja = meta.explainFailure(this, id, "ja");
    const reasons = meta.explainFailure(this, id, "en")
      .map((msg, i) => new Evidence("reason", id, "reason", localized(ja[i] ?? msg, msg)));
    return new Evidence("unproven", id, "type", name, reasons);
  }

  relationEvidence(target: IndividualRef, prop: string, rawValue: unknown): Evidence | null {
    const id = individualId(target);
    this.get(id);
    const value = this.schema.property(prop).normalizeOne(rawValue);
    const vals = this.propertyValues(id, prop);
    if (!vals.includes(value)) return null;
    return this.valueEvidence(id, prop, value);
  }

  /** 根拠ツリーに関わる規則の出典。 */
  citations(evidence: Evidence | readonly Evidence[]): readonly Citation[] {
    return collectCitations(this.schema, evidence);
  }

  derive(target: IndividualRef, formulas: Formulas, bindings: Readonly<Record<string, string>>) {
    return derive(this, individualId(target), formulas, bindings);
  }

  calculate(target: IndividualRef, formulas: Formulas) {
    return calculate(this, individualId(target), formulas);
  }

  /** 規則に含まれる計算のうち、この個体に適用されるもの。入力が足りなければ value は null。 */
  calculations(target: IndividualRef): readonly CalculatedValue[] {
    return calculationsFor(this, individualId(target));
  }

  aggregate(target: IndividualRef, options: AggregateOptions): AggregateResult {
    return aggregate(this, individualId(target), options);
  }

  questions(target: IndividualRef, options: QuestionOptions = {}): Question[] {
    return questions(this, individualId(target), options);
  }

  nextQuestion(target: IndividualRef, options: QuestionOptions = {}): Question | null {
    return this.questions(target, options)[0] ?? null;
  }

  audit(options: AuditOptions = {}): AuditRecord {
    return auditSnapshot(this, options);
  }

  /** 入力のコピーで試し、目的の判定に変わった値の組だけを返す。 */
  counterfactuals(target: IndividualRef, concept: ConceptRef, options: CounterfactualOptions = {}): CounterfactualReport {
    return counterfactuals(this, individualId(target), conceptName(concept), options);
  }

  /** 概念に属すると決めるのに足りない事実。entailed / refuted なら空。 */
  missingFacts(target: IndividualRef, concept: ConceptRef, options: MissingFactsOptions = {}): readonly FactNeed[] {
    const id = individualId(target);
    this.get(id);
    return missingFacts(this, id, conceptName(concept), options);
  }

  /** 個体の判定・根拠・出典・足りない事実を JSON にできる形でまとめる。 */
  report(target: IndividualRef, options: ReportOptions = {}): IndividualReport {
    return individualReport(this, individualId(target), options);
  }

  explain(target: IndividualRef, concept: ConceptRef, options: LanguageOptions = {}): string {
    return this.evidence(target, concept).toText(options);
  }

  explainNot(target: IndividualRef, concept: ConceptRef, options: LanguageOptions = {}): string {
    return this.evidence(target, concept).explainNot(options);
  }

  // ---------- Method Resolution & Conflicts ----------

  methodProviders(target: IndividualRef, method: string): readonly string[] {
    const item = this.get(individualId(target));
    return new MethodResolution(item.allTypes, this.schema).providers[method] ?? Object.freeze([]);
  }

  methodEvidence(target: IndividualRef, method: string): Evidence | null {
    const id = individualId(target);
    const providers = this.methodProviders(id, method);
    if (providers.length === 0) return null;
    const winner = providers[0]!;
    const premises: Evidence[] = [this.typeEvidence(id, winner)];
    const conflicts = this.methodConflicts(id) as Readonly<Record<string, readonly string[]>>;
    if (conflicts[method]) {
      premises.push(new Evidence("method_conflict", id, method, conflicts[method]));
    }
    return new Evidence("method", id, method, winner, premises);
  }

  explainMethod(target: IndividualRef, method: string, options: LanguageOptions = {}): string {
    const ev = this.methodEvidence(target, method);
    if (!ev) return english(options.lang) ? `No class provides ${method} for :${individualId(target)}.` : `:${individualId(target)} に ${method} を提供する概念はありません。`;
    return ev.toText(options);
  }

  methodConflicts(
    target?: IndividualRef,
  ):
    | Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>
    | Readonly<Record<string, readonly string[]>> {
    if (target !== undefined) {
      const item = this.get(individualId(target));
      return new MethodResolution(item.allTypes, this.schema).conflicts;
    }
    const found: Record<string, Readonly<Record<string, readonly string[]>>> = {};
    for (const [id, item] of this.individuals) {
      const conflicts = new MethodResolution(item.allTypes, this.schema).conflicts;
      if (Object.keys(conflicts).length > 0) {
        found[id] = conflicts;
      }
    }
    return Object.freeze(found);
  }

  checkMethodConflicts(): this {
    const found = this.methodConflicts() as Readonly<
      Record<string, Readonly<Record<string, readonly string[]>>>
    >;
    if (Object.keys(found).length > 0) {
      throw new MethodConflictError(found);
    }
    return this;
  }

  // ---------- Provenance & Proof Auditing ----------

  factsFrom(sourceId: string): readonly FactReference[] {
    const out: FactReference[] = [];
    for (const [id, rec] of this.records) {
      for (const [slotKey, srcs] of rec.factSources.entries()) {
        if (!srcs.includes(sourceId)) continue;
        const parts = slotKey.split("\0");
        const kind = parts[0] as FactReference["kind"];
        const detail = parts.slice(1).join(":");
        out.push(Object.freeze({ id, kind, detail }));
      }
    }
    return Object.freeze(out);
  }

  withoutSource(sourceId: string): Snapshot {
    const copy = this.toWorld();
    copy.retractSource(sourceId);
    return copy.reason();
  }

  dependsOn(target: IndividualRef, concept: ConceptRef, sourceId: string): boolean {
    const id = individualId(target);
    const name = conceptName(concept);
    if (!this.instanceOf(id, name)) return false;
    try {
      const without = this.withoutSource(sourceId);
      return !without.instanceOf(id, name);
    } catch {
      return true;
    }
  }

  essentialSources(target: IndividualRef, concept: ConceptRef): readonly string[] {
    const id = individualId(target);
    const name = conceptName(concept);
    if (!this.instanceOf(id, name)) return Object.freeze([]);
    const used = new Set<string>();
    for (const srcId of this.sources.keys()) {
      if (this.dependsOn(id, name, srcId)) used.add(srcId);
    }
    return Object.freeze([...used].sort());
  }

  proofs(
    target: IndividualRef,
    concept: ConceptRef,
    options: { readonly limit?: number; readonly maxTrials?: number } = {},
  ): ProofSet {
    const id = individualId(target);
    const name = conceptName(concept);
    const limit = options.limit ?? 8;
    const maxTrials = options.maxTrials ?? 64;
    if (!this.instanceOf(id, name)) {
      return Object.freeze({ proofs: Object.freeze([]), complete: true, trials: 0 });
    }

    const found: Evidence[] = [];
    const seenSigs = new Set<string>();
    const addProof = (ev: Evidence): void => {
      const sig = JSON.stringify(ev.toJSON());
      if (!seenSigs.has(sig)) {
        seenSigs.add(sig);
        found.push(ev);
      }
    };

    const initial = this.typeEvidence(id, name);
    addProof(initial);

    let trials = 0;
    let complete = true;

    // Try retracting individual asserted facts to discover alternative proofs
    const retractables: (() => World)[] = [];
    for (const [recId, rec] of this.records) {
      for (const t of rec.assertedTypes) {
        retractables.push(() => {
          const w = this.toWorld();
          w.get(recId).retractType(t);
          return w;
        });
      }
      for (const [prop, raw] of rec.props) {
        if (raw == null) continue;
        const arr = Array.isArray(raw) ? raw : [raw];
        for (const v of arr) {
          retractables.push(() => {
            const w = this.toWorld();
            w.get(recId).retractValue(prop, v);
            return w;
          });
        }
      }
    }

    for (const build of retractables) {
      if (found.length >= limit || trials >= maxTrials) {
        complete = false;
        break;
      }
      trials++;
      try {
        const alt = build().reason();
        if (alt.instanceOf(id, name)) {
          addProof(alt.typeEvidence(id, name));
        }
      } catch {
        // Inconsistent branch ignored
      }
    }

    return Object.freeze({
      proofs: Object.freeze(found),
      complete,
      trials,
    });
  }

  toWorld(): World {
    return World.fromSnapshot(this);
  }

  diff(other: Snapshot): SnapshotDiff {
    return new SnapshotDiff(this, other);
  }

  whatIf(edit: (copy: World) => void, options?: { readonly strictMethods?: boolean }): Preview {
    return runWhatIf(this, edit, options);
  }

  toTurtle(): string {
    return snapshotToTurtle(this);
  }

  toRdfGraph(): readonly RdfTriple[] {
    return snapshotToRdfGraph(this);
  }

  sparql(query: string): boolean | readonly SparqlBinding[] {
    return executeSparql(this, query);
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
    const ev = this.proofsMap.get(id)?.get(concept);
    if (!ev) throw new Error(`証拠が見つかりません: :${id} / :${concept}`);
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
    return this.schema.conceptMeta(concept).refutation(this, id);
  }

  inferredProperties(id: string): ReadonlyMap<string, readonly PropertyScalar[]> {
    const result = new Map<string, readonly PropertyScalar[]>();
    for (const [prop, values] of this.relations.inferred.get(id) ?? []) {
      result.set(prop, Object.freeze([...values]));
    }
    return result;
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
    const derived = this.relations.proofs.get(negEdgeKey(id, prop, value));
    if (derived && premises.length === 0) return derived;
    const srcPremises = this.records.get(id)?.factSources.forValue(id, prop, value) ?? [];
    const combined = derived ? [derived, ...premises] : [...srcPremises, ...premises];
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

  identityPairs(): readonly (readonly [string, string])[] {
    return this.identity.pairs();
  }

  identityEvidence(a: string, b: string): Evidence {
    return this.identity.proof(a, b) ?? new Evidence("identity", a, "same_as", b);
  }

  aliases(id: string): readonly string[] {
    return [...this.identity.members(id)];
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

  isNegatedValue(id: string, prop: string, value: PropertyScalar): boolean {
    return this.negativeEvidence(id, prop, value) !== null;
  }

  negativeEvidence(id: string, prop: string, value: PropertyScalar): Evidence | null {
    const direct = this.negativeRelations.proof(id, prop, value);
    if (direct) return direct;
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
}
