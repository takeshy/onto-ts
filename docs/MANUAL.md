# onto-ts User Manual

`onto-ts` classifies data using **3-valued logic** (`entailed` / `refuted` / `unknown`) from ontology rules and attaches concept methods to individuals with full TypeScript type safety.

- **Zero-dependency, pure TypeScript (ESM)**: Runs on Node.js 22.18+ and in modern browsers.
- **Open-World Assumption (OWA)**: Missing data is not treated as false; when facts are insufficient, classification returns `unknown`.
- **Immutable Snapshots**: `world.reason()` returns a frozen `Snapshot` isolated from subsequent edits.
- **JSON-LD & LLM Ready**: Store OWL definitions as offline JSON-LD, accept `onto-schema/1` drafts from LLMs, and return structured reports with `citations` and `missingFacts`.

---

## 1. Define a Schema

Use `define({ prefix }, (s) => ...)` to declare concepts and properties. Returning concept tokens from the callback exposes them with full method types on `schema.tokens`.

```ts
import { allValuesFrom, define } from "onto-ts";

const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  const Drink = s.concept("Drink", (c) => {
    c.property("ingredients", { multiple: true });
    c.property("price", { type: "integer", functional: true });
  });
  const Plant = s.concept("Plant", (c) => {
    c.disjointWith("Dairy");
  });
  const Dairy = s.concept("Dairy");

  const DairyFree = s.concept("DairyFree", (c) => {
    c.subClassOf(Drink);
    c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
    return {
      allergyBadge: () => "🌿 Dairy-Free",
    };
  });

  return { Drink, Plant, Dairy, DairyFree };
});
```

- `subClassOf(...)` declares necessary conditions (parent concepts or restrictions).
- `equivalentTo(...)` declares necessary and sufficient conditions used to infer membership.
- Methods returned by the concept callback become available only when membership is `entailed`.

---

## 2. Assert Facts and Reason

Create a mutable `World` via `schema.newWorld()` and register individuals and property values.

```ts
const { Drink, Plant, Dairy, DairyFree } = cafe.tokens;

const world = cafe.newWorld();
world.individual("oats", { type: Plant });
world.individual("milk", { type: Dairy });

const latte = world.individual("latte", { type: Drink });
latte.set("ingredients", ["oats"]);
```

Under the Open-World Assumption, `latte` might still contain an unrecorded dairy ingredient, so `DairyFree` is initially `unknown`:

```ts
const draft = world.reason();
const r1 = draft.classify("latte", DairyFree);
if (r1.status === "unknown") {
  console.log(r1.explain());
}
```

Once the ingredient list is complete, close the property with `closeProperty("ingredients")`:

```ts
latte.closeProperty("ingredients");
const snap = world.reason();
const r2 = snap.classify("latte", DairyFree);

switch (r2.status) {
  case "entailed":
    // r2.value is narrowed to ProjectedIndividual & { allergyBadge(): string }
    console.log(r2.value.allergyBadge()); // 🌿 Dairy-Free
    break;
  case "refuted":
    console.log("Not dairy-free");
    break;
  case "unknown":
    console.log(r2.explain());
    break;
}
```

---

## 3. Match Across Multiple Concepts (`match` / `is` / `as`)

```ts
const matched = snap.match("latte", [DairyFree, Dairy] as const);
switch (matched.concept) {
  case "DairyFree":
    console.log(matched.value.allergyBadge());
    break;
  case "Dairy":
    console.log("Dairy item");
    break;
  case "ambiguous":
    console.log("Matched multiple:", matched.matched);
    break;
  case "unknown":
    console.log("Unproven:", matched.candidates);
    break;
}
```

You can also use `snap.is(ind, DairyFree)` as a TypeScript type guard or `snap.as("latte", DairyFree)` to retrieve the typed individual or `undefined`.

---

## 4. Explanations, Conflicts & Method Resolution

- `snap.explain("latte", DairyFree)`: Human-readable proof tree.
- `snap.evidence("latte", DairyFree).toMermaid()`: Mermaid `graph TD` diagram.
- **Logical inconsistency**: Contradictory facts throw `InconsistencyError` (inspect `error.conflicts`).
- **Method conflicts**: Independent concepts defining the same method name are reported by `snap.methodConflicts()`, and `world.reason({ strictMethods: true })` throws `MethodConflictError`.

---

## 5. JSON-LD, JSON Drafts & OKF Integration

Store OWL ontologies as offline JSON-LD (`schemaToJSONLD` / `schemaFromJSONLD`) or validate LLM-generated `onto-schema/1` drafts (`validateOntology(input, { draft: true })`):

```ts
import { evaluateFacts, ontologyDocument, schemaToJSONLD, validateOntology } from "onto-ts";

const draft = validateOntology(modelOutput, { draft: true });
if (draft.ok) {
  const note = ontologyDocument(draft.schema);
  const jsonld = schemaToJSONLD(draft.schema);
  const result = evaluateFacts(draft.schema, factsJson);
  console.log(result);
}
```

See the [JSON, JSON-LD, LLM & OKF Guide](guides/json-and-llm.md) for details.

---

## 6. Running in Browsers

The core library has no static imports of Node.js built-ins and works directly in browser bundlers (Vite, esbuild, etc.):

- **Browser & Node.js**: `world.toJSON()` / `schema.worldFromJSON(data)`, `factDiff.toJSON()` / `FactDiff.fromJSON(...)`, `timeline.toJSON()` / `Timeline.fromJSON(...)`
- **Node.js only**: File-path helpers `world.save(path)` / `schema.loadWorld(path)` / `factDiff.save(path)` / `timeline.save(path)`

---

## Next Steps

- Browse all exports → [Public API Reference](API.md)
- Deep dive into proofs & missing facts → [Classification & Explanations](guides/classification.md)
- Cardinality, data ranges & nested expressions → [Conditions & Reasoning Rules](guides/reasoning.md)
- What-if previews, repairs & timelines → [What-If, Diff, Repairs & Timeline](guides/changes.md)
