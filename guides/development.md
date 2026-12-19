# 開発とテスト

## 動作要件

- Node.js 22.18.0 以上（TypeScript のネイティブ実行を使用）
- TypeScript 5.8（`strict: true` / `erasableSyntaxOnly: true` / `verbatimModuleSyntax: true` / `exactOptionalPropertyTypes: true`）
- ランタイム依存パッケージなし（ゼロ依存）

## コマンド一覧

```bash
npm run typecheck      # 型チェック（src・test・examples）
npm run build          # dist/ へビルド（型定義・ソースマップ生成）
npm test               # すべてのテストを実行
npm run example:latte  # ラテのサンプルを実行
```

## W3C OWL 2 Conformance テスト

[test/w3c.test.ts](../test/w3c.test.ts) は、Ruby 版と同じ 98 件の W3C OWL 2 テストケース（[test/w3c/cases.json](../test/w3c/cases.json)）を実行します。

```bash
node --test test/w3c.test.ts
```

## ドキュメント（GitHub Pages）のローカル確認

ドキュメントサイトは Docsify で構成されており、`main` ブランチへの push 時に [.github/workflows/docs.yml](../.github/workflows/docs.yml) が GitHub Pages へ自動デプロイします。

ローカルで確認するには、リポジトリのルートで任意の静的 HTTP サーバを起動して `docs/` 相当の構成を確認できます。

```bash
# 例: _site を組み立ててローカルで確認
mkdir -p _site
cp -r docs/. _site/
cp -r MANUAL.md README.md API.md guides _site/
npx --yes serve _site
```
