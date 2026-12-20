# Changelog / 変更履歴

## 1.0.0 · Unreleased / 公開準備中

### Upgrading from 0.6.1

1. Use Node.js 22.18.0 or newer and ESM imports from `onto-ts` or `onto-ts/hermit`. The optional verifier also needs JDK 17 and Maven.
2. Keep the original schema with each saved world. This release retains `onto/world/5` and `onto-schema/1`. A library upgrade alone requires no data conversion. For changed ontologies, review `before.diff(after)` and run `onto-ts ci before.md after.md` against retained tests.
3. Check consumers of comparison and audit results. Unavailable checks are counted separately. `replayAudit().matched` now also requires matching proof and source data, so an edited source title can change it without changing a classification. Historical Japanese audit records without a locale remain readable.
4. Review [the compatibility policy](COMPATIBILITY.md) before pinning generated schemas or persisting report output.

### Added

- Decision forms with nested and repeated items, explicit membership and closure answers, input mappings, undo and saved sessions.
- Decision tables with priority, exclusion, overlap and gap diagnostics, plus a Studio editor. Save Markdown with the table or retain the table JSON alongside the schema.
- Integer calculations with recorded steps, source-preserving derived facts, Markdown and HTML reports, and local module composition.
- Combined test generation, condition coverage and MC/DC, evidence comparisons, and revision checks in the CLI. Use `--before-table` and `--after-table` for separate tables.

### Fixed during 1.0 preparation

- Compare final decisions even when row predicates stay identical. Detect removed vocabularies and terms even outside the test data.
- Limit report inputs to the selected individual by default. Use `--all-facts` only when the full input is intended.
- Keep nested form paths, literal underscores and repeated rows distinct. Studio can run tests before any file has been opened.

### 0.6.1 からの移行

Node.js 22.18.0 以上と ESM を使用します。保存形式は `onto/world/5`、定義は `onto-schema/1` を維持するため、ライブラリだけの更新ならデータ変換は不要です。定義を改定する場合は旧定義と保存データを残し、`onto-ts ci before.md after.md` で旧版の期待値を確認してください。

比較不能な判定は回帰・修正と区別します。監査の再実行では判定に加えて根拠と出典も照合するため、出典名の変更だけでも `matched` は false になります。従来の言語指定がない日本語の監査記録も読み込めます。

1.0 では多階層フォーム、決定表、例外の優先順位、計算値の反映、レポート、モジュール合成、条件網羅・MC/DC、改定検査を追加しました。決定表の最終結果の変化と用語の削除も検査できます。レポートの入力は既定で対象個体だけです。全件出力には `--all-facts` を使います。詳細は[互換性方針](COMPATIBILITY.md)を参照してください。
