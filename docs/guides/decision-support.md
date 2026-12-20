# CLI and decision support

The [shipping example](https://github.com/takeshy/onto-ts/blob/main/examples/shipping.md) contains three tests. An order at 4,200 falls below the threshold, one at 5,000 qualifies, and an order without a total stays unknown.

## CLI

Run `npm run build` first when using a checkout. Only `verify` requires JDK 17 and Maven.

```bash
npx onto-ts validate examples/shipping.md
npx onto-ts lint examples/shipping.md
npx onto-ts test examples/shipping.md --coverage
npx onto-ts boundaries examples/shipping.md --concept FreeShipping > cases.json
npx onto-ts test examples/shipping.md cases.json
npx onto-ts types examples/shipping.md > shipping.ts
npx onto-ts question examples/shipping.md --id pending --concept FreeShipping --lang ja
npx onto-ts audit examples/shipping.md --id exact --concept FreeShipping > audit.json
npx onto-ts aggregate examples/shipping.md --id exact --op sum --property total --range '{"gte":5000}'
npx onto-ts editor --port 4317
npx onto-ts reason examples/shipping.md --id pending --concept FreeShipping --recursive --lang ja
npx onto-ts facts-schema examples/shipping.md --concept Order
npx onto-ts counterfactuals examples/shipping.md --id order --concept FreeShipping
npx onto-ts diff before.md after.md facts.json
npx onto-ts verify examples/shipping.md --id pending --concept FreeShipping
```

- Use Markdown, JSON-LD or an `onto-schema/1` draft as the definition. A file name of `-` reads stdin.
- `test` runs every json block containing `individuals` in its own world. A separate JSON file can contain one case or an array. Each case needs at least one `expected` entry. Expectations are excluded from reasoning.
- Commands operating on a single world use a separate facts JSON file or the first embedded test block. `diff` previews the given facts or the first document's embedded facts under both schemas. Without facts it compares definitions alone.
- `types` prints TypeScript. `editor` prints its local URL. All other commands print JSON. Exit status 0 means success, 1 indicates failed checks, validation errors or inconsistency, and 2 indicates a usage, input or execution error. Lint warnings alone succeed.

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

## Editor and test suites

Run `npm run editor` from a checkout to build and start the loopback server. Open the printed URL. The interface defaults to English and can be switched to Japanese from the **EN / 日本語** toggle in the header (or `?lang=ja`). The shipping example opens in **Diagram**. Click **Order total ≥ 5000**, change the lower bound to 4000 and click **Apply**. The 4,200 order now fails its check. Select the undecided row to try a value without changing the test.

![onto-ts Studio diagram view](../images/studio-diagram.png)

- Expand a concept to see definitions, necessary conditions, disjoint classes and properties. Follow arrows to referenced concepts. Use the filter to return to the full diagram.
- The pencil beside a concept edits its label and notes. Use **+ Add** to add conditions or properties. Click a branch to edit comparisons, values or references. Editing a shared property affects every concept that uses it. Removing a property branch only detaches it from that concept.
- Applying a change validates the schema, updates the definition JSON and runs the tests. Diagram undo and redo keep up to 50 edits. Opening another file or changing the definition JSON directly resets this history.

### Test data

The **Test data** tab groups types, inputs, expectations and actual outcomes by individual. Cards distinguish zero, false and missing values. **Mismatch** marks a mismatch. Select a comparison for its explanation, or select a result to jump to the corresponding case and individual.

![onto-ts Studio test data view](../images/studio-tests.png)

- Click **Edit** to edit types, values or expectations and **Apply** to apply. Set the total on `pending` to 5000 to see the actual result change to entailed. Its expectation stays unknown until explicitly edited. Review expectations against the specification.
- **+ Add individual** adds an individual to the current case. **+ Case** starts an independent case. Use the copy button to compare variants. The arrows at the bottom undo and redo card edits.
- Switch to **JSON** for text editing and **Cards** for cards. Use JSON to edit negative assertions, closure, identity pairs and source references. Replacing a value or removing an asserted type in a card detaches citations for that fact.

### Opening and saving files

The editor opens Markdown, JSON-LD and draft JSON. The browser processes the selected file locally. Use **Save Markdown** to download a copy before leaving. It updates definition and test fences, keeping surrounding prose, frontmatter and unrelated examples. There is no autosave.

### Generating tests and measuring coverage

- `evaluateOntologySuite(schema, markdown, { coverage: true })` attaches a case number to each check and error. Coverage counts explicitly checked concepts and their top-level requirements established or refuted by the inputs. Inspect `untested` and `ruleOutcomes` to find gaps.
- `generateBoundaryTests(schema, { concept: "FreeShipping" })` proposes values immediately before, on and after integer and date bounds. For shipping these are 4999, 5000 and 5001. Review the generated expectations against your specification. They reflect current behavior. Supply `facts` and `individual` for other required inputs. Inconsistent variants are skipped.
- `generateTypes(schema)` returns standalone TypeScript code for `Facts`, `IndividualFacts`, `Values`, `OntologyTest` and related types. Scope fields with `--concept` or `{ concept }`. Validate integers and calendar dates at runtime.

## Input sources, questions and audits

Use the shipping definition as `schema`.

```ts
import { answerQuestion, replayAudit, worldFromFacts } from "onto-ts";

const facts = {
  sources: { receipt: { name: "Receipt 123" } },
  individuals: {
    exact: { types: ["Order"], values: { total: 5000 }, valueSources: { total: ["receipt"] } },
    pending: { types: ["Order"] }
  }
};
const snap = worldFromFacts(schema, facts).reason();
const opts = { concepts: ["FreeShipping"], lang: "ja" };
const q = snap.nextQuestion("pending", opts);
if (q) {
  const answered = answerQuestion(snap, q, 5000, "receipt");
  console.log(answered.status("pending", "FreeShipping")); // entailed
  console.log(answered.nextQuestion("pending", opts)); // null
}
const record = snap.audit({ ...opts, at: "2026-03-01", individuals: ["exact"] });
console.log(record.reports[0]?.concepts[0]?.factSources);
console.log(replayAudit(schema, record).matched); // true
```

Register IDs under `sources`. Reference them with `typeSources`, `notTypeSources`, `valueSources`, `notValueSources` and `closedSources`. References on a field apply to all its values. Use the Record API for individual values. Reports show input sources in `factSources` and rule sources in `citations`.

`snap.questions(id, opts)` prioritizes inputs shared by multiple undecided goals and follows registered references. Inspect `rules` for thresholds and use `skip: [q]` to defer a question. `nextQuestion` returns `null` when there are no further suggestions. Some unknowns reflect limits of inference and can remain unresolved.

Audit records include the entire input world and sources even when you restrict the reports. Consider this before storing or sharing them. `replayAudit` compares classification outcomes with the original schema. It does not authenticate the document.

## Effective dates

Use revisions with the same namespace. Each period includes its start and excludes its end. Without `validUntil`, a revision applies until the next one. Periods cannot overlap. Dates outside all periods throw. Date-only inputs use UTC. Date-time strings need `Z` or an offset.

```ts
import { schemaTimeline } from "onto-ts";

const revisions = schemaTimeline()
  .register(schema2025, { validFrom: "2025-01-01" })
  .register(schema2026, { validFrom: "2026-01-01" });
const result = revisions.evaluate(facts, { at: "2025-06-01" });
const review = revisions.diff(facts, { from: "2025-12-31", to: "2026-01-01" });
if (review.success) console.log(review.diff?.changedDecisionIds);
else console.log(review.issues, review.conflicts);
```

`changedDecisionIds` lists individuals whose classification changed for a shared concept. `changedIds` includes changes to evidence as well. Use `schemaAt(at)` to retrieve a definition or `audit(facts, { at })` to record decisions for that revision.

## Aggregates

Here `items` links to order lines with a single integer `price` each. Aggregates are application checks and leave OWL classifications untouched.

```ts
const result = snapshot.aggregate("cart", {
  via: "items", property: "price", op: "sum", range: { gte: 5000 }
});
console.log(result.status, result.value, result.inputs, result.missing);
```

Choose `sum`, `average`, `min` or `max`. Omit `via` for direct values. Each known identity is counted once. Values are distinct within an individual, so represent repeated charges as separate lines. Close a complete list with `closed: ["items"]` and use single-valued prices. Use `complete: true` only when all lists and multi-valued fields are exhaustive. Missing prices still yield `unknown`. A closed empty list sums to zero. Other operations on it are undecided.
