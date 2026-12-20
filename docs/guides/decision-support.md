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

Audit records include the entire input world and sources even when you restrict the reports. Consider this before storing or sharing them. `replayAudit` checks outcomes, evidence trees and rule and fact citations with the original schema fingerprint. Even a source title change makes `matched` false. It does not authenticate the document.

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

## Decision forms and input mapping in 1.0

Open the [purchase example](../examples/purchase.md) in Studio. The fictional policy requires a purchase below 30,000 and confirmation that it is within budget. Click **Try form**, enter 29800, and choose **Evaluate**. The decision stays unknown until you answer the budget question. A total of 30000 rules out simplified approval regardless of budget. **Show all fields** reveals hidden inputs.

![onto-ts Studio decision form](../images/studio-form.png)

Expand the result for its explanation. **Save answers** downloads the session, including undone answers. Use **Resume** with the same definition. **Add as test** saves a separate case in the editor. Check its expectation against the requirements before you use **Save Markdown**.

```ts
import { readFileSync } from "node:fs";
import { validateOntology } from "onto-ts";

const note = readFileSync("examples/purchase.md", "utf8");
const validated = validateOntology(note);
if (!validated.ok) throw new Error(JSON.stringify(validated.issues));
const { schema } = validated;
const form = schema.form("PurchaseRequest", { lang: "en" });
const mapping = schema.mapping("PurchaseRequest", {
  amount: "transaction.amount", within_budget: { path: "approval.budget", optional: true }
});
const input = { transaction: { amount: 29800 } };
const session = form.session(mapping.answers(input));
console.log(session.result.missing); // ["within_budget"]
session.answer("within_budget", true);
const saved = JSON.stringify(session);
const reopened = form.resume(JSON.parse(saved));
console.log(reopened.result.concepts[0]?.status); // entailed
reopened.undo();
reopened.redo();
```

- `schema.formSubjects()` lists candidate subjects. A form provides `fields`, related `groups`, and `judgements`. Selecting a parent targets its defined descendants. Selecting a standalone definition leaves its conclusion unasserted.
- `form.evaluate(answers)` returns a report with explanations and citations, plus `facts`, `questions`, `visible` (answered or currently needed fields), and `missing` (field keys). Use `/` for nested links and `[1]`, `[2]` for subsequent rows. When deciding `FastTrack` directly, answer the parent membership key `@type/PurchaseRequest` in `missing` with a boolean.
- Mappings follow dot-separated own data properties. They never evaluate code or convert strings to numbers. A missing path throws unless explicitly optional, as in `{ path: "approval.budget", optional: true }`. Null is unanswered. Zero and false are retained. Use `mapping.apply(data)` for facts and `mapping.evaluate(data)` for results. The default individual is `item`.
- Clear an answer with `session.answer(key, null)`. Use `replace` for a full set of answers and `seek` to move to a history index. A new answer after undo discards subsequent history. Resuming an `onto/session/1` document checks the schema fingerprint, subject, individual, judgements and stored answers.

## Combined cases and revision impact

```bash
npx onto-ts form examples/purchase.md --concept PurchaseRequest
npx onto-ts form examples/purchase.md input.json --map mapping.json --concept PurchaseRequest
npx onto-ts combinations examples/purchase.md --concept FastTrack --limit 128 > cases.json
npx onto-ts test examples/purchase.md cases.json --coverage
npx onto-ts compare examples/purchase.md revised.md cases.json --coverage
```

`generateCombinationTests(schema, options)` combines integer and date boundaries, booleans, exact values, vocabulary terms and missing inputs. The example has four amount choices and three budget choices, yielding 12 cases. Set `facts` to hold seed values fixed. Supply `values: { amount: [0, 29999, null] }` to override candidates, or `includeMissing: false` to omit automatic missing values. The default attempt limit is 256, or 128 for Studio's **+ Combinations** button. The result includes `tests`, `trials`, the number of inconsistent combinations `skipped`, and a `truncated` flag. The CLI writes the test array to stdout and reports skips or truncation on stderr. Review the generated expectations independently.

`coverage.conditions` counts conditions observed both true and false. `coverage.mcdc` reports unique-cause modified condition/decision coverage. Each witness pair must change the decision while flipping just one condition. Numbering starts at zero and follows the leaves of the equivalent definition through AND, OR and NOT. Named concepts and relation predicates count as single conditions. Rows with unknown conditions, unestablished parent membership or directly asserted conclusions cannot witness independence. `witnesses` lists case numbers and individual IDs. Coverage only describes the checks you ran.

`compareOntologySuites(before, after, cases)` evaluates fixed inputs and expectations on both revisions. It reports changes, new failures and fixes by case, individual and concept. Unavailable results are null with diagnostics in the corresponding suite's `errors`. Without a test file the CLI uses all tests from the old Markdown. It exits with code 1 for regressions or errors on either side. Studio compares the current tests under the original and edited rules.

