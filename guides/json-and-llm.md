# JSON・LLM・OKF 連携

`onto-ts` では、TypeScript コードを実行せずに **JSON だけでオントロジーと事実を読み込み、推論・検証・出典追跡** ができます。LLM の構造化出力や、OKF（Open Knowledge Format）バンドルと組み合わせる用途を想定しています。

## 1. JSON スキーマの読み込みと書き出し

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

// Markdown（frontmatter type: Ontology の ```json ブロック）または JSON を検証
const validated = validateOntology(markdownText);
if (!validated.ok) {
  console.error(validated.issues);
} else {
  // 事実を評価（status: "ok" | "inconsistent" | "invalid_facts"）
  const evalResult = evaluateFacts(validated.schema, factsJson);
  console.log(evalResult);
}
```

- `ontologyDocument(schemaJson, { title, description, body })`：スキーマ JSON を OKF 形式の Markdown 文書に整形
- `extractOntologyJSON(markdown)`：Markdown から `onto-schema/1` の JSON コードブロックを抽出
- `summarizeOntology(schema, lang)`：LLM に事実の書き方を伝えるための簡潔な概要を生成

## 5. `lintSchema` が検出する項目

| `code` | `level` | 内容 |
| --- | --- | --- |
| `unsatisfiable_concept` | `error` | 条件が矛盾して所属不能な概念 |
| `unused_property` | `warning` | どの制約からも参照されていないプロパティ |
| `uncited_rule` | `warning` | スキーマに出典があるのに出典が付いていない規則 |
| `unused_source` | `warning` | どこからも参照されていない出典 |
| `data_all_needs_functional` | `warning` | `dataAllValuesFrom` の対象に `functional: true` がない |
