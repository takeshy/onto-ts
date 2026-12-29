# onto-ts 使い方マニュアル（はじめての方向け）

このマニュアルは、**オントロジー（Ontology）や OWL の専門知識がない方でも**、`onto-ts` を実用的に使い始められるようにまとめたガイドです。

詳しい仕様や全機能のリファレンスは [目的別ガイド](README.md#目的別ガイド) と [公開 API 一覧](API.md) を参照してください。

---

## 1. はじめに：`onto-ts` を使うと何がどう便利になるのか？

### 一言でいうと？

`onto-ts` は、**「データの中身を見て、自動的に分類し、その分類に応じた TypeScript メソッドを型安全に使えるようにするライブラリ」** です。

オントロジーという難しい言葉が出てきますが、最初はこう考えて大丈夫です。

- **ルールブック（設計図）** と **データ（事実）** を分けて書く
- ルールに照らして「この商品はどれに当てはまるか」を **`onto-ts` が自動で判定** してくれる

---

### ふつうの TypeScript コードと何が違うの？（6つのうれしいこと）

たとえば、カフェのメニュー管理アプリを作るとします。
「材料がすべて乳製品ではない飲み物には、アレルギー安心バッジを表示したい」と考えたとき、ふつうの TypeScript では次のように `if` 文を書くことが多いでしょう。

```ts
// ふつうの TypeScript の書き方
function allergyBadge(drink: Drink): string | undefined {
  if (drink.ingredients.every((i) => i.category !== "dairy")) {
    return "🌿 乳製品不使用";
  }
}
```

シンプルに見えますが、実際の業務では次のような問題が起きがちです。

- まだ材料を1つしか登録していない（入力途中）の飲み物にも、`every(...)` が `true` になって **誤って「乳製品不使用」と表示してしまう**
- 「材料の原料（オーツミルクの原料はオーツ麦）」のように **何段階もたどる条件** が増えると、`if` 文がどんどん複雑になる
- 別の画面や API に似たような `if` 文がコピーされて、**ルール変更のたびに修正漏れが起きる**
- 「なぜこの商品にバッジが付いたのか／付かなかったのか」を **あとから説明できない**
- 手動で「乳製品不使用」タグを付けた商品に、うっかり牛乳を追加しても **矛盾に気づけない**

`onto-ts` を使うと、これらをまとめて解決できます。

#### 便利になること ①：`if` 文を書かずに、条件に合うものだけ自動で型安全にメソッドが生える

「乳製品不使用」の条件と、`allergyBadge` メソッドをルールブックに書いておくだけで、`classify` の `case "entailed":` に入ったときだけ `result.value.allergyBadge()` が型安全に使えるようになります。材料を牛乳に変えて再判定すると、そのメソッドは自動で外れます。

#### 便利になること ②：「まだわからない（未確定）」を安全に扱える

ふつうのプログラムは「牛乳が見つからない ＝ 乳製品不使用」と早合点しがちです。
`onto-ts` は **「これで材料は全部です（確定）」と明示するまで、勝手に「乳製品不使用」とは決めつけません**。アレルギー表示や審査など、見落としが許されない業務で特に強力です。

#### 便利になること ③：「なぜそうなったか／何が足りないか」を理由・図付きで説明してくれる

`explain` や `explainNot` を呼ぶだけで、「材料リストがまだ確定していないから」「牛乳が乳製品だから」といった **判定の根拠を文章・JSON・図（Mermaid）で出力** できます。さらに `missingFacts` を使えば、「何が分かれば未確定が解消するか」も構造化して返せます。

たとえば [最小の動くサンプル](#最小の動くサンプル) で、材料を閉鎖したラテについて `explain` を呼ぶと、次の文章が返ります（既定の出力言語は英語で、`{ lang: "ja" }` を渡すと日本語になります）。

```ts
console.log(before.explain("latte", DairyFree, { lang: "ja" }));
```

```text
:latte は :DairyFree と推論されました。
  :latte は :Drink と明示されています。
  :latte の :ingredients の全値が :Dairy に属しません。
    :latte の :ingredients は閉鎖済みです。
    :latte の :ingredients に "oats" が含まれます。
      :Plant と :Dairy は排他的です。
        :oats は :Plant と明示されています。
```

材料を牛乳に変えると、`explainNot` は当てはまらない理由と反例を返します。

```ts
console.log(after.explainNot("latte", DairyFree, { lang: "ja" }));
```

```text
:latte は :DairyFree に属しません。
  :latte で :DairyFree の全称制約との矛盾が見つかりました。
    反例: :latte の :ingredients に全称制約を満たさない値があります。
      :latte の :ingredients に "milk" が含まれます。
      :milk は :Dairy と明示されています。
```

同じ根拠は `before.evidence("latte", DairyFree).toMermaid()` で図にもできます。

```mermaid
graph TD
  n1[":latte の :ingredients は閉鎖済みです。"] --> n4
  n2[":oats は :Plant と明示されています。"] --> n3[":Plant と :Dairy は排他的です。"]
  n3 --> n4[":latte の :ingredients の全値が :Dairy に属しません。"]
  n4 --> n5[":latte は :DairyFree と推論されました。"]
```

#### 便利になること ④：データの矛盾を自動で見つけ、直し方の候補まで出してくれる

「乳製品不使用」と明示した飲み物に「牛乳」を入れると、判定時に **矛盾（`InconsistencyError`）として即座に検出** します。さらに `world.repairs()` を使えば、「どの入力を取り消せば矛盾が解消するか」の候補まで提案してくれます。

#### 便利になること ⑤：本番データを壊さずに「もし変えたら？」を試せる

`whatIf` を使うと、元のデータを一切書き換えずに「牛乳に変えたらどの分類が消えるか」を事前にシミュレーションできます。判定結果（スナップショット）は不変なので、変更前と変更後を `diff` で安全に比べられます。

#### 便利になること ⑥：ブラウザでも動き、JSON-LD・LLM とそのまま連携できる

推論エンジンの `onto-ts-core` はランタイム依存ゼロで Node.js とブラウザの両方で動作します。OWL 規則をオフラインの JSON-LD（`schemaToJSONLD` / `schemaFromJSONLD`）として保存したり、LLM が生成した下書き JSON（`schemaFromJSON` / `SCHEMA_JSON_SCHEMA`）をコード実行なしでそのまま読み込んで判定できます。

---

### 向いている用途・向かない用途と、既存アプリへの組み込み方

`onto-ts` は万能のデータベース代わりではなく、**ルール判定・分類・検証に特化したエンジン** です。

- **向いている用途**：アレルギー・割引・税制・審査・公開条件・LLM ツールなど、条件が何段階にも絡み合い「なぜそう判定されたか」「根拠の条文」「未確定かどうか」を安全に扱いたい領域。
- **向かない用途**：単純な CRUD や 1〜2 個のシンプルな `if` で済む処理、あるいは数十万件のレコードを丸ごとメモリに載せて一括処理するような用途。

**Next.js / Express / React など既存アプリとの併用イメージ**としては、DB のモデルをすべて `world.individual` に置き換える必要はありません。
「注文 1 件とそれに紐づく商品・会員」「資産 1 件と納税者」のように、**判定したい単位の必要な属性だけを `World` に渡して、分類・説明・出典・入力検証の結果を受け取る** のが自然で扱いやすい使い方です。

---

### 専門用語のざっくり言い換え表

ドキュメントにはオントロジー由来の用語が出てきますが、次のイメージで読めば OK です。

| `onto-ts` の用語 | ざっくりした意味 | カフェの例 |
| --- | --- | --- |
| **スキーマ** (`define`) | ルールブック・設計図 | カフェ全体のルール定義 |
| **概念** (`concept`) | 分類・タグ・役割（TS メソッドを持てる） | `Drink`、`Dairy`、`DairyFree` |
| **個体** (`individual`) | 具体的なデータ 1 件 | `"latte"`、`"milk"`、`"oats"` |
| **プロパティ** (`property`) | データが持つ項目・関連 | `ingredients`（材料）、`price`（価格） |
| **ワールド** (`World`) | データを編集する「作業台」 | 登録・変更中のデータ一式 |
| **推論** (`world.reason()`) | ルールブックに照らして自動判定すること | 全商品の分類を計算する |
| **スナップショット** (`Snapshot`) | 判定が終わった瞬間の「確定結果」（不変） | 判定済みのメニュー一覧 |
| **排他** (`disjointWith`) | 「絶対に両立しない」という宣言 | 植物性 (`Plant`) と乳製品 (`Dairy`) は両立しない |
| **閉鎖** (`closeProperty`) | 「このリストはこれで全部」と確定すること | ラテの材料をすべて入力し終えた宣言 |

---

## 2. 5分でわかる基本の流れ

`onto-ts` を使う流れは、いつも次の **4ステップ** です。

```mermaid
flowchart LR
  s1["1. ルールを書く<br/>define(...)"] --> s2["2. データを入れる<br/>schema.newWorld()<br/>world.individual(...)"]
  s2 --> s3["3. 判定する<br/>world.reason()"]
  s3 --> s4["4. 結果を使う<br/>classify / switch<br/>検索・理由確認"]
```

### インストールとサンプルの実行

Node.js 22.18 以上（または各種ブラウザ向けバンドラ）で動作します。

```bash
npm install onto-ts
```

このリポジトリの手元で試す場合は、次のコマンドでラテのサンプルを実行できます。

```bash
npm run example:latte
```

### 最小の動くサンプル

次のコードを動かしながら、4ステップを見てみましょう。

```ts
import { allValuesFrom, define } from "onto-ts";

// 1. ルールブック（スキーマ）を書く
const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  const Drink = s.concept("Drink", (c) => {
    c.property("ingredients", { multiple: true });
  });

  const Plant = s.concept("Plant", (c) => {
    c.disjointWith("Dairy"); // Plant と Dairy は絶対に両立しない
  });

  const Dairy = s.concept("Dairy");

  const DairyFree = s.concept("DairyFree", (c) => {
    c.subClassOf(Drink); // DairyFree は Drink の一種
    // 材料がすべて「Dairy ではない」なら DairyFree とみなす
    c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));

    // DairyFree と判定された飲み物だけ使えるメソッド
    return {
      allergyBadge: () => "🌿 乳製品不使用",
    };
  });

  return { Drink, Plant, Dairy, DairyFree };
});

// 2. 作業台（ワールド）にデータを入れる
const { Drink, Plant, Dairy, DairyFree } = cafe.tokens;
const world = cafe.newWorld();
world.individual("oats", { type: Plant });
world.individual("milk", { type: Dairy });

const latte = world.individual("latte", { type: Drink });
latte.set("ingredients", ["oats"]);

// 3. 判定する（まだ材料リストを確定していない状態）
const draft = world.reason();
const draftRes = draft.classify("latte", DairyFree);
console.log(draftRes.status); // "unknown"
if (draftRes.status === "unknown") {
  console.log(draftRes.explain()); // :ingredients が未閉鎖です。
}

// 材料リストが「これで全部」と確定（閉鎖）する
latte.closeProperty("ingredients");

// もう一度判定する
const before = world.reason();

// 4. 結果を使う（switch で型が自動的に確定する）
const beforeRes = before.classify("latte", DairyFree);
switch (beforeRes.status) {
  case "entailed":
    console.log(beforeRes.value.allergyBadge()); // 🌿 乳製品不使用
    break;
  case "refuted":
    console.log("乳製品不使用ではありません");
    break;
  case "unknown":
    console.log(beforeRes.explain());
    break;
}

// 材料を牛乳に変えて再判定してみる
latte.set("ingredients", ["milk"]);
const after = world.reason();

console.log(after.status("latte", DairyFree)); // "refuted"
console.log(after.explainNot("latte", DairyFree, { lang: "ja" }));

// 変更前のスナップショット（before）は壊れずそのまま残る！
const stillValid = before.classify("latte", DairyFree);
if (stillValid.status === "entailed") {
  console.log(stillValid.value.allergyBadge()); // 🌿 乳製品不使用
}
```

### ここがポイント：`closeProperty` はなぜ必要？

上の例で、`latte.set("ingredients", ["oats"])` と書いた直後は `DairyFree` になりませんでした。
理由はシンプルで、**「オーツ麦以外にも、まだ入力していない材料（牛乳など）があるかもしれない」** と `onto-ts` が慎重に判断したからです。

- **「1つでも入っていれば OK」な条件**（例：コーヒーが入っているか）は、閉鎖しなくても判定できます。
- **「すべて〇〇であること」という条件**（例：材料がすべて乳製品ではない）は、`closeProperty("ingredients")` で「材料はこれで全部です」と確定したときに初めて成立します。
- 一度 `closeProperty` したあとで `latte.set("ingredients", ["oats", "soy"])` のように値を入れ替えても、**閉鎖状態は維持** されます。再び未閉鎖に戻したいときは `latte.openProperty("ingredients")` を呼びます。

---

## 3. よく使うルールの書き方（やりたいこと別レシピ）

> **プロパティの単一値／複数値について**：`c.property("ingredients", { multiple: true })` のように `multiple: true` を付けると、単一の値を渡しても自動で配列として保持されます。逆に `multiple: false` に配列を渡すとエラーになります（省略時は単一値・配列のどちらも受け取ります）。

### ① 分類の上下関係を作る（継承）

```ts
const Drink = s.concept("Drink", (c) => {
  c.property("price", { type: "integer", functional: true });
});
const Coffee = s.concept("Coffee", (c) => {
  c.subClassOf(Drink);
});
```

### ② 絶対に両立しない関係を書く（排他）

**「〜ではない」と証明するためにとても重要** です。

```ts
const Plant = s.concept("Plant", (c) => {
  c.disjointWith("Dairy");
});
const Dairy = s.concept("Dairy");
```

> **コツ**：「〜ではない」を自動判定させたいときは、`disjointWith` を書いておきます。書かれていないと、`onto-ts` は「Plant かつ Dairy のものがあるかもしれない」と考えます。

### ③ 「〜を1つ以上含んでいたら」（存在条件）

リストの閉鎖は不要です。

```ts
const ContainsCoffee = s.concept("ContainsCoffee", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(someValuesFrom("ingredients", { isA: CoffeeBean }));
  return { coffeeBadge: () => "コーヒー入り" };
});
```

### ④ 「〜がすべて〇〇だったら」（全称条件）

リストの閉鎖（`closeProperty`）が必要です。

```ts
const DairyFree = s.concept("DairyFree", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
});

const AllPlant = s.concept("AllPlant", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(allValuesFrom("ingredients", { isA: Plant }));
});
```

> **落とし穴（空リスト＋閉鎖）**：材料を空配列 `[]` にしたまま `closeProperty("ingredients")` を呼ぶと、「乳製品という反例が 1 つもない」ため `DairyFree` が成立します。実務で「材料が未入力のまま乳製品不使用になる」のを防ぐには、第5章の `profile` で `r.required("ingredients")` を併用します。

### ⑤ 「〜が N 個以上／以下／ちょうど N 個なら」（個数条件）

```ts
const Blend = s.concept("Blend", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(minCardinality("ingredients", 2));
  return { blendBadge: () => "材料2種以上" };
});
```

- `minCardinality("items", 2)`：2 個以上
- `maxCardinality("items", 3)`：3 個以下（上限の判定には閉鎖が必要）
- `exactCardinality("items", 2)`：ちょうど 2 個
- `{ isA: Drink }` を付けると「飲み物が 2 個以上」のように種類を絞って数えられます。
- リテラルプロパティの個数には `dataMinCardinality` / `dataMaxCardinality` / `dataExactCardinality` を使えます。

> **注意**：`minCardinality` で「2 個以上」と判定するには、2 つのデータが「別物であること」が分かる必要があります。互いに排他的な型なら自動で別物と分かりますが、同じ系統のものは `world.assertDifferent("oats", "soy")` で別物だと宣言します。

```ts
world.individual("oats", { type: Plant });
world.individual("soy", { type: Plant });
world.individual("latte", { type: Drink }).set("ingredients", ["oats", "soy"]);

world.reason().status("latte", Blend); // "unknown"（同じ Plant なので別物か未確定）
world.assertDifferent("oats", "soy");
world.reason().status("latte", Blend); // "entailed"（2種類以上と確定！）
```

### ⑥ 「特定の値を持っていたら」（値の一致）

```ts
const SpringOrder = s.concept("SpringOrder", (c) => {
  c.subClassOf(Order);
  c.equivalentTo(hasValue("coupon", "SPRING"));
  return { discount: () => 100 };
});
```

### ⑦ 「価格が〇〇円以上なら」「日付が範囲内なら」（数値・文字列・日付の範囲）

整数（`gt` / `gte` / `lt` / `lte`）、文字列長（`minLength` / `maxLength` / `length`）、日付（`type: "date"`、`YYYY-MM-DD`）の範囲で分類できます。

```ts
const PremiumDrink = s.concept("PremiumDrink", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(dataSomeValuesFrom("price", { gte: 800 }));
  return { premiumBadge: () => "プレミアム" };
});
```

### ⑧ 条件を AND / OR / NOT で組み合わせる

```ts
// AND（両方満たす）：会員の注文 かつ コーヒーを含む
s.concept("MemberCoffeeOrder", (c) => {
  c.equivalentTo(
    intersectionOf(
      "Order",
      someValuesFrom("buyer", { isA: "Member" }),
      someValuesFrom("items", { isA: "Coffee" }),
    ),
  );
});

// OR（どちらかを満たす）：店内飲食 または 持ち帰り
s.concept("ServedOrder", (c) => {
  c.equivalentTo(unionOf("DineInOrder", "TakeoutOrder"));
});

// NOT（〜ではない）：乳製品不使用ではない商品を 1 つでも含む注文
s.concept("NeedsReview", (c) => {
  c.subClassOf("Order");
  c.equivalentTo(someValuesFrom("items", { isA: complementOf("DairyFree") }));
});
```

### ⑨ データ側で「〜ではない」を直接伝える

```ts
world.assertNotType("special_milk", "Dairy"); // 型への非所属を明示
world.assertNot("order", "items", "peanuts"); // 特定の値を持たないことを明示
```

### ⑩ 選択肢が固定の概念を並べる（列挙 `oneOf`）

サイズやレベルのように選択肢が少数で固定なら、`c.oneOf([...])` で概念に属する個体をすべて並べられます。並べた個体は自動的にその概念に属し、互いに別個体として扱われます。

```ts
const Size = s.concept("Size", (c) => c.oneOf(["short", "tall", "grande"]));
const Drink = s.concept("Drink", (c) => {
  c.property("size", { range: "Size", functional: true });
});
```

---

## 4. 判定結果（スナップショット）を便利に使う

### 条件に合うデータを検索する

```ts
// DairyFree に分類された飲み物を一覧取得（DairyFree のメソッド型付き）
const affordable = snap
  .instancesOf(DairyFree)
  .filter((d) => Number(d.get("price")) <= 850)
  .map((d) => d.id);

// ingredients に "oats" を含む飲み物を逆引きする
const withOats = snap.subjects("ingredients", "oats").map((d) => d.id);
```

### 「YES / NO / まだわからない」の 3 値で判定する

| `status` | 意味 | 例 |
| --- | --- | --- |
| `"entailed"` | 確実に当てはまる（YES） | 材料を閉鎖済みで、すべて非乳製品 |
| `"refuted"` | 確実に当てはまらない（NO） | 牛乳が入っている（未閉鎖でも確定） |
| `"unknown"` | 規則でどちらも証明できない（未確定） | オーツ麦だけ登録済みで、まだ未閉鎖 |

バッジを表示するのは `"entailed"` のときだけにし、`"unknown"` なら確認を保留します。
複数概念から絞り込むときは `snap.match("latte", [DairyFree, Dairy] as const)` が便利です。

### 判定の理由・足りない事実・レポート・Mermaid 図を確認する

```ts
import { schemaToMermaid, snapshotToMermaid } from "onto-ts";

console.log(snap.explain("latte", DairyFree, { lang: "ja" }));
console.log(snap.explainNot("latte", DairyFree, { lang: "ja" }));
console.log(snap.explainMethod("latte", "allergyBadge"));
console.log(snap.evidence("latte", DairyFree).toMermaid({ lang: "ja" }));

// 規則のつながりや個体の判定結果を Mermaid 図（graph LR）で出力
console.log(schemaToMermaid(cafe, { concept: "DairyFree", lang: "ja" }));
console.log(snapshotToMermaid(snap, "latte", { concept: "DairyFree", lang: "ja" }));

// UI や LLM ツールにそのまま渡せる構造化レポート（出典・足りない事実つき）
const report = snap.report("latte", { concepts: ["DairyFree"], lang: "ja" });
const missing = snap.missingFacts("latte", "DairyFree", { lang: "ja" });
```

### 「もしこう変えたら？」を試す（`whatIf`）と差分比較（`diff`）

```ts
const trial = before.whatIf((copy) => {
  copy.get("latte").set("ingredients", ["milk"]);
});

if (trial.success && trial.diff) {
  console.log(trial.diff.get("latte")?.removedTypes);           // ["DairyFree"]
  console.log(trial.diff.get("latte")?.changedClassifications); // { DairyFree: ["entailed", "refuted"] }
} else {
  console.log(trial.explain());
}
```

変更案をそのまま採用して続きを編集したいときは、`trial.after.toWorld()` で新しい作業台を作れます。

---

## 5. ミスや矛盾を防ぐ仕組み

### 入力漏れチェック（`profile`）

`onto-ts` には次の **2種類のチェック** があります。

1. **概念ルール（`define`）**：論理的な分類や矛盾チェック（例：「乳製品不使用なのに牛乳が入っている」はエラー）
2. **入力プロファイル（`profile`）**：画面掲載前や保存前の「入力必須・文字数・範囲・閉鎖済み」チェック

```ts
import { profile } from "onto-ts";

const menuCheck = profile(cafe, (p) => {
  p.concept("Drink", (r) => {
    r.required("ingredients");    // 未入力・空配列を検出
    r.registered("ingredients");  // 未登録 ID への参照を検出
    r.closed("ingredients");      // 材料リストが未閉鎖なら検出
  });
});

const violations = menuCheck.validate(draft);
for (const v of violations) {
  console.log(`${v.subject} の ${v.property}: ${v.message}`);
}
```

### 失敗したら元に戻す安全な更新（`world.transaction`）

```ts
const tx = world.transaction({ validate: menuCheck }, (copy) => {
  copy.get("latte").assertType("DairyFree").set("ingredients", ["milk"]);
});

if (!tx.committed) {
  console.log(`更新を中止しました（矛盾: ${tx.conflicts.length} 件 / 違反: ${tx.violations.length} 件）`);
}
```

### データの矛盾を調べて、直し方の候補を見る

```ts
import { InconsistencyError } from "onto-ts";

world.get("latte").assertType("DairyFree").set("ingredients", ["milk"]);

try {
  world.reason();
} catch (err) {
  if (err instanceof InconsistencyError) {
    for (const c of err.conflicts) console.log(c.toText());
  }
}

// 「どこを取り消せば矛盾が直るか」の候補を自動で探す
const report = world.repairs();
for (const cand of report.candidates) {
  console.log(cand.explain());
}
// 選んだ修正案を安全に適用する:
// report.applyTo(world, report.candidates[0]!);
```

契約（`contract`）を満たす修正案を探す `world.repairsFor(contract)` もあります。

### ルール自体のバグをテストする

1. **データを入れる前にスキーマを検査する**
   ```ts
   cafe.unsatisfiableConcepts(); // 所属不能な概念（問題なければ []）
   cafe.redundantAxioms();       // 冗長な継承宣言
   lintSchema(cafe);             // 出典漏れ・未使用プロパティなどを警告
   ```
2. **業務ルールの自動テストを書く（`spec`）**
   ```ts
   import { spec } from "onto-ts";

   const res = spec(cafe, (s) => {
     s.scenario("材料が未閉鎖なら未確定", (sc) => {
       sc.world.individual("oats", { type: "Plant" });
       sc.world.individual("latte", { type: "Drink" }).set("ingredients", ["oats"]);
       sc.unknown("latte", "DairyFree");
     });

     s.scenario("材料を閉鎖すれば乳製品不使用になりバッジが使える", (sc) => {
       sc.world.individual("oats", { type: "Plant" });
       sc.world.individual("latte", { type: "Drink" })
         .set("ingredients", ["oats"])
         .closeProperty("ingredients");
       sc.entails("latte", "DairyFree");
       sc.respondsTo("latte", "allergyBadge", { providedBy: "DairyFree" });
     });
   });
   console.log(`OK: ${res.scenarios} シナリオ / ${res.assertions} 検査`);
   ```

---

## 6. 実務で役立つ応用機能（必要なときに読む）

- **型付き関数・テスト生成とオフライン Web ページ／Web Component 書き出し**：`npx onto-ts generate rules.md -o rules.ts`（または `generateModule` / `createChecker`）で、1 つの判定を型付き関数と `node:test` ファイルとして書き出せます（CI では `--check` で再生成忘れを検出可能）。また `generateHTML` / `generateWebComponent` や `onto-ts generate -o page.html` / `--element` を使えば、判定フォームや決定表をオフラインで動く単一 HTML ページや埋め込み用 Web Component（`.js`）として出力できます。詳しくは [CLIと判定の確認](guides/decision-support.md)。
- **判定フォーム・決定表・計算式・改定 CI**：[CLIと判定の確認](guides/decision-support.md) では、アプリの入力マッピングと回答の保存・再開（`schema.form` / `schema.mapping`）、複数明細、優先度・例外・診断付きの決定表（`compileDecisionTable`）、計算式と派生事実（`snap.calculate` / `snap.derive`）、Markdown/HTML 判定レポート（`renderDecisionReport`）、組み合わせ・MC/DC テスト、定義ファイルの結合（`composeOntologies`）、CI での互換性・根拠比較（`checkOntologyRevision`）を扱います。
- **Web エディタ（`onto-ts-studio` / `onto-ts Studio`）・AI/MCP プラグイン・CLI（`npx onto-ts`）**：`npx onto-ts-studio`（または `npm run editor`）で起動し、フォルダ単位のワークスペース・ファイル別の変更 **履歴**・任意の **AI** アシスタント／音声／CLI プラグイン・読み取り専用の **MCP** 共有を使いながら、図解（**全体図**・**← 戻る**・列挙 `oneOf` の編集）・テストカード・判定フォーム・決定表・**Webページ**（オフライン HTML / Web Component）書き出しをブラウザ上で編集・確認できます（モデル非依存の共通ツールは `onto-ts/ai` から利用可能）。CLI からは `validate` / `lint` / `test --coverage` / `boundaries` / `combinations` / `compare` / `form` / `table` / `calculate` / `derive` / `compose` / `report` / `generate` / `ci` / `types` / `question` / `audit` / `aggregate` / `reason` / `diff` / `facts-schema` / `counterfactuals` / `verify` を実行できます。詳しくは [Studio マニュアル](STUDIO.md) と [CLIと判定の確認](guides/decision-support.md)。
- **選言のケース分割・二重否定・恒真条件の推論**：`A or B` のどちらか未確定でも全ケースで共通に成り立つ結論の導出、二重否定（`not (not A)`）や常に成り立つ条件（`A or not A`）の判定、単一値（`functional`）プロパティで両立できない要件の不整合検出に対応しています。詳しくは [概念の条件と推論規則](guides/reasoning.md)。
- **判定支援・質問選択・反実仮想・監査・集計**：入力フォーム用 JSON Schema 生成（`factsJSONSchema`）、参照先をたどる不足事実（`missingFacts(..., { recursive: true })`）、次に聞くべき質問の選択（`snap.nextQuestion` / `answerQuestion`）、判定を変える最小変更の探索（`snap.counterfactuals`）、整数値の集計（`snap.aggregate`）、監査記録の作成と再判定（`snap.audit` / `replayAudit`）。
- **適用日ごとのスキーマ管理（`schemaTimeline`）**：`validFrom` / `validUntil` 付きで複数リビジョンのスキーマを登録し、指定日時のルールでの評価や改定前後の判定差分（`changedDecisionIds`）を比較できます。
- **テストスイート・境界値生成・型定義生成**：カバレッジ付きテスト実行（`evaluateOntologySuite`）、整数・日付の境界値ケース生成（`generateBoundaryTests`）、独立した TypeScript 型定義の生成（`generateTypes`）。
- **JSON-LD 保存・AI 下書き・OKF バンドル**：OWL 規則をオフライン JSON-LD（`schemaToJSONLD` / `schemaFromJSONLD`）として保存し、補足コメント（`s.comment` / `c.comment`）やテスト用事実・期待値（`ontologyDocument(..., { facts })` / `evaluateOntologyTest`）をまとめて扱えます。詳しくは [JSON・LLM・OKF 連携](guides/json-and-llm.md)。
- **有効期間付きの事実と日時指定の判定（`world.timeline()`）**：期間付きで事実を登録し、`timeline.reason({ at })` や `timeline.intervals(...)` で任意の日時・区間を調べられます。
- **期待する推論結果の「契約」（`contract`）**：`transaction`・`merge`・`repairsFor`・`SchemaDiff#preview`・`Timeline#validate` で使い回せます。
- **ルールの分割と再利用（`fragment` / `import`）**：ドメインごとにルールを別ファイルに分けて合成できます。
- **データの保存・差分・三方向マージ**：`toJSON()` / `save()`、軽量な `factDiff`（適用・`reverse` 取り消し）、`base.merge(local, remote)`。
- **出典の記録と監査（`world.source` / `retractSource`）**：判定の根拠となった出典（`evidence.sources` / `essentialSources`）をたどり、特定出典の事実をまとめて撤回できます。
- **列挙・用語集・カテゴリ階層の管理（`oneOf` / `vocabulary`）**：固定の選択肢を並べる `c.oneOf([...])`、SKOS 語彙・コード検索・別名検索（`lookup`）・非推奨語の自動移行（`withTermReplacements`）、および語彙プロパティの閉鎖と相異宣言（`v.distinct()`）。
- **外部ツール連携・HermiT 検証**：HermiT による未確定判定の独立検証（`onto-ts/hermit`）、Mermaid 図（`schemaToMermaid` / `snapshotToMermaid` / `evidence.toMermaid()` / `taxonomyToMermaid()`）、OWL Turtle 入出力（`rdfs:comment`・`owl:withRestrictions` 保持）、SHACL 出力（`profile.toShacl()`）、SPARQL クエリ（`snap.sparql`）。

---

## 7. つまずきやすいポイント Q&A

### Q1. 条件を満たしているはずなのに、期待した概念に分類されません

まずは `console.log(snap.explainNot(id, concept))` や `snap.missingFacts(id, concept)` を実行してみてください。よくある原因は次の 3 つです。

1. **`closeProperty` を呼んでいない**（`allValuesFrom` / `maxCardinality` は閉鎖が必要）
2. **「〜ではない」と証明する根拠が足りない**（`disjointWith` または `assertNotType` が必要）
3. **2 つのデータが別物だと証明できていない**（`minCardinality` では排他型または `world.assertDifferent(a, b)` が必要）

### Q2. 同じ名前のメソッドが 2 つの概念に定義されていたらどうなりますか？

既定では決定的な順序で 1 つを選びますが、競合の検出やエラー化もできます。

```ts
snap.methodConflicts("order");            // 競合を一覧で確認
world.reason({ strictMethods: true });    // MethodConflictError を送出
```

優先順位を決めたいときは、両方を継承する子概念を作ってメソッドを上書き定義します。

### Q3. `world` のデータを書き換えたのに、前の変数の結果が変わりません

`Snapshot` は **不変（書き換わらない）** です。データを変更したらもう一度 `world.reason()` を呼んでください。前回のスナップショットを渡す `world.reason({ previous: before })` を使うと、影響のない型と証明を再利用する差分推論を行います（`snap.incremental` と `snap.recomputedIds` で確認できます）。

### Q4. `define` と `profile` はどう使い分けるのがいいですか？

- **データの意味や自動分類、絶対に起きてはいけない矛盾** → `define`（概念ルール）
- **フォームの必須入力、文字数・正規表現チェック、公開前のチェックリスト** → `profile`（入力検証）

### Q5. ブラウザでも動きますか？

はい。`onto-ts-core` はランタイム依存ゼロで Node.js 組み込みモジュールを静的 import しないため、そのままブラウザで動きます。保存・読み込みには `toJSON()` / `worldFromJSON()` を使ってください（ファイルパスの `save` / `load*` だけ Node.js 専用です）。

---

## 次のステップ

すべての機能と詳細な仕様については、[目的別ガイド](README.md#目的別ガイド) と [公開 API 一覧](API.md) をご覧ください。
