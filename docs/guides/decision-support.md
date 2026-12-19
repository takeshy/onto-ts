# CLI and decision support

The [shipping example](https://github.com/takeshy/onto-ts/blob/main/examples/shipping.md) contains three tests. An order at 4,200 falls below the threshold, one at 5,000 qualifies, and an order without a total stays unknown.

## CLI

Run `npm run build` first when using a checkout. Only `verify` requires JDK 17 and Maven.

```bash
npx onto-ts validate examples/shipping.md
npx onto-ts lint examples/shipping.md
npx onto-ts test examples/shipping.md
npx onto-ts reason examples/shipping.md --id pending --concept FreeShipping --recursive --lang ja
npx onto-ts facts-schema examples/shipping.md --concept Order
npx onto-ts counterfactuals examples/shipping.md --id order --concept FreeShipping
npx onto-ts diff before.md after.md facts.json
npx onto-ts verify examples/shipping.md --id pending --concept FreeShipping
```

- Use Markdown, JSON-LD or an `onto-schema/1` draft as the definition. A file name of `-` reads stdin.
- Pass a separate facts JSON file after the definition for `test`, `reason`, `counterfactuals` or `verify`. Otherwise the CLI uses the first embedded test block. It removes `expected` before reasoning.
- `test` requires at least one expectation. `diff` previews the given facts or the first document's embedded facts under both schemas. Without facts it compares the definitions alone.
- Commands print JSON. Exit status 0 means success, 1 indicates failed checks, validation errors or inconsistency, and 2 indicates a usage, input or execution error. Lint warnings alone succeed.

## Input fields and proposed changes

Use the schema and world from the shipping example.

```ts
import { factsJSONSchema } from "onto-ts";

const form = factsJSONSchema(schema, { concept: "Order" });
const before = world.reason();
const questions = before.missingFacts("pending", "FreeShipping", { recursive: true, lang: "ja" });
const report = before.counterfactuals("order", "FreeShipping", { target: "entailed" });
console.log(report.candidates[0]?.changes);
// [{ individual: "order", property: "total", current: 4200, suggested: 5000, difference: 800 }]

world.get("order").set("total", 5000);
const after = world.reason({ previous: before });
console.log(before.diff(after).explain({ lang: "ja" }));
```

`factsJSONSchema(schema)` returns JSON Schema 2020-12 for `worldFromFacts`, including labels, vocabulary choices, arrays, negative assertions, closure and identity pairs. `concept` limits the properties on every record to those of the selected concept and its ancestors. Omit it for mixed records. Unknown fields may be left out. Run `evaluateFacts` to check consistency.

With `recursive: true`, `missingFacts`, `report` and `evaluateFacts` follow registered references. A missing employee count on an asset owner might yield `individual: "me"` and `path: ["owner", "employees"]`. Alternative witnesses appear under `choice.options`. The traversal detects cycles. Recursive mode defaults to `maxDepth: 8` and accepts depths from 1 to 64. Treat these suggestions as questions. An unknown classification may also reflect a limit of the inference rules.

`counterfactuals` tests single-valued assignments on copies and returns combinations that reach the requested `target` (default `entailed`, also `refuted`). It tries integer and date boundaries, booleans, `hasValue`, vocabulary terms and known reference targets. Supply extra values with `inputs: [{ individual, property, suggested }]`. The numeric `difference` is in integer units or days. The search does not replace arrays or create individuals. Defaults are `maxChanges: 2`, `maxTrials: 100` and `limit: 10`. `truncated` signals a trial or result limit. An empty list cannot establish impossibility.

## Incremental reasoning and impact

Pass a snapshot of the same schema to `world.reason({ previous })`. The engine follows old and new edges, negative assertions and differences, and reuses unaffected types and proofs. It checks relations and consistency globally. Keys, identity, fixed object references or changed source registrations can trigger full reasoning. Inspect `incremental` and `recomputedIds` to see which individuals were reclassified.

`before.diff(after).get(id)` provides `changedProperties`, `changedInferredProperties`, `changedFactSources`, `changedTypeSources`, `changedMethodSources`, `addedMethods`, `removedMethods` and `changedMethodOwners`. For a migration use `schema.diff(next).preview(before).diff`.

With `world.repairs({ baseline: before })`, candidates report `affectedIds` and gains and losses of types and methods. `protectSources` covers sources of list closure. `repairsFor` accepts a `retract` allowlist. Use `retract: []` to permit additions only. `diagnostics.inferenceCounts` counts full, incremental and failed trials.

## Independent HermiT checks

```ts
import { verifyUnknown } from "onto-ts/hermit";

const verdict = verifyUnknown(snapshot, "pending", "FreeShipping");
// "both_possible" | "entailed" | "refuted" | "inconsistent"
```

The Node-only verifier runs synchronously. Put `java` and `mvn` on PATH. Maven downloads dependencies on first use. Normal reasoning runs without Java. `verifyUnknown` accepts undecided queries. Use `checkWithHermit([{ world, individual, concept }])` for batches including known results.

The verifier exports OWL definitions, explicit facts and closures, then checks both membership hypotheses. `both_possible` means both remain consistent. `entailed` or `refuted` gives the OWL conclusion. `inconsistent` means the ontology itself is inconsistent. The verifier rejects schemas containing date or SKOS vocabulary properties. Execution failures throw.

For development, generate cases with a reproducible seed. On mismatch `--shrink` reduces facts and expressions while preserving the disagreement and prints replayable JSON to stdout.

```bash
npm run test:hermit
npm run test:hermit:generated -- --seed 1729 --count 64
npm run test:hermit:generated -- --seed 1775 --count 1 --shrink
npm run test:hermit:generated -- --replay case.json
```
