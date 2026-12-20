# 開発とテスト

## 動作要件

- Node.js 22.18.0 以上（TypeScript のネイティブ実行を使用）
- TypeScript 5.8（`strict: true` / `erasableSyntaxOnly: true` / `verbatimModuleSyntax: true` / `exactOptionalPropertyTypes: true`）
- ランタイム依存パッケージなし（ゼロ依存）

## コマンド一覧

```bash
npm run editor                # ビルドして onto-ts Studio（Web エディタ）を起動
npm run typecheck             # 型チェック（src・test・examples）
npm run build                 # dist/ へビルド（型定義・ソースマップ生成）
npm test                      # すべてのテストを実行
npm run test:package          # パッケージ化して別環境へのインストールを検証
npm run example:latte         # ラテのサンプルを実行
npm run test:hermit           # HermiT 照合テスト（要 JDK 17 + Maven）
npm run test:hermit:generated # 生成ケースによる HermiT 差分テスト
```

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
