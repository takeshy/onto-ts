import { displayLabel, english, type LanguageOptions } from "./language.ts";
/**
 * 判定結果を、LLM のツール結果やアプリの画面にそのまま渡せる JSON にまとめる。
 * 未確定（unknown）の判定には、何が分かれば決まるか（足りない事実）を構造化して付ける。
 */
import {
  AllValuesFrom,
  AllValuesFromNot,
  ComplementOf,
  DataValuesFrom,
  HasValue,
  IntersectionOf,
  ParentAxiom,
  SomeValuesFrom,
  UnionOf,
} from "./axioms.ts";
import { DataCardinality, ExactCardinality, MaxCardinality, MinCardinality } from "./cardinality.ts";
import { collectCitations, type Citation } from "./citations.ts";
import type { SourceInfo } from "./fact-sources.ts";
import type { CalculatedValue } from "./document-calculations.ts";
import type { EvidenceJSON } from "./evidence.ts";
import { fillerLabel, type Filler } from "./filler.ts";
import type { PropertyScalar } from "./property.ts";
import { axiomToJSON, type FillerJSON } from "./schema-json.ts";
import type { ClassificationStatus, Snapshot } from "./snapshot.ts";
import type { Axiom } from "./types.ts";

/**
 * 判定を決めるのに足りない事実。
 * - assert: 概念への所属を登録する（定義がないので推論では決まらない）
 * - type: 定義のある概念への所属（needs を満たせば決まる）
 * - value: データ値（金額・日付・真偽値など）を登録する
 * - relation: 条件を満たす関係先を登録する
 * - count: 条件を満たす関係先の個数を確かめる
 * - closure: 値がこれですべてだと宣言する（上限・全称の条件）
 * - exclusion: 条件に当たらないことを確かめる
 * - choice: options のどれか一つの組を満たす
 */
export type FactNeedKind = "assert" | "type" | "value" | "relation" | "count" | "closure" | "exclusion" | "choice";

export interface FactNeed {
  /** Populated in recursive mode. The path starts at the queried individual. */
  readonly individual?: string;
  readonly path?: readonly string[];
  readonly kind: FactNeedKind;
  readonly message: string;
  readonly property?: string;
  readonly propertyLabel?: string;
  readonly propertyType?: string;
  readonly concept?: string;
  readonly conceptLabel?: string;
  /** 満たすべき条件（JSON 形式のスキーマと同じ書き方）。 */
  readonly rule?: FillerJSON;
  /** 条件がすでに否定されている（この経路では成り立たない）。 */
  readonly refuted?: boolean;
  /** type のとき、その概念の定義のうち未確定の条件。計算で求める値のときは、足りない入力。 */
  readonly needs?: readonly FactNeed[];
  /** choice のとき、どれか一つを満たせばよい組。 */
  readonly options?: readonly (readonly FactNeed[])[];
  /** assert のとき、代わりに満たせばこの概念に属すると推論される下位概念。 */
  readonly alternatives?: readonly FactNeed[];
}

export interface MissingFactsOptions extends LanguageOptions {
  readonly recursive?: boolean;
  readonly maxDepth?: number;
}

export interface ReportOptions extends MissingFactsOptions {
  /** 載せる概念。省略時はスキーマの全概念。 */
  readonly concepts?: readonly string[];
  /** 根拠ツリーを JSON で含める（既定 true）。 */
  readonly evidence?: boolean;
  /** 未確定の判定に足りない事実を含める（既定 true）。 */
  readonly missing?: boolean;
}

export interface ConceptReport {
  readonly concept: string;
  readonly label?: string;
  readonly status: ClassificationStatus;
  /** 根拠を文章にしたもの。 */
  readonly explanation: string;
  readonly evidence?: EvidenceJSON;
  /** 根拠に関わる規則の出典。 */
  readonly citations: readonly Citation[];
  readonly factSources?: readonly SourceInfo[];
  readonly missing?: readonly FactNeed[];
}

export interface IndividualReport {
  readonly individual: string;
  readonly types: readonly string[];
  readonly values: Readonly<Record<string, readonly PropertyScalar[]>>;
  readonly concepts: readonly ConceptReport[];
  /** 規則に含まれる計算の結果。適用される計算がなければ省略する。 */
  readonly calculated?: readonly CalculatedValue[];
}

interface Traversal {
  readonly seen: Set<string>;
  readonly recursive: boolean;
  readonly maxDepth: number;
  readonly path: readonly string[];
}

