# JSON・LLM・OKF 連携

`onto-ts` では、TypeScript コードを実行せずに **JSON だけでオントロジーと事実を読み込み、推論・検証・出典追跡** ができます。LLM の構造化出力や、OKF（Open Knowledge Format）バンドルと組み合わせる用途を想定しています。

## 1. 保存形式と AI の下書き

ノートは Markdown の `jsonld` ブロックに OWL の定義を保存します。判定対象の事実は別の `json` ブロックに置けます。
AI が生成する短い `onto-schema/1` は下書きに使います。

全体と各概念には任意の補足を一つずつ書けます。JSON-LD では `owl:Ontology` と `owl:Class` に
文字列の `rdfs:comment` を置きます。下書きではそれぞれの `comment` に対応し、推論には使いません。

テストデータは `ontologyDocument(schema, { facts })` で保存します。`individuals` と同じ階層に
`"expected": { "order": { "FreeShipping": "entailed" } }` のように期待値を指定できます。
`extractOntologyFacts(note)` でテスト用 JSON を取り出し、`evaluateOntologyTest(schema, json)` に渡してください。
指定した組ごとに `checks` の `expected` と `actual` を比較します。値は `entailed`、`refuted`、`unknown` のいずれかです。

```ts
import { validateOntology, ontologyDocument, schemaToJSONLD, schemaFromJSONLD } from "onto-ts";

const draft = validateOntology(modelOutput, { draft: true });
if (draft.ok) {
  const note = ontologyDocument(draft.schema);
  const graph = schemaToJSONLD(draft.schema);
  const restored = schemaFromJSONLD(graph);
}
```

対応範囲はローカルの接頭辞を持つ `@context` と `@graph`、または展開済みのノード配列です。
クラス式と制約はインラインで記述し、名前空間は `ex`、`@vocab`、またはオントロジー IRI で指定します。
リモートコンテキストは取得しません。任意の OWL 文書の取り込みには対応していません。
たとえば `gte: 5000` は `owl:withRestrictions` のリスト内の `xsd:minInclusive` になります。
日付は `xsd:date`、語彙の下位語を含める指定などは `onto:` 拡張です。外部の推論器では解釈できない場合があります。

```ts
import { SCHEMA_JSON_SCHEMA, lintSchema, schemaFromJSON, schemaToJSON } from "onto-ts";

// LLM の構造化出力の schema として SCHEMA_JSON_SCHEMA をそのまま渡せる
const schema = schemaFromJSON(jsonText); // 構文・参照誤りは SchemaJSONError（issues に JSONPath）
const issues = lintSchema(schema);       // 出典漏れ・未使用プロパティ・所属不能概念などを検査

// TypeScript DSL で定義したスキーマを JSON に変換（メソッドは含まない）
const serialized = schemaToJSON(schema);
```

見本スキーマは [test/fixtures/shori-kubun.json](../test/fixtures/shori-kubun.json)（減価償却資産の処理区分）にあります。

### JSON で使える制約

`some` / `all` / `hasValue` / `union` / `intersection` / `not` / `min` / `max` / `exact` / `dataSome` / `dataAll` / `dataMin` / `dataMax` / `dataExact`

## 2. 規則の出典（Citations）

法令の条文や社内規定などの出典をスキーマに登録し、概念・規則・プロパティから ID で参照できます。

- **JSON**：トップレベルの `sources` に出典を定義し、各概念・規則・プロパティの `sources: ["sochiho-28-2"]` から参照
- **TypeScript DSL**：`s.source(id, info)`、`c.cites(id)`、`c.equivalentTo(rule, { sources: [id] })`

推論結果の `snap.report(id)` や `collectCitations(schema, evidence)` を使うと、判定の根拠に関わった出典だけが `resource` つきで抽出されます。

## 3. 事実の JSON 読み込み・レポート・足りない事実

```ts
import { worldFromFacts } from "onto-ts";

const world = worldFromFacts(schema, {
  individuals: {
    me: { types: ["Taxpayer"], values: { blue_return: true, employees: 1 } },
    pc: {
      types: ["Asset"],
      values: { acquisition_cost: 150000, acquired_on: "2026-06-01", owner: "me" },
    },
  },
});

const snap = world.reason();
const report = snap.report("pc", { concepts: ["ChushoTokureiOption"] });
const missing = snap.missingFacts("pc", "ChushoTokureiOption");
```

`report` の各概念エントリには `status`・`explanation`・`evidence`・`citations`・`missing` が含まれ、そのまま JSON として LLM や UI に返せます。

## 4. OKF / LLM ツール向けラッパー（`okf`）

例外を投げずに JSON だけで完結させたい場合は、`validateOntology` と `evaluateFacts` を使います。

```ts
import {
  evaluateFacts,
  extractOntologyJSON,
  ontologyDocument,
  summarizeOntology,
  validateOntology,
} from "onto-ts";

// Markdown（type: Ontology の jsonld ブロック）または JSON-LD を検証
const validated = validateOntology(markdownText);
if (!validated.ok) {
  console.error(validated.issues);
} else {
  // 事実を評価（status: "ok" | "inconsistent" | "invalid_facts"）
  const evalResult = evaluateFacts(validated.schema, factsJson);
  console.log(evalResult);
}
```

- `ontologyDocument(schema, { title, description, body, facts })`：スキーマを OKF 形式の Markdown 文書（`jsonld` ブロック＋任意のテスト用 `json` ブロック）に整形
- `extractOntologyJSON(markdown)`：Markdown から定義の JSON-LD を抽出
- `extractOntologyFacts(markdown)` / `evaluateOntologyTest(schema, json)`：テスト用事実と `expected` の期待値を抽出・照合
- `summarizeOntology(schema, lang)`：LLM に事実の書き方を伝えるための簡潔な概要を生成

### 表示言語

判定理由、不足情報、矛盾、検証エラー、lint のメッセージは既定で英語です。日本語を使う場合は `lang: "ja"` または `lang: "ja-JP"` を指定します。言語は呼び出しごとに選べます。

```ts
const options = { lang: "ja" };
const checked = validateOntology(note, options);
if (checked.ok) {
  const result = evaluateOntologyTest(checked.schema, facts, options);
}
```

`evaluateFacts`、`lintSchema`、`snap.report`、`snap.missingFacts`、`snap.explain`、`snap.explainNot` でも最後の引数に同じオプションを渡せます。概念名は指定した言語タグ、基本言語、言語指定のないラベルの順に探します。入力値やコメントは翻訳しません。

## 5. `lintSchema` が検出する項目

| `code` | `level` | 内容 |
| --- | --- | --- |
| `unsatisfiable_concept` | `error` | 条件が矛盾して所属不能な概念 |
| `unused_property` | `warning` | どの制約からも参照されていないプロパティ |
| `uncited_rule` | `warning` | スキーマに出典があるのに出典が付いていない規則 |
| `unused_source` | `warning` | どこからも参照されていない出典 |
| `data_all_needs_functional` | `warning` | `dataAllValuesFrom` の対象に `functional: true` がない |
