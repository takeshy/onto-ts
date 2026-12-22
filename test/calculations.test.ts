import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  InconsistencyError, SCHEMA_JSON_SCHEMA, answerQuestion, checkOntologyRevision, composeOntologies, define, evaluateBatch, evaluateFacts,
  evaluateOntologySuite, expressionText, extractOntologyTests, factsJSONSchema, generateBoundaryTests, generateCombinationTests,
  lintSchema, ontologyDocument, renderDecisionReport, replayAudit, schemaFromJSON, schemaFromJSONLD, schemaToJSON, schemaToJSONLD,
  updateOntologyDocument, validateOntology, worldFromFacts, dataSomeValuesFrom, type IndividualFactsJSON, type SchemaJSON,
} from "../src/index.ts";
import { factFields } from "onto-ts-core/integration";

const document = readFileSync("examples/order-total.md", "utf8");
const parsed = validateOntology(document);
assert.ok(parsed.ok);
const { schema } = parsed;
const draft = schemaToJSON(schema);
const reason = (individuals: Record<string, IndividualFactsJSON>, s = schema) => worldFromFacts(s, { individuals }).reason();
const order = (row: IndividualFactsJSON = {}, line: Record<string, number> = { price: 50000, quantity: 2 }) => ({
  order: { types: ["Order"], closed: ["lines"], ...row, values: { lines: ["line"], discount: 0, ...row.values } }, line: { values: line },
});
const integer = { type: "integer", functional: true } as const;
/** A small schema where only the calculations vary. */
const custom = (calculations: SchemaJSON["calculations"], extra: Partial<SchemaJSON> = {}) => schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/c#", properties: { a: integer, b: integer, c: integer, part: { range: "Item" } },
  concepts: { Item: {}, Large: { subClassOf: ["Item"], equivalentTo: [{ op: "dataSome", property: "b", range: { gte: 10 } }] } },
  calculations, ...extra,
});
const item = (values: Record<string, number>): IndividualFactsJSON => ({ types: ["Item"], values });

