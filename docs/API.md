# onto-ts Public API Reference

An overview of public entry points across `onto-ts`, `onto-ts-core`, and `onto-ts-studio`. See the [User Manual](MANUAL.md) and topic guides for detailed examples.

## Packages

| Package | Contents |
| --- | --- |
| `onto-ts-core` | Dependency-free reasoning, validation, JSON-LD, test suite, and decision table engine (Node.js and browsers) |
| `onto-ts-studio` | Local web editor (`npx onto-ts-studio`), embeddable Node.js server (`editorServer`, `serveEditor`), and model-neutral AI tools (`onto-ts-studio/ai`) |
| `onto-ts` | All-in-one package re-exporting `onto-ts-core`, `onto-ts/ai`, `onto-ts/hermit`, and the `onto-ts` CLI |

## Feature Index

| Area | Main Entry Points |
| --- | --- |
| AI tools (`onto-ts/ai`, `onto-ts-studio/ai`) | `ONTOLOGY_TOOLS`, `runOntologyTool`, `isOntologyToolName`, `DESCRIBE_ONTOLOGY_TOOL_NAME`, `CLASSIFY_WITH_ONTOLOGY_TOOL_NAME`, `VALIDATE_ONTOLOGY_TOOL_NAME`, `FACTS_FORMAT` |
| Studio server (`onto-ts-studio`) | `editorServer`, `serveEditor` |
| [Decision forms and mapping](guides/decision-support.md) | `schema.formSubjects()`, `schema.form(concept, options)`, `schema.mapping(concept, paths, options)`, `form.evaluate(answers)`, `form.session()`, `form.resume(data)` |
| Decision tables, exceptions and diagnostics | `compileDecisionTable(schema, table)`, `policy.schema`, `policy.evaluate(facts, id)`, `policy.diagnose(limit)` |
| Compatibility in 1.x | [Compatibility policy](../COMPATIBILITY.md), `before.diff(after).removedTerms`, `removedVocabularies` |
| Decision table revisions | `compareOntologySuites(before, after, cases, { beforeTable, afterTable }).decisions` |
| Derived facts, reports and CI | `snap.derive(id, formulas, bindings)`, `renderDecisionReport(report, options)`, `checkOntologyRevision(before, after, tests, options)` |
| Condition coverage and revisions | `generateCombinationTests(schema, options)`, `createSuiteRunner(schema, options)`, `compareOntologySuites(before, after, cases)`, `coverage.conditions`, `coverage.mcdc` |
| Calculations, citations and modules | `snap.calculate(id, formulas)`, `diff.citationChanges(id?)`, `composeOntologies(entry, modules)` |
| [CLI & Decision Support](guides/decision-support.md) | `evaluateOntologySuite`, `generateBoundaryTests`, `generateTypes`, `generateModule`, `generateHTML`, `generateWebComponent`, `createChecker`, `snap.nextQuestion`, `answerQuestion`, `snap.audit`, `replayAudit`, `schemaTimeline`, `snap.aggregate`, `factsJSONSchema(schema, { concept })`, `snap.missingFacts(id, concept, { recursive: true })`, `snap.counterfactuals(id, concept, { target, inputs, maxChanges, maxTrials, limit })`, `snap.incremental`, `snap.recomputedIds`, `before.diff(after).explain({ lang })` |
| HermiT (Node.js) | `import { verifyUnknown, checkWithHermit } from "onto-ts/hermit"` |
| Schema & Composition | `define({ prefix, fragments })`, `fragment(name, fn)`, `s.import(...)`, `s.title(...)`, `s.comment(...)`, `s.version(...)`, `s.concept(...)`, `s.propertyChain(...)`, `s.disjointProperties(...)` |
| Rule Sources & Annotations | `s.source(id, info)`, `c.cites(...)`, `c.comment(...)`, `c.prefLabel` / `altLabel` / `definition`, `schema.lookup(text, { lang })` |
| SKOS Vocabularies | `s.vocabulary(name, fn)`, `v.term(name, { code, deprecated, replacedBy })`, `t.broader` / `narrower` / `related` / `exactMatch` / `closeMatch`, `world.withTermReplacements()` |
| Enumerations & distinct terms | `c.oneOf([...])`, `v.distinct()`, `schema.valueChoices(property)` |
| Class Expressions & Restrictions | `allValuesFrom`, `someValuesFrom`, `hasValue`, `unionOf`, `intersectionOf`, `complementOf`, `dataSomeValuesFrom`, `dataAllValuesFrom`, `minCardinality`, `maxCardinality`, `exactCardinality`, `dataMinCardinality`, `dataMaxCardinality`, `dataExactCardinality` |
| Editing Facts | `schema.newWorld()`, `world.individual(id, { type, source })`, `world.get(id)`, `rec.set(prop, val, { source })`, `rec.retractValue`, `rec.assertType` / `retractType`, `rec.assertNotType` / `retractNotType`, `rec.assertNot` / `retractNot`, `rec.closeProperty` / `openProperty`, `world.assertSame` / `retractSame`, `world.assertDifferent` / `retractDifferent` |
| Reasoning & Type-Safe Classification | `world.reason({ strictMethods, previous })`, `snap.classify(id, token)`, `snap.classification(id, concept)`, `snap.status(id, concept)`, `snap.match(id, tokens)`, `snap.is(ind, token)`, `snap.as(id, token)`, `snap.classifyValue(id, prop, val)` |
| Evidence & Explanations | `snap.evidence`, `snap.explain`, `snap.explainNot`, `snap.relationEvidence`, `snap.valueEvidence`, `snap.negativeEvidence`, `snap.identityEvidence`, `snap.differenceEvidence`, `snap.methodEvidence`, `snap.explainMethod`, `evidence.toText()`, `evidence.toJSON()`, `evidence.toMermaid()`, `evidence.sources` |
| Structured Reports & Missing Facts | `snap.report(id, options)`, `snap.missingFacts(id, concept, { lang })`, `individualReport`, `missingFacts`, `collectCitations` |
| OWL & JSON-LD | [`schemaToJSONLD`, `schemaFromJSONLD`, `OntologyJSONLD`](guides/json-and-llm.md) |
| JSON Schema, LLM & OKF | `schemaFromJSON`, `schemaToJSON`, `axiomToJSON`, `SCHEMA_JSON_SCHEMA`, `SCHEMA_JSON_FORMAT`, `SchemaJSONError`, `worldFromFacts`, `FactsJSONError`, `lintSchema`, `extractOntologyJSON`, `extractOntologyFacts`, `ontologyDocument`, `summarizeOntology`, `validateOntology`, `evaluateFacts`, `evaluateOntologyTest` |
| Method Resolution & Conflicts | `snap.methodProviders(id, method)`, `snap.methodConflicts(id?)`, `snap.checkMethodConflicts()`, `MethodConflictError` |
| Querying & Identity | `snap.instancesOf(concept)`, `snap.subjects(prop, val)`, `snap.shortestPath(from, to, prop?)`, `snap.sameAs(a, b)`, `snap.differentFrom(a, b)`, `snap.identityPairs()` |
| Provenance Auditing & Proofs | `world.source(id, { name, url })`, `snap.factsFrom(src)`, `snap.dependsOn(id, concept, src)`, `snap.essentialSources(id, concept)`, `snap.withoutSource(src)`, `world.retractSource(src)`, `snap.proofs(id, concept, { limit, maxTrials })` |
| Taxonomy & Schema Analysis | `schema.taxonomy()`, `schema.unsatisfiableConcepts()`, `schema.explainUnsatisfiable(c)`, `schema.subsumption(child, parent)`, `schema.inferredParentsOf(c)`, `schema.equivalentConcepts(c)`, `schema.disjointness(a, b)`, `schema.inferredDisjointWith(c)`, `schema.redundantAxioms()`, `schema.fingerprint` |
| Schema Diff & Preview | `schema.diff(other)` (`directlyLoadable` / `storageCompatible` / `semanticDiff()` / `preview(snap, { ensureContract })`), `schema.semanticDiff(other)` |
| Validation, Contracts & Specs | `profile(schema, fn)` (`validate` / `toShacl`), `contract(schema, fn)` (`validate` / `forSchema`), `spec(schema, fn)` (`SpecFailure`) |
| What-If, Diff, Transactions & Merge | `world.whatIf(fn)`, `snap.whatIf(fn)`, `snap.toWorld()`, `before.diff(after)`, `world.transaction(opts, fn)`, `world.factDiff(other)` (`applyTo` / `reverse` / `toJSON` / `save`), `base.merge(local, remote, opts)` (`conflicts` / `resolve` / `applyTo`) |
| Repairs | `world.repairs(opts)`, `world.repairsFor(contract, opts)`, `report.candidates`, `report.diagnostics`, `report.explainFailure()`, `report.recheck(world, cand)`, `report.applyTo(world, cand, opts)` |
| Temporal Timeline | `world.timeline()`, `tl.assertType` / `assertNotType` / `assertNot` / `set` (`validFrom` / `validUntil` / `source`), `tl.worldAt(at)`, `tl.reason({ at })`, `tl.diff({ from, to })`, `tl.validate(contract, { during })`, `tl.intervals(id, opts)`, `tl.toJSON()` / `save(path)` / `schema.loadTimeline(path)` |
| Storage, Turtle, Mermaid & SPARQL | `world.toJSON()` / `schema.worldFromJSON(raw)`, `world.save(path)` / `schema.loadWorld(path)`, `schema.toTurtle()`, `world.toTurtle()`, `snap.toTurtle()`, `tl.toTurtle()`, `schema.worldFromTurtle(ttl)`, `schema.inferredAxiomsToTurtle()`, `schema.taxonomyToMermaid({ inferred })`, `schemaToMermaid(schema, opts)`, `snapshotToMermaid(snap, id, opts)`, `snap.toRdfGraph()`, `snap.sparql(query)` |

