import { english, InputError, localized, type Localized } from "./language.ts";
import { Evidence } from "./evidence.ts";
import {
  fillerEvidence,
  fillerExclusion,
  fillerKey,
  fillerLabel,
  fillerText,
  fillerMatches,
  fillerTurtle,
  normalizeFiller,
  emptyFillerProof,
  rangeConflict,
  restrictTo,
  closedBounds,
  validateFiller,
  type Filler,
  type FillerInput,
} from "./filler.ts";
import { DataCardinality, ExactCardinality, MaxCardinality, MinCardinality } from "./cardinality.ts";
import { capacityConflict, requirementConflict, requirementCover } from "./requirements.ts";
import { assertName } from "./name.ts";
import { dateToDay, type PropertyScalar } from "./property.ts";
import {
  conceptName,
  type Axiom,
  type ConceptRef,
  type Consequence,
  type ReasoningContext,
  type SchemaLike,
  type Violation,
} from "./types.ts";

// ---------- Parent ----------

export class ParentAxiom implements Axiom {
  readonly kind = "parent";
  readonly name: string;

  constructor(name: string) {
    this.name = assertName(name);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    schema.ancestorsOf(this.name);
  }

  schemaKey(): unknown {
    return ["parent", this.name];
  }

  describe(): string {
    return `:${this.name}`;
  }

  toTurtleExpr(): string {
    return `:${this.name}`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return ctx.instanceOf(id, this.name);
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    return ctx.typeEvidence(id, this.name);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    return ctx.exclusionEvidence(id, this.name);
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    return this.satisfied(ctx, id) ? [] : [english(lang) ? `Membership in the parent class :${this.name} is unknown.` : `親概念 :${this.name} への所属が未確定です。`];
  }
}

// ---------- AllValuesFrom / AllValuesFromNot ----------

export class AllValuesFrom implements Axiom {
  readonly kind = "all_values_from";
  readonly prop: string;
  /** 全値が属するべき概念名、または入れ子のクラス式。 */
  readonly target: Filler;

  constructor(prop: string, target: FillerInput) {
    this.prop = assertName(prop);
    this.target = normalizeFiller(target);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    schema.objectProperty(this.prop);
    validateFiller(schema, this.target);
  }

  schemaKey(): unknown {
    return ["all_values_from", this.prop, fillerKey(this.target)];
  }

