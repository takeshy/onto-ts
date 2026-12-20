# CLIと判定の確認

[送料無料のサンプル](../examples/shipping.md) には、5,000円以上という条件と3件のテストが入っています。4,200円は対象外、5,000円は対象、金額が未入力の注文は未確定になります。

## CLI

リポジトリで試す場合は最初に `npm run build` を実行します。最後の `verify` だけは JDK 17 と Maven が必要です。

```bash
npx onto-ts validate examples/shipping.md
npx onto-ts lint examples/shipping.md
npx onto-ts test examples/shipping.md --coverage
npx onto-ts boundaries examples/shipping.md --concept FreeShipping > cases.json
npx onto-ts test examples/shipping.md cases.json
npx onto-ts types examples/shipping.md > shipping.ts
npx onto-ts question examples/shipping.md --id pending --concept FreeShipping --lang ja
npx onto-ts audit examples/shipping.md --id exact --concept FreeShipping > audit.json
npx onto-ts aggregate examples/shipping.md --id exact --op sum --property total --range '{"gte":5000}'
npx onto-ts editor --port 4317
npx onto-ts reason examples/shipping.md --id pending --concept FreeShipping --recursive --lang ja
npx onto-ts facts-schema examples/shipping.md --concept Order
npx onto-ts counterfactuals examples/shipping.md --id order --concept FreeShipping
npx onto-ts diff before.md after.md facts.json
npx onto-ts verify examples/shipping.md --id pending --concept FreeShipping
```

- 定義には Markdown、JSON-LD、`onto-schema/1` の下書き JSON が使えます。ファイル名の `-` は標準入力です。
- `test` は Markdown 内の `individuals` を含むすべての json ブロックを独立に実行します。別ファイルで1件の JSON または配列も渡せます。各ケースに1件以上の `expected` が必要です。期待値は推論には使いません。
- 1つの世界を扱うコマンドは、事実の JSON ファイルを省略すると最初のテストブロックを使います。`diff` は旧定義の事実で移行を試し、データがなければ定義だけを比較します。
- `types` は TypeScript、`editor` は起動 URL、その他のコマンドは JSON を出力します。終了コードは成功が 0、検証・照合の失敗や不整合が 1、引数やファイルの誤り、外部ツールの実行失敗などが 2 です。`lint` は警告だけなら成功します。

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

## エディタとテスト

リポジトリでは `npm run editor` でビルドして起動できます。既定は英語表示ですが、ヘッダーの **EN / 日本語** ボタン（または `?lang=ja`）で日本語に切り替えられます。表示されたローカル URL を開くと「図解」タブに送料無料の例が表示されます。「Order total ≥ 5000」をクリックし、下限の値を 4000 にして「適用」すると、4,200円の注文で期待値との不一致が分かります。未確定の行では、金額を入力して元のテストを変更せずに試算できます。

![onto-ts Studio の図解画面](../docs/images/studio-diagram-ja.png)

- 概念を展開すると、条件、必要条件、排他関係、プロパティを枝ごとに確認できます。矢印で参照先に移動し、上部の選択欄で全体表示に戻れます。
- 概念名の横の鉛筆で表示名やコメントを編集できます。「＋ 追加」で条件やプロパティを追加し、条件の枝をクリックすると値、比較方法、参照先などを変更できます。共有プロパティの編集はそのプロパティを使う全概念に反映されます。プロパティの枝を削除すると、その概念との関連だけが外れます。
- 「適用」すると定義を検証し、ルール定義の JSON とテスト結果を更新します。図解の変更は最大50操作まで取り消し・やり直しができます。ルール定義の JSON を直接変更して図解に戻ったときと、別のファイルを開いたときに履歴がリセットされます。

### テストデータの一覧

「テストデータ」タブでは個体ごとに種類、入力値、期待値と実際の判定を確認できます。数値の 0、真偽値の「いいえ」、未入力は区別されます。期待値と異なる行には「不一致」と表示されます。行を選ぶと判定根拠を確認でき、テスト結果側からも対応するケース・個体に移動できます。

![onto-ts Studio のテストデータ画面](../docs/images/studio-tests-ja.png)

- 「編集」で種類、入力値、期待値を変更して「適用」します。例として `pending` の合計金額を 5000 にすると判定は成立に変わります。期待値は未確定のままなので不一致になります。期待値の変更は仕様に照らして行ってください。
- 「＋ 個体を追加」は同じケースに個体を登録します。「＋ ケース」は独立した事実の組を作ります。複製ボタンを使えば元のケースを残して比較できます。カードでの変更は下部の矢印で取り消し・やり直しができます。
- 「JSON」で従来のテキスト編集に切り替わります。「一覧」でカードに戻れます。否定、一覧の確定、同一・別個体の指定や出典の編集には JSON を使います。カードで入力値や種類を変更・削除すると、該当する事実に付いていた出典は解除されます。

### ファイルの読み書き

