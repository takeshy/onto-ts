import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contract, define, allValuesFrom, evaluateFacts, hasValue } from "../src/index.ts";

function drinks() {
  const schema = define({ prefix: "https://example.org/cafe#" }, s => {
    s.concept("Drink", c => {
      c.property("ingredients", { multiple: true });
      c.property("price", { type: "integer" });
    });
    s.concept("Plant", c => c.disjointWith("Dairy"));
    s.concept("Dairy");
    s.concept("DairyFree", c => {
      c.subClassOf("Drink");
      c.equivalentTo(allValuesFrom("ingredients", { notA: "Dairy" }));
      return { badge: () => "plant" };
    });
    return {};
  });
  const w = schema.newWorld();
  w.source("menu", { name: "Menu" });
  w.individual("oats", { type: "Plant" });
  w.individual("milk", { type: "Dairy" });
  w.individual("latte", { type: "Drink" }).set("price", 500)
    .set("ingredients", ["oats"]).closeProperty("ingredients", { source: "menu" });
  w.individual("other", { type: "Drink" });
  return w;
}

describe("snapshot and repair regressions", () => {
  it("accepts facts as a JSON string and returns structured syntax errors", () => {
    const { schema } = drinks();
    const obj = { individuals: { latte: { types: ["Drink"] } } };
    assert.deepEqual(evaluateFacts(schema, JSON.stringify(obj)), evaluateFacts(schema, obj));
    assert.equal(evaluateFacts(schema, "{").status, "invalid_facts");
  });

  it("indexes exact matches, preserving inferred values and negative evidence", () => {
    const s = define({ prefix: "urn:index:" }, s => {
      s.concept("Item", c => c.property("code", { type: "string" }));
      s.concept("Red", c => c.equivalentTo(hasValue("code", "red")));
      s.concept("Scarlet", c => c.equivalentTo(hasValue("code", "red")));
      s.concept("Other", c => c.equivalentTo(hasValue("code", "other")));
    });
    const w = s.newWorld();
    w.individual("x", { type: "Red" }).assertNot("code", "other");
    const snap = w.reason();
    assert.equal(snap.status("x", "Scarlet"), "entailed");
    assert.equal(snap.status("x", "Other"), "refuted");
  });

  it("reports changes even when classifications stay the same", () => {
    const w = drinks();
    const before = w.reason();
    w.get("latte").set("price", 650, { source: "menu" });
    const diff = before.diff(w.reason());
    assert.deepEqual(diff.changedIds, ["latte"]);
    assert.deepEqual(diff.get("latte")!.changedProperties.price, [500, 650]);
    assert.match(diff.explain(), /price.*500.*650/);
    assert.match(diff.explain({ lang: "ja" }), /入力値 price/);
    assert.equal(Object.keys(diff.get("latte")!.changedFactSources).length, 1);
  });

  it("protects a closed list even when retracting one member would open it", () => {
    const w = drinks();
    w.get("latte").assertNot("ingredients", "oats");
    const report = w.repairs({ protectSources: ["menu"] });
    assert.deepEqual(report.candidates.map(c => c.edits[0]!.kind), ["retract_negative"]);
    const unlocked = w.repairs().candidates.find(c => c.edits[0]!.kind === "retract_value")!;
    assert.deepEqual(unlocked.sources, ["menu"]);
  });

  it("counts lost methods on indirect dependents in the repair impact", () => {
    const w = drinks();
    const baseline = w.reason();
    w.get("oats").assertNotType("Plant");
    const report = w.repairs({ baseline });
    const losing = report.candidates.find(c => c.edits[0]!.kind === "retract_type")!;
    assert.deepEqual(losing.lostMethods.latte, ["badge"]);
    assert.ok(losing.affectedIds.includes("latte"));
    assert.equal(report.candidates[0]!.edits[0]!.kind, "retract_not_type");
  });
  it("respects a retraction allowlist and records confirmation on the new value only", () => {
    const w = drinks();
    const latte = w.get("latte");
    latte.openProperty("ingredients").set("ingredients", ["oats"], { source: "menu" });
    w.source("review", { name: "Review" });
    const goal = contract(w.schema, c => c.entailsValue("latte", "ingredients", "milk"));
    const report = w.repairsFor(goal, { retract: [], add: [
      { kind: "add_value", id: "latte", prop: "ingredients", value: "milk" },
    ] });
    assert.equal(report.candidates.length, 1);
    const candidate = report.candidates[0]!;
    assert.equal(report.applyTo(w, candidate, { confirmedBy: "review" }).committed, true);
    assert.deepEqual(w.reason().valueEvidence("latte", "ingredients", "milk").sources, ["review"]);
    assert.deepEqual(w.reason().valueEvidence("latte", "ingredients", "oats").sources, ["menu"]);
    const price = contract(w.schema, c => c.entailsValue("latte", "price", 600));
    assert.equal(w.repairsFor(price, { retract: [], add: [
      { kind: "add_value", id: "latte", prop: "price", value: 600 },
    ] }).candidates.length, 0);
  });

  it("tracks changes of inferred edges, method owners and method sources", () => {
    const s = define({ prefix: "urn:edges:" }, s => {
      s.concept("Owner", c => {
        c.property("pet", { inverseOf: "keeper" });
        return { greet: () => "hi" };
      });
      s.concept("Special", c => { c.subClassOf("Owner"); return { greet: () => "hello" }; });
      s.concept("Pet", c => c.property("keeper", {}));
    });
    const w = s.newWorld();
    w.source("a", { name: "A" }); w.source("b", { name: "B" });
    w.individual("p", { type: "Pet" });
    const person = w.individual("maya", { type: "Owner", source: "a" });
    const before = w.reason();
    person.assertType("Special", { source: "b" }).set("pet", "p");
    const diff = before.diff(w.reason({ previous: before }));
    assert.deepEqual(diff.get("maya")!.changedMethodOwners.greet, ["Owner", "Special"]);
    assert.deepEqual(diff.get("maya")!.changedMethodSources.greet, [["a"], ["b"]]);
    assert.deepEqual(diff.get("p")!.changedInferredProperties.keeper, [undefined, ["maya"]]);
  });
});

