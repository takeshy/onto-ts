# onto-ts

[Onto](https://github.com/takeshy/onto) の TypeScript 移植版です。  
オントロジ規則に沿ってデータを 3 値分類（`entailed` / `refuted` / `unknown`）し、推論結果に応じたメソッドを型安全に使えるようにします。

## 特徴

- **ゼロ依存・純粋 TypeScript (ESM)**：Node.js の組み込みモジュールを先頭で import しないため、ブラウザでも動きます。ファイルへの保存・読み込み（`world.save` / `schema.loadWorld` など）だけは Node.js 専用です。ブラウザでは `toJSON()` と `worldFromJSON()` などの JSON 版を使ってください。
- **判別共用体による `switch / case` 型確定**：`classify` や `match` の結果で `case "entailed":` / `case "DairyFree":` に入ると、概念のメソッド型が自動的に確定し、`unknown` の扱い忘れも防げます。
- **不変スナップショット**：`world.reason()` が返す `Snapshot` は凍結されており、後続の編集の影響を受けません。
- **根拠の説明と矛盾検出**：`explain` / `explainNot` / `InconsistencyError` / `MethodConflictError`。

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

## コマンド

```bash
npm run typecheck
npm run build
npm test
npm run example:latte
```

## W3C OWL 2 の回帰テスト

`test/w3c.test.ts` は、Ruby 版と同じ 98 件の W3C OWL 2 Conformance テスト（`test/w3c/cases.json`）を実行します。98 件すべてが通ります。TS 版にまだない推論が必要なケースを追加するときは、`test/w3c/manifest.ts` の `KNOWN_GAPS` に理由を付けて登録すると todo として扱われます。

## ライセンス

Copyright 2026 takeshi morita

Apache License 2.0 で公開しています。全文は [LICENSE](LICENSE)、著作権表示は [NOTICE](NOTICE) を参照してください。