---

## Core Types

### `ClassificationResult<M>`

Discriminated union returned by `snap.classify(target, conceptToken)`:

```ts
type ClassificationResult<M extends MethodMap> =
  | { readonly status: "entailed"; readonly value: ProjectedIndividual & M; readonly evidence: Evidence }
  | { readonly status: "refuted"; readonly evidence: Evidence }
  | { readonly status: "unknown"; readonly evidence: Evidence; explain(): string };
```

### `PropertyOptions`

Options accepted by `c.property(name, options)`:

- `type`: `"object"` (default) | `"integer"` | `"string"` | `"boolean"` | `"date"`
- `multiple`: `boolean | null`
- `vocabulary`: SKOS vocabulary name (sets `type: "term"`)
- `domain` / `range`: Domain and range concept names
- `inverseOf` / `subPropertyOf` / `disjointWith`: Object property relations
- `transitive` / `symmetric` / `functional` / `inverseFunctional` / `reflexive` / `irreflexive` / `asymmetric`: OWL property characteristics
- `label` / `sources`: Display label and rule source IDs

### `EvaluationResult` (OKF / LLM Tools)

Non-throwing discriminated union returned by `evaluateFacts(schema, facts, options)`:

```ts
type EvaluationResult =
  | { readonly status: "ok"; readonly individuals: readonly IndividualReport[] }
  | { readonly status: "inconsistent"; readonly conflicts: readonly { message: string; explanation: string; citations: readonly Citation[] }[] }
  | { readonly status: "invalid_facts"; readonly issues: readonly SchemaJSONIssue[] };
```

