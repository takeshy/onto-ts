import { Evidence } from "./evidence.ts";
import {
  fillerEvidence,
  fillerExclusion,
  fillerKey,
  fillerMatches,
  fillerSubsumes,
  fillerTurtle,
  normalizeFiller,
  validateFiller,
} from "./filler.ts";
import { assertName } from "./name.ts";
import {
  type Axiom,
  type ConceptRef,
  type Consequence,
  type ReasoningContext,
  type SchemaLike,
  type Violation,
} from "./types.ts";

export type CardinalityQualifier = ConceptRef | Axiom;

export interface CardinalityOptions {
  readonly isA?: CardinalityQualifier;
}

function normalizeQualifier(q: CardinalityQualifier | undefined): string | Axiom | null {
  return q === undefined ? null : normalizeFiller(q);
}

const validateQualifier = validateFiller;
const matchesQualifier = fillerMatches;
const qualifierEvidence = fillerEvidence;
const qualifierExclusion = fillerExclusion;
const qualifierKey = fillerKey;
const qualifierTurtle = fillerTurtle;

// ---------- 型の必要条件から導く個数の保証 ----------

interface CountRule {
  readonly prop: string;
  readonly count: number;
  readonly qualifier: string | Axiom | null;
}

function lowerBoundOf(rule: Axiom): CountRule | null {
  if (rule instanceof MinCardinality) {
    return { prop: rule.prop, count: rule.minimum, qualifier: rule.qualifier };
  }
  if (rule instanceof ExactCardinality) {
    return { prop: rule.prop, count: rule.count, qualifier: rule.qualifier };
  }
  // 存在制約は対象を満たす値が 1 個以上あることを保証する。
  const some = rule as { kind: string; prop?: string; target?: string | Axiom };
  if (some.kind === "some_values_from" && some.prop !== undefined && some.target !== undefined) {
    return { prop: some.prop, count: 1, qualifier: some.target };
  }
  return null;
}

function upperBoundOf(rule: Axiom): CountRule | null {
  if (rule instanceof MaxCardinality) {
    return { prop: rule.prop, count: rule.maximum, qualifier: rule.qualifier };
  }
  if (rule instanceof ExactCardinality) {
    return { prop: rule.prop, count: rule.count, qualifier: rule.qualifier };
  }
  return null;
}

/**
 * 個体の型の必要条件から、prop に qualifier を満たす値が minimum 個以上あることを証明する。
 * 下位プロパティの下限や、より狭い対象への下限も上位の下限になる。
 */
export function guaranteedMinimum(
  ctx: ReasoningContext,
  id: string,
  prop: string,
  minimum: number,
  qualifier: string | Axiom | null,
): Evidence | null {
  for (const [rule, membership] of ctx.requiredRules(id)) {
    const bound = lowerBoundOf(rule);
    if (!bound || bound.count < minimum) continue;
    if (!ctx.schema.superPropertiesOf(bound.prop).has(prop)) continue;
    if (!fillerSubsumes(ctx.schema, bound.qualifier, qualifier)) continue;
    return new Evidence("required_minimum", id, prop, minimum, [membership]);
  }
  return null;
}

/**
 * 個体の型の必要条件から、prop に qualifier を満たす値が maximum 個以下であることを証明する。
 * 上位プロパティの上限や、より広い対象への上限も下位の上限になる。
 */
export function guaranteedMaximum(
  ctx: ReasoningContext,
  id: string,
  prop: string,
  maximum: number,
  qualifier: string | Axiom | null,
): Evidence | null {
  for (const [rule, membership] of ctx.requiredRules(id)) {
    const bound = upperBoundOf(rule);
    if (!bound || bound.count > maximum) continue;
    if (!ctx.schema.superPropertiesOf(prop).has(bound.prop)) continue;
    if (!fillerSubsumes(ctx.schema, qualifier, bound.qualifier)) continue;
    return new Evidence("required_maximum", id, prop, maximum, [membership]);
  }
  return null;
}

function dedupeBySameAs(ctx: ReasoningContext, values: readonly string[]): string[] {
  const reps: string[] = [];
  for (const v of values) {
    if (!reps.some((r) => ctx.sameAs(r, v))) {
      reps.push(v);
    }
  }
  return reps;
}

