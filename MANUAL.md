# onto-ts 使い方マニュアル

`onto-ts` は、オントロジー（分類ルール）に沿ってデータを **3 値分類**（`entailed` / `refuted` / `unknown`）し、推論された概念に応じたメソッドを TypeScript で型安全に使えるようにするライブラリです。

- **ゼロ依存・純粋 TypeScript (ESM)**：Node.js 22.18 以上およびブラウザの両方で動作します。
- **開世界仮説（OWA）**：「書かれていない＝無い」とはみなさず、判断材料が足りないときは `unknown` と返します。
- **不変スナップショット**：`world.reason()` が返す `Snapshot` は凍結されており、後続の編集に影響されません。
- **JSON・LLM 連携**：スキーマも事実も JSON だけでやり取りでき、出典（`citations`）や不足している事実（`missingFacts`）を構造化して返せます。

---

## 1. スキーマを定義する

`define({ prefix }, (s) => ...)` で概念（`concept`）とプロパティ（`property`）を宣言します。`s.concept(...)` が返すトークンを返り値にまとめておくと、`schema.tokens` から型付きで参照できます。

```ts
import { allValuesFrom, define } from "onto-ts";

const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  const Drink = s.concept("Drink", (c) => {
    c.property("ingredients", { multiple: true });
    c.property("price", { type: "integer", functional: true });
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
```

- `subClassOf(parent)` は必要条件（親概念や制約）を表します。
- `equivalentTo(axiom)` は必要十分条件（推論で自動分類する条件）を表します。
- `c.concept` のコールバックから返したメソッドオブジェクトは、推論で所属が確定した個体だけに型安全に生えます。

---

## 2. 事実を登録して推論する

`schema.newWorld()` で編集可能な `World` を作り、個体（`individual`）と値を登録します。

```ts
const { Drink, Plant, Dairy, DairyFree } = cafe.tokens;

const world = cafe.newWorld();
world.individual("oats", { type: Plant });
world.individual("milk", { type: Dairy });

const latte = world.individual("latte", { type: Drink });
latte.set("ingredients", ["oats"]);
```

この時点で `world.reason()` を呼ぶと、開世界仮説により「オーツ麦以外の材料が入っていない」ことが確認できないため `unknown` になります。

```ts
const draft = world.reason();
const r1 = draft.classify("latte", DairyFree);
if (r1.status === "unknown") {
  console.log(r1.explain());
  // :latte の :DairyFree への所属・非所属は、Onto の推論規則ではどちらも証明できませんでした。
  // 1. :ingredients が未閉鎖です。
}
```

材料一覧がこれですべてだと確認できたら `closeProperty("ingredients")` で閉鎖します。

```ts
latte.closeProperty("ingredients");
const snap = world.reason();
const r2 = snap.classify("latte", DairyFree);

switch (r2.status) {
  case "entailed":
    // ここで r2.value の型は ProjectedIndividual & { allergyBadge(): string } に確定
    console.log(r2.value.allergyBadge()); // 🌿 乳製品不使用
    break;
  case "refuted":
    console.log("乳製品不使用ではありません");
    break;
  case "unknown":
    console.log(r2.explain());
    break;
}
```

---

## 3. 複数の概念で分岐する（`match` / `is` / `as`）

複数の候補概念から該当するものを絞り込みたいときは `snap.match` を使います。

```ts
const matched = snap.match("latte", [DairyFree, Dairy] as const);
switch (matched.concept) {
  case "DairyFree":
    console.log(matched.value.allergyBadge());
    break;
  case "Dairy":
    console.log("乳製品です");
    break;
  case "ambiguous":
    console.log("複数に該当:", matched.matched);
    break;
  case "unknown":
    console.log("未確定:", matched.candidates);
    break;
}
```

単一の型ガードとして `snap.is(ind, DairyFree)` や、所属していれば型付き個体を返す `snap.as("latte", DairyFree)` も使えます。

---

## 4. 根拠・矛盾・メソッド競合

- `snap.explain("latte", DairyFree)`：判定の根拠ツリーをテキストで表示します。
- `snap.evidence("latte", DairyFree).toMermaid()`：根拠ツリーを Mermaid 記法で出力します。
- **矛盾検出**：排他な型が同時に付いたり、必要条件に反する事実があると `world.reason()` は `InconsistencyError` を投げます（`error.conflicts` に詳細）。
- **メソッド競合**：親子関係のない複数概念が同名メソッドを提供すると `snap.methodConflicts()` で確認でき、`world.reason({ strictMethods: true })` で `MethodConflictError` として検出できます。

---

## 5. JSON で使う（ブラウザ・LLM・OKF 連携）

TypeScript コードを実行せずに、JSON だけでオントロジーと事実を評価できます。

```ts
import { evaluateFacts, lintSchema, schemaFromJSON } from "onto-ts";

const schema = schemaFromJSON(schemaJson);
const lintIssues = lintSchema(schema);

const result = evaluateFacts(schema, {
  individuals: {
    me: { types: ["Taxpayer"], values: { blue_return: true, employees: 1 } },
    pc: { types: ["Asset"], values: { acquisition_cost: 150000, acquired_on: "2026-06-01", owner: "me" } },
  },
});

if (result.status === "ok") {
  console.log(JSON.stringify(result.individuals, null, 2));
}
```

詳しくは [JSON・LLM・OKF 連携ガイド](guides/json-and-llm.md) を参照してください。

---

## 6. ブラウザで使う

`onto-ts` のコア機能は Node.js 固有モジュールに依存しないため、そのままバンドラ（Vite / esbuild 等）でブラウザに取り込めます。

- **ブラウザ・Node.js 共通**：`world.toJSON()` / `schema.worldFromJSON(data)`、`factDiff.toJSON()` / `FactDiff.fromJSON(...)`、`timeline.toJSON()` / `Timeline.fromJSON(...)`
- **Node.js 専用**：ファイルパスを受け取る `world.save(path)` / `schema.loadWorld(path)` / `factDiff.save(path)` / `timeline.save(path)`

---

## 次のステップ

- すべてのメソッドと引数を確認する → [公開 API 一覧](API.md)
- 判定の読み方と根拠・不足事実を詳しく知る → [判定と根拠](guides/classification.md)
- 個数制約・データ範囲・入れ子式を使う → [概念の条件と推論規則](guides/reasoning.md)
- 仮編集・差分・修正探索・有効期間を使う → [仮編集・差分・修正案・履歴](guides/changes.md)
