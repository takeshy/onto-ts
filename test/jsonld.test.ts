import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import jsonld from "jsonld";
import { Parser, type Quad } from "n3";
import {
  evaluateFacts, evaluateOntologyTest, extractOntologyFacts, extractOntologyJSON, ontologyDocument, schemaFromJSON, schemaFromJSONLD,
  schemaToJSON, schemaToJSONLD, schemaToTurtle, validateOntology, SchemaJSONError,
} from "../src/index.ts";

const draft = {
  format: "onto-schema/1", prefix: "https://example.org/shipping#", title: "送料無料",
  sources: { policy: { title: "判定ルール", resource: "送料.md#条件" } },
  properties: { total: { type: "integer", functional: true, label: "商品合計" } },
  concepts: { FreeShipping: { sources: ["policy"], equivalentTo: [{ op: "dataSome", property: "total", range: { gte: 5000 } }] } },
};
const facts = { individuals: { below: { values: { total: 4999 } }, exact: { values: { total: 5000 } }, missing: {} } };

it("round-trips ontology and class comments independently of labels, sources and reasoning", async () => {
  const original = schemaFromJSON(draft);
  const comment = '送料は別途。\n"円"で入力。';
  const schema = schemaFromJSON({ ...draft, comment, concepts: {
    FreeShipping: { ...draft.concepts.FreeShipping, comment: "クーポン対象外", definition: "配送の優遇" },
  } });
  const graph = schemaToJSONLD(schema);
  assert.equal(graph["@graph"][0]!["rdfs:comment"], comment);
  const expanded = await jsonld.expand(JSON.parse(JSON.stringify(graph)));
  for (const input of [graph, expanded, extractOntologyJSON(ontologyDocument(schema))!]) {
    const back = schemaFromJSONLD(input);
    assert.deepEqual(schemaToJSON(back), schemaToJSON(schema));
    assert.equal(back.fingerprint, original.fingerprint);
    assert.deepEqual(evaluateFacts(back, facts), evaluateFacts(original, facts));
  }
  const quads = new Parser().parse(schemaToTurtle(schema));
  assert.deepEqual(quads.filter(q => q.predicate.value.endsWith("#comment")).map(q => q.object.value), [comment, "クーポン対象外"]);
});

it("stores only frontmatter, the graph and optional test facts and reads either block order", () => {
  const schema = schemaFromJSON(draft);
  const md = ontologyDocument(schema, { facts });
  assert.match(md, /---\n\n```jsonld\n[^]*\n```\n\n```json\n[^]*\n```\n$/);
  assert.deepEqual(JSON.parse(extractOntologyFacts(md.replaceAll("\n", "\r\n"))!), facts);
  const bare = ontologyDocument(schema);
  assert.equal(extractOntologyFacts(bare), null);
  const before = '~~~JSON\n{"other":{"individuals":{}}}\n~~~\n\n```json\n' + JSON.stringify(facts) + '\n```\n' + bare;
  assert.deepEqual(JSON.parse(extractOntologyFacts(before)!), facts);
  assert.equal(extractOntologyJSON(before), extractOntologyJSON(bare));
  assert.equal(extractOntologyFacts('```json\n{"individuals":\n```'), '{"individuals":');
});

it("compares an explicit subset without using expectations as facts or accepting typos", () => {
  const schema = schemaFromJSON(draft);
  const test = { ...facts, expected: { below: { FreeShipping: "refuted" }, missing: { FreeShipping: "entailed" } } } as const;
  const saved = extractOntologyFacts(ontologyDocument(schema, { facts: test }));
  const result = evaluateOntologyTest(schema, saved);
  assert.equal(result.status, "ok");
  assert.deepEqual(result.checks?.map(c => [c.expected, c.actual]), [["refuted", "refuted"], ["entailed", "unknown"]]);
  assert.deepEqual(evaluateOntologyTest(schema, facts), evaluateFacts(schema, facts));
  assert.equal(evaluateFacts(schema, test).status, "invalid_facts");
  for (const expected of [null, {}, [], { guest: { FreeShipping: "unknown" } }, { exact: {} }, { exact: { Typo: "entailed" } }, { exact: { FreeShipping: "yes" } }]) {
    const bad = evaluateOntologyTest(schema, { ...facts, expected });
    assert.equal(bad.status, "invalid_facts");
    assert.match(bad.issues[0]!.path, /^\$\.expected/);
  }
});

