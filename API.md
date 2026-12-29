# onto-ts 公開 API 一覧

`onto-ts`（および 1.1.0 で分割された `onto-ts-core` / `onto-ts-studio`）の主な公開 API を用途別にまとめます。各機能の詳しい使い方は [使い方マニュアル](MANUAL.md) と目的別ガイドを参照してください。

## パッケージ構成

| パッケージ | 主な内容 |
| --- | --- |
| `onto-ts-core` | ランタイム依存ゼロの推論・検証・JSON-LD・テスト・決定表エンジン（Node.js / ブラウザ対応） |
| `onto-ts-studio` | ローカル Web エディタ（`npx onto-ts-studio`）、Node.js 組み込みサーバー（`editorServer` / `serveEditor`）、およびモデル非依存 AI ツール（`onto-ts-studio/ai`） |
| `onto-ts` | `onto-ts-core` の全エクスポート、`onto-ts/ai`、`onto-ts/hermit`、CLI（`npx onto-ts`）をまとめたパッケージ |

## 機能別インデックス

| 用途 | 主な入口 |
| --- | --- |
| AI ツール（`onto-ts/ai`・`onto-ts-studio/ai`） | `ONTOLOGY_TOOLS`, `runOntologyTool`, `isOntologyToolName`, `DESCRIBE_ONTOLOGY_TOOL_NAME`, `CLASSIFY_WITH_ONTOLOGY_TOOL_NAME`, `VALIDATE_ONTOLOGY_TOOL_NAME`, `FACTS_FORMAT` |
| Studio サーバー（`onto-ts-studio`） | `editorServer`, `serveEditor` |
| [判定フォームと入力マッピング](guides/decision-support.md) | `schema.formSubjects()`, `schema.form(concept, options)`, `schema.mapping(concept, paths, options)`, `form.evaluate(answers)`, `form.session()`, `form.resume(data)` |
| 決定表・例外と診断 | `compileDecisionTable(schema, table)`, `policy.schema`, `policy.evaluate(facts, id)`, `policy.diagnose(limit)` |
| 1.x の互換性 | [互換性方針](COMPATIBILITY.md)、`before.diff(after).removedTerms`、`removedVocabularies` |
| 決定表の改定検査 | `compareOntologySuites(before, after, cases, { beforeTable, afterTable }).decisions` |
| 計算値の反映・レポート・CI | `snap.derive(id, formulas, bindings)`, `renderDecisionReport(report, options)`, `checkOntologyRevision(before, after, tests, options)` |
| 条件網羅・改定の比較 | `generateCombinationTests(schema, options)`, `createSuiteRunner(schema, options)`, `compareOntologySuites(before, after, cases)`, `coverage.conditions`, `coverage.mcdc` |
| 計算・出典・定義ファイルの結合 | `snap.calculate(id, formulas)`, `diff.citationChanges(id?)`, `composeOntologies(entry, modules)` |
| [CLIと判定の確認](guides/decision-support.md) | `evaluateOntologySuite`, `generateBoundaryTests`, `generateTypes`, `generateModule`, `generateHTML`, `generateWebComponent`, `createChecker`, `snap.nextQuestion`, `answerQuestion`, `snap.audit`, `replayAudit`, `schemaTimeline`, `snap.aggregate`, `factsJSONSchema(schema, { concept })`, `snap.missingFacts(id, concept, { recursive: true })`, `snap.counterfactuals(id, concept, { target, inputs, maxChanges, maxTrials, limit })`, `snap.incremental`, `snap.recomputedIds`, `before.diff(after).explain({ lang })` |
| HermiT (Node.js) | `import { verifyUnknown, checkWithHermit } from "onto-ts/hermit"` |
| スキーマ定義・合成 | `define({ prefix, fragments })`、`fragment(name, fn)`、`s.import(...)`、`s.title(...)`、`s.comment(...)`、`s.version(...)`、`s.concept(...)`、`s.propertyChain(...)`、`s.disjointProperties(...)` |
| 規則の出典・注釈 | `s.source(id, info)`、`c.cites(...)`、`c.comment(...)`、`c.prefLabel` / `altLabel` / `definition`、`schema.lookup(text, { lang })` |
| SKOS 語彙 | `s.vocabulary(name, fn)`、`v.term(name, { code, deprecated, replacedBy })`、`t.broader` / `narrower` / `related` / `exactMatch` / `closeMatch`、`world.withTermReplacements()` |
| 列挙と、語の相異性 | `c.oneOf([...])`、`v.distinct()`、`schema.valueChoices(property)` |
| クラス式・制約 | `allValuesFrom`、`someValuesFrom`、`hasValue`、`unionOf`、`intersectionOf`、`complementOf`、`dataSomeValuesFrom`、`dataAllValuesFrom`、`minCardinality`、`maxCardinality`、`exactCardinality`、`dataMinCardinality`、`dataMaxCardinality`、`dataExactCardinality` |
| 事実の編集 | `schema.newWorld()`、`world.individual(id, { type, source })`、`world.get(id)`、`rec.set(prop, val, { source })`、`rec.retractValue`、`rec.assertType` / `retractType`、`rec.assertNotType` / `retractNotType`、`rec.assertNot` / `retractNot`、`rec.closeProperty` / `openProperty`、`world.assertSame` / `retractSame`、`world.assertDifferent` / `retractDifferent` |
| 推論・型安全な分類 | `world.reason({ strictMethods, previous })`、`snap.classify(id, token)`、`snap.classification(id, concept)`、`snap.status(id, concept)`、`snap.match(id, tokens)`、`snap.is(ind, token)`、`snap.as(id, token)`、`snap.classifyValue(id, prop, val)` |
| 根拠・説明・出典 | `snap.evidence`、`snap.explain`、`snap.explainNot`、`snap.relationEvidence`、`snap.valueEvidence`、`snap.negativeEvidence`、`snap.identityEvidence`、`snap.differenceEvidence`、`snap.methodEvidence`、`snap.explainMethod`、`evidence.toText()`、`evidence.toJSON()`、`evidence.toMermaid()`、`evidence.sources` |
| 構造化レポート・不足事実 | `snap.report(id, options)`、`snap.missingFacts(id, concept, { lang })`、`individualReport`、`missingFacts`、`collectCitations` |
| OWL と JSON-LD | [`schemaToJSONLD`、`schemaFromJSONLD`、`OntologyJSONLD`](guides/json-and-llm.md) |
| JSON スキーマ・LLM・OKF | `schemaFromJSON`、`schemaToJSON`、`axiomToJSON`、`SCHEMA_JSON_SCHEMA`、`SCHEMA_JSON_FORMAT`、`SchemaJSONError`、`worldFromFacts`、`FactsJSONError`、`lintSchema`、`extractOntologyJSON`、`extractOntologyFacts`、`ontologyDocument`、`summarizeOntology`、`validateOntology`、`evaluateFacts`、`evaluateOntologyTest` |
| メソッド解決・競合 | `snap.methodProviders(id, method)`、`snap.methodConflicts(id?)`、`snap.checkMethodConflicts()`、`MethodConflictError` |
| 検索・同一性 | `snap.instancesOf(concept)`、`snap.subjects(prop, val)`、`snap.shortestPath(from, to, prop?)`、`snap.sameAs(a, b)`、`snap.differentFrom(a, b)`、`snap.identityPairs()` |
| 出典の監査・証明探索 | `world.source(id, { name, url })`、`snap.factsFrom(src)`、`snap.dependsOn(id, concept, src)`、`snap.essentialSources(id, concept)`、`snap.withoutSource(src)`、`world.retractSource(src)`、`snap.proofs(id, concept, { limit, maxTrials })` |
| タクソノミ・スキーマ解析 | `schema.taxonomy()`、`schema.unsatisfiableConcepts()`、`schema.explainUnsatisfiable(c)`、`schema.subsumption(child, parent)`、`schema.inferredParentsOf(c)`、`schema.equivalentConcepts(c)`、`schema.disjointness(a, b)`、`schema.inferredDisjointWith(c)`、`schema.redundantAxioms()`、`schema.fingerprint` |
| スキーマ差分・プレビュー | `schema.diff(other)`（`directlyLoadable` / `storageCompatible` / `semanticDiff()` / `preview(snap, { ensureContract })`）、`schema.semanticDiff(other)` |
| 検証・契約・仕様テスト | `profile(schema, fn)`（`validate` / `toShacl`）、`contract(schema, fn)`（`validate` / `forSchema`）、`spec(schema, fn)`（`SpecFailure`） |
| 仮編集・差分・取引・マージ | `world.whatIf(fn)`、`snap.whatIf(fn)`、`snap.toWorld()`、`before.diff(after)`、`world.transaction(opts, fn)`、`world.factDiff(other)`（`applyTo` / `reverse` / `toJSON` / `save`）、`base.merge(local, remote, opts)`（`conflicts` / `resolve` / `applyTo`） |
| 修正案の探索（Repairs） | `world.repairs(opts)`、`world.repairsFor(contract, opts)`、`report.candidates`、`report.diagnostics`、`report.explainFailure()`、`report.recheck(world, cand)`、`report.applyTo(world, cand, opts)` |
| 有効期間（Timeline） | `world.timeline()`、`tl.assertType` / `assertNotType` / `assertNot` / `set`（`validFrom` / `validUntil` / `source`）、`tl.worldAt(at)`、`tl.reason({ at })`、`tl.diff({ from, to })`、`tl.validate(contract, { during })`、`tl.intervals(id, opts)`、`tl.toJSON()` / `save(path)` / `schema.loadTimeline(path)` |
| 保存・Turtle・Mermaid・SPARQL | `world.toJSON()` / `schema.worldFromJSON(raw)`、`world.save(path)` / `schema.loadWorld(path)`、`schema.toTurtle()`、`world.toTurtle()`、`snap.toTurtle()`、`tl.toTurtle()`、`schema.worldFromTurtle(ttl)`、`schema.inferredAxiomsToTurtle()`、`schema.taxonomyToMermaid({ inferred })`、`schemaToMermaid(schema, opts)`、`snapshotToMermaid(snap, id, opts)`、`snap.toRdfGraph()`、`snap.sparql(query)` |

