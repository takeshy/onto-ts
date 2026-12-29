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
npx onto-ts types examples/shipping.md > shipping-types.ts
npx onto-ts generate examples/shipping.md -o shipping.ts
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
- `types` と `-o` なしの `generate` は TypeScript、`editor` は起動 URL、その他のコマンドは JSON を出力します。終了コードは成功が 0、検証・照合の失敗や不整合が 1、引数やファイルの誤り、外部ツールの実行失敗などが 2 です。`lint` は警告だけなら成功します。

## 判定を型付き関数としてアプリに組み込む

`generate` は、1つのオントロジーファイルから、定義・入力型・判定関数を含む TypeScript を書き出します。アプリ側は `npm install onto-ts-core` だけで使え、オントロジーの知識は要りません。

```bash
npx onto-ts generate examples/shipping.md -o src/rules/shipping.ts
npx onto-ts generate examples/shipping.md -o src/rules/shipping.ts --check   # CI 用
```

```ts
import { checkFreeShipping } from "./rules/shipping.ts";

const result = checkFreeShipping({ total: 4200 });
switch (result.status) {
  case "entailed": applyFreeShipping(); break;
  case "refuted": chargeShipping(); break;
  case "unknown": askFor(result.missing); break; // 例: ["total"]
  case "invalid":
  case "inconsistent": throw new Error(result.explanation);
}
```

- 結果には常に `status`、`explanation`、`missing`、`citations` が入ります。不正な入力は `issues` 付きの `invalid`、矛盾は `inconsistent` として返し、例外は投げません。どの入力でも決まらない場合、`unknown` でも `missing` は空になります。
- `FreeShipping` からは `checkFreeShipping` が作られ、規則を持たない最も近い親（`Order`）が入力の型になります。変えるときは `--function`、`--concept`、`--subject` を指定します。規則を持つ概念が複数ある場合、`--concept` は必須です。
- ファイル内のテスト（または別の `[tests]` ファイル）を先に実行し、1件でも失敗すれば何も書き出しません。`shipping.test.ts` には、同じテストを `node:test` 形式で、**元の期待値のまま**書き出します。関数の入力だけでは再現できないテストはスキップとして残し、`skipped` に理由を示します。テストが不要なら `--no-tests` を付けます。
- 出力先は `.ts` または `.mts` です。生成時に必要なフォルダも作成します。生成ヘッダーのないファイルは上書きしません。
- `--check` は何も書き込まず、生成物が元の定義と違えば終了コード 1 を返します。判定対象のテストがすべてなくなると、古い生成テストも検出します。通常の再生成ではそのファイルを削除し、`removed` に表示します。`--no-tests` を付けるとテストファイルの比較・更新・削除を行いません。
- 判定対象には規則が必要です。入力対象がすでに判定対象に含まれる場合や、`oneOf` で個体を限定している場合は生成できません。個体 ID が必要な場合は `worldFromFacts()` を使ってください。
- 入力は平らな項目だけです。注文明細のように関連する対象を使う規則はエラーになるので、`schema.form()` を使ってください。決定表も含まれず、その旨を警告します。
- 参照や語彙の一覧には `"@closed/<名前>"` という入力が付きます。一覧がそれで全部のときだけ `true` にします。`"@type/<名前>"` は、入力が別の概念に当てはまるかどうかです。
- テストは `.ts` 付きでモジュールを読み込み、Node.js 22.18 以降でそのまま動きます。`tsc` で型検査するときは `allowImportingTsExtensions` を有効にしてください。
- TypeScript からは `generateModule(schema, { tests, source })` を使います。`createChecker(definition, { concept, subject })` なら、コードを生成せずに同じ関数を得られます。

## 判定フォームを単一HTMLで書き出す

```bash
npx onto-ts generate examples/shipping.md -o shipping.html --lang ja --title "送料無料の判定"
npx onto-ts generate examples/order-lines.md --concept Pair -o pair.html --lang ja
npx onto-ts generate examples/purchase-policy.md --table examples/purchase-table.json -o purchase.html --lang ja
```

ブラウザで `pair.html` を開き、数量を入れ、**＋ 行を追加** でもう1行入力します。明細がすべて揃ったときだけ一覧の確認欄で「はい」を選ぶと、ちょうど2行あることが確定します。空の行は数えません。単一項目のフォームでは入力済みの値と判定に必要な項目を表示します。**すべての項目を表示** でほかの項目も確認できます。

`purchase.html` で `special` を「はい」にすると、優先度の高い `personal` が確認待ちになります。`personal` が「いいえ」なら `Special` 行を採用して `manager`、「はい」なら `Personal` 行を採用して対象外になります。同じ最高優先度で結果が異なる場合は競合、すべての行が不一致なら一致なしと表示します。

- Markdown に埋め込まれた決定表は自動で使われます。別ファイルの表を使う場合は `--table`、API では `generateHTML(schema, { table, lang: "ja" })` に表のオブジェクトを渡します。入力対象は表の `subject` です。`--no-diagram` で表の表示を隠しても優先度と除外は適用されます。
- 個別の概念を判定する場合は `--concept`、入力対象を指定する場合は `--subject` を使います。`--concept` と `--table` は併用できません。
- `--description` と `--theme "#11685e"` で説明文と色を指定できます。`--no-explanation`、`--no-citations`、`--no-diagram`、`--no-print` で理由と変更例、出典、図解、印刷ボタンを個別に非表示にできます。
- テストが失敗した場合は書き出しません。`--check` では同じ引数から再生成した内容を既存ファイルと比較し、差があれば終了コード 1 を返します。

