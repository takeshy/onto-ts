# jp-tax-okf のオントロジーを使う

[takeshy/jp-tax-okf](https://github.com/takeshy/jp-tax-okf) は、日本の個人事業向け所得税ルール（減価償却・必要経費・家事按分・青色申告特別控除）を条文出典つきで収録した [OKF (Open Knowledge Format)](https://github.com/open-knowledge-format/open-knowledge-format) バンドルです。  
収録されている `ontologies/*.md` はそのまま `onto-ts` で読み込んで推論・テスト・可視化できます。

> **注意**: `jp-tax-okf` は見本であり、税理士等の専門家による確認は受けていません。申告の判断に使う前に必ず条文および専門家で確認してください。

## 収録されている 4 つのオントロジー

| ファイル | 対象分野 |
| --- | --- |
| [`ontologies/asset.md`](https://github.com/takeshy/jp-tax-okf/blob/main/ontologies/asset.md) | 減価償却・少額資産（少額・一括・通常・中小特例 2026 年改正前後） |
| [`ontologies/blue-return.md`](https://github.com/takeshy/jp-tax-okf/blob/main/ontologies/blue-return.md) | 青色申告特別控除（2026 年分・2027 年分改正） |
| [`ontologies/expense.md`](https://github.com/takeshy/jp-tax-okf/blob/main/ontologies/expense.md) | 必要経費（債務確定・不算入項目） |
| [`ontologies/shared-expense.md`](https://github.com/takeshy/jp-tax-okf/blob/main/ontologies/shared-expense.md) | 家事関連費・家事按分 |

---

## 1. onto-ts Studio（Web エディタ）で開く

1. `jp-tax-okf` から `ontologies/asset.md` をダウンロード（またはクローン）します。
2. `onto-ts` のルートで Studio を起動します。

```bash
npm run editor
```

3. ブラウザで開いた画面の **開く** ボタンから `ontologies/asset.md` を選択します。

![jp-tax-okf/ontologies/asset.md を読み込んだ onto-ts Studio](../docs/images/jp-tax-studio-diagram-ja.png)

- **図解** タブで 6 つの概念（`少額資産等の全額経費算入`、`一括償却の候補`、`中小事業者の特例の候補（2026-04-01〜2029-03-31 取得）` 等）の条件ツリーを確認・仮編集できます。
- 右側の **テスト結果** では、ノートに保存された 16 ケース・80 項目の検証（`80 / 80`）と **ルール網羅 (`29 / 29`)**・**条件網羅**・**MC/DC** を即座に確認できます。
- **判定フォーム** を押すと、分かっている項目だけを入力してリアルタイムに判定結果と条文出典を確認できます。

---

## 2. TypeScript から判定・不足事実・条文出典を取得する

`validateOntology()` で Markdown ノートからスキーマを読み込み、`worldFromFacts()` → `reason()` → `snap.report()` で判定します。

次の例では、2026-04-01 に取得した 150,000 円の業務用 PC について、改正後の中小特例（`ChushoTokureiOption`）を従業員数ごとに判定します。

```ts
import { readFileSync } from "node:fs";
import { validateOntology, worldFromFacts } from "onto-ts";

const md = readFileSync("path/to/jp-tax-okf/ontologies/asset.md", "utf8");
const checked = validateOntology(md, { lang: "ja" });
if (!checked.ok) {
  throw new Error(checked.issues.map(i => `${i.path}: ${i.message}`).join("\n"));
}
const { schema } = checked;

const base = {
  acquisition_cost: 150000,
  acquired_on: "2026-04-01",
  lease_asset: false,
  useful_life_under_1_year: false,
  lent_not_main_business: false,
  blue_return: true,
  within_annual_cap: true,
};

for (const employees of [undefined, 400, 401]) {
  const values = employees === undefined ? base : { ...base, employees };
  const snap = worldFromFacts(schema, {
    individuals: { pc: { types: ["Asset"], values } },
  }).reason();

  const concept = snap.report("pc", {
    concepts: ["ChushoTokureiOption"],
    lang: "ja",
  }).concepts[0];

  console.log({
    employees,
    status: concept.status,
    missing: concept.missing?.map(m => m.message),
    citations: concept.citations.map(c => c.title),
  });
}
```

### 実行結果のポイント

| `employees` | `status` | 返却される内容 |
| --- | --- | --- |
| 未指定 (`undefined`) | `unknown` | `missing`: `":employees に「0 以上かつ400 以下」を満たす値が確認されていません。"` |
| `400` | `entailed` | `citations`: 租税特別措置法 第28条の2、同施行令 第18条の5、令和8年改正附則 等 |
| `401` | `refuted` | 従業員数 400 人以下の上限を超過したため不成立（出典つき） |

---

## 3. CLI で検証・テスト・レポート出力する

`onto-ts` の CLI からも `jp-tax-okf` のノートを直接検証・テストできます。

```bash
# 構文・スキーマの検証
npx onto-ts validate path/to/jp-tax-okf/ontologies/asset.md --lang ja

# ノート内の全テストケース（16 ケース・80 項目）と網羅率を実行
npx onto-ts test path/to/jp-tax-okf/ontologies/asset.md --coverage --lang ja

# 任意の事実 JSON に対して Markdown 形式の判定レポートを出力
npx onto-ts report path/to/jp-tax-okf/ontologies/asset.md facts.json --id pc --format markdown --lang ja
```
