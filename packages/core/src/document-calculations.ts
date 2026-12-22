/** Calculations that travel with the rules, so every judgement starts from the same derived values. */
import { calculate, type Calculation, type CalculationContext, type Expression, type Formulas } from "./calculation.ts";
import { Evidence } from "./evidence.ts";
import { errorText, InputError, localized, Localized } from "./language.ts";
import { assertName } from "./name.ts";
import { normalizeSourceIds, type PropertyScalar } from "./property.ts";
import type { Schema } from "./schema.ts";
import { conceptName, type ConceptRef } from "./types.ts";

export interface CalculationJSON {
  /** Only members of this concept are calculated. */
  readonly subject: string;
  readonly formulas: Formulas;
  /** Property to formula name. The result becomes the value of the property. */
  readonly bind: Readonly<Record<string, string>>;
  readonly sources?: readonly string[];
}

export interface CalculationOptions {
  readonly formulas: Formulas;
  readonly bind: Readonly<Record<string, string>>;
  readonly sources?: readonly string[];
}

/** One bound property, with only the formulas that its value depends on. */
export interface CalculationTarget {
  readonly subject: string;
  readonly property: string;
  readonly formula: string;
  readonly formulas: Formulas;
  readonly sources: readonly string[];
  /** Properties read from the subject itself. */
  readonly fields: readonly string[];
  /** Properties read from the individuals behind a relation. */
  readonly related: readonly { readonly via: string; readonly property: string }[];
}

export interface CalculatedValue extends Pick<Calculation, "value" | "missing" | "steps" | "sources"> {
  readonly property: string;
  readonly formula: string;
  readonly expressions: Readonly<Record<string, string>>;
}

type Parts = { readonly refs: Set<string>; readonly fields: Set<string>; readonly related: Map<string, { via: string; property: string }> };

// The dry run has checked the shape, the depth and the references before this walk.
function collect(expr: Expression, parts: Parts): void {
  if (typeof expr === "number") return;
  if ("field" in expr) parts.fields.add(expr.field);
  else if ("ref" in expr) parts.refs.add(expr.ref);
  else if (expr.op === "daysBetween") {
    parts.fields.add(expr.start);
    parts.fields.add(expr.end);
  } else if (expr.op === "aggregate") {
    const { via, property } = expr;
    if (via === undefined) parts.fields.add(property);
    else parts.related.set(via + "\0" + property, { via, property });
  } else {
    collect(expr.left, parts);
    collect(expr.right, parts);
  }
}

export function expressionText(expr: Expression): string {
  if (typeof expr === "number") return String(expr);
  if ("field" in expr) return expr.field;
  if ("ref" in expr) return expr.ref;
  if (expr.op === "daysBetween") return "daysBetween(" + expr.start + ", " + expr.end + ")";
  if (expr.op === "aggregate") return expr.method + "(" + (expr.via === undefined ? "" : expr.via + ".") + expr.property + ")";
  if (expr.op === "min" || expr.op === "max") return expr.op + "(" + expressionText(expr.left) + ", " + expressionText(expr.right) + ")";
  const side = (e: Expression) => typeof e === "object" && "op" in e && ["add", "subtract", "multiply"].includes(e.op)
    ? "(" + expressionText(e) + ")" : expressionText(e);
  const symbol = { add: "+", subtract: "-", multiply: "*", divide: "/" }[expr.op];
  const text = side(expr.left) + " " + symbol + " " + side(expr.right);
  return expr.op === "divide" ? expr.rounding + "(" + text + ")" : text;
}

function frozen<T>(value: T): T {
  if (value && typeof value === "object") Object.values(value).forEach(frozen);
  return Object.freeze(value);
}

export function calculationDefinition(subject: ConceptRef, options: CalculationOptions): CalculationJSON {
  const { formulas, bind } = options;
  const isMap = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0;
  if (!isMap(formulas)) throw new InputError("計算には formulas（名前 → 計算式）が必要です", "A calculation needs named formulas.");
  if (!isMap(bind)) throw new InputError("計算には bind（プロパティ名 → 計算式の名前）が必要です", "A calculation needs a bind map from properties to formula names.");
  for (const [property, formula] of Object.entries(bind)) {
    if (typeof formula !== "string" || !Object.hasOwn(formulas, formula)) {
      throw new InputError(`:${property} に結び付けた計算式 ${String(formula)} がありません`, `Unknown formula ${String(formula)} bound to :${property}.`);
    }
  }
  const sources = normalizeSourceIds(options.sources);
  // Copy plain JSON only, so later changes to the input cannot alter the schema.
  return frozen({ subject: assertName(conceptName(subject)), formulas: JSON.parse(JSON.stringify(formulas)) as Formulas,
    bind: { ...bind }, ...(sources.length ? { sources: [...sources] } : {}) });
}

