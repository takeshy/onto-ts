# onto-ts

[English](README.md) | **日本語** · [ドキュメントサイト](https://takeshy.github.io/onto-ts/#/ja/)

オントロジー規則でデータを3値分類し、規則・判定・証明ツリーをMermaid図で表示します。

## パッケージの選び方

| パッケージ | 用途 |
| --- | --- |
| `onto-ts-core` | 推論、検証、JSON-LD、テスト、決定表。エンジンだけを使う場合は `npm install onto-ts-core` |
| `onto-ts-studio` | ローカルエディタと AI・MCP プラグイン。`npx onto-ts-studio` で起動 |
| `onto-ts` | 既存のライブラリ API、CLI、`onto-ts/ai`、`onto-ts/hermit`。`npx onto-ts editor` でも Studio を起動可能 |

各パッケージは個別にバージョンを管理しています。`npx onto-ts-studio@latest` で、プロジェクトの依存関係を変更せずに最新版の Studio を起動できます。

`onto-ts editor` を使う場合、`onto-ts@1.1.0` は Studio を 1.1.0 に固定しています。本体を 1.1.1 以降に更新すると、`npm update onto-ts-studio` でロックファイル内の Studio を互換範囲で更新できます。

チェックアウトしたリポジトリでは、ルートで `npm ci` を実行するとローカルの各パッケージが連携します。起動は `npm run editor` または `npm start -w onto-ts-studio` です。

## 特徴

- **ランタイム依存ゼロのエンジン** — `onto-ts-core` は Node.js とブラウザで動きます。ファイルへの保存・読み込み（`world.save` / `schema.loadWorld` など）は Node.js 専用です。ブラウザでは `toJSON()` と `worldFromJSON()` などの JSON 版を使ってください。
- **判別共用体による `switch / case` 型確定**：`classify` や `match` の結果で `case "entailed":` / `case "DairyFree":` に入ると、概念のメソッド型が自動的に確定し、`unknown` の扱い忘れも防げます。
- **不変スナップショット**：`world.reason()` が返す `Snapshot` は凍結されており、後続の編集の影響を受けません。
- **根拠の説明と矛盾検出**：`explain` / `explainNot` / `InconsistencyError` / `MethodConflictError`。
- **JSON-LD・JSON のスキーマと事実**：OWL 規則をオフラインの JSON-LD 1.1（`schemaToJSONLD` / `schemaFromJSONLD`）として保存・復元でき、LLM が出力した `onto-schema/1` の下書き JSON もそのまま使えます。
- **規則の出典と足りない事実**：判定の根拠から条文などの出典をたどれます。未確定の判定には、何が分かれば決まるかを返します。
- **Mermaid 図の出力**：規則のつながり（`schemaToMermaid`）、個体の判定結果の色分け（`snapshotToMermaid`）、証明ツリー（`evidence.toMermaid()`）を日英対応の Mermaid 図として出力できます。

判定理由・不足している事実・検証エラーの既定言語は英語です。日本語で表示するには、`validateOntology(note, { lang: "ja" })` と `evaluateOntologyTest(schema, facts, { lang: "ja" })` のように各呼び出しで指定します。

## Web エディタでルールを試す

Node.js 22.18.0 以上で、リポジトリのルートから **onto-ts Studio** を起動します。初回は `npm ci` で依存パッケージをインストールしてください。

```bash
npm run editor
```

ターミナルに表示されたローカル URL を開くと、[送料無料のサンプル](examples/shipping.md) が表示されます。既定は英語表示ですが、ヘッダーの **EN / 日本語** ボタン（または `?lang=ja`）で日本語に切り替えられます。

![onto-ts Studio の図解画面](docs/images/studio-diagram-ja.png)

1. **図解** で `Order total ≥ 5000` をクリックし、下限を `4000` に変更して **適用** を押します。
2. **テストデータ** で注文ごとのカードを確認します。期待値は元のままなので、4,200円の注文だけに **不一致** が表示されます。判定の行をクリックすると根拠を確認できます。

| 注文 | 合計金額 | 保存済みの期待値 | 変更後の判定 |
| --- | ---: | --- | --- |
| `order` | 4,200円 | 不成立 | **成立（不一致）** |
| `exact` | 5,000円 | 成立 | 成立 |
| `pending` | 未入力 | 未確定 | 未確定 |

**図解** の **全体図** では、規則に関わるすべての概念のつながりを 1 つの図で確認でき、テストの判定結果を選ぶと関わった概念に判定の色と使われた値が付きます。箱を押すとその概念の編集へ移り、**← 戻る** で移動前の表示とスクロール位置に戻れます。列挙（`oneOf`）の個体も図解上で編集でき、条件やテストデータでは一覧から選べます。

![onto-ts Studio の全体図画面](docs/images/studio-overview-ja.png)

カードの **編集** から入力値や期待値を変更できます。元のケースを残して試すには、先にケースを複製します。**JSON** を選ぶとテストデータを直接編集できます。

**＋ 境界値テストを追加** を押すと、変更後の下限の前後と下限ちょうど（3,999円、4,000円、4,001円）を試せます。期待値は現在のルールから生成されるため、保存前に仕様と照らし合わせてください。

**ファイルを追加** で選んだ Markdown、JSON-LD、下書き JSON はブラウザ内で処理します。対応ブラウザではファイル一覧の保存アイコンまたは Ctrl+S（Mac は ⌘S）で元ファイルを上書きします。各ファイルの右の **▾** ではそのファイル、**一括保存** の右の **▾** では全ファイルのコピーを、Markdown（定義とテスト）、Turtle・JSON-LD（定義のみ）で保存できます（**▾ → 削除** で元ファイルを残したままプロジェクトから削除することもできます）。Turtle は書き出し専用です。直接書き込めないブラウザではダウンロードします。元ファイルの更新は手動です。

### Studio のプラグインと変更履歴

- **フォルダを追加** でサブフォルダも読み込み、ツリーとタブでルールを切り替えます。**フォルダを検証** でテストやマニフェストの依存関係を確認できます。AI と MCP のフォルダ参照はそれぞれ任意です。
- **プラグイン** で AI と MCP サーバーを個別に切り替えます。どちらもオフにして編集できます。
- **AI → モデル** で Codex CLI、Claude CLI、クラウド API、ローカル LLM を登録します。**音声** タブで Gemini Live または OpenAI Realtime を別に選べます。
- **チャット** でファイルを添付し、対応モデルでは **Web 検索** を使えます。**資料・ツール** で Knowledge、Skill、外部 MCP のツールを選びます。
- **AI → 履歴** でこのブラウザに自動保存したチャットや Live の文字起こしを開けます。**＋ 新規** で別の会話を始め、履歴のごみ箱で会話ごとに削除できます。
- **MCP** でルールを選び、**共有を開始** で同じ PC の外部 AI に読み取り専用で公開します。複数選ぶと、ファイル未指定時は各ファイルの結果をまとめて返します。初期状態では非公開です。
- **変更履歴** で手動編集や AI 適用後の版を比較し、以前のルールとテストを復元できます。未保存の編集、タブ、履歴はプロジェクトごとに IndexedDB から自動復元します。
- 初回はサンプル入りの **default** が開きます。ファイル一覧上部の **プロジェクトを切り替え → ＋ 新規作成** で空のプロジェクトを作れます。**ファイルを追加** または **フォルダを追加** でルールを今のプロジェクトに追加できます。

Ollama を起動時から使う場合は、インストール済みのツール対応モデル名を PowerShell で指定します。

```powershell
$env:ONTO_TS_AI_OLLAMA_MODEL = "llama3.2"
npm run editor
```

「送料無料の下限を4,000円に変更して」と送信すると、**適用** 前に差分とテストへの影響を確認できます。保存済みの期待値は変わりません。AI による新規作成、判定の説明、テストの追加も可能です。

![onto-ts Studio の AI アシスタントによる変更提案](docs/images/studio-ai-ja.png)

送信すると、選択したモデルに会話とツールの実行結果（ルール、テストデータ、出典など）が渡ります。キーは Node.js 側で管理します。[クラウドモデルの設定と `onto-ts/ai` の使い方](guides/decision-support.md)も参照してください。

### 購入申請を試す

Studio で [購入申請のサンプル](examples/purchase.md) を開き、**判定フォーム** で申請額に 29800 を入力します。予算内かどうかが未回答なら未確定、「はい」なら成立です。回答は保存して再開でき、判定をテストに追加できます。

**＋ 組合せ** で金額の境界と予算の回答を組み合わせた12件を生成します。**条件網羅** を展開すると、どのテストの組で各条件が判定を変えたかを確認できます。図解上でルールを変更すると、読み込み時のルールと現在のルールで同じテストを比較できます。

[例外付き購入申請](examples/purchase-policy.md) を開き、**決定表** → **表を開く** で [purchase-table.json](examples/purchase-table.json) を読み込みます。`specialItem` を選ぶと、新規取引先のルールより特別品の管理者承認が優先されます。条件の抜けを診断し、各行の条件をオントロジーに変換したり、判定レポートを Markdown・HTML で保存したりできます。[複数明細の例](examples/order-lines.md) では、判定フォームで明細ごとの商品情報を入力できます。

`npx onto-ts ci before.md after.md` は、旧版の期待値、互換性、網羅率の低下、埋め込んだ決定表の最終結果を検査します。表を別に保存した場合は `--before-table old.json --after-table new.json` を追加します。`--strict-basis` を付けると、根拠や出典だけの変更も失敗として扱います。

### 実践例: jp-tax-okf のオントロジーを使う

より実務に近い例として、日本の個人事業向け所得税ルール（減価償却・必要経費・家事按分・青色申告特別控除）を条文出典つきで収録した [takeshy/jp-tax-okf](https://github.com/takeshy/jp-tax-okf) のオントロジー（`ontologies/asset.md` など）をそのまま Studio・TypeScript・CLI・LLM から使えます（16 ケース・80 項目のテストと条文出典つき ※見本・専門家未確認）。

![jp-tax-okf/ontologies/asset.md を読み込んだ onto-ts Studio](docs/images/jp-tax-studio-diagram-ja.png)

Studio での確認、TypeScript からの判定と不足事実・条文出典の取得、CLI 実行、LLM（Function Calling / Agent Skills / Obsidian プラグイン）での使い方は [実践例: jp-tax-okf を使う](guides/jp-tax-okf.md) を参照してください。

## クイックスタート

TypeScript プロジェクトで使うには `npm install onto-ts` でインストールします。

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
- **列挙と語彙の閉鎖**：`oneOf`（`c.oneOf([...])`、`owl:oneOf`）で概念に属する個体をすべて並べられ、`v.distinct()`（JSON の `distinct`）を宣言すると閉じた語彙プロパティで一覧外の語を否定できます。
- **データの型**：`integer` / `string` / `boolean` / `date`（`YYYY-MM-DD`）。`dataSome` などの範囲には、整数か日付を指定します（例: `{ "gte": "2006-04-01", "lte": "2029-03-31" }`）。
- **出典**：`sources` に出典を登録し、概念の `sources`、各規則の `sources`、プロパティの `sources` から id で参照します。`report` の `citations` に、判定の根拠に関わった出典が `resource`（例: `/sources/sochiho-28-2.md`）つきで並びます。TypeScript の DSL では `s.source(...)`、`c.cites(...)`、`c.equivalentTo(rule, { sources })` です。
- `schemaToJSON(schema)` で、DSL で書いたスキーマを JSON にできます（メソッドは含みません）。

整数値の合計・平均・最小・最大は `snap.aggregate()` で計算できます。集計結果は OWL の推論に自動では反映されません。ルールで使う場合は、計算結果を事実として渡してください。

## 作ったルールをアプリに組み込む

Studio でルールとテストを作り、型付き関数として書き出せます。アプリ側に必要なのは `npm install onto-ts-core` だけです。

```bash
npx onto-ts generate examples/shipping.md -o shipping.ts --lang ja
```

```ts
import { checkFreeShipping } from "./shipping.ts";

checkFreeShipping({ total: 6000 }).status; // "entailed"
checkFreeShipping({}).missing;             // ["total"]
```

元のファイルにある期待値を引き継いだ `shipping.test.ts` も作られます。CI では `--check` を付けると再生成忘れを検出できます。詳しくは[判定を型付き関数としてアプリに組み込む](guides/decision-support.md)を参照してください。

## 判定フォームをWebページで配布する

Studio の **テスト結果 → Webページ** で入力と判定を試し、**HTMLを保存** を押します。CLI でも同じ形式で出力できます。

![onto-ts Studio の Webページ書き出しプレビュー](docs/images/studio-webpage-ja.png)

**決定表 → Webページ** から編集中の表を書き出せます。

```bash
npx onto-ts generate examples/shipping.md -o shipping.html --lang ja --title "送料無料の判定"
npx onto-ts generate examples/purchase-policy.md --table examples/purchase-table.json -o purchase.html --lang ja
```

![書き出したオフライン HTML の決定表ページ](docs/images/exported-table-ja.png)

`shipping.html` をブラウザで開くと、オフラインで判定できます。4,200 を入力して **成立する入力例を見る** を押すと、5,000 までの差額が表示されます。ファイルには全定義と出典が含まれるため、共有前に内容を確認してください。[設定と明細行の例](guides/decision-support.md)

## 既存のページに判定フォームを埋め込む

Studio の **Webページ → 出力形式 → Web Component (.js)** でタグ名を指定し、**JSを保存** を押します。CLI では次のコマンドで生成できます。

```bash
npx onto-ts generate examples/shipping.md -o shipping.js --element onto-shipping --lang ja
```

保存した JS と同じフォルダの HTML に次の2行を追加します。

```html
<script src="./shipping.js"></script>
<onto-shipping></onto-shipping>
```

入力やリセットはフォームごとに独立しています。[判定イベントと外部からの入力設定](guides/decision-support.md#既存のページに判定フォームを埋め込む)

## CLI でオントロジーをテストする

リポジトリで次のコマンドを実行すると、サンプルに保存された3件の判定と、ルール・概念の網羅状況を確認できます。

```bash
npm run build
npx onto-ts test examples/shipping.md --coverage
```

エディタで保存した内容をテストするには、`examples/shipping.md` をダウンロードしたファイルのパスに置き換えます。[CLIと判定の確認](guides/decision-support.md) では、境界値テストと TypeScript 型の生成、質問の選択、集計、適用日ごとのルール管理、監査記録の再判定、HermiT との照合を紹介します。

## Agent Skills

[onto-ts スキル](https://github.com/takeshy/onto-ts/tree/main/skills/onto-ts) を使うと、規程からのルール作成、未確定の原因調査、回帰テスト、TypeScript アプリへの組み込みを依頼できます。利用するプロジェクトで [skills CLI](https://github.com/vercel-labs/skills) を実行します。

```sh
npx skills add takeshy/onto-ts --skill onto-ts -a codex claude-code gemini-cli
```

`-a` の後には使うツールだけを指定できます。全プロジェクトで使う場合は `-g` を追加します。このリポジトリのルートから導入する場合は `takeshy/onto-ts` を `.` に置き換えてください。スキルには手順とサンプルが含まれます。アプリでの実行には別途 `npm install onto-ts` が必要です。

| ツール | 依頼例 |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$onto-ts 付属の割引の例をテストし、pending が未確定になる理由を教えて` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/onto-ts policy.md のルールに境界値テストを追加して` |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/) | `onto-ts スキルで before.md と after.md の判定の変化を調べて` |

## コマンド

```bash
npm run editor         # ビルドして onto-ts Studio（Web エディタ）を起動
npm run storybook      # Studio の画面と操作をモックで確認
npm run build-storybook # 静的な Storybook を storybook-static/ に出力
npm run typecheck
npm run build
npm test
npm run test:package   # 配布用パッケージを独立したプロジェクトで検査
npm run example:latte
```

## 目的別ガイド

1.0 への更新には[変更履歴と移行手順](CHANGELOG.md)と[互換性方針](COMPATIBILITY.md)を参照してください。

初めてルールを書く方は [使い方マニュアル](MANUAL.md) や [Studio マニュアル](STUDIO.md) へ。メソッド名や引数を調べるには [公開 API 一覧](API.md) を使えます。

| やりたいこと | 読むところ |
| --- | --- |
| 判定の根拠・足りない事実・不整合をたどる | [判定と根拠](guides/classification.md) |
| 分類ルール・個数制約・データ範囲を組み立てる | [概念の条件と推論規則](guides/reasoning.md) ・ [プロパティと同一性](guides/properties.md) |
| JSON スキーマ・LLM・OKF・出典を使う | [JSON・LLM・OKF 連携](guides/json-and-llm.md) |
| 実例（日本の所得税 OKF バンドル）を Studio・TS・CLI で試す | [実践例: jp-tax-okf を使う](guides/jp-tax-okf.md) |
| 定義を合成する、列挙（`oneOf`）・SKOS 語彙・タクソノミを扱う | [概念・語彙・タクソノミ](guides/schema.md) |
| 入力を検証する、SHACL・SPARQL・Turtle を使う | [検索・検証・SHACL・SPARQL](guides/validation.md) |
| 仮編集・差分・マージ・修正探索・有効期間を使う | [仮編集・差分・修正案・履歴](guides/changes.md) |
| CLI・Web エディタ・反実仮想・質問選択・監査・集計・適用日別ルール・HermiT を使う | [CLIと判定の確認](guides/decision-support.md) |
| テスト・W3C 回帰・ドキュメント確認を行う | [開発とテスト](guides/development.md) |

## W3C OWL 2 の回帰テスト

`test/w3c.test.ts` は、Ruby 版と同じ 98 件の W3C OWL 2 Conformance テスト（`test/w3c/cases.json`）を実行します。98 件すべてが通ります。TS 版にまだない推論が必要なケースを追加するときは、`test/w3c/manifest.ts` の `KNOWN_GAPS` に理由を付けて登録すると todo として扱われます。

## ライセンス

Copyright 2026 takeshi morita

Apache License 2.0 で公開しています。全文は [LICENSE](LICENSE)、著作権表示は [NOTICE](NOTICE) を参照してください。