/** Find a subset of `target` pairwise-distinct elements from `values`, if one exists. */
function findDistinctSubset(
  ctx: ReasoningContext,
  values: readonly string[],
  target: number,
): string[] | null {
  if (target <= 0) return [];
  const reps = dedupeBySameAs(ctx, values);
  if (reps.length < target) return null;
  if (target === 1) return [reps[0]!];

  const chosen: string[] = [];
  const search = (start: number): boolean => {
    if (chosen.length === target) return true;
    const remaining = reps.length - start;
    if (chosen.length + remaining < target) return false;
    for (let i = start; i < reps.length; i++) {
      const cand = reps[i]!;
      let ok = true;
      for (const prev of chosen) {
        if (!ctx.differentFrom(prev, cand)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      chosen.push(cand);
      if (search(i + 1)) return true;
      chosen.pop();
    }
    return false;
  };

  return search(0) ? chosen : null;
}

function matchingObjectValues(
  ctx: ReasoningContext,
  id: string,
  prop: string,
  q: string | Axiom | null,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of ctx.propertyValues(id, prop)) {
    if (typeof v !== "string" || seen.has(v)) continue;
    seen.add(v);
    if (matchesQualifier(ctx, v, q)) out.push(v);
  }
  return out;
}

function possibleObjectCandidates(
  ctx: ReasoningContext,
  owner: string,
  prop: string,
  q: string | Axiom | null,
): string[] {
  const raw: string[] = [];
  for (const v of ctx.propertyValues(owner, prop)) {
    if (typeof v !== "string") continue;
    if (qualifierExclusion(ctx, v, q)) continue;
    raw.push(v);
  }
  return dedupeBySameAs(ctx, raw);
}

function distinctPremises(
  ctx: ReasoningContext,
  id: string,
  prop: string,
  q: string | Axiom | null,
  chosen: readonly string[],
): Evidence[] {
  const premises: Evidence[] = [];
  for (const v of chosen) {
    const edge = ctx.valueEvidence(id, prop, v);
    if (q !== null) {
      premises.push(new Evidence("value", id, prop, v, [edge, qualifierEvidence(ctx, v, q)]));
    } else {
      premises.push(edge);
    }
  }
  for (let i = 0; i < chosen.length; i++) {
    for (let j = i + 1; j < chosen.length; j++) {
      const diff = ctx.differenceEvidence(chosen[i]!, chosen[j]!);
      if (diff) premises.push(diff);
    }
  }
  return premises;
}

function assertNonNegInt(n: number): number {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0) {
    throw new TypeError("個数は 0 以上の整数で指定してください");
  }
  return n;
}

// ---------- Object Cardinality Axioms ----------

export class MinCardinality implements Axiom {
  readonly kind = "min_cardinality";
  readonly prop: string;
  readonly minimum: number;
  readonly qualifier: string | Axiom | null;

  constructor(prop: string, minimum: number, options: CardinalityOptions = {}) {
    this.prop = assertName(prop);
    this.minimum = assertNonNegInt(minimum);
    this.qualifier = normalizeQualifier(options.isA);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    schema.objectProperty(this.prop);
    validateQualifier(schema, this.qualifier);
  }

  schemaKey(): unknown {
    return this.qualifier === null
      ? ["min_cardinality", this.prop, this.minimum]
      : ["min_cardinality", this.prop, this.minimum, qualifierKey(this.qualifier)];
  }

