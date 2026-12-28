# Conditions & Reasoning Rules

Inside `concept(name, (c) => ...)`, pass axioms to `c.subClassOf(...)` (necessary conditions) and `c.equivalentTo(...)` (necessary & sufficient conditions).

## Object Property Restrictions

### Universal (`allValuesFrom`)
```ts
c.equivalentTo(allValuesFrom("ingredients", { isA: Plant }));
c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
```
- Membership propagates the target type (or exclusion) to every known filler.
- Proving membership normally requires `closeProperty(prop)`, unless a property `range` or empty property already guarantees it.

### Existential (`someValuesFrom`)
```ts
c.equivalentTo(someValuesFrom("ingredients", { isA: Coffee }));
```
- Satisfied as soon as at least one filler satisfies the target.
- Refuted when the property is closed and every filler is refuted from the target.

### Specific Value (`hasValue`)
```ts
c.equivalentTo(hasValue("status", "paid"));
// SKOS vocabulary properties can also match narrower terms
c.equivalentTo(hasValue("origin", "africa", { includeNarrower: true }));
```
- When an individual belongs to the concept, `hasValue` derives the required value (`required_value`).

## Class Expressions

`unionOf`, `intersectionOf`, and `complementOf` can be freely nested:

```ts
c.equivalentTo(
  intersectionOf(
    Drink,
    unionOf(Coffee, Tea),
    complementOf(Sweet),
  ),
);
```

- When all but one branch of a `unionOf` are refuted, the remaining branch is inferred (`union_member`).
- Common ancestors of all union branches are inferred automatically (`union_ancestor`).
- When a union is still open, each remaining alternative is assumed in turn. Conclusions shared by every consistent case are adopted (`case_conclusion`), and `explain` shows each case. From "A or B" and "K", this proves "(A and K) or (B and K)".
- Case analysis covers unions, and negated intersections, that an individual is required to satisfy. It is bounded: up to 64 assumptions and 3 nested unions for each group of up to 100 linked individuals. Beyond these limits the result stays `unknown`.
- Double negation is resolved. A condition that holds for every individual, such as "A or not A", is recognized from the definitions alone (`always_true`).

The rules are not complete for OWL. For example, the reasoner does not split a number into "at least 5" and "less than 5". Check an `unknown` that matters with [HermiT](decision-support.md#independent-hermit-checks).

## Data Ranges (`dataSomeValuesFrom` / `dataAllValuesFrom`)

Restrict integers, string lengths, or `date` (`YYYY-MM-DD`) values:

```ts
// Integer bounds: gt / gte / lt / lte
c.equivalentTo(dataSomeValuesFrom("price", { gte: 100, lt: 1000 }));

// String length: minLength / maxLength / length
c.equivalentTo(dataAllValuesFrom("code", { minLength: 4, maxLength: 8 }));

// Date bounds (type: "date")
c.equivalentTo(dataSomeValuesFrom("acquired_on", { gte: "2006-04-01", lte: "2029-03-31" }));
```

> [!NOTE]
> For `dataAllValuesFrom` to succeed under the Open-World Assumption, declare `functional: true` on the property. `lintSchema` warns when this is missing.

## Cardinality Restrictions

### Object Property Cardinality
```ts
c.equivalentTo(minCardinality("items", 2, { isA: Coffee }));
c.subClassOf(maxCardinality("items", 1));
c.equivalentTo(exactCardinality("items", 2));
```

- `minCardinality` counts provably distinct individuals (via `assertDifferent` or disjoint types). When closed candidates equal the minimum, distinctness and qualifier types are inferred.
- `maxCardinality` infers identity (`count_identity`) or exclusion (`limit_exclusion`) once the upper bound is reached.
- Disjoint sub-properties, qualified bounds, and nested expressions are combined during fixed-point reasoning.

### Data Property Cardinality
```ts
c.equivalentTo(dataMinCardinality("tags", 2));
c.equivalentTo(dataMaxCardinality("rating", 1));
c.equivalentTo(dataExactCardinality("rating", 1));
```
