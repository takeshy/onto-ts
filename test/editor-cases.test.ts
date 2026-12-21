import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import {
  conceptLabel, editIndividual, individualFields, newTests, parseValue, readValues, removeIndividual, valueLabel,
} from "../packages/studio/src/editor-cases.ts";
import {
  evaluateOntologySuite, extractOntologyTests, generateBoundaryTests, generateCombinationTests, schemaFromJSON, updateOntologyDocument, validateOntology,
  type OntologyTestJSON,
} from "../src/index.ts";

const schema = schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/cases#",
  vocabularies: { Colors: { terms: { red: { label: "赤" }, blue: { label: "青" } } } },
  properties: {
    total: { type: "integer", functional: true }, posted: { type: "boolean" },
    date: { type: "date" }, owner: { type: "object" }, tags: { type: "string", multiple: true },
    color: { vocabulary: "Colors" },
  },
  concepts: {
    Order: { label: "注文", properties: ["total", "owner"] },
    Ready: { equivalentTo: [{ op: "hasValue", property: "posted", value: true }] },
    Removed: {},
  },
});

it("distinguishes missing, false, zero and empty values, and labels terms and references", () => {
  assert.equal(conceptLabel(schema, "Order"), "注文");
  assert.equal(valueLabel(schema, "total", 4200), "4,200");
  assert.equal(valueLabel(schema, "total"), "未入力");
  assert.equal(valueLabel(schema, "total", 0), "0");
  assert.equal(valueLabel(schema, "posted", false), "いいえ");
  assert.equal(valueLabel(schema, "tags", ""), "空文字");
  assert.equal(valueLabel(schema, "tags", []), "空のリスト");
  assert.equal(valueLabel(schema, "color", ["red", "blue"]), "赤、青");
  assert.equal(valueLabel(schema, "owner", "alice"), "→ alice");
});

it("suggests fields from asserted types and tested concepts without adding facts", () => {
  const row = { types: ["Order"], values: { date: "2026-01-01" } };
  assert.deepEqual(individualFields(schema, row, ["Ready"]), ["date", "total", "owner", "posted"]);
  assert.deepEqual(row.values, { date: "2026-01-01" });
});

it("parses fields by schema type and preserves the shape of lists and untouched empty strings", () => {
  assert.equal(parseValue(schema, "total", "0"), 0);
  assert.equal(parseValue(schema, "posted", "false"), false);
  assert.equal(parseValue(schema, "date", "2024-02-29"), "2024-02-29");
  assert.equal(parseValue(schema, "color", "red"), "red");
  assert.throws(() => parseValue(schema, "date", "2025-02-29"));
  assert.throws(() => parseValue(schema, "total", "2.5"));
  assert.throws(() => parseValue(schema, "color", "unlisted"));
  assert.equal(readValues(schema, "total", 120, [{ text: "", initial: 120 }]), undefined);
  assert.deepEqual(readValues(schema, "tags", ["a"], [{ text: "b", initial: "a" }]), ["b"]);
  assert.deepEqual(readValues(schema, "tags", [], [{ text: "" }]), []);
  assert.deepEqual(readValues(schema, "tags", ["", "a"], [{ text: "", initial: "" }, { text: "b", initial: "a" }]), ["", "b"]);
  assert.deepEqual(readValues(schema, "posted", undefined, [{ text: "false" }, { text: "true" }]), [false, true]);
});

it("edits one case without carrying stale citations forward or changing other assertions", () => {
  const facts: OntologyTestJSON = {
    sources: { note: { name: "伝票" } },
    individuals: {
      order: {
        types: ["Order"], typeSources: { Order: ["note"] },
        values: { total: 4500, posted: false, owner: "alice" },
        valueSources: { total: ["note"], posted: ["note"] },
        notTypes: ["Removed"], notTypeSources: { Removed: ["note"] },
        notValues: { color: "red" }, notValueSources: { color: ["note"] },
        closed: ["owner"], closedSources: { owner: ["note"] },
      },
      alice: {}, bob: {},
    },
    different: [["alice", "bob"]],
    expected: { order: { Ready: "refuted" }, alice: { Order: "unknown" } },
  };
  const changed = editIndividual(schema, facts, "order", {
    types: ["Order"], values: { total: 5000, posted: false, owner: "alice" }, expected: {},
  });
  assert.deepEqual(changed.individuals.order, {
    ...facts.individuals.order, values: { total: 5000, posted: false, owner: "alice" },
    valueSources: { posted: ["note"] },
  });
  assert.deepEqual(changed.expected, { alice: { Order: "unknown" } });
  assert.equal(facts.individuals.order?.values?.total, 4500);
  assert.deepEqual(changed.different, facts.different);
  assert.deepEqual(changed.sources, facts.sources);
});

