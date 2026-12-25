# Concepts, Vocabularies & Taxonomy

## Composing Schemas with Fragments

Split reusable definitions with `fragment(name, fn)` and combine them via `define({ prefix, fragments })` or `s.import(...)`:

```ts
import { define, fragment } from "onto-ts";

const base = fragment("base", (s) => {
  s.concept("Drink", (c) => {
    c.property("origin", { vocabulary: "origins" });
  });
});

const cafe = define({ prefix: "https://example.org/cafe#", fragments: [base] }, (s) => {
  s.title("Cafe Ontology");
  s.version("1.0.0");
});
```

## Annotations, Comments & Label Lookup

Attach language-tagged labels, alternate labels, and definitions to concepts and vocabulary terms, then search them with `schema.lookup(text, { lang })`. You can also add a single human-readable comment to the schema (`s.comment(...)`) or any concept (`c.comment(...)`); comments are preserved as `rdfs:comment` in JSON-LD and Turtle, and are not used by `lookup()` or classification.

```ts
const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  s.comment("Coffee menu rules for allergy and origin classification");
  s.concept("Bean", (c) => {
    c.comment("Represents a roasted or unroasted bean lot");
    c.prefLabel("Coffee Bean", { lang: "en" });
    c.altLabel("Bean", { lang: "en" });
    c.definition("Roasted or unroasted coffee seed", { lang: "en" });
  });
});

cafe.comment;                          // "Coffee menu rules for allergy and origin classification"
cafe.conceptMeta("Bean").comment;      // "Represents a roasted or unroasted bean lot"
cafe.lookup("Bean", { lang: "en" });   // [ConceptMeta("Bean")]
```

## Enumerations (`oneOf`)

List every individual of a class when the choices are few and fixed, such as levels or sizes. Make the class the range of a property to limit its values:

```ts
s.concept("Level", (c) => c.oneOf(["beginner", "intermediate", "advanced"]));
s.concept("Session", (c) => {
  c.property("level", { range: "Level", multiple: true });
});
s.concept("ForBeginners", (c) => c.equivalentTo(hasValue("level", "beginner")));
```

- The listed individuals belong to the class and differ from each other, so facts do not repeat it. A closed list `["advanced"]` refutes `ForBeginners`.
- `worldFromFacts` reports a name outside the list as an error. Forms, generated types and `factsJSONSchema` offer the listed names. `schema.valueChoices("level")` returns them.
- Inference follows OWL, which does not assume that a new name is a new thing. In the `World` API, `expert` may be another name for a listed individual. It is a conflict once `assertDifferent` separates it from all of them.
- JSON-LD and Turtle write `owl:oneOf`, `owl:AllDifferent` and `owl:NamedIndividual`. The reader needs `owl:AllDifferent`, because OWL does not assume it.
- `oneOf` cannot be combined with `equivalentTo` in one class or nested in an expression. The number of listed individuals is not used as an upper bound in cardinality reasoning, so such a result stays `unknown`.

Use a SKOS vocabulary instead when the terms grow over time or have broader and narrower terms.

## SKOS Vocabularies & Deprecation Migration

Define controlled vocabularies (countries, origins, categories) using `s.vocabulary`:

```ts
s.vocabulary("origins", (v) => {
  v.title("Coffee Origins");
  v.term("africa", { code: "AF" }, (t) => {
    t.prefLabel("Africa", { lang: "en" });
  });
  v.term("ethiopia", { code: "ET" }, (t) => {
    t.prefLabel("Ethiopia", { lang: "en" });
    t.broader("africa");
  });
  v.term("abyssinia", { deprecated: true, replacedBy: "ethiopia" });
});
```

- Look up terms by code via `vocab.byCode("ET")`.
- Migrate deprecated terms to their current replacements via `world.withTermReplacements()`.
- Match narrower terms in rules via `hasValue("origin", "africa", { includeNarrower: true })`.
- Close the values with `closeProperty("origin")`, or `closed` in JSON facts, when the list is complete.
- Call `v.distinct()` when all current terms are different things. SKOS does not say so by itself, and a closed list refutes a missing term only with this declaration. A deprecated term is compared by its replacement. With `includeNarrower`, the narrower terms are those written in the schema.

## Taxonomy Analysis & Schema Diff

Analyze the logical properties of a schema on its own:

```ts
schema.unsatisfiableConcepts();
schema.explainUnsatisfiable("AB");
schema.subsumption("SubA", "A");          // "entailed" | "unknown"
schema.inferredParentsOf("SubA");
schema.equivalentConcepts("A");
schema.disjointness("SubA", "B");         // "entailed" | "unknown"
schema.redundantAxioms();
schema.taxonomyToMermaid({ inferred: true });
schema.inferredAxiomsToTurtle();
```

Before evolving a schema, inspect compatibility and preview existing snapshots against the new schema:

```ts
const diff = v1.diff(v2);
diff.directlyLoadable;   // true if fingerprints match
diff.storageCompatible;  // true if persisted worlds remain structurally compatible
diff.semanticDiff();     // added/removed subsumptions, equivalences, disjointness, unsatisfiability

const preview = diff.preview(oldSnapshot, { ensureContract: myContract });
if (!preview.success) {
  console.log(preview.explain());
}
```
