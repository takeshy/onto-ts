# Classification & Explanations

## 3-Valued Classification

Every classification in `onto-ts` yields one of three statuses:

| `status` | Meaning | Type-Safe Behavior |
| --- | --- | --- |
| `"entailed"` | Membership is **proven** from rules and facts | `result.value` gains the concept's methods |
| `"refuted"` | Non-membership is **proven** | Counterexample proof is in `result.evidence` |
| `"unknown"` | Neither membership nor non-membership is proven | Inspect `result.explain()` or `snap.missingFacts(...)` |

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

## Proof Trees & Mermaid Diagrams

`Evidence` stores the derivation tree:

- `evidence.toText()`: Indented text explanation
- `evidence.toJSON()`: Structured JSON for programmatic consumption
- `evidence.toMermaid()`: Mermaid `graph TD` diagram
- `evidence.sources`: Source IDs used in the proof

```mermaid
graph TD
  n1[":latte :ingredients is closed"] --> n4
  n2[":oats is asserted :Plant"] --> n3[":Plant is disjoint with :Dairy"]
  n3 --> n4["All :ingredients of :latte are not :Dairy"]
  n4 --> n5[":latte is inferred :DairyFree"]
```

In addition to per-decision proof trees, you can render rule definitions and color-coded reasoning results as Mermaid `graph LR` diagrams:

```ts
import { schemaToMermaid, snapshotToMermaid } from "onto-ts";

// Render definitions, requirements, disjoint pairs, and enumerations (filter with concept, override names with labels)
const rulesDiagram = schemaToMermaid(cafe, { concept: "DairyFree" });

// Annotate and color concepts and value checks as Met / Not met / Unknown for an individual
const resultDiagram = snapshotToMermaid(snap, "latte", { concept: "DairyFree" });
```

## Unproven Results & Missing Facts

When `status === "unknown"`, `snap.explainNot(id, concept)` lists the unmet conditions.
For structured UI or LLM tool responses, use `snap.missingFacts(id, concept)` or `snap.report(id)`:

```ts
const needs = snap.missingFacts("pc", "ChushoTokureiOption");
const report = snap.report("pc", { concepts: ["ChushoTokureiOption"] });
// Includes status, explanation, evidence, citations, and missing facts
```

## Detecting Inconsistencies (`InconsistencyError`)

Contradictory assertions (disjoint types, violated requirements, negative property clashes, or identity/difference conflicts) cause `world.reason()` to throw `InconsistencyError`:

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

## Method Conflicts (`MethodConflictError`)

When independent concepts define the same method name, `onto-ts` tracks the conflict:

- `snap.methodProviders(id, method)`: Ordered list of providing concepts
- `snap.methodConflicts(id?)`: Map of conflicting methods to concept names
- `snap.methodEvidence(id, method)` / `snap.explainMethod(id, method)`: Proof of which provider won
- `world.reason({ strictMethods: true })`: Throws `MethodConflictError` on any conflict
