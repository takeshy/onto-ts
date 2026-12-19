# CLIと判定の確認

[送料無料のサンプル](../examples/shipping.md) には、5,000円以上という条件と3件のテストが入っています。4,200円は対象外、5,000円は対象、金額が未入力の注文は未確定になります。

## CLI

リポジトリで試す場合は最初に `npm run build` を実行します。最後の `verify` だけは JDK 17 と Maven が必要です。

```bash
npx onto-ts validate examples/shipping.md
npx onto-ts lint examples/shipping.md
npx onto-ts test examples/shipping.md
npx onto-ts reason examples/shipping.md --id pending --concept FreeShipping --recursive --lang ja
npx onto-ts facts-schema examples/shipping.md --concept Order
npx onto-ts counterfactuals examples/shipping.md --id order --concept FreeShipping
npx onto-ts diff before.md after.md facts.json
npx onto-ts verify examples/shipping.md --id pending --concept FreeShipping
```

- 定義には Markdown、JSON-LD、`onto-schema/1` の下書き JSON が使えます。ファイル名の `-` は標準入力です。
- `test`、`reason`、`counterfactuals`、`verify` は定義ファイルの後に事実の JSON ファイルを指定できます。省略すると Markdown 内の最初のテストブロックを使います。`expected` は判定の入力から除きます。
- `test` には1件以上の期待値が必要です。`diff` は旧定義のテストデータまたは指定した事実で移行を試し、データがなければ定義だけを比較します。
- 標準出力は JSON です。終了コードは成功が 0、検証・照合の失敗や不整合が 1、引数やファイルの誤り、外部ツールの実行失敗などが 2 です。`lint` は警告だけなら成功します。

## 入力項目と判定を変える条件

サンプルと同じ `schema` と `world` を使う例です。

```ts
import { factsJSONSchema } from "onto-ts";

const form = factsJSONSchema(schema, { concept: "Order" });
const before = world.reason();
const questions = before.missingFacts("pending", "FreeShipping", { recursive: true, lang: "ja" });
const report = before.counterfactuals("order", "FreeShipping", { target: "entailed" });
console.log(report.candidates[0]?.changes);
// [{ individual: "order", property: "total", current: 4200, suggested: 5000, difference: 800 }]

world.get("order").set("total", 5000);
const after = world.reason({ previous: before });
console.log(before.diff(after).explain({ lang: "ja" }));
```

`factsJSONSchema(schema)` は `worldFromFacts` 向けの JSON Schema 2020-12 を返します。型、ラベル、語彙の選択肢、配列、否定、閉鎖、同一性と相異性を扱います。`concept` を指定すると各個体で入力できるプロパティをその概念と親概念の項目に絞ります。異なる種類の個体をまとめて渡す場合は省略します。所属条件に使う項目も、事実が不明なら省略できます。論理的な矛盾の検査には別途 `evaluateFacts` を使います。

`recursive: true` を指定すると `missingFacts`、`report`、`evaluateFacts` が登録済みの参照先をたどります。たとえば資産の所有者 `me` の従業員数が不明なら `individual: "me"`、`path: ["owner", "employees"]` が返ります。存在条件に候補が複数あれば `choice.options` に分けます。循環を検出し、`maxDepth` は再帰時の既定が 8、指定範囲は 1〜64 です。未確定の理由には推論規則の限界も含まれます。不足項目は確認の候補として扱ってください。

`counterfactuals` は単一値の変更をコピー上で試し、実際に `target`（既定 `entailed`、または `refuted`）に到達した組だけを返します。整数と日付の境界、真偽値、`hasValue`、語彙、既知の参照先を探索します。文字列などは `inputs: [{ individual, property, suggested }]` で候補を追加できます。`difference` は整数の差または日数です。配列の置き換えや新規個体の生成は扱いません。既定は `maxChanges: 2`、`maxTrials: 100`、`limit: 10` です。`truncated` は試行数や件数による打ち切りを示します。候補が空でも変更不能とは限りません。

## 差分推論と変更の影響

`world.reason({ previous })` は同じスキーマのスナップショットを受け取ります。変更前後の参照、否定、相異性から影響する個体をたどり、無関係な個体の型と証明を再利用します。関係と整合性は全体で確認します。キー、同一性、固定の参照先、出典登録の変更などで安全に分離できなければ全件を推論します。`incremental` と `recomputedIds` で再利用の有無と再分類対象を確認できます。

`before.diff(after).get(id)` には `changedProperties`、`changedInferredProperties`、`changedFactSources`、`changedTypeSources`、`changedMethodSources`、`addedMethods`、`removedMethods`、`changedMethodOwners` が含まれます。スキーマ変更時は `schema.diff(next).preview(before).diff` を使います。

`world.repairs({ baseline: before })` の各候補は `affectedIds` と型・メソッドの増減を返します。`protectSources` は一覧の閉鎖を裏付ける出典にも適用します。`repairsFor` で撤回を許す操作を `retract` に列挙できます。`retract: []` は追加だけを許可します。`diagnostics.inferenceCounts` は全件・差分・失敗の試行数です。

## HermiTによる照合

```ts
import { verifyUnknown } from "onto-ts/hermit";

const verdict = verifyUnknown(snapshot, "pending", "FreeShipping");
// "both_possible" | "entailed" | "refuted" | "inconsistent"
```

Node.js 専用です。`java` と `mvn` を PATH に置きます。初回は Maven が依存関係を取得します。照合は同期実行で、通常の推論に Java は不要です。`verifyUnknown` は未確定の組だけを受け付けます。`checkWithHermit([{ world, individual, concept }])` は既知の組を含めて一括照合できます。

定義と明示事実、閉鎖を OWL に変換し、所属・非所属の各仮定を調べます。`both_possible` は両方の仮定が整合する場合です。`entailed` と `refuted` は OWL 上で結論が出た場合、`inconsistent` は元の定義と事実が矛盾する場合です。日付と SKOS 語彙のプロパティを含む定義はこの照合では扱いません。実行失敗は例外になります。

開発時は次のコマンドで再現できます。生成テストで相違があれば、`--shrink` は同じ相違を保つ範囲で式と事実を減らし、再実行用 JSON を標準出力に書きます。

```bash
npm run test:hermit
npm run test:hermit:generated -- --seed 1729 --count 64
npm run test:hermit:generated -- --seed 1775 --count 1 --shrink
npm run test:hermit:generated -- --replay case.json
```