  toTurtleExpr(schema?: SchemaLike): string {
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:allValuesFrom ${fillerTurtle(this.target, schema)} ]`;
  }

  describe(lang: string | null = null): string {
    return english(lang) ? `(all :${this.prop} values belong to ${fillerLabel(this.target, lang)})` : `（:${this.prop} の全値が ${fillerLabel(this.target, lang)}）`;
  }

  private get targetLabel() {
    return typeof this.target === "string" ? this.target : localized(this.describe("ja"), this.describe("en"));
  }

  private rangeGuarantee(ctx: ReasoningContext): string | null {
    if (typeof this.target !== "string") return null;
    for (const sup of ctx.schema.superPropertiesOf(this.prop)) {
      const range = ctx.schema.property(sup).range;
      if (range && ctx.schema.ancestorsOf(range).has(this.target)) {
        return range;
      }
    }
    return null;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return this.directlySatisfied(ctx, id) || requirementCover(ctx, id, this) !== null;
  }

  private directlySatisfied(ctx: ReasoningContext, id: string): boolean {
    if (ctx.schema.emptyPropertyProof(this.prop)) return true;
    if (this.rangeGuarantee(ctx) !== null) return true;
    const owner = ctx.closureOwner(id, this.prop);
    if (!owner) return false;
    for (const v of ctx.propertyValues(owner, this.prop)) {
      if (typeof v !== "string" || !fillerMatches(ctx, v, this.target)) return false;
    }
    return true;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    if (!this.directlySatisfied(ctx, id)) {
      const cover = requirementCover(ctx, id, this);
      if (cover) return new Evidence("all_values_from", id, this.prop, this.targetLabel, [cover]);
    }
    const emptyProof = ctx.schema.emptyPropertyProof(this.prop);
    if (emptyProof) {
      return new Evidence("all_values_from", id, this.prop, this.targetLabel, [emptyProof]);
    }
    const range = this.rangeGuarantee(ctx);
    if (range !== null) {
      return new Evidence("all_values_from", id, this.prop, this.targetLabel, [
        new Evidence("property_range", this.prop, "range", range),
      ]);
    }
    const owner = ctx.closureOwner(id, this.prop);
    const premises: Evidence[] = [];
    if (owner) {
      premises.push(ctx.closureEvidence(owner, this.prop));
      if (owner !== id) premises.push(ctx.identityEvidence(id, owner));
    }
    const seen = new Set<string>();
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v !== "string" || seen.has(v)) continue;
      seen.add(v);
      if (fillerMatches(ctx, v, this.target)) {
        premises.push(ctx.valueEvidence(id, this.prop, v, [fillerEvidence(ctx, v, this.target)]));
      }
    }
    return new Evidence("all_values_from", id, this.prop, this.targetLabel, premises);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v !== "string" || !ctx.hasRecord(v)) continue;
      const excl = fillerExclusion(ctx, v, this.target);
      if (excl) {
        return new Evidence("impossible_all", id, this.prop, this.targetLabel, [
          ctx.valueEvidence(id, this.prop, v),
          excl,
        ]);
      }
    }
    return requirementConflict(ctx, id, this) ?? capacityConflict(ctx, id, this);
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    const out: Consequence[] = [];
    const seen = new Set<string>();
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v !== "string" || seen.has(v) || !ctx.hasRecord(v)) continue;
      seen.add(v);
      const edge = ctx.valueEvidence(id, this.prop, v);
      const reason = new Evidence("universal_type", v, "type", this.targetLabel, [membership, edge]);
      if (typeof this.target === "string") {
        out.push({ kind: "type", targetId: v, concept: this.target, evidence: reason });
      } else {
        // 入れ子の式は値ごとの匿名の制約として引き継ぐ。
        out.push(restrictTo(v, this.target, reason));
      }
    }
    return out;
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    if (typeof this.target === "string") return [];
    // 名前付きの対象は型の衝突として報告される。式の対象は値ごとの反例を矛盾として返す。
    const out: Violation[] = [];
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v !== "string" || !ctx.hasRecord(v)) continue;
      const excl = this.target.refutation(ctx, v);
      if (excl) {
        const proof = new Evidence("impossible_all", id, this.prop, this.targetLabel, [
          ctx.valueEvidence(id, this.prop, v),
          excl,
        ]);
        out.push({ message: proof.label(), evidence: proof });
      }
      for (const inner of this.target.violations?.(ctx, v) ?? []) out.push(inner);
    }
    return out;
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    const reasons: string[] = [];
    const owner = ctx.closureOwner(id, this.prop);
    if (!owner) {
      reasons.push(english(lang) ? `The values of :${this.prop} are not closed.` : `:${this.prop} が未閉鎖です。`);
    }
    for (const v of ctx.propertyValues(owner ?? id, this.prop)) {
      if (typeof v !== "string" || !ctx.hasRecord(v)) {
        reasons.push(english(lang) ? `The :${this.prop} value :${String(v)} is not registered.` : `:${this.prop} の値 :${String(v)} は未登録です。`);
        continue;
      }
      if (fillerMatches(ctx, v, this.target)) continue;
      if (fillerExclusion(ctx, v, this.target)) {
        reasons.push(english(lang) ? `:${v} does not belong to ${fillerLabel(this.target, lang)}.` : `反例: :${v} は ${fillerLabel(this.target, lang)} に属しません。`);
      } else {
        reasons.push(english(lang) ? `It is unknown whether :${v} belongs to ${fillerLabel(this.target, lang)}.` : `:${v} の ${fillerLabel(this.target, lang)} への所属が未確定です。`);
      }
    }
    return reasons;
  }
}

export class AllValuesFromNot implements Axiom {
  readonly kind = "all_values_from_not";
  readonly prop: string;
  readonly target: string;

  constructor(prop: string, target: ConceptRef) {
    this.prop = assertName(prop);
    this.target = assertName(conceptName(target));
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    schema.objectProperty(this.prop);
    schema.ancestorsOf(this.target);
  }

  schemaKey(): unknown {
    return ["all_values_from_not", this.prop, this.target];
  }

  toTurtleExpr(): string {
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:allValuesFrom [ a owl:Class ; owl:complementOf :${this.target} ] ]`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return this.directlySatisfied(ctx, id) || requirementCover(ctx, id, this) !== null;
  }

  private directlySatisfied(ctx: ReasoningContext, id: string): boolean {
    if (ctx.schema.emptyPropertyProof(this.prop)) return true;
    for (const sup of ctx.schema.superPropertiesOf(this.prop)) {
      const range = ctx.schema.property(sup).range;
      if (range && ctx.schema.conceptsDisjoint(range, this.target)) return true;
    }
    const owner = ctx.closureOwner(id, this.prop);
    if (!owner) return false;
    const values = ctx.propertyValues(owner, this.prop);
    for (const v of values) {
      if (typeof v !== "string" || !ctx.hasRecord(v)) return false;
      if (!ctx.disjointFrom(v, this.target)) return false;
    }
    return true;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    if (!this.directlySatisfied(ctx, id)) {
      const cover = requirementCover(ctx, id, this);
      if (cover) return new Evidence("all_values_from_not", id, this.prop, this.target, [cover]);
    }
    const owner = ctx.closureOwner(id, this.prop);
    const premises: Evidence[] = [];
    if (owner) {
      premises.push(ctx.closureEvidence(owner, this.prop));
      if (owner !== id) premises.push(ctx.identityEvidence(id, owner));
    }
    const seen = new Set<string>();
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v !== "string" || seen.has(v)) continue;
      seen.add(v);
      const excl = ctx.hasRecord(v) ? ctx.exclusionEvidence(v, this.target) : null;
      if (excl) {
        premises.push(ctx.valueEvidence(id, this.prop, v, [excl]));
      }
    }
    return new Evidence("all_values_from_not", id, this.prop, this.target, premises);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v !== "string" || !ctx.hasRecord(v)) continue;
      if (ctx.instanceOf(v, this.target)) {
        return new Evidence("impossible_all", id, this.prop, this.target, [
          ctx.valueEvidence(id, this.prop, v),
          ctx.typeEvidence(v, this.target),
        ]);
      }
    }
    return requirementConflict(ctx, id, this);
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    const out: Consequence[] = [];
    const seen = new Set<string>();
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v !== "string" || seen.has(v) || !ctx.hasRecord(v)) continue;
      seen.add(v);
      const edge = ctx.valueEvidence(id, this.prop, v);
      out.push({
        kind: "exclude",
        targetId: v,
        concept: this.target,
        evidence: new Evidence("excluded", v, "not_a", this.target, [membership, edge]),
      });
    }
    return out;
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const out: Violation[] = [];
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v !== "string" || !ctx.hasRecord(v)) continue;
      if (ctx.instanceOf(v, this.target)) {
        const proof = new Evidence("impossible_all", id, this.prop, this.target, [
          ctx.valueEvidence(id, this.prop, v),
          ctx.typeEvidence(v, this.target),
        ]);
        out.push({
          message: `The :${this.prop} value :${v} belongs to the prohibited class :${this.target}.`,
          messageJa: `:${this.prop} の値 :${v} が禁止された :${this.target} に属します。`,
          evidence: proof,
        });
      }
    }
    return out;
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    const reasons: string[] = [];
    const owner = ctx.closureOwner(id, this.prop);
    if (!owner) {
      reasons.push(english(lang) ? `The values of :${this.prop} are not closed.` : `:${this.prop} が未閉鎖です。`);
    }
    for (const v of ctx.propertyValues(owner ?? id, this.prop)) {
      if (typeof v !== "string" || !ctx.hasRecord(v)) {
        reasons.push(english(lang) ? `The :${this.prop} value :${String(v)} is not registered.` : `:${this.prop} の値 :${String(v)} は未登録です。`);
        continue;
      }
      if (ctx.disjointFrom(v, this.target)) continue;
      if (ctx.instanceOf(v, this.target)) {
        reasons.push(english(lang) ? `:${v} belongs to :${this.target}.` : `反例: :${v} は :${this.target} に属します。`);
      } else {
        reasons.push(english(lang) ? `It is unknown whether :${v} is excluded from :${this.target}.` : `:${v} と :${this.target} の排他性が未確定です。`);
      }
    }
    return reasons;
  }
}

// ---------- SomeValuesFrom ----------

export class SomeValuesFrom implements Axiom {
  readonly kind = "some_values_from";
  readonly prop: string;
  /** 値が属するべき概念名、または入れ子のクラス式。 */
  readonly target: Filler;

  constructor(prop: string, target: FillerInput) {
    this.prop = assertName(prop);
    this.target = normalizeFiller(target);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    schema.objectProperty(this.prop);
    validateFiller(schema, this.target);
  }

  schemaKey(): unknown {
    return ["some_values_from", this.prop, fillerKey(this.target)];
  }

