# Changelog / 変更履歴

## onto-ts-core 1.6.0 · onto-ts-studio 1.7.0 · onto-ts 1.6.0

- HTML pages and Web Components can show several independent decisions from one form. They explain results using field labels and display the rule version and revision date, with a rule ID and export date as fallbacks.
- HTML と Web Component で、同じ回答に対する複数の判定と、項目名を使った理由を表示できます。冒頭に規程の版と改定日を表示し、未指定の場合はルールIDと出力日を使います。

## onto-ts-core 1.5.0 · onto-ts-studio 1.6.0 · onto-ts 1.5.0

- The bundled `onto-ts` skill now covers generating and checking offline HTML forms and Web Components, including decision tables.
- 同梱の `onto-ts` スキルに、判定フォームや決定表を単一 HTML・Web Component として出力し、動作を確認する手順を追加しました。

- Studio, `generateWebComponent()` and `generate -o shipping.js --element onto-shipping` export a single script for embedding a form or decision table. Each instance exposes `.value`, `.reset()` and a `decision` event.
- Studio、`generateWebComponent()`、`generate -o shipping.js --element onto-shipping` で判定フォームや決定表を単一 JS に書き出せます。埋め込み先から `.value` と `.reset()` で各フォームを操作し、`decision` イベントで結果を受け取れます。

- Offline pages now run embedded decision tables or a JSON table supplied via `--table`. Studio can export the table being edited. The page highlights selected rows, pending checks and conflicts.
- Markdown 内の決定表、`--table` で指定した JSON、Studio で編集中の表をオフラインの判定ページにできます。採用行、確認待ち、競合を表で確認できます。

- Studio's **Web page** preview, `generateHTML()` and `onto-ts generate rules.md -o rules.html` export an interactive offline decision form with its rules, explanations and sources.
- Studio の **Webページ**、`generateHTML()`、`onto-ts generate rules.md -o rules.html` で、判定理由・出典・図解を確認できるオフラインの判定フォームを単一HTMLとして書き出せます。

- Studio's decision table editor can change the conditions, rows and sources of a table embedded in the document. Edits now survive language switches and other changes.
- Studio の決定表では、文書に埋め込まれた表の条件・行・出典も変更できます。編集内容は、言語の切り替えやほかの変更をしても残ります。

- Forms and `createChecker` now list the inputs behind a negated condition in `missing`. For a rule such as "not Premium", the list used to be empty.
- フォームと `createChecker` の `missing` に、否定した条件の判定に必要な項目も入るようになりました。以前は「Premium でない」のような規則で空になっていました。

## onto-ts-core 1.4.0 · onto-ts 1.4.0

- `npx onto-ts generate rules.md -o rules.ts` writes one judgement as a typed function with its definition, and a `node:test` file that keeps the original expectations. `--check` finds outdated files in CI.
- `generateModule` does the same from TypeScript. `createChecker` decides a concept from a flat object and returns the explanation, missing inputs and citations. Bad input and contradictions are results, not exceptions.
- `schema.form(concept, { subject })` asserts the type of the input instead of asking for it.
- The reasoner now decides conclusions that hold in every case of an unresolved union. From "A or B" and "K" it proves "(A and K) or (B and K)", which used to be `unknown`. The explanation lists each case. A world where every case is contradictory is now reported as inconsistent. The search is bounded, and a result beyond the bound stays `unknown`.
- The reasoner resolves double negation ("not (not A)" is A) and recognizes conditions that hold for every individual, such as "A or not A", also inside other conditions. These used to stay `unknown`.
- Requirements that a property with at most one value cannot meet are now reported as inconsistent. Examples are two values for a `functional` property, disjoint classes for its only value, and number ranges or counts that exclude each other. The reasoner used to miss some of them and return a result, so an ontology with such a contradiction can now raise `InconsistencyError`.

`npx onto-ts generate rules.md -o rules.ts` で、1つの判定を定義ごと型付き関数として書き出せます。元の期待値を引き継いだ `node:test` のテストも作ります。CI では `--check` で再生成忘れを検出できます。TypeScript からは `generateModule` を使います。`createChecker` は平らなオブジェクトから判定し、理由・不足している入力・出典を返します。不正な入力と矛盾も、例外ではなく結果として返します。`schema.form(concept, { subject })` では、入力の型を質問せずに指定できます。

