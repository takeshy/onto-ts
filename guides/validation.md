# 検索・検証・SHACL・SPARQL

## スナップショットの検索

```ts
const snap = world.reason();

snap.instancesOf(DairyFree);              // DairyFree に属する個体（メソッド型付き）
snap.subjects("ingredients", "oats");     // ingredients に oats を持つ個体
snap.shortestPath("n1", "n3", "next");    // 最短経路 [{ from, prop, to }, ...]
```

## 入力検証プロファイル（`profile`）と SHACL

推論後のデータに対して、業務上の入力チェック（閉世界的なバリデーション）を定義できます。

```ts
import { profile } from "onto-ts";

const productProfile = profile(schema, (p) => {
  p.concept("Product", (r) => {
    r.required("sku");
    r.pattern("sku", /^[A-Z]{2}-\d+$/);
    r.minValue("price", 100);
    r.maxValue("price", 10000);
    r.minLength("sku", 4);
    r.maxLength("sku", 16);
    r.minCount("items", 1);
    r.maxCount("items", 10);
    r.closed("items");
    r.registered("items");
    r.currentTerms("category");
    r.allowedTerms("category", ["beverage"], { includeNarrower: true });
    r.requiredIf("note", { prop: "price", value: 0 });
  });
});

const violations = productProfile.validate(world);
const shaclTurtle = productProfile.toShacl();
```

## 推論結果の契約（`contract`）

「この個体は必ずこの概念に属すること」「このメソッドはこの概念から提供されること」といった契約を定義し、`transaction`・`merge`・`repairs`・`SchemaDiff#preview`・`Timeline#validate` で検証できます。

```ts
import { contract } from "onto-ts";

const c = contract(schema, (cb) => {
  cb.entails("latte", "DairyFree");
  cb.respondsTo("latte", "allergyBadge", { providedBy: "DairyFree" });
  cb.entailsValue("latte", "price", 550);
  cb.eachInstanceOf("Drink", (item) => {
    item.refutes("Dairy");
  });
});

const violations = c.validate(snap);
const migratedContract = c.forSchema(newSchema);
```

## シナリオ仕様テスト（`spec`）

スキーマの振る舞いをシナリオ単位で自動検査できます。失敗すると `SpecFailure` を送出します。

```ts
import { spec } from "onto-ts";

spec(schema, (s) => {
  s.scenario("オーツラテは乳製品不使用になる", (sc) => {
    sc.world.individual("oats", { type: "Plant" });
    sc.world.individual("latte", { type: "Drink" })
      .set("ingredients", ["oats"])
      .closeProperty("ingredients");
    sc.entails("latte", "DairyFree");
    sc.respondsTo("latte", "allergyBadge", { providedBy: "DairyFree" });
  });

  s.scenario("排他な型を同時に付けると矛盾する", (sc) => {
    sc.world.individual("x", { type: ["Plant", "Dairy"] });
    sc.inconsistent();
  });
});
```

## Turtle 入出力と SPARQL

`schema.toTurtle()` は JSON-LD と同じ内容（題名・版・表示名・補足・出典・用語・データ型制約）を出力します。どちらも、親を持つ概念の `owl:equivalentClass` には親を条件として含めます。onto-ts の判定と同じ意味を OWL ツールに伝えるためです。親を含まない以前の JSON-LD も読み込めます。日付は `xsd:date`、用語の値は語彙の IRI で出力します。

```ts
// Turtle 出力
const schemaTtl = schema.toTurtle();
const factsTtl = world.toTurtle();
const inferredTtl = snap.toTurtle();

// Turtle 読み込み
const loadedWorld = schema.worldFromTurtle(factsTtl);

// SPARQL SELECT / ASK
const rows = snap.sparql(`
  SELECT DISTINCT ?drink ?price WHERE {
    ?drink a :HotBeverage .
    ?drink :price ?price .
    FILTER (?price >= 500)
  } LIMIT 10
`);

const exists = snap.sparql(`ASK WHERE { :latte a :DairyFree . }`);
```