/** Check the references and order of all calculations. A value never depends on itself. */
export function linkCalculations(schema: Schema, items: readonly CalculationJSON[]): readonly CalculationTarget[] {
  const probe: CalculationContext = { schema, get: () => null, propertyValues: () => [], closureOwner: () => null, aliases: () => [],
    valueEvidence: (id, property, value) => new Evidence("value", id, property, value) };
  const targets: CalculationTarget[] = [];
  const seen = new Set<string>();
  for (const { subject, formulas, bind, sources = [] } of items) {
    schema.ancestorsOf(subject);
    try {
      calculate(probe, "probe", formulas);
    } catch (error) {
      const text = errorText(error);
      const [ja, en] = text instanceof Localized ? [text.ja, text.en] : [text, text];
      throw new InputError(`:${subject} の計算式が正しくありません（${ja}）`, `Invalid formula for :${subject}. ${en}`);
    }
    for (const [property, formula] of Object.entries(bind)) {
      const spec = schema.property(property);
      if (spec.type !== "integer" || !spec.functional) {
        throw new InputError(`計算結果を入れる :${property} は functional な整数にしてください`, `The calculated property :${property} must be a functional integer.`);
      }
      const key = subject + "\0" + property;
      if (seen.has(key)) throw new InputError(`:${subject} の :${property} の計算が重複しています`, `Duplicate calculation of :${property} for :${subject}.`);
      seen.add(key);
      const parts: Parts = { refs: new Set([formula]), fields: new Set(), related: new Map() };
      for (const name of parts.refs) collect(formulas[name]!, parts);
      targets.push(frozen({ subject, property, formula, sources: [...sources], fields: [...parts.fields], related: [...parts.related.values()],
        formulas: Object.fromEntries([...parts.refs].map(name => [name, JSON.parse(JSON.stringify(formulas[name])) as Expression])) }));
    }
  }
  // Values behind a relation belong to other individuals, so totals can still roll up a tree.
  const visited = new Set<string>(), path = new Set<string>();
  const visit = (property: string): void => {
    if (path.has(property)) {
      const cycle = [...path].slice([...path].indexOf(property)).concat(property).map(name => ":" + name).join(" → ");
      throw new InputError(`計算が循環しています: ${cycle}`, `Circular calculation: ${cycle}.`);
    }
    if (visited.has(property)) return;
    path.add(property);
    for (const target of targets) if (target.property === property) target.fields.forEach(visit);
    path.delete(property);
    visited.add(property);
  };
  targets.forEach(target => visit(target.property));
  return Object.freeze(targets);
}

function formulaEvidence(target: CalculationTarget): Evidence[] {
  return Object.entries(target.formulas).map(([name, expr]) => new Evidence("formula", name, "formula", expressionText(expr)));
}

/** All calculations that apply to one individual, including those that still lack inputs. */
export function calculationsFor(context: CalculationContext & { instanceOf(id: string, concept: string): boolean }, id: string): CalculatedValue[] {
  context.get(id);
  return context.schema.calculationTargets.filter(t => context.instanceOf(id, t.subject) &&
    t.fields.every(field => context.propertyValues(id, field).length < 2)).map(({ property, formula, formulas }) => {
    const { value, missing, steps, sources } = calculate(context, id, formulas).results[formula]!;
    return { property, formula, value, missing, steps, sources,
      expressions: Object.fromEntries(Object.entries(formulas).map(([name, expr]) => [name, expressionText(expr)])) };
  });
}

/** Direct inputs of a calculated property, by the calculations of any subject. */
export function calculationInputs(schema: Schema, property: string) {
  const targets = schema.calculationTargets.filter(t => t.property === property);
  return targets.length ? { subjects: [...new Set(targets.map(t => t.subject))],
    fields: [...new Set(targets.flatMap(t => t.fields))], related: targets.flatMap(t => t.related) } : null;
}

/** Null when inputs are missing. The evidence covers every value that was read. */
export function calculateTarget(context: CalculationContext & {
  typeEvidence(id: string, concept: string): Evidence;
  closureEvidence(id: string, prop: string): Evidence;
}, id: string, target: CalculationTarget): { value: number; evidence: Evidence } | null {
  const inputs = new Map<string, Evidence>();
  const record = (owner: string, property: string, value: PropertyScalar): Evidence => {
    const key = JSON.stringify([owner, property, value]);
    const evidence = inputs.get(key) ?? context.valueEvidence(owner, property, value);
    inputs.set(key, evidence);
    return evidence;
  };
  const { schema } = context;
  const observed: CalculationContext = { schema, get: owner => context.get(owner), valueEvidence: record,
    propertyValues: (owner, property) => context.propertyValues(owner, property),
    closureOwner: (owner, property) => context.closureOwner(owner, property), aliases: owner => context.aliases(owner) };
  const { value } = calculate(observed, id, target.formulas).results[target.formula]!;
  if (value === null) return null;
  const links: Evidence[] = [];
  for (const via of new Set(target.related.map(r => r.via))) {
    for (const ref of context.propertyValues(id, via)) links.push(context.valueEvidence(id, via, ref));
    const owner = context.closureOwner(id, via);
    if (owner !== null) links.push(context.closureEvidence(owner, via));
  }
  return { value, evidence: new Evidence("calculated", id, target.property, value,
    [context.typeEvidence(id, target.subject), ...formulaEvidence(target), ...links, ...inputs.values()]) };
}

/** Division by zero and overflow depend on the facts, so report them as conflicts instead of crashing. */
export function calculationFailure(id: string, target: CalculationTarget, error: RangeError) {
  const { property, formula } = target;
  const [ja, en] = error.message === "Division by zero." ? ["0 で割っています", "It divides by zero."]
    : /safe integer/i.test(error.message) ? ["結果が扱える整数の範囲を超えています", "The result exceeds the safe integer range."]
    : [error.message, error.message];
  return { message: localized(`:${id} の :${property} を ${formula} で計算できません（${ja}）。`, `Cannot calculate :${property} for :${id} with ${formula}. ${en}`),
    premises: formulaEvidence(target) };
}