  toTurtleExpr(): string {
    const pred = this.qualifier ? "minQualifiedCardinality" : "minCardinality";
    const onClass = this.qualifier ? ` ; owl:onClass ${qualifierTurtle(this.qualifier)}` : "";
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:${pred} "${this.minimum}"^^xsd:nonNegativeInteger${onClass} ]`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    if (this.minimum === 0) return true;
    const matches = matchingObjectValues(ctx, id, this.prop, this.qualifier);
    if (findDistinctSubset(ctx, matches, this.minimum) !== null) return true;
    return guaranteedMinimum(ctx, id, this.prop, this.minimum, this.qualifier) !== null;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const matches = matchingObjectValues(ctx, id, this.prop, this.qualifier);
    const chosen = findDistinctSubset(ctx, matches, this.minimum);
    const obj =
      this.qualifier === null
        ? this.minimum
        : Object.freeze({ count: this.minimum, isA: qualifierKey(this.qualifier) });
    const guarantee =
      chosen === null ? guaranteedMinimum(ctx, id, this.prop, this.minimum, this.qualifier) : null;
    return new Evidence(
      "min_cardinality",
      id,
      this.prop,
      obj,
      guarantee ? [guarantee] : distinctPremises(ctx, id, this.prop, this.qualifier, chosen ?? []),
    );
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    if (this.minimum === 0) return null;
    const emptyProof = ctx.schema.emptyPropertyProof(this.prop);
    if (emptyProof) {
      return new Evidence("cardinality_shortage", id, this.prop, this.minimum, [emptyProof]);
    }
    const limit = guaranteedMaximum(ctx, id, this.prop, this.minimum - 1, this.qualifier);
    if (limit) {
      return new Evidence("cardinality_shortage", id, this.prop, this.minimum, [limit]);
    }
    const owner = ctx.closureOwner(id, this.prop);
    if (!owner) return null;
    const candidates = possibleObjectCandidates(ctx, owner, this.prop, this.qualifier);
    if (candidates.length >= this.minimum) return null;
    const premises: Evidence[] = [ctx.closureEvidence(owner, this.prop)];
    if (owner !== id) premises.push(ctx.identityEvidence(id, owner));
    for (const v of ctx.propertyValues(owner, this.prop)) {
      if (typeof v !== "string") continue;
      const excl = qualifierExclusion(ctx, v, this.qualifier);
      if (excl) premises.push(ctx.valueEvidence(owner, this.prop, v), excl);
    }
    return new Evidence("cardinality_shortage", id, this.prop, this.minimum, premises);
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    if (this.minimum === 0) return [];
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
    const owner = ctx.closureOwner(id, this.prop);
    if (!owner) return out;
    const candidates = possibleObjectCandidates(ctx, owner, this.prop, this.qualifier);
    if (candidates.length === this.minimum) {
      const basePremises: Evidence[] = [membership, ctx.closureEvidence(owner, this.prop)];
      if (owner !== id) basePremises.push(ctx.identityEvidence(id, owner));
      for (let i = 0; i < candidates.length; i++) {
        const a = candidates[i]!;
        if (typeof this.qualifier === "string" && ctx.hasRecord(a) && !ctx.instanceOf(a, this.qualifier)) {
          out.push({
            kind: "type",
            targetId: a,
            concept: this.qualifier,
            evidence: new Evidence("count_type", a, "type", this.qualifier, [
              ...basePremises,
              ctx.valueEvidence(owner, this.prop, a),
            ]),
          });
        }
        for (let j = i + 1; j < candidates.length; j++) {
          const b = candidates[j]!;
          if (!ctx.differentFrom(a, b)) {
            out.push({
              kind: "different",
              leftId: a,
              rightId: b,
              evidence: new Evidence("count_difference", a, "different_from", b, [
                ...basePremises,
                ctx.valueEvidence(owner, this.prop, a),
                ctx.valueEvidence(owner, this.prop, b),
              ]),
            });
          }
        }
      }
    }
    return out;
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const ref = this.refutation(ctx, id);
    return ref ? [{ message: ref.label(), evidence: ref }] : [];
  }

  explainFailure(ctx: ReasoningContext, id: string): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label()];
    return [`:${this.prop} の条件を満たす異なる値が ${this.minimum} 個以上確認されていません。`];
  }
}

export class MaxCardinality implements Axiom {
  readonly kind = "max_cardinality";
  readonly prop: string;
  readonly maximum: number;
  readonly qualifier: string | Axiom | null;

  constructor(prop: string, maximum: number, options: CardinalityOptions = {}) {
    this.prop = assertName(prop);
    this.maximum = assertNonNegInt(maximum);
    this.qualifier = normalizeQualifier(options.isA);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    schema.objectProperty(this.prop);
    validateQualifier(schema, this.qualifier);
  }

  schemaKey(): unknown {
    return this.qualifier === null
      ? ["max_cardinality", this.prop, this.maximum]
      : ["max_cardinality", this.prop, this.maximum, qualifierKey(this.qualifier)];
  }

  toTurtleExpr(): string {
    const pred = this.qualifier ? "maxQualifiedCardinality" : "maxCardinality";
    const onClass = this.qualifier ? ` ; owl:onClass ${qualifierTurtle(this.qualifier)}` : "";
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:${pred} "${this.maximum}"^^xsd:nonNegativeInteger${onClass} ]`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    if (ctx.schema.emptyPropertyProof(this.prop)) return true;
    const spec = ctx.schema.property(this.prop);
    if (spec.functional && this.maximum >= 1) return true;
    if (guaranteedMaximum(ctx, id, this.prop, this.maximum, this.qualifier)) return true;
    const owner = ctx.closureOwner(id, this.prop);
    if (!owner) return false;
    const candidates = possibleObjectCandidates(ctx, owner, this.prop, this.qualifier);
    return candidates.length <= this.maximum;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const obj =
      this.qualifier === null
        ? this.maximum
        : Object.freeze({ count: this.maximum, isA: qualifierKey(this.qualifier) });
    const emptyProof = ctx.schema.emptyPropertyProof(this.prop);
    if (emptyProof) {
      return new Evidence("max_cardinality", id, this.prop, obj, [emptyProof]);
    }
    const spec = ctx.schema.property(this.prop);
    if (spec.functional && this.maximum >= 1) {
      return new Evidence("max_cardinality", id, this.prop, obj, [
        new Evidence("functional", id, this.prop, 1),
      ]);
    }
    const limit = guaranteedMaximum(ctx, id, this.prop, this.maximum, this.qualifier);
    if (limit) {
      return new Evidence("max_cardinality", id, this.prop, obj, [limit]);
    }
    const owner = ctx.closureOwner(id, this.prop);
    const premises: Evidence[] = [];
    if (owner) {
      premises.push(ctx.closureEvidence(owner, this.prop));
      if (owner !== id) premises.push(ctx.identityEvidence(id, owner));
    }
    return new Evidence("max_cardinality", id, this.prop, obj, premises);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    const matches = matchingObjectValues(ctx, id, this.prop, this.qualifier);
    const excess = findDistinctSubset(ctx, matches, this.maximum + 1);
    if (!excess) {
      const required = guaranteedMinimum(ctx, id, this.prop, this.maximum + 1, this.qualifier);
      return required
        ? new Evidence("cardinality_excess", id, this.prop, this.maximum, [required])
        : null;
    }
    return new Evidence(
      "cardinality_excess",
      id,
      this.prop,
      this.maximum,
      distinctPremises(ctx, id, this.prop, this.qualifier, excess),
    );
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    const out: Consequence[] = [];
    const values = ctx.propertyValues(id, this.prop).filter((v): v is string => typeof v === "string");
    if (values.length === 0) return out;