it("writes one editable OWL rule and uses its edited threshold when reading Markdown", () => {
  const schema = schemaFromJSON(draft);
  const md = ontologyDocument(schema, { body: "```json\n" + JSON.stringify(facts) + "\n```" });
  assert.doesNotMatch(md, /onto-schema\/1/);
  const ld = extractOntologyJSON(md.replaceAll("\n", "\r\n"))!;
  assert.match(ld, /"xsd:minInclusive": 5000/);
  const back = schemaFromJSONLD(ld);
  const before = evaluateFacts(schema, facts);
  assert.deepEqual(evaluateFacts(back, facts), before);
  assert.equal(before.status, "ok");
  assert.deepEqual(before.individuals.map(i => i.concepts[0]!.status), ["refuted", "entailed", "unknown"]);
  const edited = validateOntology(md.replace('"xsd:minInclusive": 5000', '"xsd:minInclusive": 6000'));
  assert.equal(edited.ok, true);
  const after = evaluateFacts(edited.schema, facts);
  assert.equal(after.status, "ok");
  assert.equal(after.individuals[1]!.concepts[0]!.status, "refuted");
  assert.notEqual(schemaToTurtle(schema), schemaToTurtle(edited.schema));
});

it("can expand JSON-LD with an independent processor and recover nested conditions and citations", async () => {
  const s = schemaFromJSON(readFileSync(new URL("./fixtures/shori-kubun.json", import.meta.url), "utf8"));
  const ld = JSON.parse(JSON.stringify(schemaToJSONLD(s)));
  const expanded = await jsonld.expand(ld);
  assert.deepEqual(schemaToJSON(schemaFromJSONLD(expanded)), schemaToJSON(s));
});

it("keeps exact interval bounds and string length facets in Turtle and JSON-LD", async () => {
  const cases = [
    ["integer", { gt: -1, lte: 5000 }], ["integer", { gte: 0, lt: 10 }],
    ["date", { gte: "2027-04-01", lt: "2027-05-01" }],
    ["string", { minLength: 2, maxLength: 4 }], ["string", { length: 3 }],
  ] as const;
  for (const [type, range] of cases) for (const op of ["dataSome", "dataAll"]) {
    const s = schemaFromJSON({
      ...draft, properties: { field: { type, functional: true } },
      concepts: { InRange: { equivalentTo: [{ op, property: "field", range }] } },
    });
    const ld = JSON.parse(JSON.stringify(schemaToJSONLD(s)));
    const rdf = await jsonld.toRDF(ld, { format: "application/n-quads" });
    assert.equal(typeof rdf, "string");
    const facets = (qs: Quad[]) => qs.filter(q => q.predicate.value.startsWith("http://www.w3.org/2001/XMLSchema#"))
      .map(q => [q.predicate.value, q.object.value, q.object.termType === "Literal" && q.object.datatype.value]).sort();
    const turtle = facets(new Parser().parse(schemaToTurtle(s)));
    assert.equal(turtle.length, Object.keys(range).length);
    assert.deepEqual(facets(new Parser({ format: "N-Quads" }).parse(String(rdf))), turtle);
    assert.deepEqual(schemaToJSON(schemaFromJSONLD(ld)), schemaToJSON(s));
  }
});

it("distinguishes literal dates, strings and links even in nested hasValue restrictions", async () => {
  const schema = schemaFromJSON({
    ...draft, properties: { buyer: {}, name: { type: "string" }, joined: { type: "date" } },
    concepts: { MemberOrder: { equivalentTo: [
      { op: "some", property: "buyer", isA: { op: "hasValue", property: "name", value: "Aki S." } },
      { op: "hasValue", property: "buyer", value: "aki" },
      { op: "hasValue", property: "joined", value: "2026-12-01" },
    ] } },
  });
  const ld = JSON.parse(JSON.stringify(schemaToJSONLD(schema)));
  const rdf = await jsonld.toRDF(ld, { format: "application/n-quads" });
  const values = (qs: Quad[]) => qs.filter(q => q.predicate.value.endsWith("#hasValue"))
    .map(q => [q.object.value, q.object.termType === "Literal" ? q.object.datatype.value : "link"]).sort();
  const turtle = values(new Parser().parse(schemaToTurtle(schema)));
  assert.equal(turtle.length, 3);
  assert.deepEqual(turtle, values(new Parser({ format: "N-Quads" }).parse(String(rdf))));
  assert.deepEqual(schemaToJSON(schemaFromJSONLD(ld)), schemaToJSON(schema));
});

it("refuses unsupported expressions, remote contexts and compact drafts as persisted definitions", () => {
  const ld = schemaToJSONLD(schemaFromJSON(draft));
  assert.throws(() => schemaFromJSONLD({ ...ld, "@context": "https://example.org/context.jsonld" }), SchemaJSONError);
  assert.throws(() => schemaFromJSONLD(JSON.stringify(ld).replace("xsd:minInclusive", "xsd:pattern")), /pattern/);
  assert.throws(() => schemaFromJSONLD(JSON.stringify(ld).replace("owl:someValuesFrom", "owl:unsupported")), /unsupported/);
  assert.equal(validateOntology(draft).ok, false);
  assert.equal(validateOntology(draft, { draft: true }).ok, true);
  assert.equal(validateOntology("```json\n" + JSON.stringify(draft) + "\n```").ok, false);
});