```ts
import { generateHTML } from "onto-ts-core";

const html = generateHTML(schema, {
  concept: "FreeShipping", subject: "Order", lang: "ja", title: "送料無料の判定",
  description: "注文金額を入力してください。", theme: "#11685e",
  explanation: true, citations: true, diagram: true, print: true,
});
```

任意の `tests` にテストを渡すと出力前に検査します。HTMLには全定義・出典・推論エンジンが入り、テストの入力と期待値は入りません。非表示設定でも元の定義は読めます。回答はブラウザ内で処理され、出典リンクを開くと外部サイトへ移動します。承認や決済では管理下のサーバーで再判定してください。

### 1つの入力で複数の判定を確認する

同時に成立し得る判定を並べるには、Studio の **Webページ → 判定対象 → 複数の判定** で2つ以上選びます。CLI では `--concept` を繰り返します。次の例は動作確認用のサンプルです。

```sh
npx onto-ts generate test/fixtures/shori-kubun.json --lang ja --subject Asset \
  --concept ShogakuAsset --concept IkkatsuOption --concept ChushoTokureiOption \
  --rule-version "デモ 1.0" --revision-date 2026-12-01 -o pc.html
```

各判定に成立・不成立・未確定のいずれかと、項目名を使った理由や不足項目が表示されます。優先度で結果を選ぶ決定表とは併用できません。入力対象を自動選択できないときは、共通の対象を `--subject` で指定してください。

HTML と Web Component の冒頭には規程の版と改定日が表示されます。版の指定がなければ定義の `version`、それもなければ定義と決定表から作るルールIDを表示します。改定日が不明なら省略してください。代わりに出力日を表示します。`--check` は自動で付けた出力日の差だけを無視します。配布済みファイルの自動更新や最新版の確認は行いません。

Core の `generateHTML` と `generateWebComponent` には `concepts: ["IkkatsuOption", "ChushoTokureiOption"]`、`ruleVersion`、`revisionDate` を指定できます。複数判定の Web Component は `decision` イベントの `detail.status` が `"multiple"` になり、`detail.results` 配列の各要素に `concept`、`label`、`status`、`missing` が入ります。入力エラーと矛盾は従来どおり全体の `invalid`・`inconsistent` で扱います。

## 既存のページに判定フォームを埋め込む

Studio の **Webページ → 出力形式 → Web Component (.js)** でタグ名を指定し、**JSを保存** を押します。CLI では次のコマンドで生成できます。

```bash
npx onto-ts generate examples/shipping.md -o shipping.js --element onto-shipping --lang ja
npx onto-ts generate examples/purchase-policy.md --table examples/purchase-table.json -o purchase.js --element onto-purchase --lang ja
```

```html
<script src="./shipping.js"></script>
<onto-shipping></onto-shipping>
<script>
  const shipping = document.querySelector("onto-shipping");
  shipping.addEventListener("decision", ({ detail }) => {
    console.log(detail.status, detail.outcome, detail.missing);
  });
  shipping.value = { total: 5000 };
</script>
```

各 JS を1回読み込み、必要な場所に同じタグを複数配置できます。異なる定義には別々のタグ名を使います。Shadow DOM 内にフォームを作り、入力・判定・リセットは各要素で独立します。ホストページから回答を読めるため、信頼できるページに配置してください。JS には全定義と出典が含まれます。

- `.value` は回答全体を読み書きします。省略した項目と `null` は未回答です。未知のキーや型違いの代入では例外が発生し、前の回答が残ります。入力中の値が正しくない項目は、読み取り結果に含まれません。`.reset()` は追加した明細行も消去します。
- `decision` は接続時、入力時、代入時、リセット時に発生し、親要素にも伝わります。`detail` の型は `DecisionDetail` です。通常判定の `status` は `entailed`、`refuted`、`unknown`、決定表では `decided`、`unknown`、`notApplicable`、`conflict`、`noMatch` です。どちらでも入力エラーは `invalid`、矛盾は `inconsistent` です。
- `missing` は不足項目のキーです。`outcome` は決定表で確定した結果、それ以外は `null` です。`selected`、`pending`、`conflict` は採用行、未確定の候補行、競合行の ID 配列です。
- Core では `generateWebComponent(schema, { element: "onto-shipping", lang: "ja" })` が JS 文字列を返します。決定表の指定方法や CLI の `--check` は HTML と同じです。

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
npm run test:hermit:generated -- --unions --seed 1 --count 200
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

**ファイルを追加** で Markdown、JSON-LD、下書き JSON を読み込めます。ファイルの読み込みと編集はブラウザ内で行います。元ファイルの更新は手動です。

- ファイル一覧の保存アイコンで、そのファイルを同じ形式で上書きします。Ctrl+S（Mac は ⌘S）は現在のタブを保存します。初回に書き込み許可が必要な場合があります。サンプルや新規文書では保存先を選びます。直接書き込めないブラウザではコピーをダウンロードします。
- 各ファイルの保存アイコンの右の **▾** でコピーの形式を選びます。Markdown は定義とテストを含み、既存の説明文、frontmatter や他のコード例を維持します。Turtle と JSON-LD はオントロジーの定義だけで、テストは含まれません。Turtle は書き出し専用で、Studio では開けません。結合時にのみ有効なモジュールは JSON で保存します。
- 外部の変更を検出すると上書きを中止します。別名でコピーを保存してから、新しいプロジェクトに元ファイルを追加し直してください。**変更履歴** で以前の版に戻した後は、もう一度保存アイコンを押すとファイルに反映されます。履歴も自動復元の対象です。

