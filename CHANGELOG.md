# Changelog / 変更履歴

## onto-ts 1.2.0 · onto-ts-core 1.2.0 · Unreleased

- Decide many records at once with `evaluateBatch()` or `onto-ts batch rules.md rows.csv`. Each row is evaluated on its own, so an invalid or inconsistent row never blocks the others. The summary counts results, table outcomes and missing fields.
- `parseBatchRows()` reads CSV, TSV, JSONL and JSON arrays. The CLI also decodes other encodings such as Shift_JIS.
- Put formulas in the rules with `calculations`. Tests, CI, batches, forms, decision tables and Studio calculate before they judge, and explanations show the formula and its inputs. Missing facts and questions ask for the inputs. Try `examples/order-total.md`.
- `onto-ts calculate` and `report` use the calculations in the rules without `--formulas`. `diff` and `ci` list `changedCalculations`.
- `onto-ts` now requires `onto-ts-core` 1.2.0 or later within 1.x.

`evaluateBatch()` と `onto-ts batch` で、多数のデータをまとめて判定できます。1行ずつ独立に判定するため、入力の誤りや矛盾がある行は他の行に影響しません。判定結果、決定表の結果、不足項目の件数も集計します。CLI は CSV、TSV、JSONL、JSON 配列を読み込み、Shift_JIS などの文字コードも指定できます。

定義に `calculations` として計算式を含められます。テスト、CI、一括判定、フォーム、決定表、Studio のすべてが計算してから判定し、根拠に式と入力値を示します。入力が足りないときは、結果ではなく足りない入力を尋ねます。計算式の変更も既存のテストで検査できます。`examples/order-total.md` で試せます。

## onto-ts-studio 1.3.0 · Unreleased

- Open, test and edit rules with `calculations` in **Rules JSON**. The assistant can draft them and no longer supplies calculated values as facts.
- Requires `onto-ts-core` 1.2.0 or later within 1.x.

`calculations` を含む規則を開き、**ルール定義** で編集してテストできます。AI アシスタントは計算式を下書きでき、計算で求める値を事実として入力しません。`onto-ts-core` 1.2.0 以上が必要です。

## onto-ts-studio 1.2.0 · 2026-12-22

- Use **▾ → Delete** to remove a file and its revision history from a Studio project. The original file stays on disk.
- Studio accepts compatible Core 1.x updates. MCP reports the installed Studio version.

ファイル横の **▾ → 削除** で、PC 上の元ファイルを残したままプロジェクトからファイルと履歴を削除できます。Core は互換範囲内で個別に更新でき、MCP はインストールされた Studio のバージョンを返します。

## onto-ts 1.1.1 · 2026-12-22

- Core and Studio can now release independently. The root package accepts compatible updates to either dependency from 1.1.0 onward within 1.x.

Core と Studio を個別にリリースできるように、依存バージョンを 1.1.0 以上 2.0.0 未満の互換範囲に変更しました。

## 1.1.0 · 2026-12-22

### Added

- Split the dependency-free engine into `onto-ts-core` and the local editor into `onto-ts-studio`. The `onto-ts` package preserves its library exports, AI tools, HermiT adapter and CLI. Both `onto-ts editor` and `onto-ts-studio` start the same editor.
- Studio folder workspaces with nested files, tabs, per-file revisions, cross-file validation and opt-in AI and MCP access.
- A development Storybook for the Studio editor, AI chat and voice, revision history, plugins and MCP sharing, with simulated services.
- Optional Studio assistant for rule drafts, test proposals and explanations, with review before applying changes. The `onto-ts/ai` entry point exposes the shared ontology tools.
- Studio plugins for provider profiles, Codex and Claude CLI, Gemini Live, OpenAI Realtime and read-only MCP sharing. Compare and restore local rule and test revisions in History.

### Changed

- `schema.toTurtle()` now includes the title, version, labels, sources and term details that JSON-LD already had. Facts in Turtle write dates as `xsd:date` and vocabulary terms with the IRI the schema uses. `worldFromTurtle` still reads the previous form.
- JSON-LD definitions now list the parents of a class in `owl:equivalentClass`, as Turtle does. OWL tools no longer infer the parent from the other conditions alone. Earlier files still load with the same meaning, but older onto-ts versions read the listed parents as extra conditions.

### 1.0.0 からの変更

エンジンを `onto-ts-core`、エディタを `onto-ts-studio` に分けました。`onto-ts` の公開 API と CLI は引き続き使えます。Studio にはフォルダ単位の編集、変更履歴、AI アシスタント、MCP 共有を追加しました。

`schema.toTurtle()` は題名・版・表示名・出典・用語の詳細も出力し、事実の Turtle は日付を `xsd:date`、用語を語彙の IRI で書きます。以前の形式も `worldFromTurtle` で読み込めます。JSON-LD の定義（`owl:equivalentClass`）には親も条件として含めます。以前のファイルも同じ意味で読み込めますが、旧版の onto-ts は新しいファイルの親を追加の条件として読みます。

## 1.0.0 · 2026-12-20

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
