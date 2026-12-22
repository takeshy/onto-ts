# Model and test an ontology

## Translate the source

Identify the subject, outcome, scope, units, thresholds, dates, exceptions and supporting passages. Keep source-backed rules separate from examples and unanswered policy questions. When a passage is ambiguous, describe the ambiguity and identify the decision it would change.

Start with [the fictional member discount](../assets/discount.schema.json) and [its four checks](../assets/discount.tests.json). Replace the example namespace, source, vocabulary, IDs and expectations together.

- Use a stable IRI prefix ending in `#` or `/`. Keep local names to letters, digits, underscores and non-leading hyphens. Use labels for human-readable text.
- Declare typed properties at the top level. Use `functional: true` for genuinely single-valued data. Store integers in explicit units, dates as `YYYY-MM-DD`, booleans as JSON booleans and object references as individual IDs.
- Use `subClassOf` for necessary conditions and `equivalentTo` to define how a conclusion is inferred. The definition entries work together. Use `{ "op": "union", "of": [...] }` for alternatives. Distinguish `gt` from `gte` and `lt` from `lte`.
- Put arithmetic in `calculations` (1.2 or later) so tests cover the formulas too: `[{ "subject": "Line", "formulas": { "line_amount": { "op": "multiply", "left": { "field": "price" }, "right": { "field": "quantity" } } }, "bind": { "amount": "line_amount" }, "sources": ["pricing"] }]`. Targets are functional integers. Supply only the inputs in facts. Division needs `rounding`. Aggregates with `via` need a closed list.
- Record rule sources in the definition's `sources` map. Cite their IDs on the applicable concept or axiom. Keep fact provenance in the facts document, for example a `valueSources` map referencing that document's source IDs.
- For competing rules with priorities or exclusions, use a decision table. Check its selected outcome separately from the membership of each row.

## Keep observations and expectations separate

Supply known input types and values in `individuals`. Put `expected[individualId][conceptName]` alongside `individuals`. Asserting the target as an input type can make the test pass without exercising its definition.

Use `notTypes` and `notValues` for explicit negative evidence. Put a property in an individual's `closed` list only when the source establishes that all its values are known. For a count of related objects, use `different` pairs when their distinctness is known. Different names alone do not establish distinct objects.

## Save a Markdown note

Use the compact `onto-schema/1` object as a standalone draft. For an OKF note, let the library emit the local JSON-LD graph and separate test fences. Run this ESM example with the two example JSON files in the working directory.

```js
import { readFileSync } from "node:fs";
import { ontologyDocument, validateOntology } from "onto-ts";

const draft = readFileSync("discount.schema.json", "utf8");
const test = JSON.parse(readFileSync("discount.tests.json", "utf8"));
const checked = validateOntology(draft, { draft: true });
if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
const note = ontologyDocument(checked.schema, { title: "Member discount", facts: test });
process.stdout.write(note);
```

For an existing note, validate the entire Markdown so embedded `decision-table` data is checked. Parse every case with `extractOntologyTests(note).map(text => JSON.parse(text))`. Use `updateOntologyDocument(note, nextSchema, allCases)` to keep surrounding prose, frontmatter and unrelated examples. Omitting a case removes its test block. Preserve or deliberately update any table and revalidate the resulting note.

## Check the change

Run the relevant checks against the actual paths. These examples assume the saved note and a copy from before the change.

```sh
npx --no-install onto-ts validate policy.md
npx --no-install onto-ts lint policy.md
npx --no-install onto-ts test policy.md --coverage
npx --no-install onto-ts combinations policy.md --concept MemberDiscount --limit 128
npx --no-install onto-ts ci before.md policy.md --strict-basis
```

- Without a separate facts file, `test` runs every Markdown test block as an independent world. `reason` and `question` use the first facts block. Pass a selected case explicitly for later blocks. A standalone definition needs a separate case or suite for `test`.
- Check a qualifying case, an explicit counterexample, missing information and both sides of each boundary. Generated expectations describe current behavior. Verify them against the source before adopting them. Examine truncation and skipped combinations on stderr.
- Keep baseline expectations intact during comparison. Use `compare` to isolate changed decisions and `ci` to include compatibility, candidate tests and coverage drops. Add `--strict-basis` when changed evidence or citations must fail the check. For external policies pass `--before-table old.json --after-table new.json`.