  toTurtleExpr(schema?: SchemaLike): string {
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:someValuesFrom ${fillerTurtle(this.target, schema)} ]`;
  }

  describe(lang: string | null = null): string {
    return english(lang) ? `(some :${this.prop} value belongs to ${fillerLabel(this.target, lang)})` : `（:${this.prop} に ${fillerLabel(this.target, lang)} の値が存在）`;
  }

  private get targetLabel() {
    return typeof this.target === "string" ? this.target : localized(this.describe("ja"), this.describe("en"));
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    const out: Consequence[] = [];
    const spec = ctx.schema.property(this.prop);
    if (spec.domain) {
      out.push({
        kind: "type",
        targetId: id,
        concept: spec.domain,
        evidence: new Evidence("domain", id, this.prop, spec.domain, [membership]),
      });
    }
    for (const bound of closedBounds(ctx, id, this.prop, this.target)) {
      if (bound.candidates.length > 1) out.push(...this.commonValues(ctx, bound.candidates, [membership, ...bound.facts]));
      // 閉鎖された値のうち候補が一つなら、その値が対象を満たす辺になる。
      if (bound.candidates.length !== 1) continue;
      const only = bound.candidates[0]!;
      const premises = [membership, ...bound.facts];
      if (!ctx.propertyValues(id, this.prop).includes(only)) {
        out.push({
          kind: "value",
          targetId: id,
          prop: this.prop,
          value: only,
          evidence: new Evidence("required_reference", id, this.prop, only, premises),
        });
      }
      if (ctx.hasRecord(only) && !fillerMatches(ctx, only, this.target)) {
        const reason = new Evidence("inferred", only, "type", this.targetLabel, premises);
        if (typeof this.target === "string") {
          out.push({ kind: "type", targetId: only, concept: this.target, evidence: reason });
        } else {
          out.push(restrictTo(only, this.target, reason));
        }
      }
    }
    return out;
  }

  // 対象が全称条件なら、残る全候補に共通する値はどの候補が選ばれても条件を受ける。
  private commonValues(ctx: ReasoningContext, candidates: readonly string[], premises: readonly Evidence[]): Consequence[] {
    const target = this.target;
    if (!(target instanceof AllValuesFrom) && !(target instanceof AllValuesFromNot)) return [];
    if (!candidates.every((c) => ctx.hasRecord(c))) return [];
    const listOf = (c: string): string[] =>
      [...new Set(ctx.propertyValues(c, target.prop))].filter((v): v is string => typeof v === "string");
    let common = listOf(candidates[0]!);
    for (const c of candidates.slice(1)) {
      const others = listOf(c);
      common = common.filter((v) => others.some((o) => o === v || ctx.sameAs(o, v)));
    }
    const out: Consequence[] = [];
    for (const v of common) {
      if (!ctx.hasRecord(v)) continue;
      const facts = [...premises, ...candidates.map((c) => ctx.valueEvidence(c, target.prop, v))];
      if (target instanceof AllValuesFromNot) {
        if (ctx.disjointFrom(v, target.target)) continue;
        out.push({
          kind: "exclude",
          targetId: v,
          concept: target.target,
          evidence: new Evidence("common_value", v, "not_a", target.target, facts),
        });
      } else if (typeof target.target === "string") {
        if (ctx.instanceOf(v, target.target)) continue;
        out.push({
          kind: "type",
          targetId: v,
          concept: target.target,
          evidence: new Evidence("common_value", v, "type", target.target, facts),
        });
      } else {
        out.push(restrictTo(v, target.target, new Evidence("common_value", v, "type", fillerText(target.target), facts)));
      }
    }
    return out;
  }

  private findWitness(ctx: ReasoningContext, id: string): string | null {
    for (const v of ctx.propertyValues(id, this.prop)) {
      if (typeof v === "string" && fillerMatches(ctx, v, this.target)) return v;
    }
    return null;
  }

  private guaranteed(ctx: ReasoningContext, id: string): Evidence | null {
    const cover = requirementCover(ctx, id, this);
    if (cover || !(this.target instanceof ExactCardinality)) return cover;

    const { prop, count, qualifier } = this.target;
    const options = qualifier === null ? {} : { isA: qualifier };
    const lower = new SomeValuesFrom(this.prop, new MinCardinality(prop, count, options));
    const upper = new MaxCardinality(prop, count, options);
    if (!lower.satisfied(ctx, id)) return null;
    const all = new AllValuesFrom(this.prop, upper);
    if (all.satisfied(ctx, id)) {
      return new Evidence("exact_witness", id, this.prop, count, [lower.evidence(ctx, id), all.evidence(ctx, id)]);
    }
    // A closed outer list contains a witness with count >= n. If every candidate
    // is reachable from one with count <= n in steps of at most +1, some count is n.
    const owner = ctx.closureOwner(id, this.prop);
    if (owner === null) return null;
    const candidates = new Set(ctx.propertyValues(owner, this.prop).map(String));
    if (!candidates.size || [...candidates].some(c => !ctx.hasRecord(c))) return null;
    const facts = [lower.evidence(ctx, id), ctx.closureEvidence(owner, this.prop)];
    if (owner !== id) facts.push(ctx.identityEvidence(id, owner));
    const queue: string[] = [];
    for (const c of candidates) {
      facts.push(ctx.valueEvidence(owner, this.prop, c));
      if (upper.satisfied(ctx, c)) {
        queue.push(c);
        facts.push(upper.evidence(ctx, c));
        candidates.delete(c);
      }
    }
    for (const from of queue) {
      const known = new Set(ctx.propertyValues(from, prop));
      for (const to of candidates) {
        const closed = ctx.closureOwner(to, prop);
        if (closed === null) continue;
        const listed = new Set(ctx.propertyValues(closed, prop));
        if ([...listed].filter(v => !known.has(v)).length > 1) continue;
        const edges = [ctx.closureEvidence(closed, prop)];
        if (closed !== to) edges.push(ctx.identityEvidence(closed, to));
        for (const v of listed) {
          edges.push(ctx.valueEvidence(closed, prop, v));
          if (known.has(v)) edges.push(ctx.valueEvidence(from, prop, v));
        }
        facts.push(new Evidence("count_step", from, prop, to, edges));
        candidates.delete(to);
        queue.push(to);
      }
    }
    return candidates.size ? null : new Evidence("exact_witness", id, this.prop, count, facts);
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return this.findWitness(ctx, id) !== null || this.guaranteed(ctx, id) !== null;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const w = this.findWitness(ctx, id);
    const cover = w ? null : this.guaranteed(ctx, id);
    const premises = w
      ? [ctx.valueEvidence(id, this.prop, w, [fillerEvidence(ctx, w, this.target)])]
      : cover
        ? [cover]
        : [];
    return new Evidence("some_values_from", id, this.prop, this.targetLabel, premises);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    const empty =
      emptyFillerProof(ctx.schema, this.target) ??
      ctx.schema.emptyPropertyProof(this.prop) ??
      rangeConflict(ctx.schema, this.prop, this.target);
    if (empty) return new Evidence("impossible_some", id, this.prop, this.targetLabel, [empty]);
    return this.closedRefutation(ctx, id) ?? requirementConflict(ctx, id, this);
  }

  private closedRefutation(ctx: ReasoningContext, id: string): Evidence | null {
    for (const bound of closedBounds(ctx, id, this.prop, this.target)) {
      if (bound.candidates.length === 0) {
        return new Evidence("impossible_some", id, this.prop, this.targetLabel, bound.facts);
      }
    }
    return this.sameClosureRefutation(ctx, id);
  }

  private sameClosureRefutation(ctx: ReasoningContext, id: string): Evidence | null {
    const owner = ctx.closureOwner(id, this.prop);
    if (!owner) return null;
    const values = ctx.propertyValues(owner, this.prop);
    const premises: Evidence[] = [ctx.closureEvidence(owner, this.prop)];
    if (owner !== id) premises.push(ctx.identityEvidence(id, owner));
    for (const v of values) {
      if (typeof v !== "string" || !ctx.hasRecord(v)) return null;
      const excl = fillerExclusion(ctx, v, this.target);
      if (!excl) return null;
      premises.push(ctx.valueEvidence(owner, this.prop, v, [excl]));
    }
    return new Evidence("impossible_some", id, this.prop, this.targetLabel, premises);
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const ref = this.refutation(ctx, id);
    return ref ? [{ message: ref.label(), evidence: ref }] : [];
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label({ lang })];
    return [english(lang) ? `No known :${this.prop} value belongs to ${fillerLabel(this.target, lang)}.` : `:${this.prop} に ${fillerLabel(this.target, lang)} に属する既知の値がありません。`];
  }
}

// ---------- HasValue ----------

export class HasValue implements Axiom {
  readonly kind = "has_value";
  readonly prop: string;
  readonly value: PropertyScalar;
  readonly includeNarrower: boolean;

  constructor(prop: string, value: PropertyScalar, options: { readonly includeNarrower?: boolean } = {}) {
    this.prop = assertName(prop);
    this.value = value;
    this.includeNarrower = options.includeNarrower ?? false;
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    const spec = schema.property(this.prop);
    spec.normalizeOne(this.value);
    if (this.includeNarrower && !spec.vocabulary) {
      throw new InputError("includeNarrower は語彙プロパティにのみ指定できます", "includeNarrower requires a vocabulary property.");
    }
  }

  schemaKey(): unknown {
    return this.includeNarrower
      ? ["has_value", this.prop, this.value, true]
      : ["has_value", this.prop, this.value];
  }

  toTurtleExpr(schema?: SchemaLike): string {
    const spec = schema?.property(this.prop);
    let val = JSON.stringify(this.value);
    if (typeof this.value === "string") {
      if (spec?.type === "date") val += "^^xsd:date";
      else if (schema && spec?.vocabulary) val = `<${schema.vocabulary(spec.vocabulary).get(this.value).iri}>`;
      else if (!spec || spec.isObject()) val = `:${this.value}`;
    }
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:hasValue ${val} ]`;
  }

  private matchesTerm(ctx: ReasoningContext, v: PropertyScalar): boolean {
    if (!this.includeNarrower || typeof v !== "string" || typeof this.value !== "string") return false;
    const spec = ctx.schema.property(this.prop);
    if (!spec.vocabulary) return false;
    const vocab = ctx.schema.vocabulary(spec.vocabulary);
    const term = vocab.has(v) ? vocab.get(v) : null;
    if (!term) return false;
    return term.ancestors().some((anc) => anc.name === this.value);
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    const values = ctx.propertyValues(id, this.prop);
    const isObj = ctx.schema.property(this.prop).isObject();
    for (const v of values) {
      if (v === this.value) return true;
      if (this.matchesTerm(ctx, v)) return true;
      if (isObj && typeof v === "string" && typeof this.value === "string" && ctx.sameAs(v, this.value)) {
        return true;
      }
    }
    return false;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const values = ctx.propertyValues(id, this.prop);
    const isObj = ctx.schema.property(this.prop).isObject();
    for (const v of values) {
      if (v === this.value) {
        return new Evidence("has_value", id, this.prop, this.value, [
          ctx.valueEvidence(id, this.prop, v),
        ]);
      }
      if (this.matchesTerm(ctx, v)) {
        return new Evidence("has_value", id, this.prop, this.value, [
          ctx.valueEvidence(id, this.prop, v),
          new Evidence("broader", String(v), "broader", this.value),
        ]);
      }
      if (isObj && typeof v === "string" && typeof this.value === "string" && ctx.sameAs(v, this.value)) {
        return new Evidence("has_value", id, this.prop, this.value, [
          ctx.valueEvidence(id, this.prop, v),
          ctx.identityEvidence(v, this.value),
        ]);
      }
    }
    return new Evidence("has_value", id, this.prop, this.value, []);
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    if (this.includeNarrower) return [];
    const vals = ctx.propertyValues(id, this.prop);
    if (vals.includes(this.value)) return [];
    return [
      {
        kind: "value",
        targetId: id,
        prop: this.prop,
        value: this.value,
        evidence: new Evidence("required_value", id, this.prop, this.value, [membership]),
      },
    ];
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    if (ctx.isNegatedValue(id, this.prop, this.value)) {
      return new Evidence("reason", id, this.prop, localized(`:${id} の :${this.prop} に ${JSON.stringify(this.value)} は含まれません。`, `The :${this.prop} values of :${id} exclude ${JSON.stringify(this.value)}.`));
    }
    const spec = ctx.schema.property(this.prop);
    if (spec.isLiteral() && spec.functional) {
      const vals = ctx.propertyValues(id, this.prop);
      const other = vals.find((v) => v !== this.value);
      if (other !== undefined) {
        return new Evidence("functional", id, this.prop, this.value, [
          ctx.valueEvidence(id, this.prop, other),
        ]);
      }
    }
    if (spec.vocabulary && typeof this.value === "string") {
      const owner = ctx.closureOwner(id, this.prop);
      const vocab = ctx.schema.vocabulary(spec.vocabulary);
      if (owner && vocab.distinct) {
        // includeNarrower は、定義に書かれた下位語のどれかという意味。閉じた値がどれとも別なら満たせない。
        const term = vocab.get(this.value);
        const wanted = [term.name, ...(this.includeNarrower ? term.descendants().filter((t) => t.vocabulary === vocab).map((t) => t.name) : [])];
        const vals = ctx.propertyValues(owner, this.prop);
        if (vals.every((v) => typeof v === "string" && !this.matchesTerm(ctx, v) && wanted.every((w) => vocab.differ(v, w)))) {
          return new Evidence("reason", id, this.prop, localized(`反例: 閉鎖された :${this.prop} に :${this.value} が含まれません。`, `The closed set of :${this.prop} values excludes :${this.value}.`), [
            ctx.closureEvidence(owner, this.prop),
            ...vals.map((v) => ctx.valueEvidence(owner, this.prop, v)),
          ]);
        }
      }
    }
    if (spec.isObject() && typeof this.value === "string") {
      const owner = ctx.closureOwner(id, this.prop);
      if (owner) {
        const vals = ctx.propertyValues(owner, this.prop);
        const premises: Evidence[] = [ctx.closureEvidence(owner, this.prop)];
        let allDiff = true;
        for (const v of vals) {
          if (typeof v !== "string") {
            allDiff = false;
            break;
          }
          const diff = ctx.differenceEvidence(v, this.value);
          if (!diff) {
            allDiff = false;
            break;
          }
          premises.push(ctx.valueEvidence(owner, this.prop, v), diff);
        }
        if (allDiff) {
          return new Evidence("reason", id, this.prop, localized(`反例: 閉鎖された :${this.prop} に :${this.value} が含まれません。`, `The closed set of :${this.prop} values excludes :${this.value}.`), premises);
        }
      }
    }
    return null;
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const ref = this.refutation(ctx, id);
    return ref ? [{ message: ref.label(), evidence: ref }] : [];
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label({ lang })];
    return [english(lang) ? `There is no recorded value of ${JSON.stringify(this.value)} for :${this.prop}.` : `:${this.prop} に ${JSON.stringify(this.value)} が設定されていません。`];
  }
}