### プロジェクトと下書き

初回は **default** プロジェクトが開き、ファイル一覧にサンプルの `shipping.md` が1件表示されます。次回からは最後に使ったプロジェクトが開きます。

一覧の上の **ファイル一覧を閉じる** で一覧を隠し、同じ位置に残る帯の **ファイル一覧を開く** で戻します。フォルダがある場合は **フォルダをすべて閉じる**・**フォルダをすべて開く** でまとめて開閉できます。未保存のファイル、タブ、親フォルダにはオレンジの **●** が付きます。

ファイル名の右にある保存ボタンで、編集中のタブを切り替えずにそのファイルを保存できます。**一括保存** は未保存のファイルだけを対象にします。保存先のあるファイルは元の場所を更新します。複数のファイルをまとめて書き出す場合、保存先が未指定のものは選んだフォルダに相対パスを保って保存します。既存の同名ファイル、外部で更新されたファイル、入力エラーのあるファイルはスキップし、未保存の印を残します。

**一括保存** の右の **▾** から形式を選ぶと、未保存かどうかに関係なく全ファイルのコピーを、選んだフォルダに構成を保って書き出します。コピーを保存しても元ファイルの未保存マークは残ります。

ファイル一覧上部の **プロジェクトを切り替え → ＋ 新規作成** で名前を入力し、**作成** を押すと空のプロジェクトが開きます。ファイルを追加する前に再読み込みしても、同じプロジェクトに戻れます。

以前の作業に戻るには **プロジェクトを切り替え** から移動先の名前を選びます。鉛筆で名前を変更し、ごみ箱でブラウザ内のそのプロジェクトだけを削除できます。

今のプロジェクトに追加するにはファイル一覧の **ファイルを追加** または **フォルダを追加** を使います。対応ブラウザでは元ファイルへの参照を保持し、保存アイコンで上書きできます。同じパスはスキップします。フォルダ選択画面にアップロードと表示されても、追加時に Studio サーバーへの送信はありません。直接書き込めないブラウザではコピーを読み込み、保存時にダウンロードします。

同じブラウザで同じ URL（ホスト名とポート）を開くと、最後のファイルまたはフォルダを IndexedDB から復元します。ルール、テスト、未保存の入力、タブ、選択中のファイルと表示、変更履歴が対象です。入力途中の JSON も残ります。図解やフォームの編集は、確定した内容が対象です。

- 下書きは自動で保存されます。タイトル上に状態が出るのは、自動復元がオフのときや、保存できないときだけです。設定は **プロジェクトを切り替え → 自動保存の設定** から開きます。復元時にはディスクを読み直しません。外部の変更や新しいファイルを取り込むには、必要な下書きを別名で保存してから、新しいプロジェクトに追加し直します。対応ブラウザではファイルへの参照も保持します。再度書き込み許可が必要になることがあります。
- 別タブで同じ作業を更新すると、古いタブでは自動保存を停止します。タイトル上の状態表示を押して、どちらの作業を残すか選べます。自動復元によって AI のフォルダ参照や MCP 共有がオンになることはありません。
- **自動保存の設定** で **自動保存を停止して全プロジェクトを削除** を押すと、ブラウザ内の復元データを削除します。元ファイル、チャット履歴、Knowledge は残ります。復元データはサイトデータを消すと失われるため、必要なファイルは保存アイコンで書き出してください。

### フォルダで作業する

1. **フォルダを追加** から、例えばリポジトリの `examples` を選びます。ブラウザが選択したフォルダの配下を読み取ります。対象は Markdown、JSON-LD、下書き JSON とテキスト内のルール定義です。ドットで始まる名前、`node_modules`、ルールと関係のない文書は除外します。
2. 左のツリーでファイルを選ぶとタブが開きます。● は元ファイルに未反映の変更です。タブを閉じた後もツリーから開き直すと編集内容とファイル別の **変更履歴** を参照できます。Ctrl+S は選択中のファイルを保存します。別々に作業するルールは、先に **＋ 新規作成** でプロジェクトを分けてから追加します。
3. **フォルダを検証** は未保存の編集を含めて各定義とテストを評価します。同じ名前空間での名前の重複を警告します。依存関係は CLI の `compose` と同じ `entry`、`modules`、`path`、`requires` を持つマニフェストで指定してください。フォルダ内の相対パスだけを解決し、読み込み順、欠落、循環、版の不一致などを確認できます。結合に成功すると JSON をダウンロードできます。
4. AI パネルでフォルダの参照を許可すると、AI が相対パスと有効なルール定義、テスト結果、マニフェストの結合結果をツールで取得できます。変更提案の適用先は選択中のファイルです。ファイルを切り替えると新しい会話が始まり、以前の会話は **AI → 履歴** に残ります。
5. **MCP** の公開対象は AI のフォルダ参照とは別に選びます。複数選ぶと、外部 AI は一度の呼び出しで各ファイルの結果を受け取れます。1件だけ使うには `list_workspace_files` で一覧を取得し、`describe_ontology` や `classify_with_ontology` などの `filePath` に一覧のパスを指定します。

### AI アシスタント

![onto-ts Studio の AI アシスタントによる変更提案](../docs/images/studio-ai-ja.png)

**プラグイン** から AI アシスタントと MCP サーバーを個別に切り替えます。オン・オフはブラウザに保存されます。**AI → モデル** で接続先を選び、**モデル一覧を取得** またはモデル名を直接入力して **追加して選択** を押します。登録したモデルはパネル下部で切り替えられます。API チャットには Chat Completions のツール呼び出しに対応するモデルを使ってください。

