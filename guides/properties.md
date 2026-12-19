# プロパティと同一性

## プロパティの型とオプション

```ts
c.property("ingredients", { multiple: true, domain: "Drink", range: "Ingredient" });
c.property("price", { type: "integer", functional: true });
c.property("acquired_on", { type: "date", functional: true });
c.property("origin", { vocabulary: "origins" });
```

サポートするデータ型は `object`（既定）・`integer`・`string`・`boolean`・`date`（`YYYY-MM-DD`）・`term`（`vocabulary` 指定時）です。

## 関係プロパティの公理

オブジェクトプロパティには次の OWL 公理を指定できます。

| オプション / DSL | 推論される内容 |
| --- | --- |
| `subPropertyOf` | 下位プロパティの辺を上位プロパティへ伝播 |
| `inverseOf` | 逆向きの辺を自動生成 |
| `symmetric: true` | 対称な辺を自動生成 |
| `transitive: true` | 推移閉包を展開 |
| `reflexive: true` | すべての個体に自己参照を付与 |
| `irreflexive: true` | 自己参照を否定（存在すれば矛盾） |
| `asymmetric: true` | 逆向きの辺を否定（双方向にあれば矛盾） |
| `disjointWith` / `s.disjointProperties(...)` | 排他なプロパティ間で辺を否定 |
| `s.propertyChain(["parent", "parent"], { implies: "grandparent" })` | 連鎖する辺から新しい辺を導出 |
| `domain` / `range` | 辺の主語・目的語に型を推論 |

## 同一性（`sameAs`）と相異性（`differentFrom`）

開世界仮説では、別の ID でも同じ実体を指している可能性があります。

- **明示的な宣言**：`world.assertSame("a", "b")`、`world.assertDifferent("a", "b")`
- **機能性（`functional: true`）**：同じ主語から 2 つの値へ辺があると、その 2 つは同一個体と推論（リテラルで異なる値なら矛盾）
- **逆機能性（`inverseFunctional: true`）**：同じ対象を指す 2 つの主語は同一個体と推論
- **複合キー（`c.hasKey("org", "empNo")`）**：同じ概念に属し、指定した全プロパティの値を共有する 2 個体は同一個体と推論
- **自動的な相異性**：互いに排他な型を持つ 2 個体は自動的に `differentFrom` と判定されます

```ts
const snap = world.reason();
snap.sameAs("p1", "p2");           // true
snap.identityEvidence("p1", "p2"); // Evidence
snap.identityPairs();              // [["p1", "p2"], ...]
snap.differentFrom("c1", "c2");    // true
snap.differenceEvidence("c1", "c2");
```

同一個体と推論された別名同士は、型・非所属・プロパティ値・閉鎖状態を自動的に共有します。同一性と相異性が衝突すると `InconsistencyError`（`kind: "identity"`）になります。

## プロパティ値の否定と 3 値判定

```ts
world.assertNot("alice", "likes", "bob");

const snap = world.reason();
snap.classifyValue("alice", "likes", "bob"); // "refuted"
snap.negativeEvidence("alice", "likes", "bob");
```

明示した否定のほか、`irreflexive`・`asymmetric`・`disjointProperties`・`range` との排他（`range_refutation`）・逆プロパティからの否定（`negative_inverse`）も `classifyValue` / `negativeEvidence` に反映されます。