// ---------- Class Expressions: UnionOf, IntersectionOf, ComplementOf ----------

export class UnionOf implements Axiom {
  readonly kind = "union_of";
  /** 和集合の候補。概念名か入れ子のクラス式。 */
  readonly members: readonly Filler[];

  constructor(members: readonly FillerInput[]) {
    if (members.length < 2) {
      throw new InputError("unionOf には 2 個以上の概念を指定してください", "Provide at least two concepts for unionOf.");
    }
    const seen = new Set<string>();
    const list: Filler[] = [];
    for (const m of members) {
      const f = normalizeFiller(m);
      const key = JSON.stringify(fillerKey(f));
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(f);
    }
    this.members = Object.freeze(list);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    for (const m of this.members) validateFiller(schema, m);
  }

  schemaKey(): unknown {
    return [
      "union_of",
      this.members.map((m) => fillerKey(m)).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ];
  }

  toTurtleExpr(schema?: SchemaLike): string {
    return `[ a owl:Class ; owl:unionOf ( ${this.members.map((m) => fillerTurtle(m, schema)).join(" ")} ) ]`;
  }

  describe(lang: string | null = null): string {
    return this.members.map((m) => fillerLabel(m, lang)).join(english(lang) ? " or " : " または ");
  }

  private get labels() {
    const names = (lang: string) => this.members.map((m) => typeof m === "string" ? m : fillerLabel(m, lang));
    return localized(names("ja"), names("en"));
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    const out: Consequence[] = [];
    // 候補の絞り込み: 一つを除いて反証されたら、残る候補が成り立つ。
    const remaining: Filler[] = [];
    const exclusions: Evidence[] = [];
    for (const m of this.members) {
      const excl = fillerExclusion(ctx, id, m);
      if (excl) exclusions.push(excl);
      else remaining.push(m);
    }
    const only = remaining.length === 1 ? remaining[0]! : null;
    if (only !== null && !fillerMatches(ctx, id, only)) {
      const label = typeof only === "string" ? only : fillerText(only);
      const reason = new Evidence("union_member", id, "type", label, [membership, ...exclusions]);
      if (typeof only === "string") {
        out.push({ kind: "type", targetId: id, concept: only, evidence: reason });
      } else {
        out.push(restrictTo(id, only, reason));
      }
    }
    // 全候補に共通する祖先（候補がすべて概念名のとき）。
    if (this.members.every((m) => typeof m === "string")) {
      const names = this.members as readonly string[];
      let common = new Set<string>(ctx.schema.ancestorsOf(names[0]!));
      for (let i = 1; i < names.length; i++) {
        const ancs = ctx.schema.ancestorsOf(names[i]!);
        common = new Set([...common].filter((c) => ancs.has(c)));
      }
      for (const anc of common) {
        if (!ctx.instanceOf(id, anc)) {
          out.push({
            kind: "type",
            targetId: id,
            concept: anc,
            evidence: new Evidence("union_ancestor", id, "type", anc, [membership]),
          });
        }
      }
    }
    return out;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return (
      this.members.some((m) => fillerMatches(ctx, id, m)) ||
      requirementCover(ctx, id, this) !== null ||
      this.caseSplit(ctx, id) !== null
    );
  }

