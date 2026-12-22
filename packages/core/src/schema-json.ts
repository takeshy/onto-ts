import { SchemaJSONError, type IssueInput } from "./json-error.ts";
import { errorText, localized } from "./language.ts";
/**
 * スキーマを JSON（データ）として読み書きする。
 *
 * TypeScript の define() を実行できない環境（LLM が出力したオントロジーを読み込む場合など）向け。
 * 読み込みの誤りは、JSON 内の場所（例: concepts.Asset.subClassOf[1].property）を付けた
 * SchemaJSONError で返すので、出力した側が自分で直せる。
 */
import type { Annotation, AnnotationKind } from "./annotation.ts";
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
  type DataRangeOptions,
} from "./axioms.ts";
import { DataCardinality, ExactCardinality, MaxCardinality, MinCardinality } from "./cardinality.ts";
import type { Formulas } from "./calculation.ts";
import type { CalculationJSON } from "./document-calculations.ts";
import type { Filler } from "./filler.ts";
import { pairKey } from "./name.ts";
import type { PropertyOptions } from "./property.ts";
import { define, type Schema, type SchemaBuilder } from "./schema.ts";
import type { Axiom } from "./types.ts";
import type { Vocabulary } from "./vocabulary.ts";

export const SCHEMA_JSON_FORMAT = "onto-schema/1";

// ---------- JSON の型 ----------

export type FillerJSON = string | AxiomJSON;

export type AxiomJSON = (
  | { readonly op: "some"; readonly property: string; readonly isA: FillerJSON }
  | { readonly op: "all"; readonly property: string; readonly isA: FillerJSON }
  | { readonly op: "all"; readonly property: string; readonly notA: string }
  | { readonly op: "hasValue"; readonly property: string; readonly value: string | number | boolean; readonly includeNarrower?: boolean }
  | { readonly op: "union"; readonly of: readonly FillerJSON[] }
  | { readonly op: "intersection"; readonly of: readonly FillerJSON[] }
  | { readonly op: "not"; readonly of: FillerJSON }
  | { readonly op: "min" | "max" | "exact"; readonly property: string; readonly count: number; readonly isA?: FillerJSON }
  | { readonly op: "dataSome" | "dataAll"; readonly property: string; readonly range: DataRangeOptions }
  | { readonly op: "dataMin" | "dataMax" | "dataExact"; readonly property: string; readonly count: number }
) & { readonly sources?: readonly string[] };

export interface AnnotationJSON {
  readonly kind: AnnotationKind;
  readonly text: string;
  readonly lang?: string;
}

export interface ConceptJSON {
  readonly comment?: string;
  readonly label?: string;
  readonly altLabels?: readonly string[];
  readonly definition?: string;
  readonly annotations?: readonly AnnotationJSON[];
  /** 親概念名か、必要条件の制約。親に出典を付けるなら { parent, sources }。 */
  readonly subClassOf?: readonly (string | AxiomJSON | { readonly parent: string; readonly sources?: readonly string[] })[];
  /** 必要十分条件（定義）。すべて満たせばこの概念に属する。 */
  readonly equivalentTo?: readonly FillerJSON[];
  readonly disjointWith?: readonly (string | { readonly concept: string; readonly sources?: readonly string[] })[];
  readonly keys?: readonly (readonly string[])[];
  /** この概念の個体から読めるプロパティ。定義は properties に置く。 */
  readonly properties?: readonly string[];
  readonly sources?: readonly string[];
}

export interface PropertyJSON {
  readonly type?: "object" | "integer" | "string" | "boolean" | "date";
  readonly vocabulary?: string;
  readonly multiple?: boolean;
  readonly functional?: boolean;
  readonly inverseFunctional?: boolean;
  readonly transitive?: boolean;
  readonly symmetric?: boolean;
  readonly asymmetric?: boolean;
  readonly reflexive?: boolean;
  readonly irreflexive?: boolean;
  readonly inverseOf?: string;
  readonly domain?: string;
  readonly range?: string;
  readonly subPropertyOf?: readonly string[];
  readonly disjointWith?: readonly string[];
  readonly label?: string;
  readonly sources?: readonly string[];
}

export interface TermJSON {
  readonly code?: string;
  readonly deprecated?: boolean;
  readonly replacedBy?: string;
  readonly label?: string;
  readonly altLabels?: readonly string[];
  readonly definition?: string;
  readonly annotations?: readonly AnnotationJSON[];
  readonly broader?: readonly string[];
  readonly narrower?: readonly string[];
  readonly related?: readonly string[];
  readonly exactMatch?: readonly { readonly vocabulary: string; readonly term: string }[];
  readonly closeMatch?: readonly { readonly vocabulary: string; readonly term: string }[];
}

export interface VocabularyJSON {
  readonly title?: string;
  readonly terms: Readonly<Record<string, TermJSON>>;
}

export interface SourceJSON {
  readonly title?: string;
  readonly resource?: string;
  readonly revision?: string;
  readonly note?: string;
}