### Error Classes

- `InconsistencyError`: Logical inconsistency (`error.conflicts` holds `Conflict[]`)
- `MethodConflictError`: Method conflict between independent concepts (`error.conflicts`)
- `ProjectionError`: Projection error (e.g., multiple values inferred for a `multiple: false` property)
- `StaleWorldError`: Explicit facts changed before applying a `FactDiff` or `RepairReport`
- `SchemaJSONError` / `FactsJSONError`: JSON / JSON-LD validation error (`error.issues` with JSONPath locations)
- `SpecFailure`: Failed scenario in `spec(...)` (`error.failures`)

## Rendering Rules & Reasoning Results as Mermaid

`schemaToMermaid(schema, options?)` draws concept definitions, necessary conditions, disjoint relations, and enumerations (`oneOf`). Arrows point from each condition to the concept that uses it. Pass `concept` to focus on one concept and the definitions it reaches (including disjoint pairs from either side). Pass `labels` to override concept or property display names for that call, and `lang: "ja"` for Japanese labels.

```ts
import { schemaToMermaid, snapshotToMermaid } from "onto-ts-core";
const rules = schemaToMermaid(schema);
const result = snapshotToMermaid(snapshot, "latte", { concept: "DairyFree" });
```

`snapshotToMermaid(snapshot, id, options?)` annotates and colors each concept and value check for the given individual as entailed (`Met`), refuted (`Not met`), or unknown (`Unknown`). Conditions on related individuals and expressions without a direct status remain uncolored. For step-by-step derivation proofs, use `snapshot.evidence(id, concept).toMermaid()`. Both functions return a Mermaid `graph LR` string.
