/**
 * schemaFromJSON が読む形式の JSON Schema（draft 2020-12）。
 * LLM にオントロジーを出力させるときの構造化出力やツール定義に使う。
 * 名前の重複や未定義の参照など、構造だけでは表せない検査は schemaFromJSON / lintSchema が行う。
 */
import { SCHEMA_JSON_FORMAT } from "./schema-json.ts";

const name = { type: "string", pattern: "^[A-Za-z0-9_][A-Za-z0-9_-]*$" } as const;
const names = { type: "array", items: name } as const;
const sourceIds = {
  type: "array",
  items: { type: "string", minLength: 1 },
  description: "根拠の出典 id（$.sources のキー）",
} as const;
const text = { type: "string", minLength: 1 } as const;
const bound = {
  oneOf: [{ type: "integer" }, { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }],
  description: "整数、または YYYY-MM-DD の日付。下限・上限で型をそろえる",
} as const;
const annotation = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "text"],
  properties: {
    kind: { enum: ["pref_label", "alt_label", "definition"] },
    text,
    lang: { type: "string" },
  },
} as const;

const axiom = (op: string | readonly string[], properties: Record<string, unknown>, required: readonly string[], description: string) => ({
  type: "object",
  description,
  additionalProperties: false,
  required: ["op", ...required],
  properties: {
    op: typeof op === "string" ? { const: op } : { enum: op },
    sources: sourceIds,
    ...properties,
  },
});