describe("incremental reasoning", () => {
  it("uses both old and new edges and shares unaffected evidence only", () => {
    const w = drinks();
    const before = w.reason();
    w.get("latte").set("ingredients", ["milk"]);
    const after = w.reason({ previous: before });
    assert.equal(after.incremental, true);
    assert.deepEqual(after.recomputedIds, ["latte", "milk", "oats"]);
    assert.equal(after.evidence("other", "Drink"), before.evidence("other", "Drink"));
    assert.notEqual(after.get("other"), before.get("other"));
    assert.equal(after.status("latte", "DairyFree"), "refuted");
    assert.equal(before.status("latte", "DairyFree"), "entailed");
    assert.equal(after.diff(w.reason()).empty, true);
    assert.deepEqual(w.reason({ previous: after }).recomputedIds, []);
  });

  it("matches full reasoning across repeated edge, closure, exclusion and source changes", () => {
    const w = drinks();
    let snapshot = w.reason();
    const input = w.get("latte");
    for (let i = 0; i < 32; i++) {
      input.set("ingredients", [i % 3 ? "oats" : "milk"]);
      if (i % 4 < 2) input.openProperty("ingredients");
      else input.closeProperty("ingredients", { source: "menu" });
      if (i % 5) w.get("oats").assertNotType("Dairy");
      else w.get("oats").retractNotType("Dairy");
      snapshot = w.reason({ previous: snapshot });
      const full = w.reason();
      assert.ok(snapshot.incremental);
      assert.ok(snapshot.diff(full).empty);
      for (const id of w.recordMap.keys()) {
        for (const c of w.schema.concepts.keys()) assert.equal(snapshot.status(id, c), full.status(id, c));
      }
    }
    w.get("other").assertType("Drink", { source: "menu" });
    const next = w.reason({ previous: snapshot });
    assert.deepEqual(next.recomputedIds, ["other"]);
    assert.deepEqual(next.evidence("other", "Drink").sources, ["menu"]);
  });

  it("falls back for aliases, changed sources, keys and fixed references", () => {
    const w = drinks();
    const snap = w.reason();
    assert.throws(() => drinks().reason({ previous: snap }), /schema/);
    w.assertSame("oats", "alias");
    assert.equal(w.reason({ previous: snap }).incremental, false);
    w.retractSame("oats", "alias").source("new", { name: "New" });
    assert.equal(w.reason({ previous: snap }).incremental, false);
    const s = define({ prefix: "urn:key:" }, s => {
      s.concept("User", c => { c.property("code", { type: "string" }); c.hasKey("code"); });
    });
    const keys = s.newWorld();
    keys.individual("x", { type: "User" }).set("code", "a");
    const y = keys.individual("y", { type: "User" }).set("code", "b");
    const previous = keys.reason();
    y.set("code", "a");
    const after = keys.reason({ previous });
    assert.equal(after.incremental, false);
    assert.ok(after.sameAs("x", "y"));
    const refs = define({ prefix: "urn:ref:" }, s => {
      s.concept("User", c => c.property("friend", {}));
      s.concept("Knows", c => c.equivalentTo(hasValue("friend", "x")));
    }).newWorld();
    refs.individual("x"); refs.individual("y");
    assert.equal(refs.reason({ previous: refs.reason() }).incremental, false);
  });

  it("keeps required values and differences across independent components", () => {
    const w = define({ prefix: "urn:values:" }, s => {
      s.concept("Item", c => c.property("active", { type: "boolean" }));
      s.concept("Active", c => c.equivalentTo(hasValue("active", true)));
    }).newWorld();
    w.individual("a", { type: "Active" });
    w.individual("b");
    const previous = w.reason();
    w.assertNot("b", "active", true);
    const after = w.reason({ previous });
    assert.deepEqual(after.recomputedIds, ["b"]);
    assert.ok(after.differentFrom("a", "b"));
    assert.deepEqual(after.propertyValues("a", "active"), [true]);
    assert.ok(after.diff(w.reason()).empty);
  });
});