「開く」で Markdown、JSON-LD、下書き JSON を読み込めます。ファイルの内容はブラウザ内で処理します。編集内容は自動保存されません。「Markdown 保存」で新しいファイルをダウンロードしてください。既存の Markdown は定義と事実のブロックを更新し、説明文や他のコード例は残します。表題などの本文と frontmatter は元のままです。

### テストの生成と網羅状況

- `evaluateOntologySuite(schema, markdown, { coverage: true })` の `checks` と `errors` はケース番号付きです。概念は期待値が指定されたもの、ルールはその概念の直下の条件のうち、真偽が確定したものを網羅として数えます。`untested` は未確認の項目、`ruleOutcomes` は条件ごとの観測結果です。
- `generateBoundaryTests(schema, { concept: "FreeShipping" })` は整数と日付の境界の前後と境界上を生成します。例では 4999、5000、5001 の3件です。期待値は現在の実行結果なので、採用前に仕様と照合してください。他の条件が必要なときは `facts` と `individual` で元のデータと対象を指定します。矛盾したケースは除きます。
- `generateTypes(schema)` は `Facts`、`IndividualFacts`、`Values`、`OntologyTest` などを定義する TypeScript コードを返します。`--concept` または `{ concept }` で項目を限定できます。整数や日付の妥当性は実行時にも検証してください。

## 入力の出典・質問・監査

送料無料の定義を `schema` として次のように使います。

```ts
import { answerQuestion, replayAudit, worldFromFacts } from "onto-ts";

const facts = {
  sources: { receipt: { name: "Receipt 123" } },
  individuals: {
    exact: { types: ["Order"], values: { total: 5000 }, valueSources: { total: ["receipt"] } },
    pending: { types: ["Order"] }
  }
};
const snap = worldFromFacts(schema, facts).reason();
const opts = { concepts: ["FreeShipping"], lang: "ja" };
const q = snap.nextQuestion("pending", opts);
if (q) {
  const answered = answerQuestion(snap, q, 5000, "receipt");
  console.log(answered.status("pending", "FreeShipping")); // entailed
  console.log(answered.nextQuestion("pending", opts)); // null
}
const record = snap.audit({ ...opts, at: "2026-03-01", individuals: ["exact"] });
console.log(record.reports[0]?.concepts[0]?.factSources);
console.log(replayAudit(schema, record).matched); // true
```

`sources` で登録した ID を `typeSources`、`notTypeSources`、`valueSources`、`notValueSources`、`closedSources` で指定します。複数値の場合は同じプロパティの全値に付きます。個別に付ける場合は Record の API を使います。レポートの `factSources` は入力の出典、`citations` はルールの出典です。

`snap.questions(id, opts)` は複数の未確定の判定に共通する質問を優先し、参照先もたどります。`rules` にしきい値などの条件が入ります。質問が残っていなければ `nextQuestion` は `null` です。保留するには `skip: [q]` を指定します。対象の概念が未確定でも、推論の限界などで質問を作れない場合があります。

監査記録は対象を絞っても再現のために世界全体の入力と出典を含みます。保管・共有先に注意してください。`replayAudit` は同じスキーマで判定結果を照合します。文書の署名や改ざん検知は行いません。

## 適用日によるルールの切り替え

同じ名前空間の2版で同じ事実を比較します。適用開始日は含み、終了日は含みません。`validUntil` の省略時は次の開始日が区切りです。重複した期間や該当する版のない日付はエラーです。日付のみの指定は UTC です。日時の文字列には `Z` かオフセットが必要です。

```ts
import { schemaTimeline } from "onto-ts";

const revisions = schemaTimeline()
  .register(schema2025, { validFrom: "2025-01-01" })
  .register(schema2026, { validFrom: "2026-01-01" });
const result = revisions.evaluate(facts, { at: "2025-06-01" });
const review = revisions.diff(facts, { from: "2025-12-31", to: "2026-01-01" });
if (review.success) console.log(review.diff?.changedDecisionIds);
else console.log(review.issues, review.conflicts);
```

`changedDecisionIds` は共通の概念で判定が変わった個体、`changedIds` は根拠だけが変わった個体も含みます。`schemaAt(at)` で定義を取得し、`audit(facts, { at })` でその時点のルールによる記録を作れます。

## 集計条件

以下は、注文の `items` で明細を参照し、各明細が単一の整数 `price` を持つ例です。集計はアプリケーション側で評価し、OWL の判定を変更しません。

```ts
const result = snapshot.aggregate("cart", {
  via: "items", property: "price", op: "sum", range: { gte: 5000 }
});
console.log(result.status, result.value, result.inputs, result.missing);
```

`op` は `sum`、`average`、`min`、`max` から選べます。`via` を省略すると自身の値が対象です。同一と判明した参照先と各個体内の同じ値は重複して数えません。同じ金額の複数行を数える場合は別の明細個体にしてください。明細一覧を `closed: ["items"]` で閉じ、金額を単一値にします。複数値や一覧がすべて揃っていると確認できるときは `complete: true` も使えます。金額が欠けた場合は `unknown` です。確定した空の明細一覧では合計は 0、他の集計は未確定です。
