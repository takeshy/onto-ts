# 判定と根拠

## 3 値分類の読み方

`onto-ts` の分類結果は、常に次の 3 つのいずれかになります。

| `status` | 意味 | 型安全な扱い |
| --- | --- | --- |
| `"entailed"` | 規則と事実から**所属が証明された** | `result.value` に概念メソッドが付与される |
| `"refuted"` | 規則と事実から**非所属が証明された** | 反例の根拠が `result.evidence` に入る |
| `"unknown"` | 所属・非所属のどちらも証明できていない | `result.explain()` や `snap.missingFacts(...)` で理由を確認 |

```ts
const res = snap.classify("latte", DairyFree);
switch (res.status) {
  case "entailed":
    console.log(res.value.allergyBadge());
    break;
  case "refuted":
    console.log(res.evidence.toText());
    break;
  case "unknown":
    console.log(res.explain());
    break;
}
```

## 根拠ツリーと Mermaid 出力

`Evidence` オブジェクトは木構造で証明経路を保持します。

- `evidence.toText()`：インデント付きの日本語テキスト
- `evidence.toJSON()`：プログラムから処理しやすい JSON 構造
- `evidence.toMermaid()`：Mermaid の `graph TD` 記法
- `evidence.sources`：証明に使われた事実の出典 ID 一覧

```mermaid
graph TD
  n1[":latte の :ingredients は閉鎖済みです。"] --> n4
  n2[":oats は :Plant と明示されています。"] --> n3[":Plant と :Dairy は排他的です。"]
  n3 --> n4[":latte の :ingredients の全値が :Dairy に属しません。"]
  n4 --> n5[":latte は :DairyFree と推論されました。"]
```

個別の証明ツリーに加えて、ルール全体や個体の判定結果を Mermaid の `graph LR` で出力できます。

```ts
import { schemaToMermaid, snapshotToMermaid } from "onto-ts";

// 規則の定義・必要条件・排他関係・列挙を図示（concept で絞り込み、labels で表示名を上書き可能）
const rulesDiagram = schemaToMermaid(cafe, { concept: "DairyFree", lang: "ja" });

// 指定した個体の概念・値の一致判定を成立・不成立・未確定の文字と色で表示
const resultDiagram = snapshotToMermaid(snap, "latte", { concept: "DairyFree", lang: "ja" });
```

## 未確定の理由と「足りない事実」

`unknown` のとき、`snap.explainNot(id, concept)` は満たせなかった条件を文章で返します。
さらに構造化されたデータが必要な場合は `snap.missingFacts(id, concept)` や `snap.report(id)` を使います。

```ts
const needs = snap.missingFacts("pc", "ChushoTokureiOption");
// 例: [{ kind: "value", property: "acquisition_cost", message: "..." }]

const report = snap.report("pc", { concepts: ["ChushoTokureiOption"] });
// status / explanation / evidence / citations / missing をまとめて取得
```

## 矛盾の検出（`InconsistencyError`）

排他的な型の共存、必要条件への違反、否定されたプロパティ値との衝突、同一性と相異性の矛盾などがあると、`world.reason()` は `InconsistencyError` を送出します。

```ts
import { InconsistencyError } from "onto-ts";

try {
  world.reason();
} catch (err) {
  if (err instanceof InconsistencyError) {
    for (const conflict of err.conflicts) {
      console.log(conflict.kind, conflict.subject, conflict.message);
      console.log(conflict.toText());
    }
  }
}
```

## メソッドの競合（`MethodConflictError`）

継承関係のない複数の概念が同じメソッド名を定義している場合、両方に属した個体では競合が記録されます。

- `snap.methodProviders(id, method)`：探索順の概念名一覧
- `snap.methodConflicts(id?)`：競合しているメソッドと概念のマップ
- `snap.methodEvidence(id, method)` / `snap.explainMethod(id, method)`：選択された提供元の根拠
- `world.reason({ strictMethods: true })`：競合があれば `MethodConflictError` を送出
