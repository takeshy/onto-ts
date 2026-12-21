# Querying, Validation, SHACL & SPARQL

## Querying Snapshots

```ts
const snap = world.reason();

snap.instancesOf(DairyFree);              // Typed individuals belonging to DairyFree
snap.subjects("ingredients", "oats");     // Individuals whose ingredients include oats
snap.shortestPath("n1", "n3", "next");    // Shortest path [{ from, prop, to }, ...]
```

## Validation Profiles (`profile`) & SHACL Export

Define closed-world business validation rules over inferred snapshots:

```ts
import { profile } from "onto-ts";

const productProfile = profile(schema, (p) => {
  p.concept("Product", (r) => {
    r.required("sku");
    r.pattern("sku", /^[A-Z]{2}-\d+$/);
    r.minValue("price", 100);
    r.maxValue("price", 10000);
    r.minLength("sku", 4);
    r.maxLength("sku", 16);
    r.minCount("items", 1);
    r.maxCount("items", 10);
    r.closed("items");
    r.registered("items");
    r.currentTerms("category");
    r.allowedTerms("category", ["beverage"], { includeNarrower: true });
    r.requiredIf("note", { prop: "price", value: 0 });
  });
});

const violations = productProfile.validate(world);
const shaclTurtle = productProfile.toShacl();
```

## Reasoning Contracts (`contract`)

Express expectations on inferred types, values, and method providers, and enforce them in `transaction`, `merge`, `repairs`, `SchemaDiff#preview`, and `Timeline#validate`:

```ts
import { contract } from "onto-ts";

const c = contract(schema, (cb) => {
  cb.entails("latte", "DairyFree");
  cb.respondsTo("latte", "allergyBadge", { providedBy: "DairyFree" });
  cb.entailsValue("latte", "price", 550);
  cb.eachInstanceOf("Drink", (item) => {
    item.refutes("Dairy");
  });
});

const violations = c.validate(snap);
const migratedContract = c.forSchema(newSchema);
```

## Scenario Specs (`spec`)

Test schema behavior declaratively with scenarios; failures throw `SpecFailure`:

```ts
import { spec } from "onto-ts";

spec(schema, (s) => {
  s.scenario("oat latte is dairy-free", (sc) => {
    sc.world.individual("oats", { type: "Plant" });
    sc.world.individual("latte", { type: "Drink" })
      .set("ingredients", ["oats"])
      .closeProperty("ingredients");
    sc.entails("latte", "DairyFree");
    sc.respondsTo("latte", "allergyBadge", { providedBy: "DairyFree" });
  });

  s.scenario("disjoint types cause inconsistency", (sc) => {
    sc.world.individual("x", { type: ["Plant", "Dairy"] });
    sc.inconsistent();
  });
});
```

## Turtle Export / Import & SPARQL

`schema.toTurtle()` writes the same content as JSON-LD: title, version, labels, comments, sources, terms and datatype restrictions. In both, `owl:equivalentClass` also lists the parents of a defined class, so OWL tools read the definition as onto-ts evaluates it. Earlier JSON-LD without the parents still loads. Dates use `xsd:date`, and term values use their vocabulary IRI.

```ts
// Turtle export
const schemaTtl = schema.toTurtle();
const factsTtl = world.toTurtle();
const inferredTtl = snap.toTurtle();

// Turtle import
const loadedWorld = schema.worldFromTurtle(factsTtl);

// SPARQL SELECT / ASK
const rows = snap.sparql(`
  SELECT DISTINCT ?drink ?price WHERE {
    ?drink a :HotBeverage .
    ?drink :price ?price .
    FILTER (?price >= 500)
  } LIMIT 10
`);

const exists = snap.sparql(`ASK WHERE { :latte a :DairyFree . }`);
```