export interface SchemaJSON {
  readonly comment?: string;
  readonly format: typeof SCHEMA_JSON_FORMAT;
  readonly prefix: string;
  readonly title?: string;
  readonly version?: string;
  readonly sources?: Readonly<Record<string, SourceJSON>>;
  readonly vocabularies?: Readonly<Record<string, VocabularyJSON>>;
  readonly properties?: Readonly<Record<string, PropertyJSON>>;
  readonly concepts: Readonly<Record<string, ConceptJSON>>;
  readonly propertyChains?: readonly { readonly path: readonly string[]; readonly implies: string }[];
  /** 概念に属する個体のプロパティを求める計算。 */
  readonly calculations?: readonly CalculationJSON[];
  /** 互いに排他なプロパティの組。 */
  readonly disjointProperties?: readonly (readonly string[])[];
}

// ---------- 誤り ----------

export { SchemaJSONError, type IssueInput, type SchemaJSONIssue } from "./json-error.ts";

// ---------- 読み込み ----------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const keyPath = (base: string, key: string): string =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? `${base}.${key}` : `${base}[${JSON.stringify(key)}]`;

class Reader {
  readonly issues: IssueInput[] = [];

  fail(path: string, message: IssueInput["message"]): void {
    this.issues.push({ path, message });
  }