function located(need: FactNeed, id: string, traversal: Traversal): FactNeed {
  if (!traversal.recursive || need.individual) return need;
  const locate = (n: FactNeed) => located(n, id, traversal);
  return {
    ...need, individual: id,
    path: need.property ? [...traversal.path, need.property] : traversal.path,
    ...(need.needs ? { needs: need.needs.map(locate) } : {}),
    ...(need.options ? { options: need.options.map(group => group.map(locate)) } : {}),
    ...(need.alternatives ? { alternatives: need.alternatives.map(locate) } : {}),
  };
}

/** 個体 id が概念 concept に属すると決めるのに足りない事実。entailed / refuted なら空。 */
export function missingFacts(
  snapshot: Snapshot, id: string, concept: string, options: MissingFactsOptions | string | null = {},
): readonly FactNeed[] {
  const opts = typeof options === "string" ? { lang: options } : options ?? {};
  const recursive = opts.recursive ?? false;
  const maxDepth = opts.maxDepth ?? (recursive ? 8 : 4);
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 64) throw new RangeError("maxDepth must be 1–64.");
  if (snapshot.instanceOf(id, concept) || snapshot.disjointFrom(id, concept)) return [];
  const traversal: Traversal = { seen: new Set(), maxDepth, recursive, path: [] };
  return Object.freeze(conceptNeeds(snapshot, id, concept, opts.lang ?? null, 0, traversal)
    .map(need => located(need, id, traversal)));
}

function conceptNeeds(
  snapshot: Snapshot,
  id: string,
  concept: string,
  lang: string | null,
  depth: number,
  visiting: Traversal,
): FactNeed[] {
  const key = id + "\0" + concept;
  const schema = snapshot.schema;
  const meta = schema.conceptMeta(concept);
  const label = displayLabel(meta, lang);
  const labelField = label ? { conceptLabel: label } : {};
  if (meta.axioms.length === 0) {
    // 定義のない概念は、登録するか、定義のある下位概念に当てはまるかでしか決まらない。
    const alternatives: FactNeed[] = [];
    if (depth < visiting.maxDepth && !visiting.seen.has(key)) {
      visiting.seen.add(key);
      for (const child of schema.descendantsOf(concept)) {
        const childMeta = schema.conceptMeta(child);
        if (childMeta.axioms.length === 0 || snapshot.disjointFrom(id, child)) continue;
        alternatives.push(typeNeed(snapshot, id, child, lang, depth + 1, visiting));
      }
      visiting.seen.delete(key);
    }
    return [
      {
        kind: "assert",
        concept,
        ...labelField,
        message: english(lang) ? `Specify whether :${id} belongs to :${concept}${label ? ` (${label})` : ""}.` : `:${id} が :${concept}${label ? `（${label}）` : ""} に当たるかを登録してください。`,
        ...(alternatives.length > 0 ? { alternatives } : {}),
      },
    ];
  }
  if (depth >= visiting.maxDepth || visiting.seen.has(key)) return [];
  visiting.seen.add(key);
  const out = dedupe(meta.conditions.flatMap((rule) => ruleNeeds(snapshot, id, rule, lang, depth + 1, visiting)));
  visiting.seen.delete(key);
  return out;
}

