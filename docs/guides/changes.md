# What-If, Diff, Repairs & Timeline

## What-If Previews (`whatIf`) & Snapshot Diffs (`diff`)

Test edits on a copy without mutating the original `World`:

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

## Atomic Transactions (`transaction`)

Commit changes only when reasoning, validation profiles, contracts, and strict method checks all succeed:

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

## Fact Diffs (`FactDiff`) & 3-Way Merge (`merge`)

```ts
const diff = beforeWorld.factDiff(afterWorld);
diff.applyTo(beforeWorld);           // throws StaleWorldError if world diverged
diff.reverse().applyTo(beforeWorld); // undo

// Serialize (compact: true uses onto/fact-diff/3)
const json = diff.toJSON({ compact: true });
```

The compact format stores only changed slots and checks the base and resulting world. Load it with `FactDiff.fromJSON(schema, parsed, { base })` using the same facts and registration order. The reader also accepts previous onto-ts formats `/1` and `/2`.

Merge concurrent edits (`local` and `remote`) against a common `base`:

```ts
const merged = base.merge(local, remote, { validate: myProfile });
if (!merged.success && merged.conflicts.length > 0) {
  const resolved = merged.resolve((conflict) => "remote"); // "base" | "local" | "remote" | null
  resolved.applyTo(local);
}
```

## Repair Search (`repairs` / `repairsFor`)

Search minimal edits to resolve logical inconsistencies or satisfy a `Contract`:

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

## Temporal Reasoning (`Timeline`)

Attach `validFrom` / `validUntil` intervals to facts, reason at any point in time, compute change events, and find intervals where a condition holds:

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

## Persistence & Browser Support

- **JSON (Browser & Node.js)**: `world.toJSON()` / `schema.worldFromJSON(raw)`, `tl.toJSON()` / `Timeline.fromJSON(schema, raw)`
- **File I/O (Node.js only)**: `world.save(path)` / `schema.loadWorld(path)`, `tl.save(path)` / `schema.loadTimeline(path)`
