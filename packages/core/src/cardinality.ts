import { InputError } from "./language.ts";
import { english } from "./language.ts";
import { Evidence } from "./evidence.ts";
import {
  closedBounds,
  emptyFillerProof,
  functionalLimit,
  rangeConflict,
  fillerText,
  restrictTo,
  fillerEvidence,
  fillerExclusion,
  fillerKey,
  fillerMatches,
  fillerTurtle,
  normalizeFiller,
  validateFiller,
} from "./filler.ts";
import { requirementConflict, requirementCover } from "./requirements.ts";
import { excludeFiller } from "./axioms.ts";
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
    throw new InputError("個数は 0 以上の整数で指定してください", "A count must be a nonnegative integer.");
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

  toTurtleExpr(schema?: SchemaLike): string {
    const pred = this.qualifier ? "minQualifiedCardinality" : "minCardinality";
    const onClass = this.qualifier ? ` ; owl:onClass ${qualifierTurtle(this.qualifier, schema)}` : "";
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:${pred} "${this.minimum}"^^xsd:nonNegativeInteger${onClass} ]`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    if (this.minimum === 0) return true;
    const matches = matchingObjectValues(ctx, id, this.prop, this.qualifier);
    if (findDistinctSubset(ctx, matches, this.minimum) !== null) return true;
    return requirementCover(ctx, id, this) !== null;
  }

  evidence(ctx: ReasoningContext, id: string): Evidence {
    const matches = matchingObjectValues(ctx, id, this.prop, this.qualifier);
    const chosen = findDistinctSubset(ctx, matches, this.minimum);
    const obj =
      this.qualifier === null
        ? this.minimum
        : Object.freeze({ count: this.minimum, isA: qualifierKey(this.qualifier) });
    const guarantee = chosen === null ? requirementCover(ctx, id, this) : null;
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
    const emptyProof = ctx.schema.emptyPropertyProof(this.prop) ?? functionalLimit(ctx.schema, this.prop, this.minimum);
    if (emptyProof) {
      return new Evidence("cardinality_shortage", id, this.prop, this.minimum, [emptyProof]);
    }
    const empty = emptyFillerProof(ctx.schema, this.qualifier) ?? rangeConflict(ctx.schema, this.prop, this.qualifier);
    if (empty) return new Evidence("cardinality_shortage", id, this.prop, this.minimum, [empty]);
    const limit = requirementConflict(ctx, id, this);
    if (limit) {
      return new Evidence("cardinality_shortage", id, this.prop, this.minimum, [limit]);
    }
    for (const bound of closedBounds(ctx, id, this.prop, this.qualifier)) {
      if (bound.candidates.length < this.minimum) {
        return new Evidence("cardinality_shortage", id, this.prop, this.minimum, bound.facts);
      }
    }
    return null;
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
    for (const bound of closedBounds(ctx, id, this.prop, this.qualifier)) {
      const candidates = bound.candidates;
      if (candidates.length !== this.minimum) continue;
      const basePremises: Evidence[] = [membership, ...bound.facts];
      const known = new Set(ctx.propertyValues(id, this.prop));
      for (let i = 0; i < candidates.length; i++) {
        const a = candidates[i]!;
        if (!known.has(a)) {
          out.push({
            kind: "value",
            targetId: id,
            prop: this.prop,
            value: a,
            evidence: new Evidence("required_reference", id, this.prop, a, basePremises),
          });
        }
        if (this.qualifier !== null && ctx.hasRecord(a) && !matchesQualifier(ctx, a, this.qualifier)) {
          const reason = new Evidence("count_type", a, "type", fillerText(this.qualifier), basePremises);
          out.push(
            typeof this.qualifier === "string"
              ? { kind: "type", targetId: a, concept: this.qualifier, evidence: reason }
              : restrictTo(a, this.qualifier, reason),
          );
        }
        for (let j = i + 1; j < candidates.length; j++) {
          const b = candidates[j]!;
          if (!ctx.differentFrom(a, b)) {
            out.push({
              kind: "different",
              leftId: a,
              rightId: b,
              evidence: new Evidence("count_difference", a, "different_from", b, basePremises),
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

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label({ lang })];
    return [english(lang) ? `At least ${this.minimum} distinct qualifying values of :${this.prop} are required.` : `:${this.prop} の条件を満たす異なる値が ${this.minimum} 個以上確認されていません。`];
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

  toTurtleExpr(schema?: SchemaLike): string {
    const pred = this.qualifier ? "maxQualifiedCardinality" : "maxCardinality";
    const onClass = this.qualifier ? ` ; owl:onClass ${qualifierTurtle(this.qualifier, schema)}` : "";
    return `[ a owl:Restriction ; owl:onProperty :${this.prop} ; owl:${pred} "${this.maximum}"^^xsd:nonNegativeInteger${onClass} ]`;
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    if (ctx.schema.emptyPropertyProof(this.prop)) return true;
    const spec = ctx.schema.property(this.prop);
    if (spec.functional && this.maximum >= 1) return true;
    if (requirementCover(ctx, id, this)) return true;
    return closedBounds(ctx, id, this.prop, this.qualifier).some((b) => b.candidates.length <= this.maximum);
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
    const limit = requirementCover(ctx, id, this);
    if (limit) {
      return new Evidence("max_cardinality", id, this.prop, obj, [limit]);
    }
    const bound = closedBounds(ctx, id, this.prop, this.qualifier).find(
      (b) => b.candidates.length <= this.maximum,
    );
    return new Evidence("max_cardinality", id, this.prop, obj, bound ? bound.facts : []);
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    const matches = matchingObjectValues(ctx, id, this.prop, this.qualifier);
    const excess = findDistinctSubset(ctx, matches, this.maximum + 1);
    if (!excess) {
      const required = requirementConflict(ctx, id, this);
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
      if (this.qualifier !== null) {
        for (const v of values) {
          if (!ctx.hasRecord(v) || qualifierExclusion(ctx, v, this.qualifier)) continue;
          const reason = new Evidence("limit_exclusion", v, "not_a", fillerText(this.qualifier), [
            membership,
            ctx.valueEvidence(id, this.prop, v),
          ]);
          out.push(...excludeFiller(v, this.qualifier, reason));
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
      if (
        diffCount === full.length &&
        this.qualifier !== null &&
        ctx.hasRecord(v) &&
        !qualifierExclusion(ctx, v, this.qualifier)
      ) {
        const reason = new Evidence("limit_exclusion", v, "not_a", fillerText(this.qualifier), [
          ...fullPremises,
          ctx.valueEvidence(id, this.prop, v),
          ...diffsFromAll,
        ]);
        out.push(...excludeFiller(v, this.qualifier, reason));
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

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label({ lang })];
    if (!ctx.closureOwner(id, this.prop)) {
      return [english(lang) ? `The values of :${this.prop} are not closed, so the maximum of ${this.maximum} cannot be verified.` : `:${this.prop} が未閉鎖のため上限 ${this.maximum} 個を確認できません。`];
    }
    return [english(lang) ? `It is unclear whether :${this.prop} has at most ${this.maximum} qualifying values.` : `:${this.prop} の候補数が上限 ${this.maximum} 個以下であることを確認できません。`];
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

  toTurtleExpr(schema?: SchemaLike): string {
    const pred = this.qualifier ? "qualifiedCardinality" : "cardinality";
    const onClass = this.qualifier ? ` ; owl:onClass ${qualifierTurtle(this.qualifier, schema)}` : "";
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

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    return [...this.minRule.explainFailure(ctx, id, lang), ...this.maxRule.explainFailure(ctx, id, lang)];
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
      throw new InputError(`:${this.prop} にはリテラルのプロパティが必要です`, `A literal property is required for :${this.prop}.`);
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
    for (const [rule, proof] of ctx.requiredRules(id)) {
      if ((rule as { prop?: string }).prop !== this.prop) continue;
      // 範囲条件を満たす値が必要なら、少なくとも 1 個ある。
      const count = rule instanceof DataCardinality ? rule
        : rule.kind === "data_some_values_from" ? { minimum: 1, maximum: null } : null;
      if (!count) continue;
      const maximum = Math.min(count.maximum ?? Infinity, this.maximum ?? Infinity);
      if (maximum < Math.max(count.minimum, this.minimum)) {
        return new Evidence("requirement_conflict", id, "conflicts", fillerText(this), [proof]);
      }
    }
    return null;
  }

  describe(lang: string | null = null): string {
    const [en, ja] = { min: ["at least", "以上"], max: ["at most", "以下"], exact: ["exactly", "ちょうど"] }[this.mode] as [string, string];
    if (english(lang)) return `(:${this.prop} has ${en} ${this.count} values)`;
    return this.mode === "exact" ? `（:${this.prop} の値が${ja} ${this.count} 個）` : `（:${this.prop} の値が ${this.count} 個${ja}）`;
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

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    if (this.satisfied(ctx, id)) return [];
    const ref = this.refutation(ctx, id);
    if (ref) return [ref.label({ lang })];
    const vals = [...new Set(ctx.propertyValues(id, this.prop))];
    const upper = this.upperBound(ctx, id);
    return [
      english(lang) ? `The literal count for :${this.prop} is uncertain. The lower bound is ${vals.length} and the upper bound is ${upper ?? "unknown"}.` : `:${this.prop} のリテラル個数制約は未確定です。下限は ${vals.length}、上限は ${upper ?? "不明"} です。`,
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