---

## 主な型の概要

### `ClassificationResult<M>`

`snap.classify(target, conceptToken)` の返り値（判別共用体）です。

```ts
type ClassificationResult<M extends MethodMap> =
  | { readonly status: "entailed"; readonly value: ProjectedIndividual & M; readonly evidence: Evidence }
  | { readonly status: "refuted"; readonly evidence: Evidence }
  | { readonly status: "unknown"; readonly evidence: Evidence; explain(): string };
```

### `PropertyOptions`

`c.property(name, options)` で指定できる主なオプションです。

- `type`: `"object"`（既定） | `"integer"` | `"string"` | `"boolean"` | `"date"`
- `multiple`: `boolean | null`
- `vocabulary`: SKOS 語彙名（指定すると `type: "term"` として扱う）
- `domain` / `range`: 定義域・値域の概念名
- `inverseOf` / `subPropertyOf` / `disjointWith`: 関係プロパティ間の公理
- `transitive` / `symmetric` / `functional` / `inverseFunctional` / `reflexive` / `irreflexive` / `asymmetric`: OWL プロパティ特性
- `label` / `sources`: 表示名と出典 ID

### `EvaluationResult`（OKF / LLM ツール向け）

`evaluateFacts(schema, facts, options)` は例外を投げず、次の判別共用体を返します。

