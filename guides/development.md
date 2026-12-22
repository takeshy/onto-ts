# 開発とテスト

## 動作要件

- Node.js 22.18.0 以上（TypeScript のネイティブ実行を使用）
- TypeScript 5.8（`strict: true` / `erasableSyntaxOnly: true` / `verbatimModuleSyntax: true` / `exactOptionalPropertyTypes: true`）
- 推論エンジン `onto-ts-core` はランタイム依存ゼロ

## npm ワークスペース

リポジトリのルートで `npm ci` を実行します。Core、Studio、ルートの順にビルドされ、それぞれの `dist/` に出力されます。

| 場所 | パッケージ | 役割 |
| --- | --- | --- |
| `packages/core/` | `onto-ts-core` | 推論、検証、データ形式、決定表、テスト |
| `packages/studio/` | `onto-ts-studio` | ブラウザ UI、ローカルサーバー、AI・MCP、Storybook |
| ルート | `onto-ts` | Core の再エクスポート、CLI、HermiT、AI の互換エントリ |

Core は Studio に依存しません。Studio は `onto-ts-core` と `onto-ts-core/integration` からエンジンを参照します。パッケージをまたぐソースの相対 import は使いません。Core のみをビルドする場合は `npm run build -w onto-ts-core`、Studio を単体で起動する場合は `npm start -w onto-ts-studio -- --port 4400` を使います。

## パッケージごとのリリース

変更したパッケージだけを更新・公開します。たとえば Studio の修正を次のパッチ版として公開する場合は、リポジトリのルートで次を実行します。機能追加の場合は `patch` を `minor` に変更します。すでに公開予定の版に更新済みなら、最初の行は省略します。

```bash
npm version patch -w onto-ts-studio --no-git-tag-version
npm run typecheck
npm test
npm run test:package
npm publish -w onto-ts-studio --dry-run
```

`npm run test:package` は各パッケージ固有のバージョンで tarball を作り、一時プロジェクトにオフラインでインストールして、依存関係、型、公開 API、両方の起動コマンドを検査します。変更内容と `packages/studio/package.json`、`package-lock.json` を確認してコミットしたら、`npm publish -w onto-ts-studio` で Studio だけを公開します。Git タグを付ける場合は `onto-ts-studio@1.2.0` のようにパッケージ名を含めます。

Core 単独の公開には `-w onto-ts-core` を使います。ルートの `onto-ts` は `-w` を省きます。依存先の新しい API が必須になった場合は、利用側の依存範囲の下限を引き上げ、依存先を先に公開します。互換範囲内の更新に合わせて他のパッケージを再公開する必要はありません。

## コマンド一覧

```bash
npm run editor                # ビルドして onto-ts Studio（Web エディタ）を起動
npm run storybook             # Studio の Storybook を起動
npm run build-storybook       # storybook-static/ に静的ファイルを生成
npm run typecheck             # 全パッケージ・テスト・サンプルの型チェック
npm run build                 # 各パッケージの dist/ へビルド
npm test                      # すべてのテストを実行
npm run test:package          # パッケージ化して別環境へのインストールを検証
npm run example:latte         # ラテのサンプルを実行
npm run test:hermit           # HermiT 照合テスト（要 JDK 17 + Maven）
npm run test:hermit:generated # 生成ケースによる HermiT 差分テスト
```

## Studio の Storybook

リポジトリのルートで初回に `npm ci` を実行し、`npm run storybook` で起動します。表示された URL（既定は `http://127.0.0.1:6007`）を開いてください。Studio サーバーの起動や API キーは不要です。

- **Editor → Diagram** で図解を編集できます。下部の **Controls** で表示言語やサンプルを切り替えます。
- **Workspace** で階層の異なる同名ファイル、タブ、結合モジュール、ファイル履歴、AI・MCP の参照範囲を確認できます。**Validate Folder** の **missing** で依存先が見つからない状態も再現できます。
- **AI → Review Proposal** で送料無料の下限を変更し、**適用** すると判定が再計算されます。**History → Restored After AI Edit** では適用から復元までを自動実行します。**Interactions** で検査結果を確認できます。
- **AI → Live Call** では音声モデルの切り替えやミュートを、**Plugins** と **MCP** では有効化や共有・停止の操作を試せます。

Story は Studio の HTML、CSS、編集・判定処理を使います。AI 応答、CLI、音声、MCP はブラウザ内でシミュレートします。マイクへのアクセスや外部サービスへの送信はなく、共有 URL はダミーです。設定と編集内容は Story や Controls を切り替えるとリセットされます。

Story とモックは `packages/studio/stories/` にあります。各パッケージの `src/` を編集した場合は `npm run build` で `dist/` を更新してください。Storybook は開発用で、npm の配布物には含めません。

## W3C OWL 2 Conformance・JSON-LD テスト

[test/w3c.test.ts](../test/w3c.test.ts) は、Ruby 版と同じ 98 件の W3C OWL 2 テストケース（[test/w3c/cases.json](../test/w3c/cases.json)）を実行します。
[test/jsonld.test.ts](../test/jsonld.test.ts) は JSON-LD ラウンドトリップと Turtle のデータ型制約の相互運用性を検証します。

```bash
node --test test/w3c.test.ts
node --test test/jsonld.test.ts
```

## ドキュメント（GitHub Pages）のローカル確認

ドキュメントサイトは Docsify（既定は英語 `/`、日本語は `/ja/`）で構成されており、`main` ブランチへの push 時に [.github/workflows/docs.yml](https://github.com/takeshy/onto-ts/blob/main/.github/workflows/docs.yml) が GitHub Pages へ自動デプロイします。

```bash
# 例: _site を組み立ててローカルで確認
mkdir -p _site/ja
cp -r docs/. _site/
cp CHANGELOG.md COMPATIBILITY.md _site/
cp -r MANUAL.md API.md CHANGELOG.md COMPATIBILITY.md guides _site/ja/
cp README.ja.md _site/ja/README.md
npx --yes serve _site
```
