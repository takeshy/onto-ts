import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FactDiff, createSuiteRunner, compareOntologySuites, composeOntologies, evaluateOntologySuite, generateCombinationTests,
  ontologyDocument, schemaFromJSON, schemaToJSON, validateOntology, worldFromFacts,
  type SchemaJSON, type OntologyTestJSON,
} from "../src/index.ts";

const prefix = "https://example.org/purchase#";
const draft: SchemaJSON = {
  format: "onto-schema/1", prefix, version: "1",
  properties: {
    amount: { type: "integer", functional: true },
    budget: { type: "boolean", functional: true },
    buyer: { type: "object", functional: true, range: "Customer" },
    count: { type: "integer", functional: true },
    tags: { type: "string", multiple: true },
    start: { type: "date", functional: true }, end: { type: "date", functional: true },
  },
  concepts: {
    Customer: { properties: ["count"] },
    Purchase: { properties: ["amount", "budget", "tags"] },
    Approved: {
      subClassOf: ["Purchase"],
      equivalentTo: [{ op: "intersection", of: [
        { op: "dataSome", property: "amount", range: { lt: 30000 } },
        { op: "hasValue", property: "budget", value: true },
      ] }],
    },
    Loyalty: { equivalentTo: [{ op: "some", property: "buyer", isA: { op: "dataSome", property: "count", range: { gte: 5 } } }] },
  },
};
const schema = schemaFromJSON(draft);
const checked = { amount: 29800, budget: true };
const goal = { individual: "order", concept: "Approved" };

describe("decision forms", () => {
  it("lists subjects and standalone judgements, hides irrelevant questions and preserves false and zero", () => {
    assert.deepEqual(schema.formSubjects(), ["Purchase", "Loyalty"]);
    const form = schema.form("Purchase", { lang: "ja" });
    assert.deepEqual(form.judgements, ["Approved"]);
    assert.deepEqual(form.evaluate({ amount: 29800 }).missing, ["budget"]);
    assert.deepEqual(form.evaluate({ amount: 30000 }).visible.map(f => f.key), ["amount"]);
    assert.equal(form.evaluate({ amount: 0, budget: false }).concepts[0]!.status, "refuted");
    assert.equal(form.evaluate(checked).concepts[0]!.status, "entailed");
    assert.throws(() => form.evaluate({ wrong: false }), /Unknown form field/);
    assert.throws(() => form.evaluate({ amount: "1" }));
    assert.throws(() => form.evaluate({ amount: [1, 2] }));
    assert.equal(schema.form("Approved").evaluate().concepts[0]!.status, "unknown");
    assert.equal(JSON.parse(JSON.stringify(form)).schema, undefined);
  });

  it("creates a related record only after the group has an answer", () => {
    const form = schema.form("Loyalty");
    assert.deepEqual(form.fields.map(f => f.key), ["buyer/count"]);
    assert.deepEqual(form.evaluate().missing, ["buyer/count"]);
    assert.equal(Object.keys(form.facts({ "buyer/count": null }).individuals).length, 1);
    const r = form.evaluate({ "buyer/count": 5 });
    assert.equal(r.concepts[0]!.status, "entailed");
    assert.deepEqual(r.facts.individuals.item_buyer?.types, ["Customer"]);
  });

  it("maps only supplied own data properties and validates the resulting fields", () => {
    const m = schema.mapping("Purchase", { amount: "entries.0.amount", budget: "policy.accept" });
    const data = { entries: [{ amount: 0 }], policy: { accept: false } };
    assert.deepEqual(m.apply(data).individuals.item!.values, { amount: 0, budget: false });
    assert.equal(m.evaluate(data).concepts[0]!.status, "refuted");
    assert.throws(() => m.answers(Object.create(data)), /Missing mapping path/);
    assert.deepEqual(schema.mapping("Purchase", { amount: { path: "entries.0.amount", optional: true } })
      .answers(Object.create(data)), {});
    assert.throws(() => m.answers({ get entries() { throw new Error("do not execute"); } }), /accessor/);
    assert.throws(() => schema.mapping("Purchase", { amount: "__proto__.amount" }));
    assert.throws(() => schema.mapping("Purchase", { price: "price" }));
    assert.throws(() => m.answers({ entries: [{ amount: "invalid" }] }));
  });

  it("resumes a session only with the same asserted subject, including legacy sessions without one", () => {
    const purchase = schema.form("Approved", { subject: "Purchase" });
    const plain = schema.form("Approved");
    const saved = JSON.parse(JSON.stringify(purchase.session(checked)));
    assert.equal(saved.subject, "Purchase");
    assert.equal(purchase.toJSON().subject, "Purchase");
    assert.equal(purchase.resume(saved).result.concepts[0]!.status, "entailed");
    assert.throws(() => schema.form("Approved", { subject: "Customer" }).resume(saved), /Incompatible/);
    assert.throws(() => plain.resume(saved), /Incompatible/);
    const legacy = JSON.parse(JSON.stringify(plain.session()));
    assert.ok(!Object.hasOwn(legacy, "subject"));
    assert.doesNotThrow(() => plain.resume(legacy));
    assert.throws(() => purchase.resume(legacy), /Incompatible/);
  });

  it("resumes with the redo stack intact, branches and validates atomically", () => {
    const form = schema.form("Purchase");
    const tags = ["a"];
    const session = form.session({ tags });
    tags.push("changed");
    session.answer("amount", 29800);
    session.answer("budget", true);
    assert.equal(session.undo().concepts[0]!.status, "unknown");
    const saved = JSON.parse(JSON.stringify(session));
    const resumed = form.resume(saved);
    assert.deepEqual(resumed.answers.tags, ["a"]);
    assert.equal(resumed.redo().concepts[0]!.status, "entailed");
    resumed.undo();
    assert.throws(() => resumed.answer("amount", false));
    assert.equal(resumed.index, 1);
    resumed.answer("amount", 30000);
    assert.equal(resumed.redo().concepts[0]!.status, "refuted");
    assert.equal(resumed.answer("amount", null).concepts[0]!.status, "unknown");
    assert.throws(() => form.resume({ ...saved, fingerprint: "different" }), /Incompatible/);
    assert.throws(() => form.resume({ ...saved, index: -1 }));
    assert.throws(() => schema.form("Loyalty").resume(saved));
  });
});