    if (this.maximum === 0) {
      if (typeof this.qualifier === "string") {
        for (const v of values) {
          if (ctx.hasRecord(v)) {
            out.push({
              kind: "exclude",
              targetId: v,
              concept: this.qualifier,
              evidence: new Evidence("limit_exclusion", v, "not_a", this.qualifier, [
                membership,
                ctx.valueEvidence(id, this.prop, v),
              ]),
            });
          }
        }
      }
      return out;
    }

    const matches = matchingObjectValues(ctx, id, this.prop, this.qualifier);
    const full = findDistinctSubset(ctx, matches, this.maximum);
    if (!full) return out;

    const fullPremises = [
      membership,
      ...distinctPremises(ctx, id, this.prop, this.qualifier, full),
    ];

    for (const v of values) {
      if (full.some((f) => ctx.sameAs(f, v))) continue;
      // If v is different from all full members and qualifier is a named concept, v cannot be qualifier
      const diffsFromAll: Evidence[] = [];
      let diffCount = 0;
      let nonDiffTarget: string | null = null;
      for (const f of full) {
        const d = ctx.differenceEvidence(v, f);
        if (d) {
          diffsFromAll.push(d);
          diffCount++;
        } else {
          nonDiffTarget = f;
        }
      }
      if (diffCount === full.length && typeof this.qualifier === "string" && ctx.hasRecord(v)) {
        out.push({
          kind: "exclude",
          targetId: v,
          concept: this.qualifier,
          evidence: new Evidence("limit_exclusion", v, "not_a", this.qualifier, [
            ...fullPremises,
            ctx.valueEvidence(id, this.prop, v),
            ...diffsFromAll,
          ]),
        });
      } else if (
        diffCount === full.length - 1 &&
        nonDiffTarget !== null &&
        matchesQualifier(ctx, v, this.qualifier) &&
        !ctx.sameAs(v, nonDiffTarget)
      ) {
        out.push({
          kind: "same",
          leftId: v,
          rightId: nonDiffTarget,
          evidence: new Evidence("count_identity", v, "same_as", nonDiffTarget, [
            ...fullPremises,
            ctx.valueEvidence(id, this.prop, v),
            ...diffsFromAll,
          ]),
        });
      }
    }