  /**
   * 概念 N への所属が未確定でも、N に属する場合と属さない場合のどちらでも
   * いずれかの候補が成り立つなら、和集合は成り立つ。どちらの枝かは決めない。
   */
  private caseSplit(ctx: ReasoningContext, id: string): Evidence | null {
    if (!ctx.hasRecord(id)) return null;
    const names = new Set<string>();
    const collect = (f: Filler | Axiom): void => {
      if (typeof f === "string") names.add(f);
      else if (f instanceof ParentAxiom) names.add(f.name);
      else if (f instanceof ComplementOf) collect(f.target);
      else if (f instanceof IntersectionOf) f.parts.forEach(collect);
    };
    this.members.forEach(collect);
    for (const name of names) {
      if (ctx.instanceOf(id, name) || ctx.disjointFrom(id, name)) continue;
      const holds = (f: Filler | Axiom, assumed: boolean): boolean => {
        const named = typeof f === "string" ? f : f instanceof ParentAxiom ? f.name : null;
        if (named !== null) {
          return ctx.instanceOf(id, named) || (assumed && ctx.schema.ancestorsOf(name).has(named));
        }
        if (f instanceof ComplementOf && typeof f.target === "string") {
          return (
            fillerExclusion(ctx, id, f.target) !== null ||
            (!assumed && ctx.schema.ancestorsOf(f.target).has(name))
          );
        }
        if (f instanceof IntersectionOf) return f.parts.every((p) => holds(p, assumed));
        return fillerMatches(ctx, id, f as Filler);
      };
      if (this.members.some((m) => holds(m, true)) && this.members.some((m) => holds(m, false))) {
        return new Evidence("case_split", id, "type", name);
      }
    }
    return null;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const matched = this.members.find((m) => fillerMatches(ctx, id, m));
    const cover = matched === undefined ? (requirementCover(ctx, id, this) ?? this.caseSplit(ctx, id)) : null;
    const premises = matched !== undefined ? [fillerEvidence(ctx, id, matched)] : cover ? [cover] : [];
    return new Evidence("union_of", id, "type", this.labels, premises);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    const premises: Evidence[] = [];
    for (const m of this.members) {
      const excl = fillerExclusion(ctx, id, m);
      if (!excl) return requirementConflict(ctx, id, this);
      premises.push(excl);
    }
    return new Evidence("not_union", id, "not_a", this.labels, premises);
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const ref = this.refutation(ctx, id);
    return ref ? [{ message: ref.label(), evidence: ref }] : [];
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    return [english(lang) ? `Membership in the union (${this.members.map((m) => fillerLabel(m, lang)).join(" | ")}) is unknown.` : `和集合 (${this.members.map((m) => fillerLabel(m, lang)).join(" | ")}) のいずれにも所属が確定していません。`];
  }
}

export class IntersectionOf implements Axiom {
  readonly kind = "intersection_of";
  readonly parts: readonly Axiom[];

  constructor(parts: readonly (ConceptRef | Axiom)[]) {
    if (parts.length < 2) {
      throw new InputError("intersectionOf には 2 個以上の条件を指定してください", "Provide at least two conditions for intersectionOf.");
    }
    this.parts = Object.freeze(
      parts.map((p) =>
        typeof p === "string" || ("kind" in p && p.kind === "concept")
          ? new ParentAxiom(conceptName(p as ConceptRef))
          : (p as Axiom),
      ),
    );
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    for (const part of this.parts) part.validate(schema);
  }

  schemaKey(): unknown {
    return [
      "intersection_of",
      this.parts
        .map((p) => (p.schemaKey ? p.schemaKey() : p.kind))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ];
  }

  describe(lang: string | null = null): string {
    const parts = this.parts.map((p) => fillerLabel(p, lang));
    return english(lang) ? `(${parts.join(" and ")})` : `（${parts.join(" かつ ")}）`;
  }