describe("combined tests, condition coverage and revision impact", () => {
  it("exercises boundary, boolean and omitted values and identifies independent witness pairs", () => {
    const generated = generateCombinationTests(schema, goal);
    assert.deepEqual([generated.tests.length, generated.trials, generated.skipped, generated.truncated], [12, 12, 0, false]);
    const suite = evaluateOntologySuite(schema, generated.tests, { coverage: true });
    assert.equal(suite.passed, 12);
    const { mcdc, conditions } = suite.coverage!;
    assert.equal(conditions.covered, 2);
    assert.equal(mcdc.covered, 2);
    assert.ok(mcdc.untested.includes("Loyalty[0]"));
    for (const [key, pair] of Object.entries(mcdc.witnesses)) {
      const [a, b] = pair.map(p => generated.tests[p.caseNumber - 1]!) as [OntologyTestJSON, OntologyTestJSON];
      assert.notEqual(a.expected!.order!.Approved, b.expected!.order!.Approved);
      const fixed = key === "Approved[0]" ? "budget" : "amount";
      assert.equal(a.individuals.order!.values![fixed], b.individuals.order!.values![fixed]);
    }
    assert.equal(evaluateOntologySuite(schema, generated.tests.slice(0, 1), { coverage: true }).coverage!.mcdc.covered, 0);
    assert.equal(generateCombinationTests(schema, { ...goal, limit: 3 }).truncated, true);
    assert.equal(generateCombinationTests(schema, { ...goal, limit: 12 }).truncated, false);
    assert.throws(() => generateCombinationTests(schema, { limit: 0 }));
  });

  it("keeps seed values fixed, strips stale citations on overrides and checks custom candidate lists", () => {
    const facts = { sources: { note: { name: "Policy" } }, individuals: { order: { types: ["Purchase"],
      values: { budget: true }, valueSources: { budget: ["note"] } } } };
    const fixed = generateCombinationTests(schema, { ...goal, facts, includeMissing: false });
    assert.equal(fixed.trials, 3);
    assert.equal(fixed.tests[0]!.expected!.order!.Approved, "entailed");
    const changed = generateCombinationTests(schema, { ...goal, facts, values: { budget: [false], amount: [1] } });
    assert.equal(changed.tests[0]!.expected!.order!.Approved, "refuted");
    assert.deepEqual(changed.tests[0]!.individuals.order!.valueSources, {});
    assert.deepEqual(facts.individuals.order.valueSources, { budget: ["note"] });
    assert.throws(() => generateCombinationTests(schema, { ...goal, values: { budget: [0] } }));
  });

  it("does not count paired changes or unknown conditions as MC/DC evidence", () => {
    const generated = generateCombinationTests(schema, goal);
    const rows = generated.tests.filter(t => {
      const v = t.individuals.order!.values!;
      return v.amount === undefined || v.budget === undefined || (v.amount as number < 30000) === v.budget;
    });
    const coverage = evaluateOntologySuite(schema, rows, { coverage: true }).coverage!;
    assert.equal(coverage.conditions.covered, 2);
    assert.equal(coverage.mcdc.covered, 0);
  });

  it("reuses only unchanged serialized inputs and recalculates witness indexes and errors", () => {
    const blocks = generateCombinationTests(schema, goal).tests.map(row => JSON.stringify(row));
    const run = createSuiteRunner(schema, { coverage: true });
    assert.equal(run(blocks).reused, 0);
    const changed = ["{", ...blocks.slice(1).reverse()];
    const { reused, ...again } = run(changed);
    assert.equal(reused, blocks.length - 1);
    assert.deepEqual(again, evaluateOntologySuite(schema, changed, { coverage: true }));
    assert.equal(run([]).reused, 0);
    assert.equal(run(blocks).reused, 0);
  });

  it("compares the same independent Markdown cases and exposes incompatible revisions", () => {
    const newSchema = schemaFromJSON(JSON.parse(JSON.stringify(draft).replace("30000", "35000")));
    const tests = generateCombinationTests(schema, goal).tests;
    const note = ontologyDocument(schema, { facts: tests });
    const delta = compareOntologySuites(schema, newSchema, note);
    assert.equal(delta.changed, 4);
    assert.equal(delta.regressions, 4);
    assert.equal(compareOntologySuites(newSchema, schema, tests).fixed, 4);
    const removed = schemaFromJSON({ ...draft, concepts: { Purchase: {}, Customer: {} } });
    const invalid = compareOntologySuites(schema, removed, tests);
    assert.equal(invalid.after.errors.length, 12);
    assert.ok(invalid.comparisons.every(c => c.after === null));
  });
});