export const SCHEMA_JSON_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://onto-ts.dev/schemas/onto-schema-1.json",
  title: "onto-ts schema",
  description:
    "onto-ts のオントロジー。概念（concepts）、プロパティ（properties）、規則の出典（sources）を持つ。概念の equivalentTo は必要十分条件（すべて満たせば属する）、subClassOf は必要条件（属するなら満たす）。",
  type: "object",
  additionalProperties: false,
  required: ["format", "prefix", "concepts"],
  properties: {
    $schema: { type: "string" },
    format: { const: SCHEMA_JSON_FORMAT },
    prefix: { type: "string", minLength: 1, description: "IRI の接頭辞。例: https://example.org/tax#" },
    title: text,
    comment: text,
    version: text,
    sources: {
      type: "object",
      description: "規則の根拠となる出典。キーが出典 id",
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: text,
          resource: { ...text, description: "文書の場所。OKF なら /sources/xxx.md" },
          revision: { ...text, description: "改正版などの版の識別子" },
          note: text,
        },
      },
    },
    vocabularies: {
      type: "object",
      propertyNames: name,
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        required: ["terms"],
        properties: {
          title: text,
          terms: {
            type: "object",
            propertyNames: name,
            additionalProperties: {
              type: "object",
              additionalProperties: false,
              properties: {
                code: text,
                deprecated: { type: "boolean" },
                replacedBy: name,
                label: text,
                altLabels: { type: "array", items: text },
                definition: text,
                annotations: { type: "array", items: annotation },
                broader: names,
                narrower: names,
                related: names,
                exactMatch: { type: "array", items: { $ref: "#/$defs/termRef" } },
                closeMatch: { type: "array", items: { $ref: "#/$defs/termRef" } },
              },
            },
          },
        },
      },
    },
    properties: {
      type: "object",
      description: "プロパティ。type を省略すると個体を指す object プロパティ",
      propertyNames: name,
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: { enum: ["object", "integer", "string", "boolean", "date"] },
          vocabulary: name,
          multiple: { type: "boolean" },
          functional: { type: "boolean", description: "値は一つだけ" },
          inverseFunctional: { type: "boolean" },
          transitive: { type: "boolean" },
          symmetric: { type: "boolean" },
          asymmetric: { type: "boolean" },
          reflexive: { type: "boolean" },
          irreflexive: { type: "boolean" },
          inverseOf: name,
          domain: name,
          range: name,
          subPropertyOf: names,
          disjointWith: names,
          label: { ...text, description: "表示名。足りない事実を尋ねるときに使う" },
          sources: sourceIds,
        },
      },
    },
    concepts: {
      type: "object",
      propertyNames: name,
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        properties: {
          label: text,
          comment: text,
          altLabels: { type: "array", items: text },
          definition: text,
          annotations: { type: "array", items: annotation },
          subClassOf: {
            type: "array",
            description: "親概念名、出典つきの親 { parent, sources }、または必要条件の制約",
            items: {
              anyOf: [
                name,
                {
                  type: "object",
                  additionalProperties: false,
                  required: ["parent"],
                  properties: { parent: name, sources: sourceIds },
                },
                { $ref: "#/$defs/axiom" },
              ],
            },
          },
          equivalentTo: {
            type: "array",
            description: "必要十分条件。複数書くと、すべてを満たすことが条件になる",
            items: { $ref: "#/$defs/filler" },
          },
          disjointWith: {
            type: "array",
            items: {
              anyOf: [
                name,
                {
                  type: "object",
                  additionalProperties: false,
                  required: ["concept"],
                  properties: { concept: name, sources: sourceIds },
                },
              ],
            },
          },
          keys: { type: "array", items: names },
          properties: { ...names, description: "この概念の個体から読むプロパティ（定義は $.properties）" },
          sources: sourceIds,
        },
      },
    },
    propertyChains: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["path", "implies"],
        properties: { path: { ...names, minItems: 2 }, implies: name },
      },
    },
    disjointProperties: { type: "array", items: { ...names, minItems: 2 } },
    calculations: {
      type: "array",
      description: "計算で求めるプロパティ。入力がそろった個体だけで計算し、結果を推論に使う",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["subject", "formulas", "bind"],
        properties: {
          subject: { ...name, description: "計算する個体の概念" },
          formulas: { type: "object", minProperties: 1, propertyNames: name, additionalProperties: { $ref: "#/$defs/expression" } },
          bind: { type: "object", minProperties: 1, propertyNames: name, additionalProperties: name, description: "結果を入れる functional な整数プロパティ → 計算式の名前" },
          sources: sourceIds,
        },
      },
    },
  },
  $defs: {
    termRef: {
      type: "object",
      additionalProperties: false,
      required: ["vocabulary", "term"],
      properties: { vocabulary: name, term: name },
    },
    expression: {
      description: "整数の計算式",
      anyOf: [
        { type: "integer" },
        { type: "object", additionalProperties: false, required: ["field"], properties: { field: { ...name, description: "同じ個体の整数プロパティ" } } },
        { type: "object", additionalProperties: false, required: ["ref"], properties: { ref: { ...name, description: "同じ formulas にある計算式" } } },
        {
          type: "object",
          additionalProperties: false,
          required: ["op", "left", "right"],
          properties: { op: { enum: ["add", "subtract", "multiply", "min", "max"] }, left: { $ref: "#/$defs/expression" }, right: { $ref: "#/$defs/expression" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["op", "left", "right", "rounding"],
          properties: { op: { const: "divide" }, left: { $ref: "#/$defs/expression" }, right: { $ref: "#/$defs/expression" }, rounding: { enum: ["floor", "ceil", "trunc", "nearest"] } },
        },
        { type: "object", additionalProperties: false, required: ["op", "start", "end"], properties: { op: { const: "daysBetween" }, start: name, end: name } },
        {
          type: "object",
          additionalProperties: false,
          required: ["op", "method", "property"],
          properties: { op: { const: "aggregate" }, method: { enum: ["min", "max", "sum"] }, property: name, via: { ...name, description: "集計する個体を指す object プロパティ" } },
        },
      ],
    },
    filler: { anyOf: [name, { $ref: "#/$defs/axiom" }], description: "概念名か制約" },
    axiom: {
      oneOf: [
        axiom("some", { property: name, isA: { $ref: "#/$defs/filler" } }, ["property", "isA"], "property の値に isA を満たすものがある"),
        axiom("all", { property: name, isA: { $ref: "#/$defs/filler" }, notA: name }, ["property"], "property の値はすべて isA を満たす（または notA に属さない）"),
        axiom(
          "hasValue",
          { property: name, value: { type: ["string", "integer", "boolean"] }, includeNarrower: { type: "boolean" } },
          ["property", "value"],
          "property に value を持つ（真偽値・語彙・個体など）",
        ),
        axiom(["union", "intersection"], { of: { type: "array", minItems: 2, items: { $ref: "#/$defs/filler" } } }, ["of"], "どれかを満たす（union）／すべてを満たす（intersection）"),
        axiom("not", { of: { $ref: "#/$defs/filler" } }, ["of"], "of を満たさない"),
        axiom(
          ["min", "max", "exact"],
          { property: name, count: { type: "integer", minimum: 0 }, isA: { $ref: "#/$defs/filler" } },
          ["property", "count"],
          "isA を満たす property の値の個数",
        ),
        axiom(
          ["dataSome", "dataAll"],
          {
            property: name,
            range: {
              type: "object",
              additionalProperties: false,
              minProperties: 1,
              properties: {
                gt: bound,
                gte: bound,
                lt: bound,
                lte: bound,
                minLength: { type: "integer", minimum: 0 },
                maxLength: { type: "integer", minimum: 0 },
                length: { type: "integer", minimum: 0 },
              },
            },
          },
          ["property", "range"],
          "データ値（整数・日付・文字列の長さ）の範囲。dataSome は範囲内の値がある、dataAll はすべて範囲内",
        ),
        axiom(["dataMin", "dataMax", "dataExact"], { property: name, count: { type: "integer", minimum: 0 } }, ["property", "count"], "データ値の個数"),
      ],
    },
  },
} as const;