画面から登録した接続先とキーは Node.js サーバーのメモリに保持され、同じ Studio サーバーを開いたタブで利用できます。接続先を削除するかサーバーを終了すると消えます。環境変数での設定も可能です。複数のモデルはカンマで区切ってください。

| モデル名 | API キー |
| --- | --- |
| `ONTO_TS_AI_OPENAI_MODEL` | `OPENAI_API_KEY` |
| `ONTO_TS_AI_GEMINI_MODEL` | `GEMINI_API_KEY` |
| `ONTO_TS_AI_ANTHROPIC_MODEL` | `ANTHROPIC_API_KEY` |
| `ONTO_TS_AI_OLLAMA_MODEL` | — |
| `ONTO_TS_AI_LM_STUDIO_MODEL` | — |
| `ONTO_TS_AI_OPENROUTER_MODEL` | `OPENROUTER_API_KEY` |
| `ONTO_TS_AI_OPENCODE_GO_MODEL` | `OPENCODE_GO_API_KEY` |
| `ONTO_TS_AI_CODEX_MODEL` / `ONTO_TS_AI_CLAUDE_MODEL` | CLI |
| `ONTO_TS_AI_GEMINI_LIVE_MODEL` | `GEMINI_API_KEY` |
| `ONTO_TS_AI_OPENAI_REALTIME_MODEL` | `OPENAI_API_KEY` |
| `ONTO_TS_AI_MODEL` + `ONTO_TS_AI_BASE_URL` | `ONTO_TS_AI_API_KEY` （任意） |

Ollama は `http://127.0.0.1:11434/v1` を使います。独自の接続先には HTTPS またはループバック HTTP のベース URL（例 `http://127.0.0.1:8080/v1`）を指定します。Studio が末尾に `/chat/completions` を追加します。キーは Node.js 側だけで使用します。

```powershell
$env:ONTO_TS_AI_OLLAMA_MODEL = "llama3.2"
npx onto-ts editor
```

- **送信** すると、直近8往復までの会話とモデルが要求したツールの実行結果が表示中の接続先へ渡ります。ルール全文、個体の値、出典が含まれることがあります。生成中の返答は受信順に表示し、完了時に Markdown の見出し、リスト、表、コードなどを整形します。
- **AI → 履歴** で完了した会話や Live の文字起こしを開けます。同じブラウザ、ホスト名、ポートの IndexedDB に自動保存されます。入力や返答に含まれる情報は履歴に残ります。音声、接続用のキー、ツールの実行結果、適用操作は保存しません。
- **＋ 新規**、ファイルやモデルの切り替え、再読み込みで新しい会話を始めます。保存済みのチャットは、同じファイル名（フォルダの場合はルート名を含む相対パス）、接続先、モデル、フォルダ参照設定で再開できます。条件が異なる場合と Live の文字起こしは閲覧専用です。履歴のごみ箱を押して確認すると、その会話をこのブラウザから削除します。
- 「この判定の根拠は？」で選択した結果を確認し、「テストの抜けを調べて」で網羅状況を調べられます。各ツール名を開くと実行結果が表示されます。
- ルール変更とテスト追加は別々に依頼します。**適用** までは文書を変更しません。既存の期待値は固定されます。提案後に編集した場合は再度依頼してください。適用後は図解またはテストデータで取り消せます。新規文書を開く場合は、今の文書を先に保存してください。

### 添付・Web 検索・資料とツール

**AI → チャット** で質問を入力して、必要な項目を選びます。選択した資料、添付、ツールの結果は回答に使うモデルへ送られます。

- **＋ 添付** でファイルを選ぶか、入力欄へドロップまたは貼り付けます。1回の質問につき6件、合計6 MBまでです。UTF-8 のテキスト、Markdown、JSON、CSV などと文字を抽出できる PDF は、ブラウザ内で1件12万文字まで読み取ります。画像だけの PDF は OCR できません。PNG、JPEG、WebP、GIF には画像対応モデルを使ってください。Claude CLI はテキストと PDF に対応します。
- **Web 検索** は質問ごとにオンにします。OpenAI、Gemini、Anthropic、OpenRouter の対応モデルでは質問文を検索に送り、出典付きの検索結果を回答に使います。出典が取得できない場合は検索をオフにして再送できます。Codex CLI と Claude CLI は CLI 自身が検索語と出典を決めます。機密情報の扱いと追加料金に注意してください。利用可否はモデル、契約、CLI のバージョンにも依存します。
- **資料・ツール → Knowledge** で資料ファイルやフォルダを登録します。チェックした資料から、質問の語句に合う箇所や文頭をブラウザ内で最大8か所選びます。全文を確認したい短い資料は添付が便利です。
- **資料・ツール → Skill** で同梱の `onto-ts` を選ぶか、Markdown ファイルや `SKILL.md` を含むフォルダを読み込みます。選んだ本文をモデルへの指示として使います。スクリプトの実行や参照ファイルの自動読み込みは行いません。必要な参照資料は Knowledge で追加してください。
- Knowledge と Skill はこのブラウザの IndexedDB に保存されます。1回の登録は100ファイル、合計24 MBまでです。ファイルを直接追加すると選択されます。フォルダを読み込んだ場合は必要な項目を選んでください。× で選択を解除し、ごみ箱で登録を削除します。会話履歴には参照名と会話本文が残ります。履歴を開き直したら必要な資料や添付を再選択してください。
- **資料・ツール → MCP** で信頼する外部サーバーの Streamable HTTP URL と任意の Bearer トークンを入力します。HTTPS と同じ PC のループバック HTTP が利用できます。ツール一覧で有効なツールを選びます。モデルは名前、説明、引数の形式を参照します。実行のたびに接続先と引数を確認し、**実行** または **拒否** を押してください。接続先の URL とトークンはモデルに渡しません。30分未使用の接続は失効します。