describe("calculations in the rules", () => {
  it("derives values before judging and cites the inputs, the formula and its source", () => {
    const snap = reason(order());
    assert.equal(snap.status("order", "ApprovalRequired"), "entailed");
    assert.deepEqual([snap.propertyValues("line", "amount"), snap.propertyValues("order", "total")], [[100000], [100000]]);
    const text = snap.explain("order", "ApprovalRequired");
    for (const part of [/calculated value of :total for :order is 100000/, /order_total = subtotal - discount/, /line_amount = price \* quantity/, /value 50000 for :price/]) assert.match(text, part);
    assert.match(snap.explain("order", "ApprovalRequired", { lang: "ja" }), /計算により :order の :total は 100000 です/);
    const report = snap.report("order", { concepts: ["ApprovalRequired"] });
    assert.deepEqual(report.concepts[0]!.citations.map(c => c.id).sort(), ["policy", "pricing"]);
    assert.deepEqual(report.calculated!.map(c => [c.property, c.value]), [["total", 100000]]);
    assert.match(renderDecisionReport(report), /order\\?_total = subtotal - discount[\s\S]*subtract\(100000, 0\)/);
    // Derived values are conclusions, never stored facts.
    assert.equal(snap.toWorld().get("order").get("total"), undefined);
    assert.equal(replayAudit(schema, snap.audit()).matched, true);
  });

  it("carries fact sources through the calculation", () => {
    const world = worldFromFacts(schema, { sources: { invoice: { name: "Invoice" } }, individuals: {
      ...order(), line: { values: { price: 50000, quantity: 2 }, valueSources: { price: ["invoice"] } } } });
    assert.deepEqual(world.reason().report("order", { concepts: ["ApprovalRequired"] }).concepts[0]!.factSources!.map(s => s.id), ["invoice"]);
  });

  it("accepts a supplied result without inputs, and reports one that disagrees", () => {
    assert.equal(reason({ order: { types: ["Order"], values: { total: 100000 } } }).status("order", "ApprovalRequired"), "entailed");
    assert.equal(reason(order({ values: { total: 100000 } })).status("order", "ApprovalRequired"), "entailed");
    const result = evaluateFacts(schema, { individuals: order({ values: { total: 1 } }) });
    assert.equal(result.status, "inconsistent");
    assert.match(result.status === "inconsistent" ? result.conflicts[0]!.explanation : "", /calculated value of :total for :order is 100000/);
  });

  it("reports division by zero and overflow as conflicts of the given facts", () => {
    const divide = custom([{ subject: "Item", bind: { b: "x" }, formulas: { x: { op: "divide", left: 100, right: { field: "a" }, rounding: "floor" } } }]);
    assert.deepEqual(reason({ x: item({ a: 7 }) }, divide).propertyValues("x", "b"), [14]);
    assert.throws(() => reason({ x: item({ a: 0 }) }, divide), (e: unknown) => e instanceof InconsistencyError &&
      e.conflicts.length === 1 && /divides by zero/.test(e.message) && /0 で割っています/.test(e.conflicts[0]!.toText({ lang: "ja" })));
    const square = custom([{ subject: "Item", bind: { b: "x" }, formulas: { x: { op: "multiply", left: { field: "a" }, right: { field: "a" } } } }]);
    assert.throws(() => reason({ x: item({ a: 2 ** 40 }) }, square), /safe integer/);
  });

  it("chains through inferred subjects, whatever the order, and picks the formula of each subject", () => {
    const chained = custom([
      { subject: "Large", bind: { c: "y" }, formulas: { y: { op: "add", left: { field: "b" }, right: 1 } } },
      { subject: "Item", bind: { b: "x" }, formulas: { x: { op: "multiply", left: { field: "a" }, right: 2 } } },
    ]);
    const snap = reason({ x: item({ a: 5 }), y: item({ a: 4 }) }, chained);
    assert.deepEqual([snap.propertyValues("x", "c"), snap.propertyValues("y", "c")], [[11], []]);
    const rates = schemaFromJSON({ format: "onto-schema/1", prefix: "https://example.org/r#", properties: { a: integer, b: integer },
      concepts: { Home: {}, Export: {} }, calculations: [
        { subject: "Home", bind: { b: "x" }, formulas: { x: { op: "divide", left: { field: "a" }, right: 10, rounding: "floor" } } },
        { subject: "Export", bind: { b: "x" }, formulas: { x: 0 } }] });
    const both = reason({ h: { types: ["Home"], values: { a: 99 } }, e: { types: ["Export"], values: { a: 99 } } }, rates);
    assert.deepEqual([both.propertyValues("h", "b"), both.propertyValues("e", "b")], [[9], [0]]);
    assert.throws(() => reason({ x: { types: ["Home", "Export"], values: { a: 99 } } }, rates), InconsistencyError);
  });

  it("rolls totals up a tree", () => {
    const tree = custom([{ subject: "Item", bind: { b: "x" }, formulas: { x: { op: "add", left: { field: "a" }, right: { op: "aggregate", method: "sum", via: "part", property: "b" } } } }]);
    const node = (a: number, ...part: string[]): IndividualFactsJSON => ({ types: ["Item"], values: { a, part }, closed: ["part"] });
    assert.deepEqual(reason({ root: node(1, "left", "right"), left: node(2, "leaf"), right: node(3), leaf: node(4) }, tree).propertyValues("root", "b"), [10]);
    // A cycle in the facts has no result, and must still terminate.
    assert.deepEqual(reason({ x: node(1, "y"), y: node(1, "x") }, tree).propertyValues("x", "b"), []);
  });

  it("recalculates after every change instead of keeping stale values", () => {
    const original = reason({ ...order(), other: { types: ["Order"], values: { total: 5 } } });
    const world = original.toWorld();
    world.get("line").set("quantity", 1);
    const next = world.reason({ previous: original });
    assert.equal(next.incremental, true);
    assert.deepEqual([next.propertyValues("order", "total"), next.status("order", "ApprovalRequired")], [[50000], "refuted"]);
    const { candidates } = next.counterfactuals("order", "ApprovalRequired", { inputs: [{ individual: "line", property: "quantity", suggested: 2 }] });
    assert.deepEqual(candidates.map(c => c.changes.map(x => [x.individual, x.property, x.suggested])), [[["line", "quantity", 2]]]);
    assert.equal(answerQuestion(reason(order({}, { price: 50000 })), { ...reason(order({}, { price: 50000 })).questions("order", { concepts: ["ApprovalRequired"] })[0]! }, 2)
      .status("order", "ApprovalRequired"), "entailed");
  });

  it("asks for missing inputs, not for the result", () => {
    const snap = reason({ order: { types: ["Order"], values: { lines: ["line"] } }, line: { values: { price: 1 } } });
    assert.deepEqual(snap.questions("order", { concepts: ["ApprovalRequired"] }).map(q => [q.individual, q.kind, q.property, q.path]), [
      ["order", "closure", "lines", ["lines"]], ["order", "value", "discount", ["discount"]], ["line", "value", "quantity", ["lines", "quantity"]]]);
    const [need] = snap.missingFacts("order", "ApprovalRequired");
    assert.equal(need!.property, "total");
    assert.deepEqual(need!.needs!.map(n => n.property), ["lines", "amount", "discount"]);
    const form = schema.form("Order");
    assert.deepEqual(form.fields.map(f => f.key).sort(), ["discount", "lines/price", "lines/quantity"]);
    assert.deepEqual([...form.evaluate({}).missing].sort(), ["@closed/lines", "discount", "lines/price", "lines/quantity"]);
    const answers = { "lines/price": 60000, "lines/quantity": 2, "@closed/lines": true };
    assert.deepEqual(form.evaluate(answers).missing, ["discount"]);
    assert.equal(form.evaluate({ ...answers, discount: 0 }).concepts[0]!.status, "entailed");
    // A caller that already knows the total may still supply it.
    assert.equal(form.evaluate({ total: 1 }).concepts[0]!.status, "refuted");
    const fields = factsJSONSchema(schema, { concept: "ApprovalRequired" }).properties.individuals.additionalProperties.properties.values.properties;
    assert.deepEqual(Object.keys(fields).sort(), ["discount", "lines", "price", "quantity"]);
    // One record only shows its own fields. Prices belong to the lines.
    assert.deepEqual([...factFields(schema, { concept: "Order" })].sort(), ["discount", "lines"]);
    assert.deepEqual([...factFields(schema, { concept: "Line" })].sort(), ["price", "quantity"]);
    assert.deepEqual(parsed.summary.properties.filter(p => p.calculated).map(p => p.name).sort(), ["amount", "total"]);
  });

  it("asks about the subject when it is unknown whether the calculation applies", () => {
    const s = custom([{ subject: "Item", bind: { b: "x" }, formulas: { x: { field: "a" } } }],
      { concepts: { Item: {}, Big: { equivalentTo: [{ op: "dataSome", property: "b", range: { gte: 10 } }] } } });
    assert.deepEqual(reason({ x: { values: { a: 20 } } }, s).questions("x", { concepts: ["Big"] }).map(q => [q.kind, q.concept]), [["membership", "Item"]]);
  });

  it("generates consistent examples around calculated values", () => {
    assert.equal(generateBoundaryTests(schema).length, 3);
    const facts = { individuals: order() };
    const generated = generateCombinationTests(schema, { concept: "ApprovalRequired", individual: "order", facts, values: { discount: [0, 1, null] } });
    assert.deepEqual([generated.skipped, generated.tests.map(t => t.expected!.order!.ApprovalRequired)], [0, ["entailed", "refuted", "unknown"]]);
  });

  it("decides rows and tables from calculated values", () => {
    const result = evaluateBatch(schema, [
      { "lines/price": 60000, "lines/quantity": 2, "@closed/lines": true, discount: 0 }, { "lines/price": 60000 }, { total: 5 },
    ], { concept: "Order", table: { subject: "Order", rows: [
      { id: "huge", priority: 2, when: { total: { gte: 120000 } }, outcome: "director" }, { id: "other", priority: 1, when: {}, outcome: "clerk" }] } });
    assert.deepEqual(result.rows.map(r => r.status === "ok" && [r.concepts.ApprovalRequired, r.decision?.outcome, r.calculated?.total]),
      [["entailed", "director", 120000], ["unknown", null, null], ["refuted", "clerk", null]]);
  });

  it("detects a changed formula in the retained tests", () => {
    const tests = extractOntologyTests(document);
    const changed = schemaFromJSON(JSON.parse(JSON.stringify(draft).replace('"subtract"', '"add"')));
    const report = checkOntologyRevision(schema, changed, tests);
    assert.equal(report.ok, false);
    assert.ok(report.failures.includes("regression"));
    assert.deepEqual(report.compatibility.changedCalculations, ["total"]);
    const { calculations: _, ...rest } = draft;
    const removed = schemaFromJSON(rest);
    assert.equal(checkOntologyRevision(schema, removed, tests).comparison.regressions, 2);
    assert.equal(new Set([schema, changed, removed].map(s => s.fingerprint)).size, 3);
    assert.equal(schema.diff(schemaFromJSON(draft)).changedCalculations.length, 0);
  });

  it("keeps calculations through every definition format", () => {
    const tests = extractOntologyTests(document).map(t => JSON.parse(t));
    const texts = [ontologyDocument(schema, { facts: tests }), updateOntologyDocument(document, schema, tests)];
    for (const text of texts) {
      const next = validateOntology(text);
      assert.ok(next.ok);
      assert.deepEqual(next.schema.calculations, schema.calculations);
      assert.equal(next.schema.fingerprint, schema.fingerprint);
      assert.equal(evaluateOntologySuite(next.schema, extractOntologyTests(text)).failed, 0);
    }
    // A JSON literal is opaque, even with a default vocabulary that would expand its keys.
    const ld = schemaToJSONLD(schema);
    const context = { ...ld["@context"], "@vocab": "https://example.org/other#" };
    assert.deepEqual(schemaFromJSONLD({ ...ld, "@context": context }).calculations, schema.calculations);
    assert.match(schema.toTurtle(), /onto:calculations "\[.*\]"\^\^rdf:JSON/);
    const { calculations, concepts, properties, ...base } = draft;
    const linked = composeOntologies("rules", { rules: { definition: { ...base, concepts: {}, calculations: calculations! }, requires: { terms: "*" } },
      terms: { definition: { format: base.format, prefix: base.prefix, concepts, properties: properties! } as SchemaJSON } });
    assert.equal(linked.schema.fingerprint, schema.fingerprint);
    assert.ok("calculations" in SCHEMA_JSON_SCHEMA.properties);
  });

  it("matches the builder API and keeps earlier fingerprints", () => {
    const build = (calculated: boolean) => define({ prefix: "https://example.org/c#" }, s => {
      s.property("a", integer);
      s.property("b", integer);
      const Item = s.concept("Item");
      s.concept("Large", c => { c.subClassOf(Item); c.equivalentTo(dataSomeValuesFrom("b", { gte: 10 })); });
      if (calculated) s.calculation(Item, { formulas: { x: { op: "add", left: { field: "a" }, right: 1 } }, bind: { b: "x" } });
    });
    assert.equal(reason({ x: item({ a: 9 }) }, build(true)).status("x", "Large"), "entailed");
    assert.equal(build(false).fingerprint, schemaFromJSON(schemaToJSON(build(false))).fingerprint);
    assert.equal(build(false).fingerprint, "c51edb6af14b5166824240287059a6d54eadedcd5c9ce0d5139e731e7fe2748a");
    const [a, b] = [{ op: "add", left: 1, right: 2 }, { right: 2, left: 1, op: "add" }] as const;
    assert.equal(custom([{ subject: "Item", formulas: { x: a }, bind: { b: "x" } }]).fingerprint,
      custom([{ subject: "Item", formulas: { x: b }, bind: { b: "x" } }]).fingerprint);
  });

  it("rejects calculations that could never work", () => {
    const f = { x: { field: "a" } };
    const cases: [unknown, RegExp][] = [
      [{}, /Expected an array/], [[{ subject: "Item", formulas: f, bind: { b: "x" }, bond: 1 }], /Unknown key/],
      [[{ subject: "Item", formulas: f, bind: {} }], /bind map/], [[{ subject: "Item", formulas: f, bind: { b: "typo" } }], /Unknown formula typo/],
      [[{ subject: "Missing", formulas: f, bind: { b: "x" } }], /Undefined concept/], [[{ subject: "Item", formulas: f, bind: { missing: "x" } }], /Undefined property/],
      [[{ subject: "Item", formulas: f, bind: { part: "x" } }], /functional integer/],
      [[{ subject: "Item", formulas: { x: { field: "a", typo: 1 } }, bind: { b: "x" } }], /Invalid formula/],
      [[{ subject: "Item", formulas: { x: { op: "divide", left: 1, right: 0, rounding: "floor" } }, bind: { b: "x" } }], /Division by zero/],
      [[{ subject: "Item", formulas: { x: { field: "b" } }, bind: { b: "x" } }], /Circular calculation: :b → :b/],
      [[{ subject: "Item", formulas: { x: { field: "b" }, y: { field: "c" } }, bind: { c: "x", b: "y" } }], /Circular/],
      [[{ subject: "Item", formulas: f, bind: { b: "x" } }, { subject: "Item", formulas: f, bind: { b: "x" } }], /Duplicate calculation/],
      [[{ subject: "Item", formulas: f, bind: { b: "x" }, sources: ["none"] }], /not registered/],
    ];
    for (const [calculations, message] of cases) assert.throws(() => custom(calculations as SchemaJSON["calculations"]), message, JSON.stringify(calculations));
    const uncited = { ...draft, calculations: draft.calculations!.map(({ sources: _, ...c }) => c) };
    assert.deepEqual(lintSchema(schemaFromJSON(uncited)).filter(i => i.path.startsWith("$.calculations")).map(i => i.code), ["uncited_rule", "uncited_rule"]);
    assert.equal(expressionText({ op: "divide", left: { op: "add", left: { field: "a" }, right: 1 }, right: 2, rounding: "ceil" }), "ceil((a + 1) / 2)");
  });

  it("works from the command line", () => {
    const run = (...args: string[]) => spawnSync(process.execPath, ["dist/node/cli.js", ...args], { encoding: "utf8" });
    assert.equal(JSON.parse(run("test", "examples/order-total.md").stdout).passed, 3);
    assert.equal(JSON.parse(run("calculate", "examples/order-total.md", "--id", "order").stdout)[0].value, 100000);
    assert.match(run("report", "examples/order-total.md", "--id", "order").stdout, /order_total = subtotal - discount/);
    assert.equal(run("calculate", "examples/purchase.md", "--id", "x").status, 2);
  });
});
