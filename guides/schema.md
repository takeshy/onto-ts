# 概念・語彙・タクソノミ

## フラグメントによるスキーマ合成

複数のドメイン定義を `fragment(name, fn)` に分割し、`define({ prefix, fragments })` または `s.import(...)` で合成できます。

```ts
import { define, fragment } from "onto-ts";

const base = fragment("base", (s) => {
  s.concept("Drink", (c) => {
    c.property("origin", { vocabulary: "origins" });
  });
});

const cafe = define({ prefix: "https://example.org/cafe#", fragments: [base] }, (s) => {
  s.title("Cafe Ontology");
  s.version("1.0.0");
  // 追加の概念を定義...
});
```

## 注釈・補足コメント（`comment`）・ラベル検索

概念や語彙の語には言語タグ付きのラベル・別名・定義を付けられ、`schema.lookup(text, { lang })` で逆引きできます。
また、スキーマ全体（`s.comment(...)`）と各概念（`c.comment(...)`）には人が読む補足を 1 つずつ付けられます。補足は JSON-LD と Turtle で `rdfs:comment` として保存され、`lookup` や推論には使われません。

```ts
const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  s.comment("カフェのメニュー分類ルール");
  s.concept("Bean", (c) => {
    c.comment("焙煎ロット単位で登録するコーヒー豆");
    c.prefLabel("コーヒー豆", { lang: "ja" });
    c.altLabel("ビーン", { lang: "ja" });
    c.definition("焙煎前または焙煎後のコーヒー豆", { lang: "ja" });
  });
});

cafe.comment;                          // "カフェのメニュー分類ルール"
cafe.conceptMeta("Bean").comment;      // "焙煎ロット単位で登録するコーヒー豆"
cafe.lookup("ビーン", { lang: "ja" }); // [ConceptMeta("Bean")]
```

## 列挙（`oneOf`）

レベルやサイズのように、選択肢が少数で固定なら、概念に属する個体をすべて並べます。その概念をプロパティの値域にすると、使える値が決まります。

```ts
s.concept("Level", (c) => c.oneOf(["beginner", "intermediate", "advanced"]));
s.concept("Session", (c) => {
  c.property("level", { range: "Level", multiple: true });
});
s.concept("ForBeginners", (c) => c.equivalentTo(hasValue("level", "beginner")));
```

- 並べた個体はその概念に属し、互いに別個体です。事実に書く必要はありません。値を `["advanced"]` で閉じると `ForBeginners` は否定されます。
- `worldFromFacts` は、一覧にない名前を誤りとして知らせます。フォーム、生成した型、`factsJSONSchema` には一覧の名前が選択肢として入ります。`schema.valueChoices("level")` でも取得できます。
- 推論は OWL に従い、新しい名前を新しいものとは決めつけません。`World` の API では、`expert` は一覧のどれかの別名かもしれません。`assertDifferent` ですべてと別だと分かった時点で矛盾になります。
- JSON-LD と Turtle には `owl:oneOf`、`owl:AllDifferent`、`owl:NamedIndividual` を書きます。OWL は互いに別だと仮定しないので、読み込みには `owl:AllDifferent` が必要です。
- 一つの概念で `equivalentTo` と併用したり、式の中に入れたりはできません。並べた個体の数は、個数の制約の上限としては使いません。その場合の結果は `unknown` のままです。

語が増えていくものや、上下の関係があるものには、次の SKOS 語彙を使います。

## SKOS 語彙と非推奨語の移行

コード表や分類語（国・産地・カテゴリなど）は `s.vocabulary` で定義します。

```ts
s.vocabulary("origins", (v) => {
  v.title("Coffee Origins");
  v.term("africa", { code: "AF" }, (t) => {
    t.prefLabel("アフリカ", { lang: "ja" });
  });
  v.term("ethiopia", { code: "ET" }, (t) => {
    t.prefLabel("エチオピア", { lang: "ja" });
    t.broader("africa");
  });
  v.term("abyssinia", { deprecated: true, replacedBy: "ethiopia" });
});
```

- `vocab.byCode("ET")` でコードから語を引けます。
- `world.withTermReplacements()` で、非推奨語を使っている事実を後継の現行語へ一括置換したコピーを得られます。
- `hasValue("origin", "africa", { includeNarrower: true })` で上位語指定による分類ができます。
- 値がこれですべてなら `closeProperty("origin")`、事実の JSON では `closed` で閉じます。
- 現行の語がすべて別のものなら `v.distinct()` を呼びます。SKOS だけでは別のものとは言えず、閉じた一覧にない語を否定できるのは、この宣言があるときだけです。非推奨の語は後継の語として比べます。`includeNarrower` の下位語は、スキーマに書かれたものを指します。

## タクソノミ解析とスキーマ差分

スキーマ単体の論理的性質を検査できます。

```ts
schema.unsatisfiableConcepts();           // 所属不能な概念の一覧
schema.explainUnsatisfiable("AB");        // 所属不能の理由
schema.subsumption("SubA", "A");          // "entailed" | "unknown"
schema.inferredParentsOf("SubA");         // 推論された上位概念
schema.equivalentConcepts("A");           // 同値な概念
schema.disjointness("SubA", "B");         // "entailed" | "unknown"
schema.redundantAxioms();                 // 冗長な宣言の検出
schema.taxonomyToMermaid({ inferred: true });
schema.inferredAxiomsToTurtle();
```

スキーマを改訂するときは `before.diff(after)` で互換性と論理差分を確認し、既存データでの再推論を事前検証できます。

```ts
const diff = v1.diff(v2);
diff.directlyLoadable;   // fingerprint が一致するか
diff.storageCompatible;  // 保存データと構造互換があるか
diff.semanticDiff();     // 包含・同値・排他・所属不能の論理差分

const preview = diff.preview(oldSnapshot, { ensureContract: myContract });
if (!preview.success) {
  console.log(preview.explain());
}
```