### Codex CLI と Claude CLI

インストールとログインを済ませてから **AI → モデル** で CLI を選択します。**CLI を確認** はバージョンを取得します。モデル名を `default` にすると CLI の既定値を使います。パネルで推論の強さも選べます。実行ファイルを自動検出できない場合は、起動前に `ONTO_TS_CODEX_PATH` または `ONTO_TS_CLAUDE_PATH` で実行ファイルまたは Node.js スクリプトのパスを指定します。

CLI は一時ディレクトリで起動します。依頼とツール結果を標準入力で渡し、CLI の返す構造化出力を使って Studio がツールを実行します。Codex は読み取り専用でシェル機能を無効にし、Claude は制限モードで起動します。検索を選んだ場合だけ組み込みの Web 検索を許可します。処理には CLI が接続するサービスの利用条件と料金が適用されます。

### 音声対話

**AI → 音声 → モデル** では Gemini Live と OpenAI Realtime だけを選べます。**AI → チャット → モデル** にはこの2つを表示しません。タブを切り替えてもチャットのモデルや下書きは残ります。添付、Web 検索、資料・ツールはチャット専用です。

音声の候補は `gemini-live-1`、`gpt-realtime-2.1`、`gpt-realtime-2.1-mini` です。画面上部で **日本語** を選ぶと、音声の返答も日本語に設定されます。OpenAI Realtime は通話中でも変更できます。Gemini Live は言語を切り替えると通話が終了するので、もう一度 **音声対話を開始** を押します。

Gemini Live は BidiGenerateContent に対応したモデル、OpenAI Realtime は音声対応の Realtime モデルを登録します。音声を選んで **音声対話を開始** を押し、マイクの使用を許可してください。音声とツール結果が接続先に送信され、認識結果と応答がパネルに残ります。**ミュート** でマイクを止め、**終了** またはパネルを閉じて通話を終了します。Gemini は一時トークンで WebSocket に接続し、OpenAI はサーバーで接続情報を交換して WebRTC を使用します。音声からの提案にも **適用** が必要です。

### MCP サーバー

1. **プラグイン** で MCP サーバーを有効にします。**MCP** を開き、公開する定義にチェックを入れて **共有を開始** を押します。**ファイルを追加** で編集中の文書を切り替えずに他のルールを選べます。サーバーは同じ PC のループバックアドレスで動作します。
2. 表示された URL を信頼するクライアントに Streamable HTTP の接続先として設定します。URL を知るローカルアプリがアクセスできるので、公開しないでください。
3. 外部 AI から `describe_ontology`、`get_current_schema`、`classify_with_ontology`、`validate_ontology` が利用できます。**テストデータも共有する** を選ぶと `run_tests` と `analyze_coverage` も使えます。編集・保存用ツールは公開しません。
4. 編集や同じフォルダ内でのタブ切り替えでは公開内容は変わりません。**共有を更新** で同じ URL の利用者全員に新しい内容が公開されます。共有先を変える場合は **共有を停止** で URL を無効にしてから再開してください。ブラウザのタブを閉じるか別のプロジェクトに切り替えると停止します。通信が途切れると最後の更新から5分で失効します。

1件だけ選ぶと、そのファイルを使います。複数選ぶと、外部 AI が `filePath` を省略したときは選択した全ファイルを一括で処理します。

一括の場合、`list_workspace_files` の `active` は `null` です。定義の取得、説明、判定、テスト、カバレッジの結果は `results` に `filePath`、`result`、`isError` の組で並びます。判定では各ファイルに同じ入力を渡します。あるファイルが入力を受け付けなくても、ほかの結果は残ります。同名の概念もファイルごとに独立しています。複数のルールを結合して推論するには、依存関係を設定したマニフェストを選択してください。表示された依存先も共有されます。`validate_ontology` は引数の定義だけを検証します。

### 変更履歴

**変更履歴** で変更前と変更後の版を選びます。**図解** では、変更された概念やテストをツリーで並べ、削除・変更前を赤、追加・変更後を緑で示します。**変更箇所のみ** で関係のない枝を隠せます。テストの合格数と、判定や根拠が変わったケースも確認できます。**テキスト** に切り替えると、各項目のパスと正確な値が並びます。

**この版に戻す** はその版のルールとテストを復元し、復元した状態を新しい版として記録します。ファイルごとに読み込み時と直近30版を保持します。依存先を結合して初めて有効になるモジュールは、元のモジュールだけを JSON で編集・保存します。別のフォルダ・単一ファイルの読み込みの前に、必要な版を保存してください。

### アプリから共通ツールを呼ぶ

次の例の `markdown` は [送料無料のサンプル](../examples/shipping.md) の本文です。モデルに `tools` を渡し、返った関数名と引数を `runOntologyTool` に渡します。外部への通信はアプリ側で実装します。

```ts
import { ONTOLOGY_TOOLS, runOntologyTool } from "onto-ts/ai";
import { validateOntology } from "onto-ts";

const checked = validateOntology(markdown);
if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
const tools = ONTOLOGY_TOOLS.map(tool => ({ type: "function", function: tool }));
const result = await runOntologyTool("classify_with_ontology", {
  facts: JSON.stringify({ individuals: { order: { types: ["Order"], values: { total: 4200 } } } }),
  concepts: ["FreeShipping"],
}, { schema: checked.schema, lang: "ja" });
```

