# onto-ts User Manual (Beginner-Friendly Guide)

This manual is designed so that **even without any background in Ontologies or OWL**, you can start using `onto-ts` productively right away.

For full specifications and API details, see the [Guides](README.md#guides) and the [Public API Reference](API.md).

---

## 1. Introduction: Why Use `onto-ts`?

### In One Sentence

`onto-ts` is a library that **inspects your data, automatically classifies it according to rules, and attaches type-safe TypeScript methods for each classification**.

"Ontology" can sound intimidating, but at first you only need to think of it like this:

- Keep your **rulebook (schema)** separate from your **data (facts)**
- Let `onto-ts` **automatically determine which categories each item belongs to** based on the rulebook

---

### How Is It Different from Ordinary TypeScript? (6 Benefits)

Suppose you are building a café menu app and want to display a "Dairy-Free" allergy badge on drinks whose ingredients contain no dairy. In ordinary TypeScript, you might write an `if` check like this:

```ts
// Ordinary TypeScript
function allergyBadge(drink: Drink): string | undefined {
  if (drink.ingredients.every((i) => i.category !== "dairy")) {
    return "🌿 Dairy-Free";
  }
}
```

It looks simple, yet real-world applications quickly run into problems:

- A half-entered drink with only 1 ingredient recorded so far still passes `every(...)` and **falsely shows "Dairy-Free"**
- Multi-step rules (like "an ingredient's own sub-ingredients") turn `if` statements into tangled nesting
- Similar `if` logic gets copy-pasted across screens and APIs, causing **missed updates when rules change**
- You **cannot easily explain** to a user or support team *why* a badge appeared or did not appear
- If someone manually tags a drink as "Dairy-Free" and later adds milk, **nothing catches the contradiction**

`onto-ts` solves all of these together.

#### Benefit ①: Type-Safe Methods Appear Automatically — No Scattered `if` Chains

Declare the condition for `DairyFree` and its `allergyBadge()` method once in the schema. Whenever `classify` returns `status: "entailed"`, TypeScript narrows `result.value` to include `allergyBadge()`. If the ingredients change to milk and you re-reason, the method disappears automatically.

#### Benefit ②: Safely Handle "Not Yet Known (`unknown`)"

Ordinary code tends to jump to conclusions ("no milk found = dairy-free").
Under the Open-World Assumption, `onto-ts` **refuses to conclude "Dairy-Free" until you explicitly confirm "this ingredient list is complete" (`closeProperty`)**. This is especially valuable for allergy labels, compliance checks, and eligibility reviews where false positives are costly.

#### Benefit ③: Built-In Explanations, Missing Facts, and Diagrams

Calling `explain` or `explainNot` outputs **why a decision was reached or why it could not be proven**, in text, JSON, or Mermaid diagrams. You can even call `snap.missingFacts(id, concept)` to ask "what facts would settle this `unknown` result?".

For example, in the [minimal working example](#minimal-working-example) below, after closing the ingredients of an oat latte:

```ts
console.log(snap.explain("latte", DairyFree));
```

```text
:latte is inferred as :DairyFree.
  :latte is asserted as :Drink.
  All values of :ingredients on :latte do not belong to :Dairy.
    :ingredients on :latte is closed.
    :ingredients on :latte includes "oats".
      :Plant and :Dairy are disjoint.
        :oats is asserted as :Plant.
```

If you replace the ingredient with milk, `explainNot` explains the counterexample:

```ts
console.log(snap.explainNot("latte", DairyFree));
```

```text
:latte does not belong to :DairyFree.
  A contradiction with the universal restriction of :DairyFree was found on :latte.
    Counterexample: :milk belongs to :Dairy.
      :ingredients on :latte includes "milk".
      :milk is asserted as :Dairy.
```

You can also visualize any `Evidence` tree with `snap.evidence("latte", DairyFree).toMermaid()`:

```mermaid
graph TD
  n1[":latte :ingredients is closed"] --> n4
  n2[":oats is asserted :Plant"] --> n3[":Plant and :Dairy are disjoint"]
  n3 --> n4["All :ingredients of :latte are not :Dairy"]
  n4 --> n5[":latte is inferred :DairyFree"]
```

#### Benefit ④: Catch Contradictions Automatically — and Suggest Repairs

If a drink is manually marked `DairyFree` while also containing `milk`, `world.reason()` immediately throws `InconsistencyError` with the exact conflicting proof chain. Calling `world.repairs()` even proposes minimal edits that resolve the contradiction.

#### Benefit ⑤: Simulate "What If?" Without Touching Production Data

`world.whatIf(...)` lets you test changes on an isolated copy ("what breaks if we switch to milk?") and inspect the `diff` before and after. Because snapshots are immutable, the previous snapshot stays intact.

#### Benefit ⑥: Works in Browsers and Directly with JSON-LD / LLMs

The core engine (`onto-ts-core`) has zero runtime dependencies and runs in both Node.js and browsers. You can store rules as offline OWL JSON-LD (`schemaToJSONLD` / `schemaFromJSONLD`) or load LLM-generated drafts (`schemaFromJSON` / `SCHEMA_JSON_SCHEMA`) without executing untrusted code.

---

### Where `onto-ts` Fits — and How to Integrate It

`onto-ts` is not a general-purpose database; it is a **rule classification, explanation, and validation engine**.

- **Great fit**: Allergy labeling, eligibility/tax rules, discount stacking, publishing gates, and LLM tool backends where multi-step rules, explanations, citations, and `unknown` handling matter.
- **Not a fit**: Simple CRUD, 1–2 trivial `if` checks, or loading hundreds of thousands of rows into memory at once.

**Integrating with an existing app (Next.js, Express, React, etc.)**: You do not need to replace your database models with `world.individual`. Just pass the relevant slice of data for the unit you want to evaluate (e.g., one order + its items and customer, or one asset + its taxpayer) into a `World`, run `world.reason()`, and use the classified result, explanations, or validation report.

---

### Plain-Language Glossary

| `onto-ts` Term | Plain Meaning | Café Example |
| --- | --- | --- |
| **Schema** (`define`) | Rulebook / blueprint | All rules for the café menu |
| **Concept** (`concept`) | Category / role (with optional TS methods) | `Drink`, `Dairy`, `DairyFree` |
| **Individual** (`individual`) | One concrete record | `"latte"`, `"milk"`, `"oats"` |
| **Property** (`property`) | Field or relation on an individual | `ingredients`, `price` |
| **World** (`World`) | Mutable workbench for editing facts | Menu items currently being edited |
| **Reason** (`world.reason()`) | Run the rulebook against the facts | Compute all classifications |
| **Snapshot** (`Snapshot`) | Frozen, immutable result of reasoning | Evaluated menu at a point in time |
| **Disjoint** (`disjointWith`) | "Can never be both at the same time" | `Plant` and `Dairy` are mutually exclusive |
| **Close** (`closeProperty`) | "This list is complete; no hidden items" | Confirmed all ingredients of `latte` |

---

## 2. The 4-Step Flow in 5 Minutes

Using `onto-ts` always follows the same **4 steps**:

```mermaid
flowchart LR
  s1["1. Write Rules<br/>define(...)"] --> s2["2. Add Facts<br/>schema.newWorld()<br/>world.individual(...)"]
  s2 --> s3["3. Reason<br/>world.reason()"]
  s3 --> s4["4. Use Results<br/>classify / switch<br/>query / explain"]
```

### Installation & Running the Example

Requires Node.js 22.18+ (or any modern browser bundler).

```bash
npm install onto-ts
```

To run the bundled example in this repository:

```bash
npm run example:latte
```

### Minimal Working Example

```ts
import { allValuesFrom, define } from "onto-ts";

// 1. Write the rulebook (Schema)
const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  const Drink = s.concept("Drink", (c) => {
    c.property("ingredients", { multiple: true });
  });

  const Plant = s.concept("Plant", (c) => {
    c.disjointWith("Dairy"); // Plant and Dairy can never coexist
  });

  const Dairy = s.concept("Dairy");

  const DairyFree = s.concept("DairyFree", (c) => {
    c.subClassOf(Drink); // Every DairyFree item is a Drink
    // If all ingredients are NOT Dairy, classify as DairyFree
    c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));

    // Method available only when DairyFree is entailed
    return {
      allergyBadge: () => "🌿 Dairy-Free",
    };
  });

  return { Drink, Plant, Dairy, DairyFree };
});

// 2. Add facts to a workbench (World)
const { Drink, Plant, Dairy, DairyFree } = cafe.tokens;
const world = cafe.newWorld();
world.individual("oats", { type: Plant });
world.individual("milk", { type: Dairy });

const latte = world.individual("latte", { type: Drink });
latte.set("ingredients", ["oats"]);

// 3. Reason before closing the ingredient list
const draft = world.reason();
const draftRes = draft.classify("latte", DairyFree);
console.log(draftRes.status); // "unknown"
if (draftRes.status === "unknown") {
  console.log(draftRes.explain()); // Explains that :ingredients is not closed
}

// Confirm that the ingredient list is complete (close it)
latte.closeProperty("ingredients");

// Reason again
const before = world.reason();

// 4. Use the result with TypeScript switch narrowing
const beforeRes = before.classify("latte", DairyFree);
switch (beforeRes.status) {
  case "entailed":
    console.log(beforeRes.value.allergyBadge()); // 🌿 Dairy-Free
    break;
  case "refuted":
    console.log("Not dairy-free");
    break;
  case "unknown":
    console.log(beforeRes.explain());
    break;
}

// Change the ingredient to milk and re-reason
latte.set("ingredients", ["milk"]);
const after = world.reason();

console.log(after.status("latte", DairyFree)); // "refuted"
console.log(after.explainNot("latte", DairyFree));

// The previous snapshot (`before`) is immutable and untouched!
const stillValid = before.classify("latte", DairyFree);
if (stillValid.status === "entailed") {
  console.log(stillValid.value.allergyBadge()); // 🌿 Dairy-Free
}
```

### Why Is `closeProperty` Needed?

Right after `latte.set("ingredients", ["oats"])`, `DairyFree` was `unknown`.
That is because `onto-ts` is cautious: **"there might still be another unrecorded ingredient such as milk."**

- **"At least one ..."** rules (e.g., contains coffee) work *without* closing the list.
- **"All ... are ..."** rules (e.g., all ingredients are non-dairy) require `closeProperty("ingredients")` so the reasoner knows the list is complete.
- Once closed, replacing values with `latte.set("ingredients", ["oats", "soy"])` **keeps the property closed**. To reopen it, call `latte.openProperty("ingredients")`.

---

## 3. Common Rule Recipes (By Goal)

> **Single vs. multiple values**: Setting `multiple: true` on a property normalizes even a single value into an array. Setting `multiple: false` rejects arrays. Omitting `multiple` accepts both.

### ① Hierarchy / Inheritance (`subClassOf`)

```ts
const Drink = s.concept("Drink", (c) => {
  c.property("price", { type: "integer", functional: true });
});
const Coffee = s.concept("Coffee", (c) => {
  c.subClassOf(Drink);
});
```

### ② Mutual Exclusion (`disjointWith`)

Essential whenever you want `onto-ts` to prove **"is NOT a ..."**:

```ts
const Plant = s.concept("Plant", (c) => {
  c.disjointWith("Dairy");
});
const Dairy = s.concept("Dairy");
```

> **Tip**: Without `disjointWith`, `onto-ts` assumes an item could theoretically be both `Plant` and `Dairy`.

### ③ "Contains at Least One ..." (`someValuesFrom`)

No `closeProperty` needed:

```ts
const ContainsCoffee = s.concept("ContainsCoffee", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(someValuesFrom("ingredients", { isA: CoffeeBean }));
  return { coffeeBadge: () => "Contains Coffee" };
});
```

### ④ "All Values Are ..." (`allValuesFrom`)

Requires `closeProperty` (unless guaranteed by a property `range`):

```ts
const DairyFree = s.concept("DairyFree", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
});

const AllPlant = s.concept("AllPlant", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(allValuesFrom("ingredients", { isA: Plant }));
});
```

> **Pitfall (empty list + closed)**: Closing an empty array `[]` satisfies `allValuesFrom` vacuously (zero counterexamples). To prevent empty ingredient lists from passing in production, pair it with `profile` (`r.required("ingredients")`) in Section 5.

### ⑤ "At Least / At Most / Exactly N Items" (Cardinality)

```ts
const Blend = s.concept("Blend", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(minCardinality("ingredients", 2));
  return { blendBadge: () => "2+ Ingredients" };
});
```

- `minCardinality("items", 2)` — at least 2 distinct items
- `maxCardinality("items", 3)` — at most 3 items (requires `closeProperty`)
- `exactCardinality("items", 2)` — exactly 2 items
- Pass `{ isA: Drink }` to count only items of a specific concept
- For literal properties, use `dataMinCardinality` / `dataMaxCardinality` / `dataExactCardinality`

> **Note on distinctness**: To count 2 items in `minCardinality`, `onto-ts` must know they are distinct individuals. Disjoint types are automatically distinct; otherwise declare `world.assertDifferent("oats", "soy")`.

```ts
world.individual("oats", { type: Plant });
world.individual("soy", { type: Plant });
world.individual("latte", { type: Drink }).set("ingredients", ["oats", "soy"]);

world.reason().status("latte", Blend); // "unknown" (both are Plant; could be aliases)
world.assertDifferent("oats", "soy");
world.reason().status("latte", Blend); // "entailed" (confirmed 2 distinct ingredients!)
```

### ⑥ "Has a Specific Value" (`hasValue`)

```ts
const SpringOrder = s.concept("SpringOrder", (c) => {
  c.subClassOf(Order);
  c.equivalentTo(hasValue("coupon", "SPRING"));
  return { discount: () => 100 };
});
```

### ⑦ "Value Within a Range" (`dataSomeValuesFrom` / `dataAllValuesFrom`)

Works with `integer` (`gt`, `gte`, `lt`, `lte`), `string` (`minLength`, `maxLength`, `length`), and `date` (`YYYY-MM-DD`):

```ts
const PremiumDrink = s.concept("PremiumDrink", (c) => {
  c.subClassOf(Drink);
  c.equivalentTo(dataSomeValuesFrom("price", { gte: 800 }));
  return { premiumBadge: () => "Premium" };
});
```

### ⑧ Combining with AND / OR / NOT (`intersectionOf` / `unionOf` / `complementOf`)

```ts
// AND: Member order that includes Coffee
s.concept("MemberCoffeeOrder", (c) => {
  c.equivalentTo(
    intersectionOf(
      "Order",
      someValuesFrom("buyer", { isA: "Member" }),
      someValuesFrom("items", { isA: "Coffee" }),
    ),
  );
});

// OR: Dine-in or Takeout
s.concept("ServedOrder", (c) => {
  c.equivalentTo(unionOf("DineInOrder", "TakeoutOrder"));
});

// NOT: Order containing at least one item that is NOT DairyFree
s.concept("NeedsReview", (c) => {
  c.subClassOf("Order");
  c.equivalentTo(someValuesFrom("items", { isA: complementOf("DairyFree") }));
});
```

### ⑨ Asserting Negations Directly on Data

```ts
world.assertNotType("special_milk", "Dairy"); // Explicitly NOT Dairy
world.assertNot("order", "items", "peanuts"); // Explicitly does NOT contain peanuts
```

### ⑩ Listing Fixed Individuals of a Class (Enumerations with `oneOf`)

When a concept has a small fixed set of choices (such as sizes or levels), list all of its individuals with `c.oneOf([...])`. Listed individuals automatically belong to the concept and are distinct from one another:

```ts
const Size = s.concept("Size", (c) => c.oneOf(["short", "tall", "grande"]));
const Drink = s.concept("Drink", (c) => {
  c.property("size", { range: "Size", functional: true });
});
```

---

## 4. Working with Snapshots

### Querying

```ts
// List all DairyFree drinks (typed with DairyFree methods!)
const affordable = snap
  .instancesOf(DairyFree)
  .filter((d) => Number(d.get("price")) <= 850)
  .map((d) => d.id);

// Reverse lookup: drinks containing "oats"
const withOats = snap.subjects("ingredients", "oats").map((d) => d.id);
```

### 3-Valued Classification & Branching (`classify` / `match` / `is` / `as`)

| `status` | Meaning | Example |
| --- | --- | --- |
| `"entailed"` | Proven YES | Closed list, all ingredients non-dairy |
| `"refuted"` | Proven NO | Contains milk (even if list is open) |
| `"unknown"` | Neither proven | Only oats recorded, list not closed yet |

Show the badge only on `"entailed"`, and hold for review on `"unknown"`.
Use `snap.match("latte", [DairyFree, Dairy] as const)` to branch across multiple concepts cleanly.

### Explanations, Missing Facts, Reports & Mermaid Diagrams

```ts
import { schemaToMermaid, snapshotToMermaid } from "onto-ts";

console.log(snap.explain("latte", DairyFree)); // pass { lang: "ja" } for Japanese
console.log(snap.explainNot("latte", DairyFree));
console.log(snap.explainMethod("latte", "allergyBadge"));
console.log(snap.evidence("latte", DairyFree).toMermaid());

// Render rule definitions and color-coded individual results as Mermaid (graph LR)
console.log(schemaToMermaid(cafe, { concept: "DairyFree" }));
console.log(snapshotToMermaid(snap, "latte", { concept: "DairyFree" }));

// Structured JSON report for UIs or LLM tools (includes citations & missing facts)
const report = snap.report("latte", { concepts: ["DairyFree"] });
const missing = snap.missingFacts("latte", "DairyFree");
```

### Simulating Changes (`whatIf`) & Diffing (`diff`)

```ts
const trial = before.whatIf((copy) => {
  copy.get("latte").set("ingredients", ["milk"]);
});

if (trial.success && trial.diff) {
  console.log(trial.diff.get("latte")?.removedTypes);           // ["DairyFree"]
  console.log(trial.diff.get("latte")?.changedClassifications); // { DairyFree: ["entailed", "refuted"] }
} else {
  console.log(trial.explain());
}
```

If you want to keep the simulated state, create a new mutable workbench with `trial.after.toWorld()`.

---

## 5. Preventing Bugs and Contradictions

### Input Validation (`profile`) vs. Ontology Rules (`define`)

Keep two kinds of checks distinct:

1. **Ontology rules (`define`)**: Logical classification and contradictions that must never exist (e.g., `DairyFree` containing `milk`).
2. **Validation profile (`profile`)**: Closed-world completeness and format checks before saving or publishing (e.g., required fields, regex patterns, closed lists).

```ts
import { profile } from "onto-ts";

const menuCheck = profile(cafe, (p) => {
  p.concept("Drink", (r) => {
    r.required("ingredients");
    r.registered("ingredients");
    r.closed("ingredients");
  });
});

const violations = menuCheck.validate(draft);
for (const v of violations) {
  console.log(`${v.subject}.${v.property}: ${v.message}`);
}
```

### Safe Atomic Updates (`world.transaction`)

Roll back automatically if reasoning, validation, or contracts fail:

```ts
const tx = world.transaction({ validate: menuCheck }, (copy) => {
  copy.get("latte").assertType("DairyFree").set("ingredients", ["milk"]);
});

if (!tx.committed) {
  console.log(`Aborted (${tx.conflicts.length} conflicts, ${tx.violations.length} violations)`);
}
```

### Detecting Contradictions & Finding Repairs

```ts
import { InconsistencyError } from "onto-ts";

world.get("latte").assertType("DairyFree").set("ingredients", ["milk"]);

try {
  world.reason();
} catch (err) {
  if (err instanceof InconsistencyError) {
    for (const c of err.conflicts) console.log(c.toText());
  }
}

// Automatically search minimal edits to fix the contradiction
const report = world.repairs();
for (const cand of report.candidates) {
  console.log(cand.explain());
}
// Apply a chosen repair safely:
// report.applyTo(world, report.candidates[0]!);
```

You can also use `world.repairsFor(contract)` to search edits that satisfy a `Contract`.

### Testing Your Rulebook

1. **Static analysis before adding data**:
   ```ts
   cafe.unsatisfiableConcepts(); // [] if every concept is satisfiable
   cafe.redundantAxioms();       // detects redundant subClassOf declarations
   lintSchema(cafe);             // flags uncited rules, unused properties, etc.
   ```
2. **Declarative scenario specs (`spec`)**:
   ```ts
   import { spec } from "onto-ts";

   const res = spec(cafe, (s) => {
     s.scenario("open ingredient list stays unknown", (sc) => {
       sc.world.individual("oats", { type: "Plant" });
       sc.world.individual("latte", { type: "Drink" }).set("ingredients", ["oats"]);
       sc.unknown("latte", "DairyFree");
     });

     s.scenario("closed plant-only list entails DairyFree", (sc) => {
       sc.world.individual("oats", { type: "Plant" });
       sc.world.individual("latte", { type: "Drink" })
         .set("ingredients", ["oats"])
         .closeProperty("ingredients");
       sc.entails("latte", "DairyFree");
       sc.respondsTo("latte", "allergyBadge", { providedBy: "DairyFree" });
     });
   });
   console.log(`OK: ${res.scenarios} scenarios / ${res.assertions} assertions`);
   ```

---

## 6. Practical Advanced Features (Read When Needed)

- **Typed Function Generation, Offline HTML Pages & Web Components**: Run `npx onto-ts generate rules.md -o rules.ts` (or use `generateModule` / `createChecker`) to emit a typed decision function and a `node:test` file keeping original expectations (with `--check` for CI drift detection). Use `generateHTML` / `generateWebComponent` or `onto-ts generate -o page.html` / `--element` to export interactive offline HTML forms, decision tables, or embeddable Web Components (`.js`). See [CLI & Decision Support](guides/decision-support.md).
- **Decision Forms, Decision Tables, Formulas & Revision CI**: The [CLI & Decision Support guide](guides/decision-support.md) covers interactive decision forms (`schema.form` / `schema.mapping`), saved sessions, repeated nested items, decision tables with priority/exclusions/diagnostics (`compileDecisionTable`), integer formulas & derived facts (`snap.calculate` / `snap.derive`), Markdown/HTML reports (`renderDecisionReport`), combination/MC/DC tests, local module composition (`composeOntologies`), and CI revision checks (`checkOntologyRevision`).
- **Web Editor (`onto-ts-studio` / `onto-ts Studio`), AI & MCP Plugins, and CLI (`npx onto-ts`)**: Start Studio via `npx onto-ts-studio` (or `npm run editor`) to visually edit diagrams (including **Overview**, **← Back** navigation, and `oneOf` enumerations), test cases, decision forms, decision tables, and **Web page** exports (offline HTML & Web Components) across multi-file folder workspaces with per-file revision **History**, optional **AI** assistant / voice / CLI plugins, and read-only **MCP** sharing (`onto-ts/ai` exposes the shared model-neutral tools). You can also run `validate`, `lint`, `test --coverage`, `boundaries`, `combinations`, `compare`, `form`, `table`, `calculate`, `derive`, `compose`, `report`, `generate`, `ci`, `types`, `question`, `audit`, `aggregate`, `reason`, `diff`, `facts-schema`, `counterfactuals`, and `verify` from the CLI. See the [Studio Manual](STUDIO.md) and [CLI & Decision Support](guides/decision-support.md).
- **Case-Splitting Union Reasoning, Double Negation & Tautologies**: The reasoner proves conclusions shared across all consistent cases of an unresolved union (`A or B`), resolves double negation (`not (not A)`) and tautologies (`A or not A`), and reports incompatible requirements on single-valued (`functional`) properties as inconsistencies. See [Conditions & Reasoning Rules](guides/reasoning.md).
- **Decision Support, Questions, Counterfactuals & Audits**: Generate JSON Schema input forms (`factsJSONSchema`), trace missing facts across references (`missingFacts(..., { recursive: true })`), prioritize next questions (`snap.nextQuestion` / `answerQuestion`), search threshold changes (`snap.counterfactuals`), compute integer aggregates (`snap.aggregate`), and record/replay audits (`snap.audit` / `replayAudit`).
- **Effective-Dated Schema Revisions (`schemaTimeline`)**: Register multiple schema versions with `validFrom` / `validUntil` dates, evaluate facts against the revision active at a given date, and diff decisions across a revision boundary.
- **Test Suites, Boundary Generation & Type Generation**: Run Markdown test suites with coverage (`evaluateOntologySuite`), generate integer/date boundary cases (`generateBoundaryTests`), and emit standalone TypeScript types (`generateTypes`).
- **JSON-LD, AI Drafts & OKF Bundles**: Store OWL rules as offline JSON-LD (`schemaToJSONLD` / `schemaFromJSONLD`), attach human-readable comments (`s.comment` / `c.comment`), validate AI drafts (`validateOntology(input, { draft: true })`), and run embedded test expectations (`evaluateOntologyTest`). See [JSON, JSON-LD, LLM & OKF](guides/json-and-llm.md).
- **Temporal Facts (`world.timeline()`)**: Attach `validFrom` / `validUntil` ranges to individual facts, query any timestamp via `timeline.reason({ at })`, and find active intervals with `timeline.intervals(...)`.
- **Contracts (`contract`)**: Define expected classifications and method providers and enforce them across `transaction`, `merge`, `repairsFor`, `SchemaDiff#preview`, and `Timeline#validate`.
- **Modular Schemas (`fragment` / `import`)**: Split domain rules across files and compose them cleanly.
- **Persistence, Diffs & 3-Way Merge**: Serialize worlds with `toJSON()` / `save()`, compute compact reversible `factDiff`, and merge concurrent edits with `base.merge(local, remote)`.
- **Provenance Auditing**: Track fact sources with `world.source`, inspect `evidence.sources` / `essentialSources`, and retract a source with `world.retractSource`.
- **Enumerations & SKOS Vocabularies (`oneOf` / `vocabulary`)**: Enumerate fixed individuals with `c.oneOf([...])`, manage controlled SKOS term hierarchies, codes, label lookup, deprecation migration (`withTermReplacements`), and close vocabulary properties with `v.distinct()`.
- **Independent Verification & Interop**: Cross-check `unknown` results with HermiT (`onto-ts/hermit`), plus Mermaid diagrams (`schemaToMermaid`, `snapshotToMermaid`, `evidence.toMermaid()`, `taxonomyToMermaid()`), OWL Turtle export/import, SHACL export (`profile.toShacl()`), and SPARQL (`snap.sparql(...)`).

---

## 7. Common Pitfalls Q&A

### Q1. Why wasn't my individual classified as expected?

First run `console.log(snap.explainNot(id, concept))` or `snap.missingFacts(id, concept)`. The three most common causes are:

1. **Missing `closeProperty`** — `allValuesFrom` and `maxCardinality` require closing the property.
2. **No proof of negation** — `notA: Dairy` or `complementOf(Dairy)` requires either `disjointWith("Dairy")`, explicit `assertNotType(id, "Dairy")`, or an inferred exclusion.
3. **No proof of distinctness** — `minCardinality(prop, 2)` requires distinct individuals (via disjoint types or `world.assertDifferent(a, b)`).

### Q2. What if two independent concepts define the same method name?

By default, `onto-ts` picks a deterministic provider, and you can inspect or forbid conflicts:

```ts
snap.methodConflicts("order");            // Inspect conflicts
world.reason({ strictMethods: true });    // Throw MethodConflictError
```

To resolve precedence explicitly, define a sub-concept that inherits from both and overrides the method.

### Q3. I edited `world`, so why didn't my earlier `snap` change?

`Snapshot` is **immutable**. Call `world.reason()` again after editing. Passing the previous snapshot via `world.reason({ previous: snap })` performs incremental reasoning, reusing unaffected types and proofs (inspect `snap.incremental` and `snap.recomputedIds`).

### Q4. When should I use `define` vs. `profile`?

- **Domain meaning, automatic classification, and logical contradictions** → `define`
- **Required form fields, length/regex checks, and pre-publish checklists** → `profile`

### Q5. Can I run `onto-ts` in the browser?

Yes. `onto-ts-core` has zero runtime dependencies and avoids static imports of Node.js built-ins. Use `toJSON()` / `worldFromJSON()` in browsers (only `save(path)` / `load*(path)` require Node.js).

---

## Next Steps

Explore the [Guides](README.md#guides) for deep dives into each area, browse the [Public API Reference](API.md), or review the [Changelog](CHANGELOG.md) and [Compatibility Policy](COMPATIBILITY.md).
