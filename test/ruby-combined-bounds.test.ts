// Ruby 版 test/combined_bounds_test.rb の移植。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { define, maxCardinality, minCardinality, someValuesFrom, type World } from "../src/index.ts";
import { PartySet as Menu } from "./fixtures/demos.ts";
import { conflictText, inconsistent, responds, text, values } from "./helpers.ts";

function setup(): { w: World; order: ReturnType<World["individual"]> } {
  const w = Menu.newWorld();
  w.individual("aya");
  w.individual("bob");
  const order = w.individual("order", { type: "Order" });
  return { w, order };
}

describe("combined bounds (ruby: combined_bounds_test)", () => {
  it("all candidates denied", () => {
    const { w, order } = setup();
    order.set("items", ["aya", "bob"]);
    order.closeProperty("items");
    for (const id of ["aya", "bob"]) order.assertNot("extras", id);
    assert.equal(w.reason().status("order", "NeedsExtra"), "refuted");
    order.assertType("NeedsExtra");
    const t = conflictText(inconsistent(w));
    assert.ok(t.includes("aya"));
    assert.ok(t.includes("bob"));
  });

  it("negative eliminates a closed candidate only and can be retracted", () => {
    const { w, order } = setup();
    w.source("staff", { name: "Staff" });
    order.assertType("NeedsExtra");
    order.set("items", ["aya", "bob"]);
    order.assertNot("extras", "aya", { source: "staff" });
    assert.equal(w.reason().classifyValue("order", "extras", "bob"), "unknown");
    order.closeProperty("items");
    const before = w.reason();
    assert.equal(before.classifyValue("order", "extras", "bob"), "entailed");
    assert.deepEqual(before.valueEvidence("order", "extras", "bob").sources, ["staff"]);
    assert.ok(before.differentFrom("aya", "bob"));
    order.retractNot("extras", "aya");
    const after = w.reason({ previous: before });
    assert.equal(after.classifyValue("order", "extras", "bob"), "unknown");
    assert.deepEqual(values(before, "order", "extras"), ["bob"]);
  });

  it("both subproperty edges and difference follow from two places", () => {
    const { w, order } = setup();
    order.assertType("NeedsTwo");
    order.set("items", ["bob", "aya"]);
    order.closeProperty("items");
    const s = w.reason();
    assert.deepEqual(values(s, "order", "extras"), ["aya", "bob"]);
    assert.ok(s.differentFrom("aya", "bob"));
    w.assertSame("aya", "bob");
    inconsistent(w);
  });

  it("qualified existence eliminates denials, aliases and disjoint types", () => {
    const schema = define({ prefix: "urn:filtered:" }, (s) => {
      s.concept("Drink", (c) => c.disjointWith("Cake"));
      s.concept("Cake");
      s.concept("Order", (c) => {
        c.property("items");
        c.property("extras", { subPropertyOf: "items" });
        c.subClassOf(someValuesFrom("extras", { isA: "Drink" }));
      });
    });
    const w = schema.newWorld();
    w.individual("cake", { type: "Cake" });
    for (const id of ["a", "b", "alias_a"]) w.individual(id);
    w.assertSame("a", "alias_a");
    const o = w.individual("order", { type: "Order" });
    o.set("items", ["alias_a", "a", "b", "cake"]);
    o.closeProperty("items");
    o.assertNot("extras", "a");
    const before = w.reason();
    assert.equal(before.classifyValue("order", "extras", "b"), "entailed");
    assert.equal(before.status("b", "Drink"), "entailed");
    o.assertNot("extras", "b");
    inconsistent(w);
  });

  it("two required references complete partial input and exclude a denial", () => {
    const { w, order } = setup();
    order.assertType("NeedsTwo");
    order.set("items", ["aya", "bob", "cam"]);
    order.set("extras", ["aya"]);
    order.closeProperty("items");
    assert.equal(w.reason().classifyValue("order", "extras", "bob"), "unknown");
    order.assertNot("extras", "cam");
    const s = w.reason();
    assert.deepEqual(values(s, "order", "extras"), ["aya", "bob"]);
    assert.ok(s.differentFrom("aya", "bob"));
    assert.deepEqual(order.get("extras"), ["aya"]);
  });

  it("disjoint minima enable behavior without creating individuals", () => {
    const { w, order } = setup();
    order.assertType("NeedsDrinks");
    order.assertType("NeedsCake");
    const s = w.reason();
    assert.equal(s.status("order", "LargeOrder"), "entailed");
    assert.ok(responds(s, "order", "shipping"));
    assert.deepEqual(values(s, "order", "items"), []);
    assert.equal(Menu.subsumption("PartySet", "LargeOrder"), "entailed");
    order.retractType("NeedsCake");
    const after = w.reason({ previous: s });
    assert.equal(after.status("order", "LargeOrder"), "unknown");
    assert.ok(!responds(after, "order", "shipping"));
    assert.ok(responds(s, "order", "shipping"));
  });

  it("disjoint minima exceed maximum", () => {
    const { w, order } = setup();
    order.assertType("NeedsDrinks");
    order.assertType("NeedsCake");
    order.assertType("Small");
    inconsistent(w);
  });

  it("open parent includes the required extras and provably distinct non-extras", () => {
    const { w, order } = setup();
    order.set("items", ["aya", "bob"]);
    order.assertType("NeedsExtra");
    for (const id of ["aya", "bob"]) order.assertNot("extras", id);
    assert.equal(w.reason().status("order", "LargeOrder"), "unknown");
    w.assertDifferent("aya", "bob");
    assert.equal(w.reason().status("order", "LargeOrder"), "entailed");
    w.retractDifferent("aya", "bob");
    w.assertSame("aya", "bob");
    assert.equal(w.reason().status("order", "LargeOrder"), "unknown");
    order.assertType("NeedsTwo");
    const snapshot = w.reason();
    assert.equal(snapshot.status("order", "LargeOrder"), "entailed");
    assert.equal(snapshot.status("order", "Small"), "refuted");
    order.assertType("Small");
    inconsistent(w);
  });

  it("inferred negative inverse needs a proven difference", () => {
    const { w, order } = setup();
    order.set("buyer", "aya");
    assert.equal(w.reason().classifyValue("bob", "orders", "order"), "unknown");
    w.assertDifferent("aya", "bob");
    const s = w.reason();
    assert.equal(s.classifyValue("bob", "orders", "order"), "refuted");
    assert.equal(s.status("bob", "BoughtOrder"), "refuted");
    assert.ok(text(s.negativeEvidence("bob", "orders", "order")).includes("buyer"));
    assert.equal(s.records.get("bob")!.negativeAssertions.size, 0);
    w.retractDifferent("aya", "bob");
    assert.equal(w.reason({ previous: s }).status("bob", "BoughtOrder"), "unknown");
  });

  it("only pairwise disjoint minima count even when the first choice overlaps", () => {
    const schema = define({ prefix: "urn:sum:" }, (s) => {
      s.concept("Product");
      s.concept("Drink", (c) => {
        c.subClassOf("Product");
        c.disjointWith("Cake");
        c.disjointWith("Fruit");
      });
      s.concept("Cake", (c) => {
        c.subClassOf("Product");
        c.disjointWith("Fruit");
      });
      s.concept("Fruit", (c) => c.subClassOf("Product"));
      s.concept("Pack", (c) => {
        c.property("items");
        c.property("extras", { subPropertyOf: "items" });
        c.subClassOf(minCardinality("items", 2, { isA: "Product" }));
        c.subClassOf(someValuesFrom("extras", { isA: "Drink" }));
        c.subClassOf(someValuesFrom("items", { isA: "Drink" }));
        c.subClassOf(someValuesFrom("items", { isA: "Cake" }));
      });
      s.concept("WithFruit", (c) => c.subClassOf(someValuesFrom("items", { isA: "Fruit" })));
      s.concept("Three", (c) => c.equivalentTo(minCardinality("items", 3, { isA: "Product" })));
      s.concept("Four", (c) => c.equivalentTo(minCardinality("items", 4)));
      s.concept("Impossible", (c) => {
        c.subClassOf("Pack");
        c.subClassOf("WithFruit");
        c.subClassOf(maxCardinality("items", 2));
      });
    });
    assert.ok(schema.unsatisfiableConcepts().includes("Impossible"));
    const w = schema.newWorld();
    const o = w.individual("o", { type: "Pack" });
    assert.equal(w.reason().status("o", "Three"), "unknown");
    o.assertType("WithFruit");
    const s = w.reason();
    assert.equal(s.status("o", "Three"), "entailed");
    assert.equal(s.status("o", "Four"), "unknown");
    o.set("items", ["a", "b"]);
    o.closeProperty("items");
    inconsistent(w);
  });

  it("negative inverse inherits closure and propagates to a subproperty", () => {
    const schema = define({ prefix: "urn:inverse:" }, (s) => {
      s.concept("Order", (c) => {
        c.property("buyer", { inverseOf: "orders" });
        c.property("orders");
        c.property("past_orders", { subPropertyOf: "orders" });
      });
    });
    const w = schema.newWorld();
    w.individual("bob");
    w.individual("order").closeProperty("buyer");
    const s = w.reason();
    assert.equal(s.classifyValue("bob", "past_orders", "order"), "refuted");
    w.get("order").openProperty("buyer");
    assert.equal(w.reason().classifyValue("bob", "past_orders", "order"), "unknown");
  });
});