`describe_ontology` は概念とプロパティ、`classify_with_ontology` は判定と不足情報を返します。`validate_ontology` は `ontology` 文字列と任意のテスト `facts` を受け取り、検証結果と保存用の Markdown を返します。定義の `valid` とテストの結果は別々に確認してください。複数の文書を扱う場合は、`loadSelectedFile` でユーザーが選んだ ID だけを解決します。OKF は `activeBundleIds` と `loadOntology` を指定します。モデルの指定した ID をファイルパスとして使わないでください。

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

監査記録は対象を絞っても再現のために世界全体の入力と出典を含みます。保管・共有先に注意してください。`replayAudit` は同じ指紋のスキーマで判定結果、根拠ツリー、規則と入力の出典を照合します。出典のタイトルだけの変更でも `matched` は false になります。文書の署名や改ざん検知は行いません。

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

## 1.0 の判定フォームと入力マッピング

[購入申請の例](../examples/purchase.md) は、申請額が30,000円未満かつ予算内なら簡易承認できるという架空の規程です。Studio の「開く」でファイルを選び、テスト結果の「判定フォーム」を押します。金額だけを 29800 として「判定する」と、予算内かどうかが未回答なので未確定になります。「はい」で成立、「いいえ」で不成立になります。30000 以上なら金額だけで不成立です。「すべての項目を表示」で省略された欄も確認できます。

![onto-ts Studio の判定フォーム](../docs/images/studio-form-ja.png)

「回答を保存」は対象と回答履歴を JSON でダウンロードします。同じルールを開き「再開」で読み込みます。履歴には取り消した値も残ります。判定根拠は結果の行で展開できます。「テストに追加」は判定時の入力と結果を別ケースとして登録します。期待値は仕様を確認してから採用し、Markdown 形式で保存します。

```ts
import { readFileSync } from "node:fs";
import { validateOntology } from "onto-ts";

const note = readFileSync("examples/purchase.md", "utf8");
const validated = validateOntology(note);
if (!validated.ok) throw new Error(JSON.stringify(validated.issues));
const { schema } = validated;
const form = schema.form("PurchaseRequest", { lang: "ja" });
const mapping = schema.mapping("PurchaseRequest", {
  amount: "transaction.amount", within_budget: { path: "approval.budget", optional: true }
});
const input = { transaction: { amount: 29800 } };
const session = form.session(mapping.answers(input));
console.log(session.result.missing); // ["within_budget"]
session.answer("within_budget", true);
const saved = JSON.stringify(session);
const reopened = form.resume(JSON.parse(saved));
console.log(reopened.result.concepts[0]?.status); // entailed
reopened.undo();
reopened.redo();
```

- `schema.formSubjects()` は判定の対象候補を返します。`form.fields` は入力欄、`groups` は関連個体、`judgements` は判定する概念です。親概念を指定すると定義を持つ下位概念を調べます。単独の定義を選んだ場合、その概念を入力事実として仮定しません。
- `form.evaluate(answers)` は判定・出典・説明に加え、`visible`（回答済みか現在必要な欄）、`missing`（不足している欄のキー）、`questions`、`facts` を返します。関連先を `/` でつなぎ、明細の2件目以降を `[1]`、`[2]` と指定します。単独の `FastTrack` の判定で親の所属が必要なときは、`missing` にある `@type/PurchaseRequest` に真偽値で回答できます。
- マッピングは自分自身が持つプロパティをドット区切りでたどります。式の実行や文字列から数値への変換は行いません。未定義のパスは入力ミスとしてエラーになります。省略可能な項目は `{ path: "approval.budget", optional: true }` と明記します。null は未回答、0 と false は回答です。`mapping.apply(data)` は事実、`mapping.evaluate(data)` は判定です。個体 ID の既定値は `item` です。
- `session.answer(key, null)` は回答を消します。`replace` は全回答の置き換え、`seek` は履歴番号への移動です。取り消し後に新しく回答すると以後の履歴は消えます。`onto/session/1` の復元ではスキーマの指紋、対象、個体、判定項目と回答内容を照合します。

## 組み合わせテストと改定の影響

```bash
npx onto-ts form examples/purchase.md --concept PurchaseRequest
npx onto-ts form examples/purchase.md input.json --map mapping.json --concept PurchaseRequest
npx onto-ts combinations examples/purchase.md --concept FastTrack --limit 128 > cases.json
npx onto-ts test examples/purchase.md cases.json --coverage
npx onto-ts compare examples/purchase.md revised.md cases.json --coverage
```

`generateCombinationTests(schema, options)` は整数・日付の境界前後、真偽値、指定値、語彙と未入力を組み合わせます。上の例は金額4通りと予算3通りの計12件です。`facts` に与えた値を固定し、`values: { amount: [0, 29999, null] }` で候補を上書きできます。`includeMissing: false` で自動の未入力候補を省きます。最大試行数は既定で256回、Studioの組合せボタンでは128回です。`tests` とともに `trials`、矛盾で除外した `skipped`、打ち切りの `truncated` を返します。CLI はテスト配列を標準出力、打ち切りや除外の情報を標準エラーに出します。期待値は現在の判定なので別途確認してください。

`coverage.conditions` は同値定義の条件ごとに成立と不成立の両方を観測したかを示します。`coverage.mcdc` は他の条件の真偽を固定し、その条件だけと最終判定が反転するペアを数えます。AND・OR・NOT の内側を順に数え、名前付き概念や関係の条件を1つの条件として扱います。`FastTrack[0]` は最初の条件です。未確定の条件を含む行、親概念が未成立の行、結論を直接指定した行はペアから除きます。`witnesses` にはケース番号と個体が入ります。これは観測した入力に対する網羅率です。

