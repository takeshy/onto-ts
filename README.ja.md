# onto-ts

[English](README.md) | **日本語** · [ドキュメントサイト](https://takeshy.github.io/onto-ts/#/ja/)

[Onto](https://github.com/takeshy/onto) の TypeScript 移植版です。  
オントロジ規則に沿ってデータを 3 値分類（`entailed` / `refuted` / `unknown`）し、推論結果に応じたメソッドを型安全に使えるようにします。

## 特徴

- **ゼロ依存・純粋 TypeScript (ESM)**：Node.js の組み込みモジュールを先頭で import しないため、ブラウザでも動きます。ファイルへの保存・読み込み（`world.save` / `schema.loadWorld` など）だけは Node.js 専用です。ブラウザでは `toJSON()` と `worldFromJSON()` などの JSON 版を使ってください。
- **判別共用体による `switch / case` 型確定**：`classify` や `match` の結果で `case "entailed":` / `case "DairyFree":` に入ると、概念のメソッド型が自動的に確定し、`unknown` の扱い忘れも防げます。
- **不変スナップショット**：`world.reason()` が返す `Snapshot` は凍結されており、後続の編集の影響を受けません。
- **根拠の説明と矛盾検出**：`explain` / `explainNot` / `InconsistencyError` / `MethodConflictError`。
- **JSON-LD・JSON のスキーマと事実**：OWL 規則をオフラインの JSON-LD 1.1（`schemaToJSONLD` / `schemaFromJSONLD`）として保存・復元でき、LLM が出力した `onto-schema/1` の下書き JSON もそのまま使えます。
- **規則の出典と足りない事実**：判定の根拠から条文などの出典をたどれます。未確定の判定には、何が分かれば決まるかを返します。

判定理由・不足している事実・検証エラーの既定言語は英語です。日本語で表示するには、`validateOntology(note, { lang: "ja" })` と `evaluateOntologyTest(schema, facts, { lang: "ja" })` のように各呼び出しで指定します。

## クイックスタート

```ts
import { allValuesFrom, define } from "onto-ts";

const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  const Drink = s.concept("Drink", (c) => {
    c.property("ingredients", { multiple: true });
  });
  const Plant = s.concept("Plant", (c) => {
    c.disjointWith("Dairy");
  });
  const Dairy = s.concept("Dairy");

  const DairyFree = s.concept("DairyFree", (c) => {
    c.subClassOf(Drink);
    c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
    return {
      allergyBadge: () => "🌿 乳製品不使用",
    };
  });

  return { Drink, Plant, Dairy, DairyFree };
});

const { Drink, Plant, Dairy, DairyFree } = cafe.tokens;
const world = cafe.newWorld();
world.individual("oats", { type: Plant });
world.individual("milk", { type: Dairy });
const latte = world.individual("latte", { type: Drink }).set("ingredients", ["oats"]);
latte.closeProperty("ingredients");

const snap = world.reason();
const result = snap.classify("latte", DairyFree);

switch (result.status) {
  case "entailed":
    console.log(result.value.allergyBadge()); // 🌿 乳製品不使用
    break;
  case "refuted":
    console.log("乳製品不使用ではありません");
    break;
  case "unknown":
    console.log(result.explain());
    break;
}
```

## JSON で使う（LLM・アプリ連携）

スキーマを TypeScript で書けない環境では、JSON で渡せます。形式の定義は `SCHEMA_JSON_SCHEMA`（JSON Schema）にあり、LLM の構造化出力やツール定義にそのまま使えます。見本は [test/fixtures/shori-kubun.json](test/fixtures/shori-kubun.json)（減価償却資産の処理区分）です。

```ts
import { lintSchema, schemaFromJSON, worldFromFacts } from "onto-ts";

const schema = schemaFromJSON(jsonText); // 誤りは SchemaJSONError（issues に JSON 内の場所）
lintSchema(schema); // 出典のない規則、使われないプロパティ、所属不能な概念など

const world = worldFromFacts(schema, {
  individuals: {
    me: { types: ["Taxpayer"], values: { blue_return: true, employees: 1 } },
    pc: { types: ["Asset"], values: { acquisition_cost: 150000, acquired_on: "2026-06-01", owner: "me" } },
  },
});
const snap = world.reason();
snap.report("pc", { concepts: ["ChushoTokureiOption"], lang: "ja" }); // 判定・根拠・出典・足りない事実（JSON にできる）
snap.missingFacts("pc", "ChushoTokureiOption", { lang: "ja" }); // 未確定なら、登録すべき値や関係
```

- **制約**：`some` / `all` / `hasValue` / `union` / `intersection` / `not` / `min` / `max` / `exact` / `dataSome` / `dataAll` / `dataMin` / `dataMax` / `dataExact`。
- **データの型**：`integer` / `string` / `boolean` / `date`（`YYYY-MM-DD`）。`dataSome` などの範囲には、整数か日付を指定します（例: `{ "gte": "2006-04-01", "lte": "2029-03-31" }`）。
- **出典**：`sources` に出典を登録し、概念の `sources`、各規則の `sources`、プロパティの `sources` から id で参照します。`report` の `citations` に、判定の根拠に関わった出典が `resource`（例: `/sources/sochiho-28-2.md`）つきで並びます。TypeScript の DSL では `s.source(...)`、`c.cites(...)`、`c.equivalentTo(rule, { sources })` です。
- `schemaToJSON(schema)` で、DSL で書いたスキーマを JSON にできます（メソッドは含みません）。

金額の合計（「その年の合計が300万円以内」など）や償却費の計算は、推論の対象外です。アプリ側で計算した結果を事実として渡してください。

## CLIでオントロジをテストする

ビルド後に `npx onto-ts test examples/shipping.md` を実行すると、送料無料の境界と未入力の注文を検証できます。[CLIと判定の確認](guides/decision-support.md) では、入力用JSON Schemaの生成、参照先の不足項目の探索、判定を変える条件の確認、HermiTとの照合を紹介します。

## コマンド

```bash
npm run typecheck
npm run build
npm test
npm run example:latte
```

## 目的別ガイド

初めてルールを書く方は [使い方マニュアル](MANUAL.md) へ。メソッド名や引数を調べるには [公開 API 一覧](API.md) を使えます。

| やりたいこと | 読むところ |
| --- | --- |
| 判定の根拠・足りない事実・不整合をたどる | [判定と根拠](guides/classification.md) |
| 分類ルール・個数制約・データ範囲を組み立てる | [概念の条件と推論規則](guides/reasoning.md) ・ [プロパティと同一性](guides/properties.md) |
| JSON スキーマ・LLM・OKF・出典を使う | [JSON・LLM・OKF 連携](guides/json-and-llm.md) |
| 定義を合成する、SKOS 語彙・タクソノミを扱う | [概念・語彙・タクソノミ](guides/schema.md) |
| 入力を検証する、SHACL・SPARQL・Turtle を使う | [検索・検証・SHACL・SPARQL](guides/validation.md) |
| 仮編集・差分・マージ・修正探索・有効期間を使う | [仮編集・差分・修正案・履歴](guides/changes.md) |
| テスト・W3C 回帰・ドキュメント確認を行う | [開発とテスト](guides/development.md) |

## W3C OWL 2 の回帰テスト

`test/w3c.test.ts` は、Ruby 版と同じ 98 件の W3C OWL 2 Conformance テスト（`test/w3c/cases.json`）を実行します。98 件すべてが通ります。TS 版にまだない推論が必要なケースを追加するときは、`test/w3c/manifest.ts` の `KNOWN_GAPS` に理由を付けて登録すると todo として扱われます。

## ライセンス

Copyright 2026 takeshi morita

Apache License 2.0 で公開しています。全文は [LICENSE](LICENSE)、著作権表示は [NOTICE](NOTICE) を参照してください。