For repeated checks, use `const run = createSuiteRunner(schema, { coverage: true })`, then `run(extractOntologyTests(note))` with serialized JSON blocks. The runner reuses up to 128 successfully evaluated blocks totalling at most 524,288 characters from its last run. It recomputes case numbers and coverage and reports the reuse count under `reused`.

## Calculations and sources

`snap.calculate(id, formulas)` evaluates named integer expressions without changing facts. Save the following as `formulas.json` and run `npx onto-ts calculate examples/purchase.md --id approved --formulas formulas.json` to get 14900 for each result.

```json
{
  "share": { "op": "divide", "left": { "field": "amount" }, "right": 2, "rounding": "floor" },
  "rest": { "op": "subtract", "left": { "field": "amount" }, "right": { "ref": "share" } }
}
```

`field` reads a single integer. `ref` reads another result. Binary operations are `add`, `subtract`, `multiply`, `min`, `max` and `divide`. Division requires `floor`, `ceil`, `trunc` or `nearest` (ties away from zero). Calculations use BigInt intermediates and return safe integers. Use `{ op: "daysBetween", start: "start", end: "end" }` for date differences and `{ op: "aggregate", via: "items", property: "price", method: "sum" }` for related amounts. Aggregates also support `min` and `max`.

`values` contains known results. Each entry in `results` has `value`, `sources`, and `missing`. Missing inputs yield a null result. Cycles, zero divisors, invalid types and unsafe results raise errors. `before.factDiff(after).citationChanges(id)` shows added and removed citations per fact. Omit the ID for all individuals. `sourceChanges` tracks edits to the source catalog.

## Local dependencies and compatibility

`composeOntologies(entry, modules)` accepts modules with a `definition` (Markdown, JSON-LD or draft JSON) and optional `requires` (module IDs mapped to exact versions or `*`). It returns the linked `schema`, `lint` and dependency-ordered `modules`. Shared dependencies load once. Use `onto-schema/1` fragments for references across files. Each Markdown or JSON-LD definition must be valid on its own. The linker rejects namespace mismatches, duplicate definitions, missing dependencies, version conflicts and cycles.

Run `npx onto-ts compose manifest.json > combined.json`. The CLI accepts paths relative to the manifest instead of inline definitions. The library does not fetch files or URLs.

```json
{
  "entry": "shop",
  "modules": {
    "base": { "path": "base.json" },
    "shop": { "path": "shop.json", "requires": { "base": "1" } }
  }
}
```

Version 1.0 preserves existing public entry points, stored world and diff formats and Markdown tests. Session data uses its own versioned format. Restore older worlds using the same schema they were saved with.

## Nested forms with repeated rows

Open [Order lines](../examples/order-lines.md) in Studio, try the form and enter a product price. Use **＋ lines** for a second item. Confirm that the list is complete to let the reasoner establish an exact count. **Show all fields** also exposes the closure control. With the same schema, use the following keys.

```ts
const order = schema.form("Order");
const result = order.evaluate({
  "lines/product/price": 99,
  "lines/quantity": 1,
  "lines[1]/product/price": 5000,
  "lines[1]/quantity": 2,
  "@closed/lines": true
});
```

Only populated rows create individuals. The form asserts that sibling rows are distinct using `different`. An exact count requires `@closed/lines` set to true. Use `form.layout(answers)` for expanded fields and groups. Expansion stops after eight levels or at a repeated relation, where an individual ID is accepted instead. Use `worldFromFacts` for graphs with shared individuals.

## Decision tables, exceptions and diagnostics

Open [the purchase policy](../examples/purchase-policy.md) in Studio, choose **Decision table** and load [the table](../examples/purchase-table.json) with **Open table**. The fictional policy excludes personal purchases, requires manager approval for special items and standard approval for new vendors, and permits simplified approval for purchases below 30,000 within budget. Standard approval is the fallback. For `specialItem`, the special-item row at priority 30 wins over the new-vendor row. For `pending`, the special-item answer is missing and the decision remains unknown.

![onto-ts Studio decision table](../images/studio-table.png)

- `subject` is the concept in scope. Each row's `id` names a new concept. Conditions in `when` are conjunctive. An empty object matches every subject. Use bounds such as `{"gte": 1000, "lt": 30000}` for integers and dates, or equality for any supported column including strings and booleans. Columns must be functional data properties.
- The highest `priority` wins. Use `outcome: null` for exclusions. Tied winners with different outcomes cause `conflict`. An unresolved higher priority gives `unknown`. If all rows are refuted the result is `noMatch`. Inspect `trace`, `selected` and `pending` for row decisions.
- **Export ontology** writes a Markdown file with OWL row predicates and an embedded `decision-table` block. Apply priority and exclusions after reasoning. For editing, keep the original schema and use **Save table JSON**. The CLI's `--compile` exports the augmented schema JSON.
- `diagnose()` combines representatives on either side of boundaries, both booleans, literal strings and an unmatched string. It finds duplicates, same-priority overlaps and conflicts, uncovered combinations and shadowed rows. It checks typed columns independently of other OWL constraints. After 4,096 combinations by default, a partial scan reports `truncated` and skips unreachable-row claims.

