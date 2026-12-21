import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { describeRule, diagramModel, editDiagram, readRule, removeRule } from "../packages/studio/src/editor-model.ts";
import {
  evaluateOntologySuite, extractOntologyTests, schemaToJSON, updateOntologyDocument, validateOntology,
  type SchemaJSON,
} from "../src/index.ts";

const shipping = readFileSync(new URL("../examples/shipping.md", import.meta.url), "utf8");
const assets = readFileSync(new URL("fixtures/shori-kubun.json", import.meta.url), "utf8");
const original = validateOntology(shipping);
assert.ok(original.ok);
const shop = schemaToJSON(original.schema);

it("diagram threshold edits reach the test suite and survive saving and reloading a Markdown note", () => {
  const old = shop.concepts.FreeShipping!.equivalentTo![0]!;
  assert.equal(describeRule(shop, old).value, "≥ 5000");
  const value = readRule(shop, { op: "dataSome", property: "total", lower: "gte", lowerValue: "4000" }, old);
  const edited = editDiagram(shop, [{ path: ["concepts", "FreeShipping", "equivalentTo", 0], value }]);
  const result = validateOntology(edited, { draft: true });
  assert.ok(result.ok);
  const cases = extractOntologyTests(shipping).map(text => JSON.parse(text));
  const markdown = updateOntologyDocument(shipping, result.schema, cases);
  const reloaded = validateOntology(markdown);
  assert.ok(reloaded.ok);
  const run = evaluateOntologySuite(reloaded.schema, markdown);
  assert.equal(run.failed, 1);
  assert.equal(run.checks.find(c => c.individual === "order")?.actual, "entailed");
  assert.equal(describeRule(shop, old).value, "≥ 5000");
});

it("edits one nested alternative while keeping the sibling, comments, sources and other concepts", () => {
  const model = diagramModel(assets);
  const rules = model.concepts.ShogakuAsset!.equivalentTo!;
  const index = rules.findIndex(rule => typeof rule === "object" && rule.op === "union");
  const group = describeRule(model, rules[index]!);
  const child = group.children[0]!;
  assert.equal(describeRule(model, child.rule).label, "取得価額（円）");
  assert.deepEqual(child.path, ["of", 0]);
  const value = readRule(model, { op: "dataSome", property: "acquisition_cost", upper: "lte", upperValue: "85000" }, child.rule);
  const changed = editDiagram(model, [{ path: ["concepts", "ShogakuAsset", "equivalentTo", index, ...child.path], value }]);
  const expected = JSON.parse(assets);
  expected.concepts.ShogakuAsset.equivalentTo[index].of[0].range = { lte: 85000 };
  assert.deepEqual(JSON.parse(changed), expected);
  const swapped = readRule(model, { op: "intersection" }, rules[index]);
  assert.deepEqual(swapped, { ...expected.concepts.ShogakuAsset.equivalentTo[index],
    op: "intersection", of: group.children.map(c => c.rule) });
});

it("represents named links as leaves and keeps anonymous qualifiers intact", () => {
  const model = diagramModel(assets);
  const target = { op: "not", of: "Taxpayer" } as const;
  const relation = { op: "some", property: "owner", isA: target, sources: ["sochi-28-2"] } as const;
  const root = describeRule(model, relation);
  assert.deepEqual(root.children, [{ path: ["isA"], rule: target }]);
  const child = describeRule(model, target).children[0]!;
  assert.deepEqual(describeRule(model, child.rule), { label: "", reference: "Taxpayer", children: [] });
  assert.deepEqual(readRule(model, { property: "owner", op: "all" }, relation), { ...relation, op: "all" });
  assert.equal(describeRule(model, { op: "max", property: "owner", count: 2 }).value, "件数 ≤ 2");
  assert.equal(describeRule(model, { op: "all", property: "owner", notA: "Taxpayer" }).reference, "Taxpayer");
  assert.deepEqual(readRule(model, { op: "parent", target: "Taxpayer" }, { parent: "Asset", sources: ["source"] }),
    { parent: "Taxpayer", sources: ["source"] });
  assert.deepEqual(readRule(model, { op: "disjoint", target: "Asset" }, { concept: "Taxpayer", sources: ["source"] }),
    { concept: "Asset", sources: ["source"] });
});

it("keeps values typed for dates, string lengths, boolean choices, counts and zeros", () => {
  const model: SchemaJSON = { ...diagramModel(assets), properties: {
    price: { type: "integer" }, labelText: { type: "string" }, date: { type: "date" }, eligible: { type: "boolean" },
  } };
  const span = readRule(model, { op: "dataSome", property: "date", lower: "gte", lowerValue: "2026-01-01",
    upper: "lt", upperValue: "2027-01-01" });
  assert.equal(describeRule(model, span).value, "≥ 2026-01-01　< 2027-01-01");
  const length = readRule(model, { op: "dataAll", property: "labelText", lower: "length", lowerValue: "0" });
  assert.equal(describeRule(model, length).value, "文字数 = 0");
  assert.deepEqual(readRule(model, { op: "hasValue", property: "eligible", value: "false" }),
    { op: "hasValue", property: "eligible", value: false });
  assert.deepEqual(readRule(model, { op: "dataExact", property: "price", count: "0" }),
    { op: "dataExact", property: "price", count: 0 });
  assert.throws(() => readRule(model, { op: "dataMin", property: "price", count: "2.5" }));
  assert.throws(() => readRule(model, { op: "dataSome", property: "price" }));
});

it("adds a property and links it in one action, then unlinks without removing the shared definition", () => {
  const path = ["concepts", "Order", "properties"];
  const next = diagramModel(editDiagram(shop, [
    { path: ["properties", "points"], value: { type: "integer", functional: true } },
    { path, value: ["total", "points"] },
  ]));
  const removed = diagramModel(editDiagram(next, [removeRule(next, [...path, 1])]));
  assert.deepEqual(removed.concepts.Order!.properties, ["total"]);
  assert.equal(removed.properties?.points?.type, "integer");
  const empty = diagramModel(editDiagram(removed, [removeRule(removed, [...path, 0])]));
  assert.equal(empty.concepts.Order!.properties, undefined);
});

it("rejects invalid edits without modifying the source or partially applying the batch", () => {
  const before = JSON.stringify(shop);
  assert.throws(() => editDiagram(shop, [
    { path: ["concepts", "Order", "label"], value: "注文" },
    { path: ["concepts", "Order", "subClassOf"], value: ["Missing"] },
  ]));
  assert.throws(() => editDiagram(shop, [{ path: ["concepts", "Missing", "label"], value: "unknown" }]));
  assert.throws(() => diagramModel("{"));
  assert.equal(JSON.stringify(shop), before);
});