  /** 既知のキー以外があれば誤りにする（綴りの誤りを黙って無視しない）。 */
  keys(value: Obj, path: string, allowed: readonly string[]): void {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) this.fail(keyPath(path, key), localized(`未知のキーです（使えるキー: ${allowed.join(", ")}）`, `Unknown key. Allowed keys are ${allowed.join(", ")}.`));
    }
  }

  string(value: unknown, path: string): string | null {
    if (typeof value === "string" && value.trim() !== "") return value;
    this.fail(path, localized("空でない文字列が必要です", "Expected a nonempty string."));
    return null;
  }

  optString(value: unknown, path: string): string | undefined {
    if (value === undefined) return undefined;
    return this.string(value, path) ?? undefined;
  }

  bool(value: unknown, path: string): boolean | undefined {
    if (value === undefined) return undefined;
    if (typeof value === "boolean") return value;
    this.fail(path, localized("true か false が必要です", "Expected true or false."));
    return undefined;
  }

  count(value: unknown, path: string): number | null {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
    this.fail(path, localized("0 以上の整数が必要です", "Expected a nonnegative integer."));
    return null;
  }

  strings(value: unknown, path: string): string[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      this.fail(path, localized("文字列の配列が必要です", "Expected an array of strings."));
      return [];
    }
    return value.flatMap((v, i) => this.string(v, `${path}[${i}]`) ?? []);
  }

  record(value: unknown, path: string): [string, unknown][] {
    if (value === undefined) return [];
    if (!isObj(value)) {
      this.fail(path, localized("オブジェクト（名前 → 定義）が必要です", "Expected an object mapping names to definitions."));
      return [];
    }
    return Object.entries(value);
  }

  filler(value: unknown, path: string): Filler | null {
    if (typeof value === "string") return this.string(value, path);
    return this.axiom(value, path);
  }

  axiom(value: unknown, path: string): Axiom | null {
    if (!isObj(value)) {
      this.fail(path, localized("概念名（文字列）か、op を持つ制約のオブジェクトが必要です", "Expected a concept name or a restriction object with an op field."));
      return null;
    }
    const op = value.op;
    const prop = (): string | null => this.string(value.property, `${path}.property`);
    const optFiller = (key: string): Filler | null | undefined =>
      value[key] === undefined ? undefined : this.filler(value[key], `${path}.${key}`);
    const fillers = (min: number): Filler[] | null => {
      if (!Array.isArray(value.of) || value.of.length < min) {
        this.fail(`${path}.of`, localized(`${min} 個以上の概念名か制約の配列が必要です`, `Expected an array of at least ${min} concept names or restrictions.`));
        return null;
      }
      const list = value.of.map((f, i) => this.filler(f, `${path}.of[${i}]`));
      return list.every((f) => f !== null) ? (list as Filler[]) : null;
    };
    const build = (make: () => Axiom): Axiom | null => {
      try {
        return make();
      } catch (error) {
        this.fail(path, errorText(error));
        return null;
      }
    };
    const common = ["op", "sources"];
    switch (op) {
      case "some": {
        this.keys(value, path, [...common, "property", "isA"]);
        const p = prop();
        const f = optFiller("isA");
        if (f === undefined) this.fail(`${path}.isA`, localized("値の型（概念名か制約）が必要です", "Specify a concept name or restriction for the value type."));
        return p && f ? build(() => new SomeValuesFrom(p, f)) : null;
      }
      case "all": {
        this.keys(value, path, [...common, "property", "isA", "notA"]);
        const p = prop();
        if ((value.isA === undefined) === (value.notA === undefined)) {
          this.fail(path, localized("isA と notA のどちらか一方が必要です", "Provide exactly one of isA or notA."));
          return null;
        }
        if (value.notA !== undefined) {
          const n = this.string(value.notA, `${path}.notA`);
          return p && n ? build(() => new AllValuesFromNot(p, n)) : null;
        }
        const f = optFiller("isA");
        if (!p || !f) return null;
        // 概念名の補集合は notA と同じ制約として扱う（DSL の allValuesFrom と同じ）。
        if (f instanceof ComplementOf && typeof f.target === "string") {
          const target = f.target;
          return build(() => new AllValuesFromNot(p, target));
        }
        return build(() => new AllValuesFrom(p, f));
      }
      case "hasValue": {
        this.keys(value, path, [...common, "property", "value", "includeNarrower"]);
        const p = prop();
        const v = value.value;
        if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") {
          this.fail(`${path}.value`, localized("文字列・数値・真偽値のいずれかが必要です", "Expected a string, a number or a boolean."));
          return null;
        }
        const narrower = this.bool(value.includeNarrower, `${path}.includeNarrower`);
        return p ? build(() => new HasValue(p, v, { includeNarrower: narrower ?? false })) : null;
      }
      case "union": {
        this.keys(value, path, [...common, "of"]);
        const list = fillers(2);
        return list ? build(() => new UnionOf(list)) : null;
      }
      case "intersection": {
        this.keys(value, path, [...common, "of"]);
        const list = fillers(2);
        return list ? build(() => new IntersectionOf(list)) : null;
      }
      case "not": {
        this.keys(value, path, [...common, "of"]);
        const f = this.filler(value.of, `${path}.of`);
        return f ? build(() => new ComplementOf(f)) : null;
      }
      case "min":
      case "max":
      case "exact": {
        this.keys(value, path, [...common, "property", "count", "isA"]);
        const p = prop();
        const n = this.count(value.count, `${path}.count`);
        const q = optFiller("isA");
        if (!p || n === null || q === null) return null;
        const options = q === undefined ? {} : { isA: q };
        const Cls = op === "min" ? MinCardinality : op === "max" ? MaxCardinality : ExactCardinality;
        return build(() => new Cls(p, n, options));
      }
      case "dataSome":
      case "dataAll": {
        this.keys(value, path, [...common, "property", "range"]);
        const p = prop();
        const range = value.range;
        if (!isObj(range)) {
          this.fail(`${path}.range`, localized("gt / gte / lt / lte / minLength / maxLength / length を持つオブジェクトが必要です", "Expected an object with gt, gte, lt, lte, minLength, maxLength or length."));
          return null;
        }
        this.keys(range, `${path}.range`, ["gt", "gte", "lt", "lte", "minLength", "maxLength", "length"]);
        return p ? build(() => new DataValuesFrom(op === "dataSome" ? "some" : "all", p, range as DataRangeOptions)) : null;
      }
      case "dataMin":
      case "dataMax":
      case "dataExact": {
        this.keys(value, path, [...common, "property", "count"]);
        const p = prop();
        const n = this.count(value.count, `${path}.count`);
        const mode = op === "dataMin" ? "min" : op === "dataMax" ? "max" : "exact";
        return p && n !== null ? build(() => new DataCardinality(mode, p, n)) : null;
      }
      default:
        this.fail(
          `${path}.op`,
          localized("op は some / all / hasValue / union / intersection / not / min / max / exact / dataSome / dataAll / dataMin / dataMax / dataExact のいずれかです", "Choose an op from some, all, hasValue, union, intersection, not, min, max, exact, dataSome, dataAll, dataMin, dataMax or dataExact."),
        );
        return null;
    }
  }

  annotations(value: Obj, path: string): [AnnotationKind, string, string | null][] {
    const out: [AnnotationKind, string, string | null][] = [];
    const label = this.optString(value.label, `${path}.label`);
    if (label) out.push(["pref_label", label, null]);
    for (const alt of this.strings(value.altLabels, `${path}.altLabels`)) out.push(["alt_label", alt, null]);
    const def = this.optString(value.definition, `${path}.definition`);
    if (def) out.push(["definition", def, null]);
    if (value.annotations !== undefined) {
      if (!Array.isArray(value.annotations)) this.fail(`${path}.annotations`, localized("配列が必要です", "Expected an array."));
      else
        value.annotations.forEach((a, i) => {
          const p = `${path}.annotations[${i}]`;
          if (!isObj(a)) return this.fail(p, localized("{ kind, text, lang } が必要です", "Expected an object with kind, text and lang."));
          this.keys(a, p, ["kind", "text", "lang"]);
          if (a.kind !== "pref_label" && a.kind !== "alt_label" && a.kind !== "definition") {
            return this.fail(`${p}.kind`, localized("pref_label / alt_label / definition のいずれかです", "Expected pref_label, alt_label or definition."));
          }
          const text = this.string(a.text, `${p}.text`);
          const lang = this.optString(a.lang, `${p}.lang`) ?? null;
          if (text) out.push([a.kind, text, lang]);
        });
    }
    return out;
  }

  sourceIds(value: unknown, path: string): string[] {
    return this.strings(value, path);
  }
}