  toTurtleExpr(schema?: SchemaLike): string {
    const parts = this.parts.map((p) => (p.toTurtleExpr ? p.toTurtleExpr(schema) : "owl:Thing"));
    return `[ a owl:Class ; owl:intersectionOf ( ${parts.join(" ")} ) ]`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return this.parts.every((p) => p.satisfied(ctx, id));
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    return new Evidence(
      "intersection_of",
      id,
      "type",
      this.parts.map((p) => p.kind),
      this.parts.map((p) => p.evidence(ctx, id)),
    );
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    for (const p of this.parts) {
      const ref = p.refutation(ctx, id);
      if (ref) {
        return new Evidence("not_intersection", id, "not_a", this.parts.map((x) => x.kind), [ref]);
      }
    }
    // Disjoint conjuncts exclude every individual, even if its types are unknown.
    return emptyFillerProof(ctx.schema, this);
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    const out: Consequence[] = [];
    for (const p of this.parts) {
      if (p instanceof ParentAxiom) {
        out.push({
          kind: "type",
          targetId: id,
          concept: p.name,
          evidence: new Evidence("inherited", id, "type", p.name, [membership]),
        });
      } else if (p.consequences) {
        out.push(...p.consequences(ctx, id, membership));
      }
    }
    return out;
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const out: Violation[] = [];
    for (const p of this.parts) {
      if (p.violations) out.push(...p.violations(ctx, id));
    }
    return out;
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    return this.parts.flatMap((p) => p.explainFailure(ctx, id, lang));
  }
}

export class ComplementOf implements Axiom {
  readonly kind = "complement_of";
  /** 補集合をとる概念名か、入れ子のクラス式。 */
  readonly target: Filler;

  constructor(target: FillerInput) {
    this.target = normalizeFiller(target);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    validateFiller(schema, this.target);
  }

  schemaKey(): unknown {
    return ["complement_of", fillerKey(this.target)];
  }

  toTurtleExpr(schema?: SchemaLike): string {
    return `[ a owl:Class ; owl:complementOf ${fillerTurtle(this.target, schema)} ]`;
  }

  describe(lang: string | null = null): string {
    return english(lang) ? `the complement of ${fillerLabel(this.target, lang)}` : `${fillerLabel(this.target, lang)} の補集合`;
  }

  private get targetLabel() {
    return typeof this.target === "string" ? this.target : fillerText(this.target);
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return fillerExclusion(ctx, id, this.target) !== null || requirementCover(ctx, id, this) !== null;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const excl = fillerExclusion(ctx, id, this.target) ?? requirementCover(ctx, id, this);
    return new Evidence("complement_of", id, "not_a", this.targetLabel, excl ? [excl] : []);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    if (!fillerMatches(ctx, id, this.target)) return requirementConflict(ctx, id, this);
    return new Evidence("not_complement", id, "type", this.targetLabel, [
      fillerEvidence(ctx, id, this.target),
    ]);
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    const { target } = this;
    if (target instanceof ComplementOf) {
      return typeof target.target === "string"
        ? [{ kind: "type", targetId: id, concept: target.target,
            evidence: new Evidence("double_negation", id, "type", target.target, [membership]) }]
        : [restrictTo(id, target.target, membership)];
    }
    // 和集合に属さないなら、どの候補にも属さない。
    if (target instanceof UnionOf) return target.members.flatMap((m) => new ComplementOf(m).consequences(ctx, id, membership));
    if (typeof target !== "string") {
      const negated = negateRestriction(target);
      return negated ? [restrictTo(id, negated, membership)] : [];
    }
    return [
      {
        kind: "exclude",
        targetId: id,
        concept: target,
        evidence: new Evidence("excluded", id, "not_a", target, [membership]),
      },
    ];
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const ref = this.refutation(ctx, id);
    return ref ? [{ message: ref.label(), evidence: ref }] : [];
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    if (fillerMatches(ctx, id, this.target)) {
      return [english(lang) ? `:${id} belongs to ${fillerLabel(this.target, lang)}.` : `反例: :${id} は ${fillerLabel(this.target, lang)} に属します。`];
    }
    return [english(lang) ? `It is unknown whether :${id} is excluded from ${fillerLabel(this.target, lang)}.` : `:${id} と ${fillerLabel(this.target, lang)} の排他性が未確定です。`];
  }
}

/** 個体 id が対象 q を満たさないことの帰結。概念名は非所属、補集合は所属、式は否定の制約。 */
export function excludeFiller(id: string, q: Filler, reason: Evidence): readonly Consequence[] {
  if (typeof q === "string") return [{ kind: "exclude", targetId: id, concept: q, evidence: reason }];
  if (q instanceof UnionOf) return q.members.flatMap((m) => excludeFiller(id, m, reason));
  if (q instanceof ComplementOf) {
    return typeof q.target === "string"
      ? [{ kind: "type", targetId: id, concept: q.target, evidence: reason }]
      : [restrictTo(id, q.target, reason)];
  }
  const negated = negateRestriction(q);
  return negated ? [restrictTo(id, negated, reason)] : [];
}

/** 制約の否定を同等の制約で表す。表せない場合は null。 */
export function negateRestriction(rule: Axiom): Axiom | null {
  if (rule instanceof MinCardinality) {
    if (rule.minimum === 0) return null;
    return new MaxCardinality(rule.prop, rule.minimum - 1, rule.qualifier ? { isA: rule.qualifier } : {});
  }
  if (rule instanceof MaxCardinality) {
    return new MinCardinality(rule.prop, rule.maximum + 1, rule.qualifier ? { isA: rule.qualifier } : {});
  }
  if (rule instanceof ExactCardinality && rule.count === 0) {
    return new MinCardinality(rule.prop, 1, rule.qualifier ? { isA: rule.qualifier } : {});
  }
  if (rule instanceof SomeValuesFrom) return new AllValuesFrom(rule.prop, new ComplementOf(rule.target));
  if (rule instanceof AllValuesFrom) return new SomeValuesFrom(rule.prop, new ComplementOf(rule.target));
  if (rule instanceof AllValuesFromNot) return new SomeValuesFrom(rule.prop, rule.target);
  if (rule instanceof ComplementOf && typeof rule.target !== "string") return rule.target;
  return null;
}

// ---------- DataRange & DataValuesFrom ----------

export interface DataRangeOptions {
  /** 整数、または日付（"YYYY-MM-DD"）。下限・上限で型をそろえる。 */
  readonly gt?: number | string;
  readonly gte?: number | string;
  readonly lt?: number | string;
  readonly lte?: number | string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly length?: number;
}

/** Keep the exact open/closed facets for both RDF serializations. */
export const XSD_FACETS = {
  gt: "minExclusive", gte: "minInclusive", lt: "maxExclusive", lte: "maxInclusive",
  minLength: "minLength", maxLength: "maxLength", length: "length",
} as const satisfies Record<keyof DataRangeOptions, string>;

