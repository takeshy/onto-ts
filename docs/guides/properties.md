# Properties & Identity

## Property Types & Options

```ts
c.property("ingredients", { multiple: true, domain: "Drink", range: "Ingredient" });
c.property("price", { type: "integer", functional: true });
c.property("acquired_on", { type: "date", functional: true });
c.property("origin", { vocabulary: "origins" });
```

Supported types: `object` (default), `integer`, `string`, `boolean`, `date` (`YYYY-MM-DD`), and `term` (when `vocabulary` is set).

## Object Property Axioms

| Option / DSL | Inferred Behavior |
| --- | --- |
| `subPropertyOf` | Propagates edges to super-properties |
| `inverseOf` | Materializes inverse edges |
| `symmetric: true` | Materializes reverse edges |
| `transitive: true` | Computes transitive closure |
| `reflexive: true` | Adds self-loops for all individuals |
| `irreflexive: true` | Negates self-loops (conflict if present) |
| `asymmetric: true` | Negates reverse edges (conflict if bidirectional) |
| `disjointWith` / `s.disjointProperties(...)` | Negates edges across disjoint properties |
| `s.propertyChain(["parent", "parent"], { implies: "grandparent" })` | Infers edges along property chains |
| `domain` / `range` | Infers types on edge subjects and objects |

## Identity (`sameAs`) & Distinctness (`differentFrom`)

Under the Open-World Assumption, two different IDs may refer to the same entity unless proven distinct.

- **Explicit**: `world.assertSame("a", "b")`, `world.assertDifferent("a", "b")`
- **Functional (`functional: true`)**: Two object values for the same subject are inferred identical (two distinct literals cause a conflict)
- **Inverse-Functional (`inverseFunctional: true`)**: Two subjects referencing the same object are inferred identical
- **Composite Keys (`c.hasKey("org", "empNo")`)**: Two instances of a concept sharing all key values are inferred identical
- **Automatic Distinctness**: Individuals belonging to disjoint concepts are automatically `differentFrom`

```ts
const snap = world.reason();
snap.sameAs("p1", "p2");             // true
snap.identityEvidence("p1", "p2");   // Evidence
snap.identityPairs();                // [["p1", "p2"], ...]
snap.differentFrom("c1", "c2");      // true
snap.differenceEvidence("c1", "c2");
```

Aliases share types, exclusions, property values, and closure state. A conflict between `sameAs` and `differentFrom` throws `InconsistencyError` (`kind: "identity"`).

## Negative Property Assertions & 3-Valued Value Checks

```ts
world.assertNot("alice", "likes", "bob");

const snap = world.reason();
snap.classifyValue("alice", "likes", "bob"); // "refuted"
snap.negativeEvidence("alice", "likes", "bob");
```

Negations also propagate from `irreflexive`, `asymmetric`, `disjointProperties`, `range` exclusions (`range_refutation`), and inverse properties (`negative_inverse`).