const CONCEPT_KEYS = [
  "comment",
  "label",
  "altLabels",
  "definition",
  "annotations",
  "subClassOf",
  "equivalentTo",
  "disjointWith",
  "keys",
  "properties",
  "sources",
];
const PROPERTY_KEYS = [
  "type",
  "vocabulary",
  "multiple",
  "functional",
  "inverseFunctional",
  "transitive",
  "symmetric",
  "asymmetric",
  "reflexive",
  "irreflexive",
  "inverseOf",
  "domain",
  "range",
  "subPropertyOf",
  "disjointWith",
  "label",
  "sources",
];
const TERM_KEYS = [
  "code",
  "deprecated",
  "replacedBy",
  "label",
  "altLabels",
  "definition",
  "annotations",
  "broader",
  "narrower",
  "related",
  "exactMatch",
  "closeMatch",
];

/** JSON（文字列かオブジェクト）からスキーマを作る。誤りはまとめて SchemaJSONError で返す。 */
export function schemaFromJSON(input: string | SchemaJSON | unknown): Schema {
  let json: unknown = input;
  if (typeof input === "string") {
    try {
      json = JSON.parse(input);
    } catch (error) {
      throw new SchemaJSONError([{ path: "$", message: localized(`JSON として読めません: ${(error as Error).message}`, `Cannot parse JSON. ${(error as Error).message}`) }]);
    }
  }
  const r = new Reader();
  if (!isObj(json)) throw new SchemaJSONError([{ path: "$", message: localized("オブジェクトが必要です", "Expected an object.") }]);
  r.keys(json, "$", [
    "$schema",
    "format",
    "prefix",
    "title",
    "comment",
    "version",
    "sources",
    "vocabularies",
    "properties",
    "concepts",
    "propertyChains",
    "disjointProperties",
    "calculations",
  ]);
  if (json.format !== SCHEMA_JSON_FORMAT) r.fail("$.format", localized(`"${SCHEMA_JSON_FORMAT}" が必要です`, `Expected "${SCHEMA_JSON_FORMAT}".`));
  const prefix = r.string(json.prefix, "$.prefix");
  if (!isObj(json.concepts)) r.fail("$.concepts", localized("オブジェクト（概念名 → 定義）が必要です", "Expected an object mapping concept names to definitions."));
  if (r.issues.length > 0 || prefix === null) throw new SchemaJSONError(r.issues);

  // 先に構文を検査して制約を組み立てる。組み立てたものを DSL で登録する。
  const steps: ((s: SchemaBuilder) => void)[] = [];
  const guarded = (path: string, step: (s: SchemaBuilder) => void): void => {
    steps.push((s) => {
      try {
        step(s);
      } catch (error) {
        r.fail(path, errorText(error));
      }
    });
  };

  const title = r.optString(json.title, "$.title");
  const comment = r.optString(json.comment, "$.comment");
  if (comment) guarded("$.comment", s => s.comment(comment));
  const version = r.optString(json.version, "$.version");
  if (title) guarded("$.title", (s) => s.title(title));
  if (version) guarded("$.version", (s) => s.version(version));

  for (const [id, raw] of r.record(json.sources, "$.sources")) {
    const path = keyPath("$.sources", id);
    if (!isObj(raw)) {
      r.fail(path, localized("{ title, resource, revision, note } が必要です", "Expected a source object with title, resource, revision or note."));
      continue;
    }
    r.keys(raw, path, ["title", "resource", "revision", "note"]);
    const info: Record<string, string> = {};
    for (const key of ["title", "resource", "revision", "note"]) {
      const v = r.optString(raw[key], `${path}.${key}`);
      if (v) info[key] = v;
    }
    guarded(path, (s) => s.source(id, info));
  }

  for (const [name, raw] of r.record(json.vocabularies, "$.vocabularies")) {
    const path = keyPath("$.vocabularies", name);
    if (!isObj(raw)) {
      r.fail(path, localized("{ title, terms } が必要です", "Expected a vocabulary object with title and terms."));
      continue;
    }
    r.keys(raw, path, ["title", "terms"]);
    const vtitle = r.optString(raw.title, `${path}.title`);
    const terms = r.record(raw.terms, `${path}.terms`).map(([termName, t]) => {
      const tpath = keyPath(`${path}.terms`, termName);
      if (!isObj(t)) {
        r.fail(tpath, localized("語の定義（オブジェクト）が必要です", "Expected an object defining a term."));
        return null;
      }
      r.keys(t, tpath, TERM_KEYS);
      const matches = (key: "exactMatch" | "closeMatch"): [string, string][] => {
        if (t[key] === undefined) return [];
        if (!Array.isArray(t[key])) {
          r.fail(`${tpath}.${key}`, localized("{ vocabulary, term } の配列が必要です", "Expected an array of objects with vocabulary and term."));
          return [];
        }
        return (t[key] as unknown[]).flatMap((m, i) => {
          const mp = `${tpath}.${key}[${i}]`;
          if (!isObj(m)) {
            r.fail(mp, localized("{ vocabulary, term } が必要です", "Expected an object with vocabulary and term."));
            return [];
          }
          const v = r.string(m.vocabulary, `${mp}.vocabulary`);
          const term = r.string(m.term, `${mp}.term`);
          return v && term ? [[v, term] as [string, string]] : [];
        });
      };
      return {
        name: termName,
        options: {
          code: r.optString(t.code, `${tpath}.code`) ?? null,
          deprecated: r.bool(t.deprecated, `${tpath}.deprecated`) ?? false,
          replacedBy: r.optString(t.replacedBy, `${tpath}.replacedBy`) ?? null,
        },
        annotations: r.annotations(t, tpath),
        broader: r.strings(t.broader, `${tpath}.broader`),
        narrower: r.strings(t.narrower, `${tpath}.narrower`),
        related: r.strings(t.related, `${tpath}.related`),
        exact: matches("exactMatch"),
        close: matches("closeMatch"),
      };
    });
    guarded(path, (s) =>
      s.vocabulary(name, (v) => {
        if (vtitle) v.title(vtitle);
        for (const term of terms) {
          if (!term) continue;
          v.term(term.name, term.options, (tb) => {
            for (const [kind, text, lang] of term.annotations) {
              const opts = { lang };
              if (kind === "pref_label") tb.prefLabel(text, opts);
              else if (kind === "alt_label") tb.altLabel(text, opts);
              else tb.definition(text, opts);
            }
            term.broader.forEach((t) => tb.broader(t));
            term.narrower.forEach((t) => tb.narrower(t));
            term.related.forEach((t) => tb.related(t));
            term.exact.forEach(([sch, t]) => tb.exactMatch(sch, t));
            term.close.forEach(([sch, t]) => tb.closeMatch(sch, t));
          });
        }
      }),
    );
  }

  const propertyOptions = new Map<string, PropertyOptions>();
  for (const [name, raw] of r.record(json.properties, "$.properties")) {
    const path = keyPath("$.properties", name);
    if (!isObj(raw)) {
      r.fail(path, localized("プロパティの定義（オブジェクト）が必要です", "Expected an object defining a property."));
      continue;
    }
    r.keys(raw, path, PROPERTY_KEYS);
    const type = raw.type;
    if (type !== undefined && !["object", "integer", "string", "boolean", "date"].includes(type as string)) {
      r.fail(`${path}.type`, localized("object / integer / string / boolean / date のいずれかです", "Expected object, integer, string, boolean or date."));
    }
    const flag = (key: string): boolean | undefined => r.bool(raw[key], `${path}.${key}`);
    const list = (key: string): string[] | undefined =>
      raw[key] === undefined ? undefined : r.strings(raw[key], `${path}.${key}`);
    const raw_: Record<string, unknown> = {
      type: type as PropertyOptions["type"],
      vocabulary: r.optString(raw.vocabulary, `${path}.vocabulary`) ?? null,
      multiple: flag("multiple") ?? null,
      functional: flag("functional"),
      inverseFunctional: flag("inverseFunctional"),
      transitive: flag("transitive"),
      symmetric: flag("symmetric"),
      asymmetric: flag("asymmetric"),
      reflexive: flag("reflexive"),
      irreflexive: flag("irreflexive"),
      inverseOf: r.optString(raw.inverseOf, `${path}.inverseOf`) ?? null,
      domain: r.optString(raw.domain, `${path}.domain`) ?? null,
      range: r.optString(raw.range, `${path}.range`) ?? null,
      subPropertyOf: list("subPropertyOf") ?? null,
      disjointWith: list("disjointWith") ?? null,
      label: r.optString(raw.label, `${path}.label`) ?? null,
      sources: list("sources") ?? null,
    };
    // 指定されなかった項目は既定値に任せる。
    const options = Object.fromEntries(Object.entries(raw_).filter(([, v]) => v !== undefined)) as PropertyOptions;
    propertyOptions.set(name, options);
  }

  const ownedProperties = new Set<string>();
  for (const [name, raw] of r.record(json.concepts, "$.concepts")) {
    const path = keyPath("$.concepts", name);
    if (!isObj(raw)) {
      r.fail(path, localized("概念の定義（オブジェクト）が必要です", "Expected an object defining a concept."));
      continue;
    }
    r.keys(raw, path, CONCEPT_KEYS);
    const note = r.optString(raw.comment, `${path}.comment`);
    const annotations = r.annotations(raw, path);
    const parents: [string, string[], string][] = [];
    const restrictions: [Axiom, string[], string][] = [];
    if (raw.subClassOf !== undefined && !Array.isArray(raw.subClassOf)) r.fail(`${path}.subClassOf`, localized("配列が必要です", "Expected an array."));
    for (const [i, item] of (Array.isArray(raw.subClassOf) ? raw.subClassOf : []).entries()) {
      const ipath = `${path}.subClassOf[${i}]`;
      if (typeof item === "string") {
        const parent = r.string(item, ipath);
        if (parent) parents.push([parent, [], ipath]);
      } else if (isObj(item) && item.parent !== undefined) {
        r.keys(item, ipath, ["parent", "sources"]);
        const parent = r.string(item.parent, `${ipath}.parent`);
        if (parent) parents.push([parent, r.sourceIds(item.sources, `${ipath}.sources`), ipath]);
      } else {
        const axiom = r.axiom(item, ipath);
        if (axiom) restrictions.push([axiom, r.sourceIds((item as Obj).sources, `${ipath}.sources`), ipath]);
      }
    }
    const definitions: [Axiom, string[], string][] = [];
    if (raw.equivalentTo !== undefined && !Array.isArray(raw.equivalentTo)) r.fail(`${path}.equivalentTo`, localized("配列が必要です", "Expected an array."));
    for (const [i, item] of (Array.isArray(raw.equivalentTo) ? raw.equivalentTo : []).entries()) {
      const ipath = `${path}.equivalentTo[${i}]`;
      // 概念名だけの定義は、その概念と同じ集合を表す（交わりの一要素として扱う）。
      const axiom = typeof item === "string" ? new ParentAxiom(item) : r.axiom(item, ipath);
      if (axiom) definitions.push([axiom, isObj(item) ? r.sourceIds(item.sources, `${ipath}.sources`) : [], ipath]);
    }
    const disjoints: [string, string[], string][] = [];
    if (raw.disjointWith !== undefined && !Array.isArray(raw.disjointWith)) r.fail(`${path}.disjointWith`, localized("配列が必要です", "Expected an array."));
    for (const [i, item] of (Array.isArray(raw.disjointWith) ? raw.disjointWith : []).entries()) {
      const ipath = `${path}.disjointWith[${i}]`;
      if (isObj(item)) {
        r.keys(item, ipath, ["concept", "sources"]);
        const other = r.string(item.concept, `${ipath}.concept`);
        if (other) disjoints.push([other, r.sourceIds(item.sources, `${ipath}.sources`), ipath]);
      } else {
        const other = r.string(item, ipath);
        if (other) disjoints.push([other, [], ipath]);
      }
    }
    const keys: string[][] = [];
    if (raw.keys !== undefined && !Array.isArray(raw.keys)) r.fail(`${path}.keys`, localized("プロパティ名の配列の配列が必要です", "Expected an array of arrays of property names."));
    for (const [i, key] of (Array.isArray(raw.keys) ? raw.keys : []).entries()) {
      keys.push(r.strings(key, `${path}.keys[${i}]`));
    }
    const props = r.strings(raw.properties, `${path}.properties`);
    props.forEach((p, i) => {
      if (!propertyOptions.has(p)) r.fail(`${path}.properties[${i}]`, localized(`プロパティ ${p} が $.properties にありません`, `Property ${p} is missing from $.properties.`));
      ownedProperties.add(p);
    });
    const cites = r.sourceIds(raw.sources, `${path}.sources`);

    guarded(path, (s) =>
      s.concept(name, (c) => {
        if (note) c.comment(note);
        for (const [kind, text, lang] of annotations) {
          const opts = { lang };
          if (kind === "pref_label") c.prefLabel(text, opts);
          else if (kind === "alt_label") c.altLabel(text, opts);
          else c.definition(text, opts);
        }
        if (cites.length > 0) c.cites(...cites);
        const step = (p: string, fn: () => void): void => {
          try {
            fn();
          } catch (error) {
            r.fail(p, errorText(error));
          }
        };
        for (const [parent, sources, p] of parents) step(p, () => c.subClassOf(parent, { sources }));
        for (const [axiom, sources, p] of restrictions) step(p, () => c.subClassOf(axiom, { sources }));
        // 複数の定義は、すべてを満たすことが条件（交わり）。DSL と同じく一つずつ登録する。
        for (const [axiom, sources, p] of definitions) step(p, () => c.equivalentTo(axiom, { sources }));
        for (const [other, sources, p] of disjoints) step(p, () => c.disjointWith(other, { sources }));
        keys.forEach((key, i) => step(`${path}.keys[${i}]`, () => c.hasKey(...key)));
        props.forEach((p, i) => {
          const options = propertyOptions.get(p);
          if (options) step(`${path}.properties[${i}]`, () => c.property(p, options));
        });
      }),
    );
  }
  for (const [name, options] of propertyOptions) {
    if (!ownedProperties.has(name)) guarded(keyPath("$.properties", name), (s) => s.property(name, options));
  }

  if (json.propertyChains !== undefined && !Array.isArray(json.propertyChains)) {
    r.fail("$.propertyChains", localized("{ path, implies } の配列が必要です", "Expected an array of objects with path and implies."));
  }
  for (const [i, chain] of (Array.isArray(json.propertyChains) ? json.propertyChains : []).entries()) {
    const path = `$.propertyChains[${i}]`;
    if (!isObj(chain)) {
      r.fail(path, localized("{ path, implies } が必要です", "Expected an object with path and implies."));
      continue;
    }
    r.keys(chain, path, ["path", "implies"]);
    const list = r.strings(chain.path, `${path}.path`);
    const implies = r.string(chain.implies, `${path}.implies`);
    if (implies) guarded(path, (s) => s.propertyChain(list, { implies }));
  }
  if (json.disjointProperties !== undefined && !Array.isArray(json.disjointProperties)) {
    r.fail("$.disjointProperties", localized("プロパティ名の配列の配列が必要です", "Expected an array of arrays of property names."));
  }
  for (const [i, group] of (Array.isArray(json.disjointProperties) ? json.disjointProperties : []).entries()) {
    const names = r.strings(group, `$.disjointProperties[${i}]`);
    guarded(`$.disjointProperties[${i}]`, (s) => s.disjointProperties(...names));
  }

  if (json.calculations !== undefined && !Array.isArray(json.calculations)) {
    r.fail("$.calculations", localized("{ subject, formulas, bind } の配列が必要です", "Expected an array of objects with subject, formulas and bind."));
  }
  for (const [i, item] of (Array.isArray(json.calculations) ? json.calculations : []).entries()) {
    const path = `$.calculations[${i}]`;
    if (!isObj(item)) {
      r.fail(path, localized("{ subject, formulas, bind } が必要です", "Expected an object with subject, formulas and bind."));
      continue;
    }
    r.keys(item, path, ["subject", "formulas", "bind", "sources"]);
    const subject = r.string(item.subject, `${path}.subject`);
    const sources = r.sourceIds(item.sources, `${path}.sources`);
    if (subject) guarded(path, (s) => s.calculation(subject, { formulas: item.formulas as Formulas, bind: item.bind as Record<string, string>, sources }));
  }

  if (r.issues.length > 0) throw new SchemaJSONError(r.issues);
  let schema: Schema;
  try {
    schema = define({ prefix }, (s) => {
      for (const step of steps) step(s);
    });
  } catch (error) {
    // 概念をまたぐ検査（未定義の親、循環、型の不一致など）の誤り。場所は特定できない。
    r.fail("$", errorText(error));
  }
  if (r.issues.length > 0) throw new SchemaJSONError(r.issues);
  return schema!;
}