export class DataRange {
  readonly type: "integer" | "string" | "date";
  readonly lower: number | null;
  readonly upper: number | null;
  readonly description: string;
  readonly text: Localized<string>;
  /** 指定どおりの条件。JSON への書き出しに使う。 */
  readonly options: Readonly<DataRangeOptions>;

  constructor(options: DataRangeOptions) {
    this.options = Object.freeze({ ...options });
    const keys = Object.keys(options) as (keyof DataRangeOptions)[];
    if (keys.length === 0) {
      throw new InputError("範囲の条件が必要です", "Provide a range restriction.");
    }
    const isNum = keys.some((k) => k === "gt" || k === "gte" || k === "lt" || k === "lte");
    const isDate = isNum && keys.every((k) => typeof options[k] === "string");
    for (const k of keys) {
      const v = options[k];
      if (isDate) {
        if (dateToDay(v) === null) throw new InputError("日付の境界は YYYY-MM-DD 形式で指定してください", "Specify date bounds in YYYY-MM-DD format.");
      } else if (typeof v !== "number" || !Number.isInteger(v)) {
        throw new InputError("範囲の境界は整数で指定してください（日付なら全境界を YYYY-MM-DD で）", "Use integer bounds or specify all date bounds in YYYY-MM-DD format.");
      }
    }
    const bound = (v: number | string | undefined): number | undefined =>
      v === undefined ? undefined : typeof v === "string" ? dateToDay(v)! : v;
    const isStr = keys.some((k) => k === "minLength" || k === "maxLength" || k === "length");
    if (isNum && isStr) {
      throw new InputError("数値と文字数の条件は併用できません", "Numeric and length restrictions cannot be combined.");
    }

    if (isNum) {
      if (options.gt !== undefined && options.gte !== undefined) {
        throw new InputError("下限は一つだけ指定してください", "Specify only one lower bound.");
      }
      if (options.lt !== undefined && options.lte !== undefined) {
        throw new InputError("上限は一つだけ指定してください", "Specify only one upper bound.");
      }
      this.type = isDate ? "date" : "integer";
      const gt = bound(options.gt);
      const lt = bound(options.lt);
      this.lower = bound(options.gte) ?? (gt !== undefined ? gt + 1 : null);
      this.upper = bound(options.lte) ?? (lt !== undefined ? lt - 1 : null);
    } else {
      for (const k of keys) {
        if ((options[k] as number) < 0) {
          throw new InputError("文字数は 0 以上で指定してください", "Character counts must be nonnegative.");
        }
      }
      if (options.length !== undefined && keys.length > 1) {
        throw new InputError("length は単独で指定してください", "Use length on its own.");
      }
      this.type = "string";
      this.lower = options.length ?? options.minLength ?? 0;
      this.upper = options.length ?? options.maxLength ?? null;
    }

    if (this.lower !== null && this.upper !== null && this.lower > this.upper) {
      throw new InputError("値が存在しない範囲です", "The range contains no possible values.");
    }

    const parts: string[] = [];
    if (options.gt !== undefined) parts.push(`${options.gt} より大きい`);
    if (options.gte !== undefined) parts.push(`${options.gte} 以上`);
    if (options.lt !== undefined) parts.push(`${options.lt} 未満`);
    if (options.lte !== undefined) parts.push(`${options.lte} 以下`);
    if (options.minLength !== undefined) parts.push(`${options.minLength} 文字以上`);
    if (options.maxLength !== undefined) parts.push(`${options.maxLength} 文字以下`);
    if (options.length !== undefined) parts.push(`ちょうど ${options.length} 文字`);
    const en: string[] = [];
    if (options.gt !== undefined) en.push(`greater than ${options.gt}`);
    if (options.gte !== undefined) en.push(`at least ${options.gte}`);
    if (options.lt !== undefined) en.push(`less than ${options.lt}`);
    if (options.lte !== undefined) en.push(`at most ${options.lte}`);
    if (options.minLength !== undefined) en.push(`at least ${options.minLength} characters`);
    if (options.maxLength !== undefined) en.push(`at most ${options.maxLength} characters`);
    if (options.length !== undefined) en.push(`exactly ${options.length} characters`);
    this.text = localized(parts.join("かつ"), en.join(" and "));
    this.description = this.text.en;
    Object.freeze(this);
  }

  describe(lang: string | null = null): string {
    return english(lang) ? this.text.en : this.text.ja;
  }

  /** 全範囲に共通する値（文字列なら文字数）が存在するか。 */
  static overlap(ranges: readonly DataRange[]): boolean {
    let lower: number | null = null;
    let upper: number | null = null;
    for (const r of ranges) {
      if (r.lower !== null) lower = lower === null ? r.lower : Math.max(lower, r.lower);
      if (r.upper !== null) upper = upper === null ? r.upper : Math.min(upper, r.upper);
    }
    return lower === null || upper === null || lower <= upper;
  }

  includes(value: PropertyScalar): boolean {
    if (this.type === "integer" || this.type === "date") {
      const n = this.type === "date" ? dateToDay(value) : typeof value === "number" && Number.isInteger(value) ? value : null;
      if (n === null) return false;
      return (this.lower === null || n >= this.lower) && (this.upper === null || n <= this.upper);
    }
    if (typeof value !== "string") return false;
    const len = value.length;
    return (this.lower === null || len >= this.lower) && (this.upper === null || len <= this.upper);
  }
}

export class DataValuesFrom implements Axiom {
  readonly kind: "data_some_values_from" | "data_all_values_from";
  readonly mode: "some" | "all";
  readonly prop: string;
  readonly range: DataRange;

  constructor(mode: "some" | "all", prop: string, options: DataRangeOptions) {
    this.mode = mode;
    this.kind = mode === "some" ? "data_some_values_from" : "data_all_values_from";
    this.prop = assertName(prop);
    this.range = new DataRange(options);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    const spec = schema.property(this.prop);
    if (spec.type !== this.range.type) {
      throw new InputError(`:${this.prop} の型 (${spec.type}) と範囲条件の型 (${this.range.type}) が一致しません`, `The type of :${this.prop} (${spec.type}) differs from the range type (${this.range.type}).`);
    }
  }

  schemaKey(): unknown {
    // The structural key predates localization. Keep it stable across locales and upgrades.
    return [this.kind, this.prop, this.range.text.ja];
  }

  describe(lang: string | null = null): string {
    return english(lang)
      ? `(${this.mode === "some" ? "some" : "all"} :${this.prop} values satisfy ${this.range.describe(lang)})`
      : `（:${this.prop} の${this.mode === "some" ? "いずれかの値" : "全値"}が ${this.range.describe(lang)}）`;
  }