```ts
type EvaluationResult =
  | { readonly status: "ok"; readonly individuals: readonly IndividualReport[] }
  | { readonly status: "inconsistent"; readonly conflicts: readonly { message: string; explanation: string; citations: readonly Citation[] }[] }
  | { readonly status: "invalid_facts"; readonly issues: readonly SchemaJSONIssue[] };
```

### エラークラス

- `InconsistencyError`：論理的不整合（`error.conflicts` に `Conflict[]`）
- `MethodConflictError`：独立概念間のメソッド競合（`error.conflicts` に個体・メソッド別の競合概念一覧）
- `ProjectionError`：単一値プロパティに複数値が推論された場合など、投影時のエラー
- `StaleWorldError`：`FactDiff` や `RepairReport` 適用時に、対象 `World` の明示事実が変更されていた場合
- `SchemaJSONError` / `FactsJSONError`：JSON スキーマ・事実の検証エラー（`error.issues` に JSONPath 付きの箇所一覧）
- `SpecFailure`：`spec(...)` のシナリオ失敗（`error.failures` に失敗メッセージ一覧）

## 判定ルールを Mermaid で表示する

`schemaToMermaid(schema, { lang: "ja" })` は概念の定義、必要条件、排他関係を描きます。矢印は条件からその条件を参照する概念に向かいます。`concept` で対象を指定すると、その定義からたどれる範囲を表示します。`labels` に概念名・プロパティ名と表示名の対応を渡すと、その呼び出しだけ名称を上書きできます。

```ts
import { schemaToMermaid, snapshotToMermaid } from "onto-ts-core";
const rules = schemaToMermaid(schema, { lang: "ja" });
const result = snapshotToMermaid(snapshot, "latte", { concept: "DairyFree", lang: "ja" });
```

`snapshotToMermaid` は指定した個体の概念と値の一致判定を成立・不成立・未確定の文字と色で示します。関連先の個体に対する条件や、判定を付けていない式は無色です。個別の証明手順には `snapshot.evidence(id, concept).toMermaid()` を使えます。いずれも出力は Mermaid 文字列です。