// ---------- 書き出し ----------

/** 制約を JSON にする。概念名はそのまま文字列にする。 */
export function axiomToJSON(rule: Filler): FillerJSON {
  if (typeof rule === "string") return rule;
  if (rule instanceof ParentAxiom) return rule.name;
  if (rule instanceof SomeValuesFrom) return { op: "some", property: rule.prop, isA: axiomToJSON(rule.target) };
  if (rule instanceof AllValuesFrom) return { op: "all", property: rule.prop, isA: axiomToJSON(rule.target) };
  if (rule instanceof AllValuesFromNot) return { op: "all", property: rule.prop, notA: rule.target };
  if (rule instanceof HasValue) {
    return rule.includeNarrower
      ? { op: "hasValue", property: rule.prop, value: rule.value, includeNarrower: true }
      : { op: "hasValue", property: rule.prop, value: rule.value };
  }
  if (rule instanceof UnionOf) return { op: "union", of: rule.members.map(axiomToJSON) };
  if (rule instanceof IntersectionOf) return { op: "intersection", of: rule.parts.map(axiomToJSON) };
  if (rule instanceof ComplementOf) return { op: "not", of: axiomToJSON(rule.target) };
  if (rule instanceof MinCardinality || rule instanceof MaxCardinality || rule instanceof ExactCardinality) {
    const op = rule instanceof MinCardinality ? "min" : rule instanceof MaxCardinality ? "max" : "exact";
    const count = rule instanceof MinCardinality ? rule.minimum : rule instanceof MaxCardinality ? rule.maximum : rule.count;
    return rule.qualifier === null
      ? { op, property: rule.prop, count }
      : { op, property: rule.prop, count, isA: axiomToJSON(rule.qualifier) };
  }
  if (rule instanceof DataValuesFrom) {
    return { op: rule.mode === "some" ? "dataSome" : "dataAll", property: rule.prop, range: { ...rule.range.options } };
  }
  if (rule instanceof DataCardinality) {
    const op = rule.mode === "min" ? "dataMin" : rule.mode === "max" ? "dataMax" : "dataExact";
    return { op, property: rule.prop, count: rule.count };
  }
  throw new TypeError(`JSON にできない制約です: ${rule.kind}`);
}

