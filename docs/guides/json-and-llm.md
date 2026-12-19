# JSON, JSON-LD, LLM & OKF Integration

`onto-ts` lets you load ontologies and facts purely as data — without executing TypeScript code — with full support for offline OWL JSON-LD, LLM drafts, rule citations, and OKF (Open Knowledge Format) bundles.

## 1. Canonical Storage (JSON-LD) & AI Drafts

Notes store OWL definitions inside a Markdown `jsonld` fenced block, while facts to evaluate can live in a separate `json` block.
The concise `onto-schema/1` JSON format is used for AI-generated drafts.

An `owl:Ontology` or `owl:Class` node can have one optional `rdfs:comment` string.
It maps to `comment` in a draft and has no effect on classification.

Use `ontologyDocument(schema, { facts })` to store test data. Alongside `individuals`,
you can provide `"expected": { "order": { "FreeShipping": "entailed" } }`.
Pass the JSON from `extractOntologyFacts(note)` to `evaluateOntologyTest(schema, json)`.
For each requested pair, compare `expected` and `actual` in `checks`.
The possible values are `entailed`, `refuted` and `unknown`.

```ts
import { validateOntology, ontologyDocument, schemaToJSONLD, schemaFromJSONLD } from "onto-ts";

const draft = validateOntology(modelOutput, { draft: true });
if (draft.ok) {
  const note = ontologyDocument(draft.schema);
  const graph = schemaToJSONLD(draft.schema);
  const restored = schemaFromJSONLD(graph);
}
```

Supported JSON-LD profile:
- Local `@context` prefixes with `@graph`, or an expanded node array.
- Class expressions and restrictions are written inline; namespaces are specified via `ex`, `@vocab`, or an ontology IRI.
- Remote contexts are never fetched, and arbitrary external OWL documents are not supported.
- Datatype restrictions (e.g., `gte: 5000`) serialize to `owl:withRestrictions` with `xsd:minInclusive`, etc. Dates use `xsd:date`, and vocabulary extensions like `includeNarrower` use the `onto:` namespace.

```ts
import { SCHEMA_JSON_SCHEMA, lintSchema, schemaFromJSON, schemaToJSON } from "onto-ts";

// Pass SCHEMA_JSON_SCHEMA directly to LLM structured-output / tool schemas
const schema = schemaFromJSON(jsonText); // throws SchemaJSONError with JSONPath issues
const issues = lintSchema(schema);       // checks uncited rules, unused properties, unsatisfiable concepts

// Convert a TypeScript DSL schema to onto-schema/1 JSON (methods omitted)
const serialized = schemaToJSON(schema);
```

See [test/fixtures/shori-kubun.json](../test/fixtures/shori-kubun.json) for a complete example schema.

### Supported JSON Restriction Operators

`some` / `all` / `hasValue` / `union` / `intersection` / `not` / `min` / `max` / `exact` / `dataSome` / `dataAll` / `dataMin` / `dataMax` / `dataExact`

## 2. Rule Citations

Register legal articles, specs, or policy documents as `sources` and cite them from concepts, rules, and properties:

- **JSON**: Define `sources` at the top level and reference them by ID via `sources: ["sochiho-28-2"]`
- **TypeScript DSL**: `s.source(id, info)`, `c.cites(id)`, `c.equivalentTo(rule, { sources: [id] })`

`snap.report(id)` and `collectCitations(schema, evidence)` return only the sources that actually participated in the proof.

## 3. Facts JSON, Structured Reports & Missing Facts

```ts
import { worldFromFacts } from "onto-ts";

const world = worldFromFacts(schema, {
  individuals: {
    me: { types: ["Taxpayer"], values: { blue_return: true, employees: 1 } },
    pc: {
      types: ["Asset"],
      values: { acquisition_cost: 150000, acquired_on: "2026-06-01", owner: "me" },
    },
  },
});

const snap = world.reason();
const report = snap.report("pc", { concepts: ["ChushoTokureiOption"] });
const missing = snap.missingFacts("pc", "ChushoTokureiOption");
```

Each concept entry in `report` contains `status`, `explanation`, `evidence`, `citations`, and `missing`, ready to serialize directly as JSON for UIs or LLM tool responses.

## 4. Non-Throwing OKF / Tool Wrappers (`okf`)

Use `validateOntology` and `evaluateFacts` when integrating with agent tools that expect structured JSON rather than thrown exceptions:

```ts
import {
  evaluateFacts,
  extractOntologyJSON,
  ontologyDocument,
  summarizeOntology,
  validateOntology,
} from "onto-ts";

// Validates Markdown (type: Ontology with a jsonld block) or raw JSON-LD
const validated = validateOntology(markdownText);
if (!validated.ok) {
  console.error(validated.issues);
} else {
  // status: "ok" | "inconsistent" | "invalid_facts"
  const evalResult = evaluateFacts(validated.schema, factsJson);
  console.log(evalResult);
}
```

- `ontologyDocument(schema, { title, description, body, facts })`: Formats a schema as an OKF Markdown document with a `jsonld` block (and optional test `json` block)
- `extractOntologyJSON(markdown)`: Extracts the JSON-LD definition block from Markdown
- `extractOntologyFacts(markdown)` / `evaluateOntologyTest(schema, json)`: Extracts and checks test facts and `expected` classifications
- `summarizeOntology(schema, lang)`: Produces a compact summary to guide LLMs when authoring facts

### Display language

Explanations, missing facts, conflicts, validation errors and lint messages default to English. Pass `lang: "ja"` or `lang: "ja-JP"` for Japanese. Each call chooses its language independently.

```ts
const options = { lang: "ja" };
const checked = validateOntology(note, options);
if (checked.ok) {
  const result = evaluateOntologyTest(checked.schema, facts, options);
}
```

`evaluateFacts`, `lintSchema`, `snap.report`, `snap.missingFacts`, `snap.explain` and `snap.explainNot` accept the same options as their final argument. Concept labels use the exact language tag, then the base language, then the untagged label. User values and comments are preserved verbatim.

## 5. `lintSchema` Checks

| `code` | `level` | Description |
| --- | --- | --- |
| `unsatisfiable_concept` | `error` | Concept has contradictory conditions and cannot have instances |
| `unused_property` | `warning` | Property is never referenced by any restriction |
| `uncited_rule` | `warning` | Schema defines sources, but this rule has no citation |
| `unused_source` | `warning` | Registered source is never cited |
| `data_all_needs_functional` | `warning` | `dataAllValuesFrom` targets a property without `functional: true` |