`compareOntologySuites(before, after, cases)` は同じ入力と期待値を使い、ケース番号・個体・概念ごとに旧判定、新判定、新たな失敗、解消した失敗を返します。比較不能な判定は null で、各版の `errors` に理由が入ります。CLI でテストを省くと改定前の Markdown の全テストを使います。新たな失敗か、どちらかの版の入力エラーがあると終了コード1です。Studio はファイルを開いたときの定義と現在の定義を、現在のテストで比較します。

繰り返し実行する場合は `const run = createSuiteRunner(schema, { coverage: true })` を作り、`run(extractOntologyTests(note))` に JSON 文字列の配列を渡します。直前の成功した読み込みのうち最大128件、合計524,288文字までの同一入力を再利用し、ケース番号と網羅率は毎回付け直します。`reused` は再利用件数です。

## 計算式と出典

`snap.calculate(id, formulas)` は事実を変更せず、名前付きの整数値を返します。次の例を `formulas.json` として保存すると、`npx onto-ts calculate examples/purchase.md --id approved --formulas formulas.json` で半額の 14900 と残額を確認できます。

```json
{
  "share": { "op": "divide", "left": { "field": "amount" }, "right": 2, "rounding": "floor" },
  "rest": { "op": "subtract", "left": { "field": "amount" }, "right": { "ref": "share" } }
}
```

`field` は単一値の整数、`ref` は別の計算結果です。二項演算は `add`、`subtract`、`multiply`、`min`、`max`、`divide` です。除算の丸めは `floor`、`ceil`、`trunc`、`nearest`（中間値はゼロから遠い方）から選びます。中間計算は BigInt で、名前付きの結果は安全な整数に限ります。`{ op: "daysBetween", start: "start", end: "end" }` は日付の差、`{ op: "aggregate", via: "items", property: "price", method: "sum" }` は明細集計です。集計には `min` と `max` も使えます。

確定値は `values`、各式の出典と不足項目は `results[name].sources` と `missing` に入ります。入力不足は値が null になります。循環参照、ゼロ除算、不正な型、範囲外の結果はエラーです。事実ごとの出典の付け替えは `before.factDiff(after).citationChanges(id)` で追跡できます。引数を省くと全個体が対象です。`sourceChanges` は出典台帳の差分です。

## 定義ファイルの依存関係と互換性

`composeOntologies(entry, modules)` は各モジュールの `definition`（Markdown、JSON-LD、下書き JSON）と `requires`（依存先の ID と完全一致の版または `*`）を受け取り、`schema`、`lint`、読み込み順の `modules` を返します。共通の依存先は一度だけ読み込みます。ファイル間で概念を参照する場合は結合後に検証する `onto-schema/1` を使ってください。Markdown と JSON-LD は単体で読み込める定義に限ります。名前空間の違い、重複、欠落、版の不一致、循環はエラーになります。

CLI は `npx onto-ts compose manifest.json > combined.json` で結合できます。下の例のように `definition` の代わりにマニフェストからの相対パスを指定します。ライブラリはファイルや URL を自動取得しません。

```json
{
  "entry": "shop",
  "modules": {
    "base": { "path": "base.json" },
    "shop": { "path": "shop.json", "requires": { "base": "1" } }
  }
}
```

1.0 では既存の公開 API、事実・差分の保存形式、Markdown のテスト形式を維持しています。新しい判定セッションは別形式です。旧版の World を復元するときは保存時と同じスキーマを使ってください。

## 複数明細と入れ子のフォーム

[明細付き注文](../examples/order-lines.md) を Studio で開き、判定フォームで商品単価を入力します。「＋ lines」で2件目を追加します。明細の数を確定するには「lines はこれですべて」に「はい」と答えます。「すべての項目を表示」でもこの欄を開けます。同じスキーマを使うコード例です。

```ts
const order = schema.form("Order");
const result = order.evaluate({
  "lines/product/price": 99,
  "lines/quantity": 1,
  "lines[1]/product/price": 5000,
  "lines[1]/quantity": 2,
  "@closed/lines": true
});
```

入力のある明細だけを別個体として作ります。兄弟の明細が互いに異なることを `different` で明示します。件数を確定できるのは `@closed/lines` が true のときです。`form.layout(answers)` は展開後の項目とグループを返します。参照は8階層まで展開し、同じ関係の再登場や深さの上限では個体IDを入力します。既存の個体を共有するグラフには `worldFromFacts` を使えます。

## 決定表、例外と診断

[購入申請の定義](../examples/purchase-policy.md) を開き、「決定表」→「表を開く」から [決定表の例](../examples/purchase-table.json) を選びます。個人購入は対象外、特別品は管理者承認、新規取引先は通常承認、予算内かつ30,000円未満は簡易承認、それ以外は通常承認という架空の規程です。`specialItem` は特別品と新規取引先の両方に該当し、優先度30の特別品の行が選ばれます。`pending` は特別品かどうかが分からず、未確定です。

![onto-ts Studio の決定表エディタ](../docs/images/studio-table-ja.png)