```bash
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json --id specialItem
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json --compile > rules.json
npx onto-ts derive examples/purchase-policy.md --id approved --formulas examples/purchase-formulas.json --bind examples/purchase-bindings.json
npx onto-ts report examples/purchase-policy.md --id approved --table examples/purchase-table.json --formulas examples/purchase-formulas.json --bind examples/purchase-bindings.json --format html > decision.html
npx onto-ts ci examples/purchase-policy.md revised.md --strict-basis
```

```ts
import { readFileSync } from "node:fs";
import {
  compileDecisionTable, extractOntologyTests, renderDecisionReport,
  validateOntology, worldFromFacts,
} from "onto-ts";

const read = (path: string) => readFileSync("examples/" + path, "utf8");
const note = read("purchase-policy.md");
const validation = validateOntology(note);
if (!validation.ok) throw new Error(JSON.stringify(validation.issues));
const { schema } = validation;
const { expected, ...facts } = JSON.parse(extractOntologyTests(note)[0]!);
const policy = compileDecisionTable(schema, JSON.parse(read("purchase-table.json")));
const decision = policy.evaluate(facts, "specialItem");
console.log(decision.status, decision.outcome, decision.selected); // decided manager ["Special"]
console.log(policy.diagnose()); // { examined: 48, truncated: false, issues: [] }
const snap = worldFromFacts(schema, facts).reason();
const next = snap.derive("approved", JSON.parse(read("purchase-formulas.json")),
  JSON.parse(read("purchase-bindings.json")));
console.log(next.snapshot.status("approved", "LowNet")); // entailed
const markdown = renderDecisionReport(next.snapshot.report("approved"), {
  facts, calculations: next.calculations, applied: next.applied,
});
```

## Derived facts, reports and CI

`calculate` preserves the input facts and records the operation, arguments and result of each step in `steps`. Every operator validates its keys. Mixing `field` and `op` throws. Pass property-to-formula bindings such as `{ "net": "half" }` to `derive`. It copies known values and their sources into single integer fields on a separate world and reasons again. Half of 29,800 is 14,900, which establishes `LowNet`. Missing inputs go into `skipped`. Writing to known or closed properties throws.

`renderDecisionReport` and `report` default to Markdown. Use `format: "html"` for standalone HTML. Studio offers both formats in test results, forms and tables. The inputs section shows the selected record and its cited sources. Check for related IDs, supporting evidence and calculation values before sharing. Use `--all-facts` or `{ scope: "all" }` to include every input, identity pair and source in the block.

`compareOntologySuites` counts `basisChanges` separately from classification changes. An unavailable side increments `uncomparable` and counts as neither a regression nor a fix. Use `checkOntologyRevision(before, after, tests, { candidateTests, failOnBasisChange: true })` or `ci` to check for regressions on the original tests, unavailable checks, failing new tests, incompatible storage or tightened multiplicity, and lower coverage for concepts, rules, outcomes, conditions and MC/DC. Providing a third file to the CLI fixes the tests for both revisions. Otherwise the candidate Markdown supplies its own coverage tests. Use `--strict-basis` to fail on evidence-only changes. Failed checks exit with code 1 and invalid arguments with 2.

### Checking changes to a decision table

```bash
npx onto-ts ci before.md after.md --before-table old.json --after-table new.json
npx onto-ts compare before.md after.md --table common.json
npx onto-ts report examples/purchase-policy.md --id approved --format markdown
```

Both `ci` and `compare` read the `decision-table` block in Studio Markdown. Supply two files for separate tables or `--table` for a shared one. In TypeScript pass `beforeTable` and `afterTable` objects, or use the schemas returned by `compileDecisionTable` or `validateOntology`.

Each original block is replayed for every individual. Lowering the priority of `Special` from 30 to 15 changes `specialItem` from `manager` to `standard`. CI fails with `decision_change` even though the OWL checks still match. Inspect `comparison.decisions` for the count, original and new selected rows, outcomes and errors. A missing table on one side also fails. Removed vocabulary terms appear in `compatibility.removedTerms` even when no test uses them.

Form keys stay the same. To distinguish literal underscores from path separators, look up generated IDs using `key` and `individual` in `form.layout(answers).groups`. Avoid persisting generated IDs as external keys.