describe("derived values and source tracking", () => {
  const facts = { sources: { slip: { name: "Invoice" } }, individuals: { x: {
    values: { amount: 150001, start: "2024-02-28", end: "2024-03-01" }, valueSources: { amount: ["slip"] },
  } } };
  const snap = worldFromFacts(schema, facts).reason();
  it("evaluates exact arithmetic, rounding and dates without adding assertions", () => {
    const calc = snap.calculate("x", {
      net: { op: "subtract", left: { field: "amount" }, right: { ref: "share" } },
      share: { op: "divide", left: { op: "multiply", left: { field: "amount" }, right: 50 }, right: 100, rounding: "nearest" },
      interval: { op: "daysBetween", start: "start", end: "end" },
      floor: { op: "divide", left: -5, right: 2, rounding: "floor" },
      big: { op: "divide", left: { op: "multiply", left: Number.MAX_SAFE_INTEGER, right: 10 }, right: 10, rounding: "trunc" },
      total: { op: "aggregate", method: "sum", property: "amount" },
      missing: { op: "add", left: { field: "count" }, right: { field: "amount" } },
    });
    assert.deepEqual(calc.values, { net: 75000, share: 75001, interval: 2, floor: -3, big: Number.MAX_SAFE_INTEGER, total: 150001 });
    assert.deepEqual(calc.results.net!.sources, ["slip"]);
    assert.equal(calc.results.missing!.value, null);
    assert.equal(calc.results.missing!.missing[0]!.property, "count");
    assert.equal(snap.propertyValues("x", "count").length, 0);
  });
  it("rejects cycles, missing operands, invalid types, overflow and division by zero", () => {
    assert.throws(() => snap.calculate("x", { a: { ref: "b" }, b: { ref: "a" } }), /Circular/);
    assert.throws(() => snap.calculate("x", { a: { ref: "missing" } }));
    assert.throws(() => snap.calculate("x", { a: { field: "budget" } }));
    assert.throws(() => snap.calculate("x", { a: { op: "add", left: Number.MAX_SAFE_INTEGER, right: 1 } }));
    assert.throws(() => snap.calculate("x", { a: { op: "divide", left: 1, right: 0, rounding: "ceil" } }));
  });
  it("exposes source-only changes on each slot and reverses them after compact serialization", () => {
    const before = worldFromFacts(schema, facts);
    const after = before.clone();
    after.source("other", { name: "Receipt" });
    after.get("x").set("amount", 150001, { source: "other" });
    const diff = before.factDiff(after);
    const delta = diff.citationChanges("x");
    assert.equal(delta[0]!.value, 150001);
    assert.deepEqual(delta[0]!.added, ["other"]);
    assert.match(diff.explain(), /other/);
    const reloaded = FactDiff.fromJSON(schema, JSON.parse(JSON.stringify(diff.toJSON({ compact: true }))), { base: before });
    assert.deepEqual(reloaded.citationChanges(), delta);
    assert.deepEqual(reloaded.reverse().citationChanges()[0]!.removed, ["other"]);
  });
});

