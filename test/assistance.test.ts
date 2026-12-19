import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { dataSomeValuesFrom, define, evaluateFacts, factsJSONSchema, hasValue, schemaFromJSON,
  someValuesFrom, worldFromFacts } from "../src/index.ts";

const schema = schemaFromJSON(readFileSync(new URL("fixtures/shori-kubun.json", import.meta.url), "utf8"));
const facts = { individuals: {
  me: { types: ["Taxpayer"], values: { blue_return: true } },
  pc: { types: ["Asset"], values: { acquisition_cost: 150000, acquired_on: "2026-06-01",
    owner: "me", lease_asset: false, short_life: false, lent_not_main: false } },
} };

it("localizes the missing field on the actual owner and retains the nonrecursive default", () => {
  const snap = worldFromFacts(schema, facts).reason();
  const concept = "ChushoTokureiOption";
  assert.equal(snap.missingFacts("pc", concept)[0]?.property, "owner");
  const needs = snap.missingFacts("pc", concept, { recursive: true, lang: "ja" });
  assert.equal(needs.length, 1);
  assert.equal(needs[0]!.individual, "me");
  assert.deepEqual(needs[0]!.path, ["owner", "employees"]);
  assert.equal(needs[0]!.propertyType, "integer");
  assert.match(needs[0]!.message, /従業員|確認/);
  const result = evaluateFacts(schema, facts, { concepts: [concept], individuals: ["pc"], recursive: true, lang: "ja" });
  assert.ok(result.status === "ok");
  assert.deepEqual(result.individuals[0]!.concepts[0]!.missing, needs);
  assert.equal(snap.counterfactuals("pc", concept).candidates[0]?.changes[0]?.individual, "me");
});

it("keeps alternative witnesses separate and respects the traversal bound", () => {
  const s = define({ prefix: "urn:choice:" }, s => {
    s.concept("Node", c => { c.property("next", { multiple: true }); c.property("verified", { type: "boolean" }); });
    s.concept("Verified", c => c.equivalentTo(hasValue("verified", true)));
    s.concept("Linked", c => c.equivalentTo(someValuesFrom("next", { isA: "Verified" })));
  });
  const w = s.newWorld();
  w.individual("a").set("next", ["x", "y"]);
  w.individual("x"); w.individual("y");
  const snap = w.reason();
  const need = snap.missingFacts("a", "Linked", { recursive: true })[0]!;
  assert.equal(need.kind, "choice");
  assert.deepEqual(need.options!.map(g => g[0]!.individual), ["x", "y"]);
  assert.equal(snap.missingFacts("a", "Linked", { recursive: true, maxDepth: 1 })[0]!.kind, "relation");
});

it("generates a closed input schema for inherited properties and vocabulary terms", () => {
  const s = define({ prefix: "urn:form:" }, s => {
    s.vocabulary("Colors", v => { v.term("red"); v.term("blue"); });
    s.concept("Base", c => c.property("color", { vocabulary: "Colors", multiple: false }));
    s.concept("Item", c => { c.subClassOf("Base"); c.property("made", { type: "date", multiple: false }); });
    s.concept("Other", c => c.property("extra", { type: "string" }));
  });
  const json = factsJSONSchema(s, { concept: "Item" });
  const props = json.properties.individuals.additionalProperties.properties.values.properties;
  assert.deepEqual(Object.keys(props).sort(), ["color", "made"]);
  assert.deepEqual(props.color, { type: "string", enum: ["red", "blue"] });
  assert.deepEqual(props.made, { type: "string", format: "date", pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
  assert.throws(() => factsJSONSchema(s, { concept: "Typo" }));
});

it("uses inclusive date boundaries and verifies user-supplied string alternatives", () => {
  const w = define({ prefix: "urn:date:" }, s => {
    s.concept("Event", c => {
      c.property("day", { type: "date", functional: true });
      c.property("code", { type: "string", functional: true });
    });
    s.concept("Open", c => c.equivalentTo(dataSomeValuesFrom("day", { gt: "2028-02-28" })));
    s.concept("Special", c => c.equivalentTo(hasValue("code", "vip")));
  }).newWorld();
  w.individual("event").set("day", "2028-02-27").set("code", "vip");
  const snap = w.reason();
  const c = snap.counterfactuals("event", "Open").candidates[0]!.changes[0]!;
  assert.equal(c.suggested, "2028-02-29");
  assert.equal(c.difference, 2);
  const inputs = [{ individual: "event", property: "code", suggested: "standard" }];
  assert.equal(snap.counterfactuals("event", "Special", { target: "refuted", inputs }).candidates.length, 1);
});

it("checks each counterfactual, combining changes and preserving the input", () => {
  const shop = define({ prefix: "urn:shop:" }, s => {
    s.concept("Order", c => {
      c.property("total", { type: "integer", functional: true });
      c.property("member", { type: "boolean", functional: true });
    });
    s.concept("Free", c => c.equivalentTo(dataSomeValuesFrom("total", { gt: 4999 })));
    s.concept("Bonus", c => { c.subClassOf("Free"); c.equivalentTo(hasValue("member", true)); });
  });
  const w = shop.newWorld();
  w.individual("a", { type: "Order" }).set("total", 4200).set("member", false);
  const snap = w.reason();
  const result = snap.counterfactuals("a", "Free");
  assert.deepEqual(result.candidates[0]!.changes,
    [{ individual: "a", property: "total", current: 4200, suggested: 5000, difference: 800 }]);
  assert.equal(snap.counterfactuals("a", "Bonus").candidates[0]!.changes.length, 2);
  assert.equal(snap.counterfactuals("a", "Bonus", { maxTrials: 1 }).truncated, true);
  assert.equal(w.get("a").get("total"), 4200);
  w.get("a").set("total", 5000);
  assert.equal(w.reason().counterfactuals("a", "Free", { target: "refuted" }).candidates[0]?.changes[0]?.suggested, 4999);
});