「A か B」のどちらか決まらなくても、どの場合でも成り立つ結論を導けるようになりました。「A か B」と「K」から「（A かつ K）か（B かつ K）」を導けます。以前は `unknown` でした。説明には場合ごとの根拠が出ます。どの場合も矛盾する事実は、不整合として報告します。調べる量には上限があり、超えた判定は `unknown` のまま残ります。

「A でない、ではない」を A として扱い、「A か A でない」のようにどの個体でも成り立つ条件も見分けるようになりました。ほかの条件の中にあっても判定できます。以前は `unknown` でした。

値が 1 つまでのプロパティでは満たせない条件を、不整合として報告するようになりました。`functional` なプロパティへの 2 個の要求、その 1 つの値に対する排他な型の要求、両立しない数値の範囲や個数などです。以前は一部を見逃して判定を返していたため、こうした矛盾を含む定義では、新たに `InconsistencyError` が発生することがあります。

## onto-ts-core 1.3.1 · onto-ts 1.3.1

- Focused Mermaid diagrams now show disjoint concepts from either side of the pair, with one edge per pair.

Mermaid 図で概念を絞り込んだとき、排他関係のどちら側を指定しても両方の概念と排他の線が表示されます。

## onto-ts-core 1.3.0 · onto-ts 1.3.0 · 2026-12-28

- `schemaToMermaid` draws concept definitions and their dependencies. Use `concept` to focus on one rule and `labels` to customize display names.
- `snapshotToMermaid` shows an individual's classification and value checks with text and colors for entailed, refuted and unknown results. Both exports support Japanese and English.

`schemaToMermaid` で概念の定義と条件のつながりを描けます。`concept` で対象を絞り、`labels` で表示名を変更できます。`snapshotToMermaid` では、指定した個体の判定を成立・不成立・未確定の文字と色で示します。どちらも日本語と英語に対応しています。

## onto-ts-studio 1.5.0 · 2026-12-25

- **Overview** in the diagram draws every concept that takes part in a rule, with an arrow to each concept it uses. Choose a test result to color the concepts it went through and to see the values and individuals behind it. Click a box to edit the concept.
- **← Back** returns to the view before a jump, with the same cards open and the same scroll position.

図解に **全体図** を追加しました。規則に関わるすべての概念と、使っている概念への矢印を描きます。テストの判定を選ぶと、関わった概念に判定の色が付き、使われた値と個体が分かります。箱を押すと、その概念の編集へ移ります。**← 戻る** で、移動する前の表示に、開いていたカードとスクロール位置のまま戻れます。

## onto-ts-studio 1.4.0 · 2026-12-25

- The diagram can rename, delete and add the individuals of an enumeration (`oneOf`). A new ID also applies to conditions and test data that name the individual.
- Conditions and test data offer the listed individuals to choose from. A reference to any other individual in test data is chosen from the individuals of the case, or typed as another ID. Before, a field with a value only suggested IDs that contained that value.

図解で、列挙（`oneOf`）の個体の ID の変更、削除、追加ができるようになりました。ID を変えると、条件とテストデータの同じ個体も変わります。条件とテストデータでは、列挙した個体を一覧から選べます。それ以外の個体への参照も、ケース内の個体から選ぶか、ほかの ID を入力できます。以前は、値の入った欄には、その値を含む ID しか候補に出ませんでした。

## onto-ts-core 1.2.0 · onto-ts-studio 1.3.0 · onto-ts 1.2.0 · 2026-12-25

- `c.oneOf([...])` (`oneOf` in JSON, `owl:oneOf` in JSON-LD) lists every individual of a class. The individuals differ from each other. JSON facts with a name outside the list are reported as errors when the class is the range of the property.
- Vocabulary properties can be closed. With `v.distinct()` (`distinct` in JSON, `owl:AllDifferent` in JSON-LD), a closed list refutes a term that is not in it. Without the declaration the result stays `unknown`, as before.
- Schemas that use neither keep their fingerprint.

概念に属する個体をすべて並べる `c.oneOf([...])` を追加しました。並べた個体は互いに別個体になり、値域に使うと、事実の JSON にある一覧外の名前を誤りとして知らせます。語彙を指すプロパティも値を閉じられます。`v.distinct()` で語が互いに別だと宣言すると、閉じた一覧にない語を否定できます。どちらも使わないスキーマの指紋は変わりません。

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