describe("local ontology dependencies", () => {
  const base = { format: "onto-schema/1" as const, prefix, version: "v1", concepts: { Order: {} } };
  const modules = {
    base: { definition: ontologyDocument(schemaFromJSON(base)) },
    left: { definition: { ...base, concepts: { Paid: { subClassOf: ["Order"] } } }, requires: { base: "v1" } },
    right: { definition: { ...base, concepts: { Sent: { subClassOf: ["Order"] } } }, requires: { base: "*" } },
    app: { definition: { ...base, concepts: { Done: { equivalentTo: ["Paid", "Sent"] } } }, requires: { left: "*", right: "*" } },
  };
  it("links shared dependencies once and preserves the flattened definition on export", () => {
    const result = composeOntologies("app", modules);
    assert.deepEqual(result.modules.map(m => m.id), ["base", "left", "right", "app"]);
    assert.equal(worldFromFacts(result.schema, { individuals: { x: { types: ["Paid", "Sent"] } } }).reason().status("x", "Done"), "entailed");
    assert.ok(validateOntology(ontologyDocument(result.schema)).ok);
    assert.equal(Object.keys(schemaToJSON(result.schema).concepts).length, 4);
  });
  it("rejects missing modules, cycles, conflicting terms, incompatible namespaces and version drift", () => {
    assert.throws(() => composeOntologies("absent", modules), /Missing/);
    assert.throws(() => composeOntologies("app", { ...modules, base: { definition: base, requires: { app: "*" } } }), /Circular/);
    assert.throws(() => composeOntologies("app", { ...modules, right: modules.left }), /Duplicate/);
    assert.throws(() => composeOntologies("app", { ...modules, base: { definition: { ...base, version: "v2" } } }), /Version/);
    assert.throws(() => composeOntologies("app", { ...modules, base: { definition: { ...base, prefix: "https://other.org/#" } } }), /namespace/);
  });
});

it("opens the same shipping world saved by 0.2.4 and 0.6.0", () => {
  const original = validateOntology(readFileSync(new URL("../examples/shipping.md", import.meta.url), "utf8"));
  assert.ok(original.ok);
  const saved = {
    format: "onto/world/5", schemaFingerprint: "c3db5c472275d017e77bbe45b78d5acaa230f8c42209a49485dd793467e6c9d9",
    prefix: "https://example.org/shop#",
    data: { sources: [], records: [{ id: "legacy", types: ["Order"], negativeTypes: [], closed: [],
      props: { total: 5200 }, negative: {}, factSources: {} }], different: [], same: [] },
  };
  const world = original.schema.worldFromJSON(saved);
  assert.equal(world.reason().status("legacy", "FreeShipping"), "entailed");
  assert.deepEqual(JSON.parse(JSON.stringify(world.toJSON())), saved);
});

it("uses the purchase example in the editor, mappings and coverage report", () => {
  const note = readFileSync(new URL("../examples/purchase.md", import.meta.url), "utf8");
  const valid = validateOntology(note);
  assert.ok(valid.ok);
  const form = valid.schema.form("PurchaseRequest");
  assert.deepEqual(form.evaluate({ amount: 29800 }).missing, ["within_budget"]);
  assert.throws(() => form.evaluate({ amount: Number.MAX_SAFE_INTEGER + 1 }));
  const suite = evaluateOntologySuite(valid.schema, note, { coverage: true });
  assert.equal(suite.passed, 4);
  assert.equal(suite.coverage!.mcdc.covered, 2);
  assert.equal(generateCombinationTests(valid.schema).trials, 12);
});

it("generates date and integer equality neighbors including leap days", () => {
  const equality = schemaFromJSON({ ...draft, concepts: { Customer: {}, Match: { equivalentTo: [
    { op: "hasValue", property: "start", value: "2024-03-01" }, { op: "hasValue", property: "amount", value: 5 }
  ] } } });
  const result = generateCombinationTests(equality, { includeMissing: false });
  assert.equal(result.trials, 9);
  assert.deepEqual(result.tests[0]!.individuals.example!.values, { start: "2024-02-29", amount: 4 });
  assert.equal(result.tests[4]!.expected!.example!.Match, "entailed");
});