- `subject` は対象概念です。各行の `id` は新しい概念名です。`when` は条件の論理積で、空のオブジェクトは全対象に一致します。整数と日付には `{"gte": 1000, "lt": 30000}` のような範囲を、文字列と真偽値を含む列には等値を指定できます。列は `functional: true` のデータプロパティです。
- `priority` が最大の成立行を採用し、`outcome: null` は対象外にします。同じ優先度で結果が異なると `conflict`、上位の条件が未確定なら `unknown`、該当行がなければ `noMatch` です。`trace` は全行の判定、`selected` は採用行、`pending` は確定を保留した行です。
- 「オントロジーに変換」は各行の条件を OWL の概念定義にし、決定表を `decision-table` ブロックに残した Markdown を保存します。優先順位と対象外は推論後に適用します。再編集には元の定義と「表をJSONで保存」で保存した表を使います。`--compile` は概念定義を含むスキーマJSONを出力します。
- `diagnose()` は境界の前後、真偽値、文字列の一致と不一致から代表値を組み合わせます。重複、同順位の重なりと競合、抜け、優先順位による到達不能を検出します。対象概念に対する列の値を検査し、他の OWL 制約は考慮しません。既定の4,096通りを超えると `truncated` を返し、到達不能とは断定しません。

```bash
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json --id specialItem
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json --compile > rules.json
npx onto-ts derive examples/purchase-policy.md --id approved --formulas examples/purchase-formulas.json --bind examples/purchase-bindings.json
npx onto-ts report examples/purchase-policy.md --id approved --table examples/purchase-table.json --formulas examples/purchase-formulas.json --bind examples/purchase-bindings.json --format html > decision.html
npx onto-ts ci examples/purchase-policy.md revised.md --strict-basis
```

```ts
import { readFileSync } from "node:fs";
import {
  compileDecisionTable, extractOntologyTests, renderDecisionReport,
  validateOntology, worldFromFacts,
} from "onto-ts";

const read = (path: string) => readFileSync("examples/" + path, "utf8");
const note = read("purchase-policy.md");
const validation = validateOntology(note);
if (!validation.ok) throw new Error(JSON.stringify(validation.issues));
const { schema } = validation;
const { expected, ...facts } = JSON.parse(extractOntologyTests(note)[0]!);
const policy = compileDecisionTable(schema, JSON.parse(read("purchase-table.json")));
const decision = policy.evaluate(facts, "specialItem");
console.log(decision.status, decision.outcome, decision.selected); // decided manager ["Special"]
console.log(policy.diagnose()); // { examined: 48, truncated: false, issues: [] }
const snap = worldFromFacts(schema, facts).reason();
const next = snap.derive("approved", JSON.parse(read("purchase-formulas.json")),
  JSON.parse(read("purchase-bindings.json")));
console.log(next.snapshot.status("approved", "LowNet")); // entailed
const markdown = renderDecisionReport(next.snapshot.report("approved"), {
  facts, calculations: next.calculations, applied: next.applied,
});
```

## 計算結果、判定レポートとCI

`calculate` は入力事実を保ち、各式の `steps` に演算、引数、結果を記録します。演算ごとにキーを検証するため、`field` と `op` の混在はエラーになります。`derive` は `{ "net": "half" }` のようにプロパティ名から式名への対応を指定します。コピー上で確定値と出典を単一の整数項目に渡して再推論します。例では29,800の半額14,900で `LowNet` が成立します。入力不足は `skipped` に入り、既知または閉鎖済みの値への書き込みはエラーです。

`renderDecisionReport` と `report` の既定は Markdown です。`format: "html"` で単体の HTML になります。Studio のテスト結果、フォーム、決定表からも保存できます。入力欄には対象個体の明示事実とその出典だけを載せます。関連先の ID や判定に使った根拠・計算の値は表示されるため、共有前に確認してください。テストブロックの全個体、同一・別個体の組、全出典も含める場合は `--all-facts` または `{ scope: "all" }` を明示します。

`compareOntologySuites` は判定の変更と `basisChanges`（根拠・出典の変更）を個別に集計します。片側の判定を取得できないケースは `uncomparable` とし、回帰と修正の集計から外します。`checkOntologyRevision(before, after, tests, { candidateTests, failOnBasisChange: true })` と `ci` は旧テストでの回帰、比較不能、新テストの失敗、保存形式の非互換や複数値から単一値への変更、概念・規則・判定別・条件・MC/DC の網羅率低下を検査します。CLI で第3引数にテストファイルを渡すと両版で同じテストを使います。省略時は改定後の網羅率に改定後の Markdown 内のテストを使います。根拠だけの変更を失敗にするには `--strict-basis` を付けます。検査失敗は終了コード1、コマンド引数の誤りは2です。

### 決定表の改定検査

```bash
npx onto-ts ci before.md after.md --before-table old.json --after-table new.json
npx onto-ts compare before.md after.md --table common.json
npx onto-ts report examples/purchase-policy.md --id approved --format markdown
```

`ci` と `compare` は Studio の Markdown 内の `decision-table` を読み込みます。表が別ファイルなら新旧のパスを指定します。共通の表には `--table` を使えます。API では `beforeTable` と `afterTable` に表のオブジェクトを渡すか、`compileDecisionTable` または `validateOntology` の返すスキーマを使います。

旧テストの各ブロックの全個体で最終状態と結果を比較します。例えば `Special` の優先度を30から15に下げると、`specialItem` が `manager` から `standard` に変わり、OWL の判定が同じでも CI は `decision_change` で失敗します。`comparison.decisions` に変更件数・新旧の採用行・結果・比較エラーが入ります。片方の表が欠けた場合も失敗します。用語の削除はテストに登場しなくても `compatibility.removedTerms` に表示されます。

フォームの入力キーはそのまま使えます。下線を含む名前と階層の区切りを区別するため、生成した個体 ID を外部キーとして固定せず、`form.layout(answers).groups` の `key` と `individual` を参照してください。