    return out;
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const ref = this.refutation(ctx, id);
    return ref ? [{ message: ref.label(), evidence: ref }] : [];
  }

  explainFailure(ctx: ReasoningContext, id: string): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label()];
    if (!ctx.closureOwner(id, this.prop)) {
      return [`:${this.prop} が未閉鎖のため上限 ${this.maximum} 個を確認できません。`];
    }
    return [`:${this.prop} の候補数が上限 ${this.maximum} 個以下であることを確認できません。`];
  }
}

export class ExactCardinality implements Axiom {
  readonly kind = "exact_cardinality";
  readonly prop: string;
  readonly count: number;
  readonly qualifier: string | Axiom | null;
  private readonly minRule: MinCardinality;
  private readonly maxRule: MaxCardinality;

  constructor(prop: string, count: number, options: CardinalityOptions = {}) {
    this.prop = assertName(prop);
    this.count = assertNonNegInt(count);
    this.qualifier = normalizeQualifier(options.isA);
    this.minRule = new MinCardinality(this.prop, this.count, options);
    this.maxRule = new MaxCardinality(this.prop, this.count, options);
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    this.minRule.validate(schema);
  }

  schemaKey(): unknown {
    return this.qualifier === null
      ? ["exact_cardinality", this.prop, this.count]
      : ["exact_cardinality", this.prop, this.count, qualifierKey(this.qualifier)];
  }