function withSources(json: FillerJSON, sources: readonly string[] | undefined): FillerJSON {
  if (!sources || sources.length === 0) return json;
  if (typeof json === "string") return json;
  return { ...json, sources: [...sources] };
}

function annotationFields(list: readonly Annotation[]): Partial<ConceptJSON> {
  const out: { label?: string; altLabels?: string[]; definition?: string; annotations?: AnnotationJSON[] } = {};
  for (const a of list) {
    if (a.lang === null && a.kind === "pref_label" && out.label === undefined) out.label = a.text;
    else if (a.lang === null && a.kind === "definition" && out.definition === undefined) out.definition = a.text;
    else if (a.lang === null && a.kind === "alt_label") (out.altLabels ??= []).push(a.text);
    else (out.annotations ??= []).push(a.lang === null ? { kind: a.kind, text: a.text } : { kind: a.kind, text: a.text, lang: a.lang });
  }
  return out;
}

function vocabularyToJSON(vocab: Vocabulary): VocabularyJSON {
  const terms: Record<string, TermJSON> = {};
  for (const [name, term] of vocab.terms) {
    const links = (kind: string): string[] =>
      term.links.filter(([k, scheme]) => k === kind && scheme === vocab.name).map(([, , t]) => t);
    const matches = (kind: string): { vocabulary: string; term: string }[] =>
      term.links.filter(([k]) => k === kind).map(([, scheme, t]) => ({ vocabulary: scheme, term: t }));
    const entry: Record<string, unknown> = { ...annotationFields(term.annotations) };
    if (term.code !== null) entry.code = term.code;
    if (term.deprecated) entry.deprecated = true;
    if (term.replacedBy) entry.replacedBy = term.replacedBy.name;
    for (const kind of ["broader", "narrower", "related"] as const) {
      const list = links(kind);
      if (list.length > 0) entry[kind] = list;
    }
    const exact = matches("exact_match");
    if (exact.length > 0) entry.exactMatch = exact;
    const close = matches("close_match");
    if (close.length > 0) entry.closeMatch = close;
    terms[name] = entry as TermJSON;
  }
  const title = vocab.title();
  return title === null ? { terms } : { title, terms };
}

