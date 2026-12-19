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
  /** type のとき、その概念の定義のうち未確定の条件。 */
  readonly needs?: readonly FactNeed[];
  /** choice のとき、どれか一つを満たせばよい組。 */
  readonly options?: readonly (readonly FactNeed[])[];
  /** assert のとき、代わりに満たせばこの概念に属すると推論される下位概念。 */
  readonly alternatives?: readonly FactNeed[];
}

export interface ReportOptions extends LanguageOptions {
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
  readonly missing?: readonly FactNeed[];
}

export interface IndividualReport {
  readonly individual: string;
  readonly types: readonly string[];
  readonly values: Readonly<Record<string, readonly PropertyScalar[]>>;
  readonly concepts: readonly ConceptReport[];
}

const MAX_DEPTH = 4;

/** 個体 id が概念 concept に属すると決めるのに足りない事実。entailed / refuted なら空。 */
export function missingFacts(snapshot: Snapshot, id: string, concept: string, lang: string | null = null): readonly FactNeed[] {
  if (snapshot.instanceOf(id, concept) || snapshot.disjointFrom(id, concept)) return [];
  return Object.freeze(conceptNeeds(snapshot, id, concept, lang, 0, new Set()));
}

function conceptNeeds(
  snapshot: Snapshot,
  id: string,
  concept: string,
  lang: string | null,
  depth: number,
  visiting: Set<string>,
): FactNeed[] {
  const schema = snapshot.schema;
  const meta = schema.conceptMeta(concept);
  const label = displayLabel(meta, lang);
  const labelField = label ? { conceptLabel: label } : {};
  if (meta.axioms.length === 0) {
    // 定義のない概念は、登録するか、定義のある下位概念に当てはまるかでしか決まらない。
    const alternatives: FactNeed[] = [];
    if (depth < MAX_DEPTH && !visiting.has(concept)) {
      visiting.add(concept);
      for (const child of schema.descendantsOf(concept)) {
        const childMeta = schema.conceptMeta(child);
        if (childMeta.axioms.length === 0 || snapshot.disjointFrom(id, child)) continue;
        alternatives.push(typeNeed(snapshot, id, child, lang, depth + 1, visiting));
      }
      visiting.delete(concept);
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
  if (depth >= MAX_DEPTH || visiting.has(concept)) return [];
  visiting.add(concept);
  const out = dedupe(meta.conditions.flatMap((rule) => ruleNeeds(snapshot, id, rule, lang, depth + 1, visiting)));
  visiting.delete(concept);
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
  visiting: Set<string>,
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
  visiting: Set<string>,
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
  return [{ kind, ...propFields, ...base }];
}

function fillerNeeds(
  snapshot: Snapshot,
  id: string,
  filler: Filler,
  lang: string | null,
  depth: number,
  visiting: Set<string>,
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
    if (options.evidence !== false) report.evidence = ev.toJSON(options);
    // 未確定なら、判定に関わる規則として概念自体の出典を示す。
    report.citations = collectCitations(schema, ev, status === "unknown" ? [name] : []);
    if (status === "unknown" && options.missing !== false) report.missing = missingFacts(snapshot, id, name, lang);
    return Object.freeze(report) as unknown as ConceptReport;
  });
  const values: Record<string, readonly PropertyScalar[]> = {};
  for (const prop of schema.properties.keys()) {
    const list = snapshot.propertyValues(id, prop);
    if (list.length > 0) values[prop] = [...list];
  }
  return Object.freeze({ individual: id, types: [...item.allTypes], values, concepts: Object.freeze(concepts) });
}