  toTurtleExpr(): string {
    const pred = this.qualifier ? "qualifiedCardinality" : "cardinality";
    const onClass = this.qualifier ? ` ; owl:onClass ${qualifierTurtle(this.qualifier)}` : "";
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:${pred} "${this.count}"^^xsd:nonNegativeInteger${onClass} ]`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return this.minRule.satisfied(ctx, id) && this.maxRule.satisfied(ctx, id);
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const obj =
      this.qualifier === null
        ? this.count
        : Object.freeze({ count: this.count, isA: qualifierKey(this.qualifier) });
    return new Evidence("exact_cardinality", id, this.prop, obj, [
      this.minRule.evidence(ctx, id),
      this.maxRule.evidence(ctx, id),
    ]);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    return this.minRule.refutation(ctx, id) ?? this.maxRule.refutation(ctx, id);
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    return [
      ...this.minRule.consequences(ctx, id, membership),
      ...this.maxRule.consequences(ctx, id, membership),
    ];
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    return [...this.minRule.violations(ctx, id), ...this.maxRule.violations(ctx, id)];
  }

  explainFailure(ctx: ReasoningContext, id: string): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    return [...this.minRule.explainFailure(ctx, id), ...this.maxRule.explainFailure(ctx, id)];
  }
}

// ---------- Data Cardinality Axioms ----------

export type DataCardinalityMode = "min" | "max" | "exact";

export class DataCardinality implements Axiom {
  readonly kind: string;
  readonly mode: DataCardinalityMode;
  readonly prop: string;
  readonly count: number;
  readonly minimum: number;
  readonly maximum: number | null;

  constructor(mode: DataCardinalityMode, prop: string, count: number) {
    this.mode = mode;
    this.kind = `data_${mode}_cardinality`;
    this.prop = assertName(prop);
    this.count = assertNonNegInt(count);
    this.minimum = mode === "max" ? 0 : this.count;
    this.maximum = mode === "min" ? null : this.count;
    Object.freeze(this);
  }

  validate(schema: SchemaLike): void {
    const spec = schema.property(this.prop);
    if (!spec.isLiteral()) {
      throw new TypeError(`:${this.prop} にはリテラルのプロパティが必要です`);
    }
  }

  schemaKey(): unknown {
    return [this.kind, this.prop, this.count];
  }

  toTurtleExpr(): string {
    const pred =
      this.mode === "min"
        ? "minCardinality"
        : this.mode === "max"
          ? "maxCardinality"
          : "cardinality";
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:${pred} "${this.count}"^^xsd:nonNegativeInteger ]`;
  }

  private upperBound(ctx: ReasoningContext, id: string): number | null {
    const spec = ctx.schema.property(this.prop);
    if (spec.functional) return 1;
    if (spec.type === "boolean") {
      let avail = 2;
      if (ctx.isNegatedValue(id, this.prop, true)) avail--;
      if (ctx.isNegatedValue(id, this.prop, false)) avail--;
      return avail;
    }
    return null;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    const vals = [...new Set(ctx.propertyValues(id, this.prop))];
    const lowerOk = vals.length >= this.minimum;
    if (!lowerOk) return false;
    if (this.maximum === null) return true;
    const upper = this.upperBound(ctx, id);
    return upper !== null && upper <= this.maximum;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const vals = [...new Set(ctx.propertyValues(id, this.prop))];
    const premises: Evidence[] = vals.map((v) => ctx.valueEvidence(id, this.prop, v));
    const spec = ctx.schema.property(this.prop);
    if (this.maximum !== null && spec.functional) {
      premises.push(new Evidence("functional", id, this.prop, 1));
    }
    const kind =
      this.mode === "min"
        ? "data_min_cardinality"
        : this.mode === "max"
          ? "data_max_cardinality"
          : "data_exact_cardinality";
    return new Evidence(kind, id, this.prop, this.count, premises);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    const vals = [...new Set(ctx.propertyValues(id, this.prop))];
    if (this.maximum !== null && vals.length > this.maximum) {
      return new Evidence(
        "cardinality_excess",
        id,
        this.prop,
        this.maximum,
        vals.map((v) => ctx.valueEvidence(id, this.prop, v)),
      );
    }
    const upper = this.upperBound(ctx, id);
    if (upper !== null && upper < this.minimum) {
      const premises: Evidence[] = [];
      const spec = ctx.schema.property(this.prop);
      if (spec.functional) premises.push(new Evidence("functional", id, this.prop, 1));
      return new Evidence("cardinality_shortage", id, this.prop, this.minimum, premises);
    }
    return null;
  }

  consequences(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[] {
    if (this.minimum <= 0) return [];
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
    if (spec.type === "boolean") {
      const candidates = [true, false].filter((b) => !ctx.isNegatedValue(id, this.prop, b));
      const known = new Set(ctx.propertyValues(id, this.prop));
      if (candidates.length === this.minimum && known.size < this.minimum) {
        for (const v of candidates) {
          if (!known.has(v)) {
            out.push({
              kind: "value",
              targetId: id,
              prop: this.prop,
              value: v,
              evidence: new Evidence("range_value", id, this.prop, v, [membership]),
            });
          }
        }
      }
    }
    return out;
  }

  violations(ctx: ReasoningContext, id: string): readonly Violation[] {
    const ref = this.refutation(ctx, id);
    return ref ? [{ message: ref.label(), evidence: ref }] : [];
  }

  explainFailure(ctx: ReasoningContext, id: string): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label()];
    const vals = [...new Set(ctx.propertyValues(id, this.prop))];
    const upper = this.upperBound(ctx, id);
    return [
      `:${this.prop} のリテラル個数制約は未確定です。下限は ${vals.length}、上限は ${upper ?? "不明"} です。`,
    ];
  }
}

// ---------- DSL helpers ----------

export function minCardinality(
  prop: string,
  minimum: number,
  options: CardinalityOptions = {},
): MinCardinality {
  return new MinCardinality(prop, minimum, options);
}

export function maxCardinality(
  prop: string,
  maximum: number,
  options: CardinalityOptions = {},
): MaxCardinality {
  return new MaxCardinality(prop, maximum, options);
}

export function exactCardinality(
  prop: string,
  count: number,
  options: CardinalityOptions = {},
): ExactCardinality {
  return new ExactCardinality(prop, count, options);
}

export function dataMinCardinality(prop: string, count: number): DataCardinality {
  return new DataCardinality("min", prop, count);
}

export function dataMaxCardinality(prop: string, count: number): DataCardinality {
  return new DataCardinality("max", prop, count);
}

export function dataExactCardinality(prop: string, count: number): DataCardinality {
  return new DataCardinality("exact", prop, count);
}