  toTurtleExpr(): string {
    const pred = this.mode === "some" ? "someValuesFrom" : "allValuesFrom";
    const facets = Object.entries(this.range.options).map(([key, value]) => {
      const facet = XSD_FACETS[key as keyof DataRangeOptions];
      const type = this.range.type === "date" ? "date" : "integer";
      return `[ xsd:${facet} "${value}"^^xsd:${type} ]`;
    });
    const datatype = `[ a rdfs:Datatype ; owl:onDatatype xsd:${this.range.type} ; owl:withRestrictions ( ${facets.join(" ")} ) ]`;
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:${pred} ${datatype} ]`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    const vals = ctx.propertyValues(id, this.prop);
    if (this.mode === "some") {
      return vals.some((v) => this.range.includes(v));
    }
    const spec = ctx.schema.property(this.prop);
    if (!spec.functional && spec.multiple !== false) {
      return false;
    }
    return vals.length > 0 && vals.every((v) => this.range.includes(v));
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const vals = ctx.propertyValues(id, this.prop);
    const matched = vals.filter((v) => this.range.includes(v));
    return new Evidence(
      this.kind,
      id,
      this.prop,
      this.range.text,
      matched.map((v) => ctx.valueEvidence(id, this.prop, v)),
    );
  }

  /** 型の必要条件にある同じプロパティの範囲条件を、所属の証拠と組にして返す。 */
  private requiredRanges(ctx: ReasoningContext, id: string, mode: "some" | "all"): [DataValuesFrom, Evidence][] {
    const out: [DataValuesFrom, Evidence][] = [];
    for (const [rule, membership] of ctx.requiredRules(id)) {
      if (rule instanceof DataValuesFrom && rule !== this && rule.mode === mode && rule.prop === this.prop) {
        out.push([rule, membership]);
      }
    }
    return out;
  }

  /** 値が高々一つと分かる根拠。機能性か、必要条件の個数の上限。 */
  private valueLimit(ctx: ReasoningContext, id: string): { readonly count: number; readonly evidence: Evidence } | null {
    let best = ctx.schema.property(this.prop).functional
      ? { count: 1, evidence: new Evidence("functional", id, this.prop, 1) }
      : null;
    for (const [rule, evidence] of ctx.requiredRules(id)) {
      if (!(rule instanceof DataCardinality) || rule.prop !== this.prop || rule.maximum === null || rule.maximum > 1) continue;
      if (!best || rule.maximum < best.count) best = { count: rule.maximum, evidence };
    }
    return best;
  }

  /**
   * 存在が必要な範囲 some と、全値が従う範囲 alls に共通部分がなければ反例を返す。
   * this が some なら他の all 全部と、this が all なら必要条件の各 some と他の all 全部とで調べる。
   * 値が一つまでのプロパティでは、存在条件もその一つの値に課されるので、全値の条件と同じに扱う。
   */
  private rangeConflict(ctx: ReasoningContext, id: string): Evidence | null {
    const limit = this.valueLimit(ctx, id);
    if (limit?.count === 0 && this.mode === "some") {
      return new Evidence("data_range_conflict", id, this.prop, this.range.text, [limit.evidence]);
    }
    const somes = this.requiredRanges(ctx, id, "some");
    const alls = this.requiredRanges(ctx, id, "all");
    if (limit) alls.push(...somes);
    const premisesOf = (rules: readonly [DataValuesFrom, Evidence][]): Evidence[] => [
      ...rules.map(([rule, membership]) =>
        new Evidence(rule.kind, id, rule.prop, rule.range.text, [membership])),
      ...(limit && somes.length ? [limit.evidence] : []),
    ];
    if (this.mode === "some") {
      if (alls.length === 0 || DataRange.overlap([this.range, ...alls.map(([r]) => r.range)])) return null;
      return new Evidence("data_range_conflict", id, this.prop, this.range.text, premisesOf(alls));
    }
    for (const some of somes) {
      const others = alls.filter((rule) => rule !== some);
      if (DataRange.overlap([some[0].range, this.range, ...others.map(([r]) => r.range)])) continue;
      return new Evidence("data_range_conflict", id, this.prop, some[0].range.text, premisesOf([some, ...others]));
    }
    return null;
  }

  private outsideValue(ctx: ReasoningContext, id: string): Evidence | null {
    const bad = ctx.propertyValues(id, this.prop).find((v) => !this.range.includes(v));
    if (bad === undefined) return null;
    return new Evidence("outside_range", id, this.prop, this.range.text, [
      ctx.valueEvidence(id, this.prop, bad),
    ]);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    const vals = ctx.propertyValues(id, this.prop);
    if (this.mode === "all") {
      return this.outsideValue(ctx, id) ?? this.rangeConflict(ctx, id);
    }
    const conflict = this.rangeConflict(ctx, id);
    if (conflict) return conflict;
    if (vals.length > 0 && vals.every((v) => !this.range.includes(v))) {
      const limit = this.valueLimit(ctx, id);
      if (!limit) return null;
      const values = vals.map((v) => ctx.valueEvidence(id, this.prop, v));
      return new Evidence("outside_range", id, this.prop, this.range.text,
        limit.evidence.kind === "functional" ? values : [...values, limit.evidence]);
    }
    return null;
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    // 範囲同士の衝突は some 側だけが報告し、同じ矛盾を二重に数えない。
    const ref = this.mode === "all" ? this.outsideValue(ctx, id) : this.refutation(ctx, id);
    return ref ? [{ message: ref.label(), evidence: ref }] : [];
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label({ lang })];
    return [english(lang) ? `No known :${this.prop} value satisfies the condition ${this.range.describe(lang)}.` : `:${this.prop} に「${this.range.describe(lang)}」を満たす値が確認されていません。`];
  }
}

// ---------- DSL helper functions ----------

export function allValuesFrom(
  prop: string,
  options: { readonly isA: FillerInput; readonly notA?: never } | { readonly notA: ConceptRef; readonly isA?: never },
): AllValuesFrom | AllValuesFromNot {
  if ("isA" in options && options.isA !== undefined) {
    // 概念名の補集合は notA と同じ制約。構造の比較でも同一に扱う。
    const target = options.isA;
    if (target instanceof ComplementOf && typeof target.target === "string") {
      return new AllValuesFromNot(prop, target.target);
    }
    return new AllValuesFrom(prop, target);
  }
  if ("notA" in options && options.notA !== undefined) {
    return new AllValuesFromNot(prop, options.notA);
  }
  throw new InputError("allValuesFrom には isA または notA の一方を指定してください", "Specify exactly one of isA or notA for allValuesFrom.");
}

export function someValuesFrom(prop: string, options: { readonly isA: FillerInput }): SomeValuesFrom {
  return new SomeValuesFrom(prop, options.isA);
}

export function hasValue(
  prop: string,
  value: PropertyScalar,
  options?: { readonly includeNarrower?: boolean },
): HasValue {
  return new HasValue(prop, value, options);
}

export function unionOf(...members: FillerInput[]): UnionOf {
  return new UnionOf(members);
}

export function intersectionOf(...parts: (ConceptRef | Axiom)[]): IntersectionOf {
  return new IntersectionOf(parts);
}

export function complementOf(target: FillerInput): ComplementOf {
  return new ComplementOf(target);
}

export function dataSomeValuesFrom(prop: string, options: DataRangeOptions): DataValuesFrom {
  return new DataValuesFrom("some", prop, options);
}

export function dataAllValuesFrom(prop: string, options: DataRangeOptions): DataValuesFrom {
  return new DataValuesFrom("all", prop, options);
}
