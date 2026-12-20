# 仮編集・差分・修正案・履歴

## 仮編集（`whatIf`）とスナップショット差分（`diff`）

元の `World` を汚さずに変更の影響を確認できます。

```ts
const preview = world.whatIf((copy) => {
  copy.get("latte").set("ingredients", ["milk"]);
});

if (preview.success && preview.diff) {
  console.log(preview.diff.changedIds);
  console.log(preview.diff.get("latte")?.changedClassifications);
} else {
  console.log(preview.explain());
}
```

## トランザクション（`transaction`）

検証プロファイル・契約・厳格メソッドチェックをすべて通過したときだけ `World` を更新し、失敗時はロールバックします。

```ts
const tx = world.transaction(
  { validate: myProfile, ensureContract: myContract, strictMethods: true },
  (copy) => {
    copy.get("latte").set("price", 550);
  },
);

if (!tx.committed) {
  console.log(tx.conflicts, tx.violations, tx.contractViolations);
}
```

## 入力差分（`FactDiff`）と三方向マージ（`merge`）

```ts
const diff = beforeWorld.factDiff(afterWorld);
diff.applyTo(beforeWorld);           // 適用（状態が変わっていれば StaleWorldError）
diff.reverse().applyTo(beforeWorld); // 取り消し

// JSON 化（compact: true で軽量版 onto/fact-diff/3）
const json = diff.toJSON({ compact: true });
```

軽量版は変更部分だけを保存し、適用前後の世界を照合します。保存時と同じ事実・登録順の世界を用意し、`FactDiff.fromJSON(schema, parsed, { base })` で読み込みます。従来の onto-ts の `/1` と `/2` も読み込めます。

並行編集された `local` と `remote` を共通の祖先 `base` から統合できます。

```ts
const merged = base.merge(local, remote, { validate: myProfile });
if (!merged.success && merged.conflicts.length > 0) {
  const resolved = merged.resolve((conflict) => "remote"); // "base" | "local" | "remote" | null
  resolved.applyTo(local);
}
```

## 修正案の探索（`repairs` / `repairsFor`）

矛盾している `World` や、契約を満たさない `World` に対して最小限の修正候補を探索します。

```ts
const report = world.repairs({
  maxChanges: 1,
  protectTypes: [["latte", "DairyFree"]],
  protectSources: ["trusted_source"],
});

if (report.candidates.length > 0) {
  const best = report.candidates[0]!;
  console.log(best.explain());
  const check = report.recheck(world, best);
  if (check.matched) {
    report.applyTo(world, best);
  }
} else {
  console.log(report.explainFailure());
}
```

## 有効期間（`Timeline`）

事実に `validFrom` / `validUntil` を付けて、指定時点の推論・変化イベント・条件成立区間の検索ができます。

```ts
const tl = schema.newWorld().timeline();
tl.assertType("oats", "Plant");
tl.assertType("milk", "Dairy");
tl.assertType("latte", "Drink");

tl.set("latte", "ingredients", ["oats"], {
  closed: true,
  validFrom: "2026-01-01T00:00:00Z",
  validUntil: "2026-06-01T00:00:00Z",
});
tl.set("latte", "ingredients", ["milk"], {
  closed: true,
  validFrom: "2026-06-01T00:00:00Z",
  validUntil: "2026-12-01T00:00:00Z",
});

tl.reason({ at: "2026-03-01T00:00:00Z" }).status("latte", "DairyFree"); // "entailed"
tl.intervals("latte", {
  type: "DairyFree",
  status: "entailed",
  during: ["2026-01-01T00:00:00Z", "2026-12-01T00:00:00Z"],
});
```

## 保存とブラウザ利用

- **JSON 版（ブラウザ・Node.js 共通）**：`world.toJSON()` / `schema.worldFromJSON(raw)`、`tl.toJSON()` / `Timeline.fromJSON(schema, raw)`
- **ファイル版（Node.js 専用）**：`world.save(path)` / `schema.loadWorld(path)`、`tl.save(path)` / `schema.loadTimeline(path)`