// 親と定義の両方に同じ概念がある場合などに、同じ必要事項を二度挙げない。
function dedupe(needs: FactNeed[]): FactNeed[] {
  const seen = new Set<string>();
  return needs.filter((need) => {
    const key = JSON.stringify(need);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function typeNeed(
  snapshot: Snapshot,
  id: string,
  concept: string,
  lang: string | null,
  depth: number,
  visiting: Traversal,
): FactNeed {
  const meta = snapshot.schema.conceptMeta(concept);
  const label = displayLabel(meta, lang);
  const needs = conceptNeeds(snapshot, id, concept, lang, depth, visiting);
  if (needs.length === 1 && needs[0]!.kind === "assert" && needs[0]!.concept === concept) return needs[0]!;
  return {
    kind: "type",
    concept,
    ...(label ? { conceptLabel: label } : {}),
    message: english(lang) ? `It is unknown whether :${id} meets the conditions for :${concept}${label ? ` (${label})` : ""}.` : `:${id} が :${concept}${label ? `（${label}）` : ""} の条件を満たすかが未確定です。`,
    needs,
  };
}

function ruleNeeds(
  snapshot: Snapshot,
  id: string,
  rule: Axiom,
  lang: string | null,
  depth: number,
  visiting: Traversal,
): FactNeed[] {
  if (rule.satisfied(snapshot, id)) return [];
  if (rule instanceof ParentAxiom) {
    if (snapshot.disjointFrom(id, rule.name)) {
      return [{ ...typeNeed(snapshot, id, rule.name, lang, depth, visiting), refuted: true }];
    }
    return [typeNeed(snapshot, id, rule.name, lang, depth, visiting)];
  }
  if (rule instanceof IntersectionOf) {
    return rule.parts.flatMap((part) => ruleNeeds(snapshot, id, part, lang, depth, visiting));
  }
  const refuted = rule.refutation(snapshot, id) !== null;
  const message = rule.explainFailure(snapshot, id, lang).join(" ") ||
    (english(lang) ? `It is unknown whether ${fillerLabel(rule, lang)} holds.` : `${fillerLabel(rule, lang)} が未確定です。`);
  const base = { message, rule: axiomToJSON(rule), ...(refuted ? { refuted: true } : {}) };
  if (rule instanceof UnionOf) {
    const options = rule.members.map((member) => fillerNeeds(snapshot, id, member, lang, depth, visiting));
    return [{ kind: "choice", ...base, options }];
  }
  if (rule instanceof ComplementOf) {
    if (typeof rule.target !== "string") return [{ kind: "exclusion", ...base }];
    const label = displayLabel(snapshot.schema.conceptMeta(rule.target), lang);
    return [
      {
        kind: "exclusion",
        concept: rule.target,
        ...(label ? { conceptLabel: label } : {}),
        ...base,
        message: english(lang) ? `Exclusion of :${id} from :${rule.target}${label ? ` (${label})` : ""} is unconfirmed.` : `:${id} が :${rule.target}${label ? `（${label}）` : ""} に当たらないことが確かめられていません。`,
      },
    ];
  }
  const prop = (rule as { prop?: string }).prop;
  const propFields = prop === undefined ? {} : propertyFields(snapshot, prop);
  if (visiting.recursive && !refuted && depth < visiting.maxDepth &&
      (rule instanceof SomeValuesFrom || rule instanceof AllValuesFrom || rule instanceof AllValuesFromNot)) {
    const target = rule instanceof AllValuesFromNot ? new ComplementOf(rule.target) : rule.target;
    const next = { ...visiting, path: [...visiting.path, rule.prop] };
    const groups: FactNeed[][] = [];
    for (const value of snapshot.propertyValues(id, rule.prop)) {
      if (typeof value !== "string" || !snapshot.hasRecord(value)) continue;
      const group = fillerNeeds(snapshot, value, target, lang, depth + 1, next).flatMap(need =>
        need.kind === "type" && need.needs?.length && !need.refuted ? need.needs : [need]);
      if (group.length && !group.some(n => n.refuted)) groups.push(group.map(n => located(n, value, next)));
    }
    if (groups.length) {
      if (rule instanceof SomeValuesFrom) {
        return groups.length === 1 ? groups[0]! : [{ kind: "choice", ...propFields, ...base, options: groups }];
      }
      const needs = groups.flat();
      if (!snapshot.closureOwner(id, rule.prop) && !snapshot.schema.property(rule.prop).functional) {
        needs.push({ kind: "closure", ...propFields, ...base });
      }
      return needs;
    }
  }
  const kind: FactNeedKind =
    rule instanceof DataValuesFrom || rule instanceof HasValue || rule instanceof DataCardinality
      ? rule instanceof HasValue && snapshot.schema.property(rule.prop).isObject()
        ? "relation"
        : "value"
      : rule instanceof SomeValuesFrom
        ? "relation"
        : rule instanceof MinCardinality || rule instanceof ExactCardinality
          ? "count"
          : rule instanceof MaxCardinality || rule instanceof AllValuesFrom || rule instanceof AllValuesFromNot
            ? "closure"
            : "value";
  const inputs = kind === "value" && !refuted ? calculationNeeds(snapshot, id, prop!, lang, depth, visiting) : [];
  return [{ kind, ...propFields, ...base, ...(inputs.length ? { needs: inputs } : {}) }];
}

/** A calculated value is settled by its inputs, so ask for those instead of the result. */
function calculationNeeds(snapshot: Snapshot, id: string, prop: string, lang: string | null, depth: number, visiting: Traversal): FactNeed[] {
  const key = id + "\0" + prop + "\0calculation";
  if (visiting.seen.has(key) || snapshot.propertyValues(id, prop).length) return [];
  const targets = snapshot.schema.calculationTargets.filter(t => t.property === prop && !snapshot.disjointFrom(id, t.subject));
  const applicable = targets.filter(t => snapshot.instanceOf(id, t.subject));
  if (!applicable.length) {
    // The subject decides whether the calculation applies at all.
    return depth < visiting.maxDepth ? dedupe(targets.map(t => typeNeed(snapshot, id, t.subject, lang, depth + 1, visiting))) : [];
  }
  visiting.seen.add(key);
  const calculated = new Map(snapshot.calculations(id).map(c => [c.property, c.missing]));
  const needs = (calculated.get(prop) ?? []).flatMap(({ individual, property, reason }): FactNeed[] => {
    const via = applicable.flatMap(t => t.related).find(r => r.property === property && individual !== id)?.via;
    const next = via === undefined ? visiting : { ...visiting, path: [...visiting.path, via] };
    const spec = snapshot.schema.property(property);
    const name = spec.label ?? ":" + property;
    const place = individual === id ? {} : { individual, path: [...next.path, property] };
    const field = { ...propertyFields(snapshot, property), ...place };
    const en = english(lang);
    if (reason === "open") {
      const closure: FactNeed = { kind: "closure", ...field, message: en
        ? `The calculation of :${prop} needs the complete list of ${name} for :${individual}.` : `:${prop} の計算には、:${individual} の ${name} がこれですべてだという宣言が必要です。` };
      if (snapshot.propertyValues(individual, property).length) return [closure];
      return [{ kind: "relation", ...field, message: en
        ? `The calculation of :${prop} needs ${name} for :${individual}.` : `:${prop} の計算には、:${individual} の ${name} が必要です。` }, closure];
    }
    const inner = calculationNeeds(snapshot, individual, property, lang, depth, next);
    return [{ kind: "value", ...field, message: en
      ? `The calculation of :${prop} needs ${name} for :${individual}.` : `:${prop} の計算には、:${individual} の ${name} が必要です。`,
      ...(inner.length ? { needs: individual === id ? inner : inner.map(n => located(n, individual, { ...next, recursive: true })) } : {}) }];
  });
  visiting.seen.delete(key);
  return dedupe(needs);
}

function fillerNeeds(
  snapshot: Snapshot,
  id: string,
  filler: Filler,
  lang: string | null,
  depth: number,
  visiting: Traversal,
): FactNeed[] {
  if (typeof filler === "string") {
    if (snapshot.instanceOf(id, filler)) return [];
    const need = typeNeed(snapshot, id, filler, lang, depth, visiting);
    return [snapshot.disjointFrom(id, filler) ? { ...need, refuted: true } : need];
  }
  return ruleNeeds(snapshot, id, filler, lang, depth, visiting);
}

function propertyFields(snapshot: Snapshot, prop: string): Partial<FactNeed> {
  const spec = snapshot.schema.properties.get(prop);
  if (!spec) return { property: prop };
  return {
    property: prop,
    propertyType: spec.vocabulary ? `term:${spec.vocabulary}` : spec.type,
    ...(spec.label ? { propertyLabel: spec.label } : {}),
  };
}

/** 個体の判定を概念ごとにまとめる。 */
export function individualReport(snapshot: Snapshot, id: string, options: ReportOptions = {}): IndividualReport {
  const schema = snapshot.schema;
  const item = snapshot.get(id);
  const lang = options.lang ?? null;
  const names = options.concepts ?? [...schema.concepts.keys()];
  const concepts = names.map((name): ConceptReport => {
    const meta = schema.conceptMeta(name);
    const label = displayLabel(meta, lang);
    const status = snapshot.status(id, name);
    const ev = snapshot.evidence(id, name);
    const report: Record<string, unknown> = {
      concept: name,
      ...(label ? { label } : {}),
      status,
      explanation: status === "unknown" ? ev.explainNot(options) : ev.toText(options),
    };
    if (ev.sources.length) report.factSources = ev.sources.map(source =>
      snapshot.sources.get(source) ?? { id: source, name: source, url: null });
    if (options.evidence !== false) report.evidence = ev.toJSON(options);
    // 未確定なら、判定に関わる規則として概念自体の出典を示す。
    report.citations = collectCitations(schema, ev, status === "unknown" ? [name] : []);
    if (status === "unknown" && options.missing !== false) report.missing = missingFacts(snapshot, id, name, options);
    return Object.freeze(report) as unknown as ConceptReport;
  });
  const values: Record<string, readonly PropertyScalar[]> = {};
  for (const prop of schema.properties.keys()) {
    const list = snapshot.propertyValues(id, prop);
    if (list.length > 0) values[prop] = [...list];
  }
  const calculated = snapshot.calculations(id);
  return Object.freeze({ individual: id, types: [...item.allTypes], values, concepts: Object.freeze(concepts),
    ...(calculated.length ? { calculated } : {}) });
}