it("rejects duplicate IDs, conflicting edits, and removal of a referenced individual", () => {
  const facts = { individuals: { x: { values: { owner: "y" } }, y: {} } };
  const edit = { types: ["Order"], values: {}, expected: {} };
  assert.throws(() => editIndividual(schema, facts, "x", edit, true), /同じ ID/);
  assert.throws(() => editIndividual(schema, facts, "z", { ...edit, values: { total: [3, 4] } }, true));
  assert.throws(() => removeIndividual(schema, facts, "y"), /参照/);
  const pairs = { individuals: { x: {}, y: {} }, same: [["x", "y"]] } as const;
  assert.throws(() => removeIndividual(schema, pairs, "y"), /参照/);
  const next = editIndividual(schema, facts, "z", { ...edit, expected: { Order: "entailed" } }, true);
  assert.deepEqual(removeIndividual(schema, next, "z"), facts);
});

it("round-trips edited expectations and linked test results across independent Markdown cases", () => {
  const md = readFileSync(new URL("../examples/shipping.md", import.meta.url), "utf8");
  const valid = validateOntology(md);
  assert.ok(valid.ok);
  const initial = JSON.parse(extractOntologyTests(md)[0]!) as OntologyTestJSON;
  const data = { types: ["Order"], values: { total: 5000 } };
  const changed = editIndividual(valid.schema, initial, "pending", { ...data, expected: { FreeShipping: "unknown" } });
  assert.equal(evaluateOntologySuite(valid.schema, changed).failed, 1);
  const final = editIndividual(valid.schema, changed, "pending", { ...data, expected: { FreeShipping: "entailed" } });
  const saved = updateOntologyDocument(md, valid.schema, [initial, final]);
  const result = evaluateOntologySuite(valid.schema, saved);
  assert.equal(result.passed, 6);
  assert.deepEqual(result.checks.filter(c => c.individual === "pending").map(c => c.actual), ["unknown", "entailed"]);
});

it("adds only generated tests whose content is not checked yet, regardless of IDs", () => {
  const text = readFileSync(new URL("../examples/shipping.md", import.meta.url), "utf8");
  const result = validateOntology(text, { draft: true });
  assert.ok(result.ok);
  const existing: OntologyTestJSON[] = extractOntologyTests(text).map(block => JSON.parse(block));
  const totals = (tests: readonly OntologyTestJSON[]) => tests.map(t => t.individuals.example!.values!.total);
  const boundaries = newTests(result.schema, existing, generateBoundaryTests(result.schema));
  assert.deepEqual(totals(boundaries), [4999, 5001]);
  const combinations = generateCombinationTests(result.schema).tests;
  assert.deepEqual(totals(newTests(result.schema, existing, combinations)), [4999, 5001]);
  assert.deepEqual(newTests(result.schema, [...existing, ...boundaries], combinations), []);
});

it("ignores key order, array form and citations, but not facts, concepts or links", () => {
  const added = (existing: OntologyTestJSON, generated: OntologyTestJSON) => newTests(schema, [existing], [generated]).length;
  const goal = { Ready: "entailed" } as const;
  const generated: OntologyTestJSON = {
    individuals: { example: { types: ["Order"], values: { posted: true, tags: ["a", "b"] } } }, expected: { example: goal },
  };
  const existing: OntologyTestJSON = {
    sources: { memo: { name: "Memo" } },
    individuals: { mine: { values: { tags: ["b", "a"], posted: [true] }, types: ["Order"], valueSources: { posted: ["memo"] } } },
    expected: { mine: goal },
  };
  assert.equal(added(existing, generated), 0);
  assert.equal(added({ ...existing, expected: { mine: { Order: "entailed" } } }, generated), 1);
  assert.equal(added({ ...existing, individuals: { mine: { ...existing.individuals.mine, closed: ["tags"] } } }, generated), 1);
  // Another record referring to "mine" may affect its result, so only an identical test matches.
  const linked = { ...existing, individuals: { ...existing.individuals, other: { values: { owner: "mine" } } } };
  assert.equal(added(linked, generated), 1);
  assert.equal(added(linked, linked), 0);
});

it("does not split tests whose individuals affect each other through a key", () => {
  const keyed = schemaFromJSON({
    format: "onto-schema/1", prefix: "https://example.org/keys#",
    properties: { code: { type: "string", functional: true } },
    concepts: { Item: { keys: [["code"]] }, Special: {} },
  });
  const item = { types: ["Item"], values: { code: "x" } };
  const pair: OntologyTestJSON = {
    individuals: { a: item, b: { ...item, types: ["Item", "Special"] } }, expected: { a: { Special: "entailed" } },
  };
  assert.equal(evaluateOntologySuite(keyed, pair).passed, 1);
  const alone: OntologyTestJSON = { individuals: { example: item }, expected: { example: { Special: "unknown" } } };
  assert.equal(newTests(keyed, [pair], [alone]).length, 1);
});
