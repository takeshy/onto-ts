# Compatibility policy / 互換性方針

## Public interfaces in 1.x

The main entry points of `onto-ts` and `onto-ts-core` expose the same engine. `onto-ts-studio` depends on that engine and provides the local editor. `onto-ts/ai` re-exports `onto-ts-studio/ai`. Use package entry points instead of private files under `dist/` or `src/`.

The three packages follow semantic versioning independently. Starting with `onto-ts@1.1.1` and `onto-ts-studio@1.2.0`, internal dependencies use caret ranges. For example, `^1.1.0` accepts stable releases from 1.1.0 up to, but excluding, 2.0.0. A lockfile keeps the resolved versions until you update them.

The supported interfaces are the documented exports of `onto-ts` and `onto-ts/ai`, the optional Node.js entry point `onto-ts/hermit`, and the documented `onto-ts` commands, flags and machine-readable fields. The runtime uses ESM and requires Node.js 22.18.0 or later for Node usage. Browser consumers can use the core and AI entry points without the file or Java helpers.

Patch versions can correct inference, validation and diagnostic errors. Minor versions may add exports, optional inputs, result fields and commands. Removing a supported interface, making an optional input mandatory, or changing the meaning of an existing documented field incompatibly requires a major release. Consumers should tolerate additional output fields. Internal file paths, Studio markup, generated individual IDs, localized wording, proof traversal order and report layout may change. Store form answer keys and sessions instead of deriving IDs from path text.

## Data and schema evolution

| Format | 1.x policy |
| --- | --- |
| `onto-schema/1` | Preserve valid drafts and the documented JSON-LD subset. TypeScript methods must be supplied by the application. Versions before 1.2 reject definitions with `calculations`. |
| `onto/world/5` | Keep loading valid worlds against the original ontology. Retain its prefix, schema and fingerprint. |
| `onto/audit/1` | Preserve replay against the original schema. Evidence and citation changes can make a replay differ. |
| `onto/session/1` | Preserve valid sessions with matching fingerprint, subject, individual and judgements. |
| Decision tables | Keep the original table JSON or a Markdown `decision-table` block. OWL predicates and their fingerprint alone cannot represent outcomes or priorities. |

Incompatible persisted layouts need a new format identifier and documented migration steps. Compatibility is about reading earlier data with a later 1.x version. Newer data can contain features that older versions cannot interpret.

`SCHEMA_JSON_SCHEMA` and `factsJSONSchema()` use JSON Schema draft 2020-12. The contract covers the documented input shapes. Ordering, descriptions and the internal arrangement of schema definitions can change. Use `schemaFromJSON` and `worldFromFacts` for semantic validation, including references and vocabulary terms. A generated facts schema depends on the ontology and selected concept. Regenerate it after changing either.

The fingerprint covers `calculations`. Definitions without them keep the fingerprints of earlier versions.

A library upgrade and a policy revision are separate operations. `directlyLoadable` checks schema fingerprints. `storageCompatible` checks structural changes, including removed terms. Neither proves that every world will reason consistently under changed rules. Preview representative worlds with `before.diff(after).preview(snapshot)` and rerun retained cases. CI compares only the supplied examples and coverage. Review intentional changes before adopting new expectations.

## 日本語

`onto-ts`、`onto-ts-core`、`onto-ts-studio` は個別にバージョンを管理します。`onto-ts@1.1.1` と `onto-ts-studio@1.2.0` から、パッケージ間の依存には互換範囲を指定します。`^1.1.0` なら 1.1.0 以上 2.0.0 未満の安定版を利用できます。利用者が 3 つのバージョンをそろえる必要はありません。ロックファイルがある場合は依存を更新するまで解決済みの版が使われます。

1.x では `onto-ts`、Node.js 専用の `onto-ts/hermit` の文書化された公開 API、CLI コマンド・引数・機械可読な結果の項目を互換性の対象とします。パッチでは推論や検証の誤りを修正し、マイナー版では任意の引数や出力項目を追加できます。公開機能の削除、任意項目の必須化、既存項目の意味を壊す変更はメジャー版で行います。内部ファイル、画面構造、自動生成する個体 ID、表示文言、根拠の順序、帳票のレイアウトは変更される場合があります。

上表の形式の正しい既存データを、後続の 1.x で元の定義とともに読み込めるようにします。保存形式の互換性を壊す場合は新しい形式識別子と移行手順を用意します。セッションは指紋・対象・個体・判定項目の一致が必要です。決定表は結果と優先度を含む JSON または Markdown の表ブロックを保管してください。

JSON Schema は draft 2020-12 を使用します。文書化された入力構造を維持し、キーの順序や説明文、内部の定義構成は変更可能とします。定義や対象概念を変えたら入力用の JSON Schema を再生成し、参照と語彙を含む妥当性をライブラリでも確認します。

指紋には `calculations` も含まれます。`calculations` のない定義の指紋は以前の版と同じです。`calculations` を含む定義は 1.2 より前の版では読み込めません。

`directlyLoadable` は指紋、`storageCompatible` は用語削除を含む構造上の互換性を調べます。定義変更後の整合性と業務上の判定は、代表的な保存データの `preview` と旧テストの再実行で確認してください。