/** スキーマを JSON にする。メソッド（関数）は書き出せないので含まない。 */
export function schemaToJSON(schema: Schema): SchemaJSON {
  const sources: Record<string, SourceJSON> = {};
  for (const [id, info] of schema.sources) {
    const { id: _id, ...rest } = info;
    sources[id] = rest;
  }
  const vocabularies: Record<string, VocabularyJSON> = {};
  for (const [name, vocab] of schema.vocabularies) vocabularies[name] = vocabularyToJSON(vocab);

  const properties: Record<string, PropertyJSON> = {};
  for (const [name, spec] of schema.properties) {
    const p: Record<string, unknown> = {};
    if (spec.vocabulary) p.vocabulary = spec.vocabulary;
    else if (spec.type !== "object") p.type = spec.type;
    if (spec.multiple !== null) p.multiple = spec.multiple;
    for (const key of [
      "functional",
      "inverseFunctional",
      "transitive",
      "symmetric",
      "asymmetric",
      "reflexive",
      "irreflexive",
    ] as const) {
      if (spec[key]) p[key] = true;
    }
    if (spec.inverseOf) p.inverseOf = spec.inverseOf;
    if (spec.domain) p.domain = spec.domain;
    if (spec.range) p.range = spec.range;
    if (spec.superProperties.length > 0) p.subPropertyOf = [...spec.superProperties];
    if (spec.disjointProperties.length > 0) p.disjointWith = [...spec.disjointProperties];
    if (spec.label) p.label = spec.label;
    if (spec.sources.length > 0) p.sources = [...spec.sources];
    properties[name] = p as PropertyJSON;
  }

  const disjointOwner = new Map<string, { concept: string; sources?: string[] }[]>();
  for (const [a, b] of schema.disjointPairs) {
    const sources = schema.disjointSources.get(pairKey(a, b));
    const list = disjointOwner.get(a) ?? [];
    list.push(sources && sources.length > 0 ? { concept: b, sources: [...sources] } : { concept: b });
    disjointOwner.set(a, list);
  }

  const concepts: Record<string, ConceptJSON> = {};
  for (const [name, meta] of schema.concepts) {
    const c: Record<string, unknown> = { ...annotationFields(meta.annotations) };
    if (meta.comment) c.comment = meta.comment;
    const sub: unknown[] = [];
    for (const parent of new Set(meta.parents)) {
      const sources = meta.ruleSources.get(parent);
      sub.push(sources && sources.length > 0 ? { parent, sources: [...sources] } : parent);
    }
    for (const rule of meta.restrictions) sub.push(withSources(axiomToJSON(rule), meta.ruleSources.get(rule)));
    if (sub.length > 0) c.subClassOf = sub;
    if (meta.axioms.length > 0) c.equivalentTo = meta.axioms.map((rule) => withSources(axiomToJSON(rule), meta.ruleSources.get(rule)));
    const disjoint = disjointOwner.get(name);
    if (disjoint) c.disjointWith = disjoint.map((d) => (d.sources ? d : d.concept));
    if (meta.keys.length > 0) c.keys = meta.keys.map((k) => [...k]);
    if (meta.properties.length > 0) c.properties = [...new Set(meta.properties)];
    if (meta.sources.length > 0) c.sources = [...meta.sources];
    concepts[name] = c as ConceptJSON;
  }

  const out: Record<string, unknown> = { format: SCHEMA_JSON_FORMAT, prefix: schema.prefix };
  if (schema.title) out.title = schema.title;
  if (schema.comment) out.comment = schema.comment;
  if (schema.version) out.version = schema.version;
  if (schema.sources.size > 0) out.sources = sources;
  if (schema.vocabularies.size > 0) out.vocabularies = vocabularies;
  if (schema.properties.size > 0) out.properties = properties;
  out.concepts = concepts;
  if (schema.propertyChains.length > 0) {
    out.propertyChains = schema.propertyChains.map(([path, implies]) => ({ path: [...path], implies }));
  }
  if (schema.calculations.length > 0) out.calculations = JSON.parse(JSON.stringify(schema.calculations));
  // プロパティ定義の disjointWith に含まれない排他の組だけを書き出す。
  const declared = new Set<string>();
  for (const spec of schema.properties.values()) {
    for (const other of spec.disjointProperties) declared.add(pairKey(spec.name, other));
  }
  const extra = schema.disjointPropertyPairs.filter(([a, b]) => !declared.has(pairKey(a, b)));
  if (extra.length > 0) out.disjointProperties = extra.map(([a, b]) => [a, b]);
  return out as unknown as SchemaJSON;
}
