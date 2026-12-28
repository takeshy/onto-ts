# 概念の条件と推論規則

`concept(name, (c) => ...)` の中で、`c.subClassOf(...)`（必要条件）と `c.equivalentTo(...)`（必要十分条件）に制約を渡して分類ルールを組み立てます。

## 関係プロパティの制約

### 全称制約（`allValuesFrom`）
```ts
c.equivalentTo(allValuesFrom("ingredients", { isA: Plant }));
c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
```
- 既知の参照先には、所属から型（または非所属）が自動伝播します。
- 所属を導くには、原則として対象プロパティが閉鎖（`closeProperty`）されている必要があります。ただし、プロパティの `range` や排他な上位プロパティにより条件が保証されている場合は未閉鎖でも成立します。

### 存在制約（`someValuesFrom`）
```ts
c.equivalentTo(someValuesFrom("ingredients", { isA: Coffee }));
```
- 条件を満たす参照先が 1 つでも見つかれば成立します。
- 閉鎖されたプロパティで全候補が反例になると `refuted` になります。

### 特定値の制約（`hasValue`）
```ts
c.equivalentTo(hasValue("status", "paid"));
// SKOS 語彙プロパティでは下位語も含められる
c.equivalentTo(hasValue("origin", "africa", { includeNarrower: true }));
```
- 概念に所属している場合、`hasValue` はその値を必要値（`required_value`）として個体へ自動導出します。

## クラス式（論理演算）

`unionOf`・`intersectionOf`・`complementOf` を組み合わせて、入れ子の条件も書けます。

```ts
c.equivalentTo(
  intersectionOf(
    Drink,
    unionOf(Coffee, Tea),
    complementOf(Sweet),
  ),
);
```

- `unionOf` に属する個体で、他の候補がすべて否定されると残りの 1 候補に自動分類されます（`union_member`）。
- 全候補に共通の親概念があれば、その親概念も推論されます（`union_ancestor`）。
- それでも候補が絞れないときは、残る候補を一つずつ仮定します。矛盾しないすべての場合に共通する結論だけを採ります（`case_conclusion`）。`explain` には場合ごとの根拠が出ます。たとえば「A か B」と「K」から「（A かつ K）か（B かつ K）」を導けます。
- 場合分けの対象は、個体が満たすべき和集合と、積集合の否定です。関係でつながる 100 個体までの組ごとに、仮定は 64 回、重ねて分ける条件は 3 つまでです。上限を超えた判定は `unknown` のまま残ります。
- 二重否定は元の条件に戻します。「A か A でない」のように、どの個体でも成り立つ条件は、定義だけから判定します（`always_true`）。

OWL の結論をすべて導けるわけではありません。たとえば、数値を「5 以上」と「5 未満」に分ける推論はしません。重要な `unknown` は [HermiT](decision-support.md) で照合してください。

## データ範囲（`dataSomeValuesFrom` / `dataAllValuesFrom`）

整数・文字列・日付（`date`、`YYYY-MM-DD` 形式）に対する範囲条件を指定できます。

```ts
// 整数範囲: gt / gte / lt / lte
c.equivalentTo(dataSomeValuesFrom("price", { gte: 100, lt: 1000 }));

// 文字列長: minLength / maxLength / length
c.equivalentTo(dataAllValuesFrom("code", { minLength: 4, maxLength: 8 }));

// 日付範囲（type: "date"）
c.equivalentTo(dataSomeValuesFrom("acquired_on", { gte: "2006-04-01", lte: "2029-03-31" }));
```

> [!NOTE]
> `dataAllValuesFrom` を未閉鎖のまま判定させるには、対象プロパティに `functional: true` を指定してください。`lintSchema` でもこの見落としを警告します。

## 個数制約（Cardinality）

### オブジェクトプロパティの個数制約
```ts
c.equivalentTo(minCardinality("items", 2, { isA: Coffee }));
c.subClassOf(maxCardinality("items", 1));
c.equivalentTo(exactCardinality("items", 2));
```

- `minCardinality`：異なる個体（`assertDifferent` や排他型で区別できる個体）を数えます。閉鎖済み候補数と下限が一致すれば、候補同士の相異性や型を自動導出します。
- `maxCardinality`：上限に達したとき、同じ条件を満たす別名同士の同一性（`count_identity`）や、他の別個体への非所属（`limit_exclusion`）を導出します。

### リテラルプロパティの個数制約
```ts
c.equivalentTo(dataMinCardinality("tags", 2));
c.equivalentTo(dataMaxCardinality("rating", 1));
c.equivalentTo(dataExactCardinality("rating", 1));
```
