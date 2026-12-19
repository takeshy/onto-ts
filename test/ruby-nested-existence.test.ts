// Ruby 版 test/nested_existence_test.rb の移植。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allValuesFrom,
  complementOf,
  define,
  hasValue,
  maxCardinality,
  minCardinality,
  someValuesFrom,
  unionOf,
} from "../src/index.ts";
import { Roasts as Cafe, roastsWorld } from "./fixtures/demos.ts";
import { call, inconsistent, isA, responds, text, values } from "./helpers.ts";

describe("nested existence (ruby: nested_existence_test)", () => {
  it("two edges in one proof and selective retraction", () => {
    const w = roastsWorld();
    const open = w.reason();
    assert.equal(call(open, "order", "origin_badge"), "地元産の豆を使った商品あり");
    assert.ok(!responds(open, "order", "local_menu"));
    const proof = text(open.evidence("order", "LocalOrder"));
    assert.ok(proof.includes(":beans"));
    assert.ok(proof.includes(":latte") || proof.includes(":mocha"));
    assert.ok(proof.includes(":local"));
    w.get("order").closeProperty("items");
    const before = w.reason();
    assert.equal(call(before, "order", "local_menu"), "全商品に地元産の豆を使用");
    w.get("mocha").set("beans", ["imported"]);
    const after = w.reason();
    assert.equal(after.status("order", "AllLocalOrder"), "unknown");
    w.get("mocha").closeProperty("beans");
    assert.equal(w.reason().status("order", "AllLocalOrder"), "refuted");
    assert.ok(responds(before, "order", "local_menu"));
  });

  it("unknown and counterexample depend on both levels", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "Order" });
    order.set("items", ["product"]);
    order.closeProperty("items");
    assert.equal(w.reason().status("order", "LocalOrder"), "unknown");
    const product = w.individual("product");
    product.set("beans", ["unknown"]);
    product.closeProperty("beans");
    assert.equal(w.reason().status("order", "LocalOrder"), "unknown");
    w.individual("unknown", { type: "ImportedBean" });
    const snap = w.reason();
    assert.equal(snap.status("order", "LocalOrder"), "refuted");
    assert.ok(snap.explainNot("order", "LocalOrder").includes(":product"));
    order.openProperty("items");
    assert.equal(w.reason().status("order", "LocalOrder"), "unknown");
    order.assertType("LocalOrder");
    assert.ok(isA(w.reason(), "order", "LocalOrder"));
    order.closeProperty("items");
    inconsistent(w);
    order.retractType("LocalOrder");
    order.set("items", []);
    assert.ok(isA(w.reason(), "order", "AllLocalOrder"));
    assert.ok(!isA(w.reason(), "order", "LocalOrder"));
  });

  it("unique candidate can impose a second requirement without making up a value", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "LocalOrder" });
    order.set("items", ["a", "b"]);
    order.closeProperty("items");
    const a = w.individual("a");
    const b = w.individual("b");
    assert.ok(!isA(w.reason(), "a", "Product"));
    b.closeProperty("beans");
    const forced = w.reason();
    assert.ok(isA(forced, "a", "Product"));
    assert.deepEqual(values(forced, "a", "beans"), []);
    assert.ok(forced.explain("a", "Product").includes(":LocalOrder"));
    assert.ok(forced.explain("a", "Product").includes(":b"));
    assert.deepEqual([...forced.individuals.keys()], ["order", "a", "b"]);
    a.set("beans", ["x"]);
    w.individual("x");
    assert.ok(!isA(w.reason(), "x", "LocalBean"));
    a.closeProperty("beans");
    const snap = w.reason();
    assert.ok(isA(snap, "x", "LocalBean"));
    assert.ok(snap.explain("x", "LocalBean").includes(":order"));
    assert.ok(!w.factsToTurtle().includes(":x a :LocalBean"));
    b.openProperty("beans");
    assert.ok(!isA(w.reason(), "x", "LocalBean"));
    assert.ok(isA(snap, "x", "LocalBean"));
  });

  it("all requires each known reference without requiring an outer value", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "AllLocalOrder" });
    assert.ok(!isA(w.reason(), "order", "LocalOrder"));
    order.set("items", ["a", "b"]);
    w.individual("a");
    const b = w.individual("b");
    const snap = w.reason();
    assert.ok(isA(snap, "order", "LocalOrder"));
    assert.ok(isA(snap, "a", "Product"));
    assert.ok(isA(snap, "b", "Product"));
    assert.deepEqual(values(snap, "b", "beans"), []);
    assert.ok(snap.explain("order", "LocalOrder").includes("AllLocalOrder"));
    b.closeProperty("beans");
    inconsistent(w);
    b.openProperty("beans");
    w.get("a").set("beans", ["unknown"]);
    w.get("a").closeProperty("beans");
    assert.ok(isA(w.reason(), "order", "LocalOrder"));
  });

  it("named requirement implies domain without an identified value", () => {
    const schema = define({ prefix: "urn:domain:" }, (s) => {
      s.concept("Product", (c) => c.property("beans", { multiple: true, domain: "Product" }));
      s.concept("Local", (c) => c.subClassOf(someValuesFrom("beans", { isA: "Bean" })));
      s.concept("Other", (c) => c.disjointWith("Product"));
      s.concept("Bean");
    });
    const w = schema.newWorld();
    w.individual("item", { type: "Local" });
    const before = w.reason();
    assert.ok(isA(before, "item", "Product"));
    assert.ok(before.explain("item", "Product").includes(":Local"));
    assert.deepEqual(values(before, "item", "beans"), []);
    assert.deepEqual([...before.individuals.keys()], ["item"]);
    w.get("item").assertType("Other");
    inconsistent(w);
    w.get("item").retractType("Local");
    assert.ok(!isA(w.reason(), "item", "Product"));
    assert.ok(isA(before, "item", "Product"));
  });

  it("three steps recheck the root when only the leaf type changes", () => {
    const schema = define({ prefix: "urn:deep:" }, (s) => {
      s.concept("Selected", (c) =>
        c.equivalentTo(
          someValuesFrom("items", {
            isA: someValuesFrom("beans", { isA: someValuesFrom("origin", { isA: unionOf("North", "South") }) }),
          }),
        ),
      );
      s.concept("Qualified", (c) =>
        c.equivalentTo(
          allValuesFrom("items", {
            isA: someValuesFrom("beans", { isA: someValuesFrom("origin", { isA: complementOf("Far") }) }),
          }),
        ),
      );
      s.concept("Link", (c) => {
        c.property("items");
        c.property("beans");
        c.property("origin");
        c.property("code", { type: "integer" });
      });
      s.concept("North", (c) => {
        c.equivalentTo(hasValue("code", 1));
        c.disjointWith("Far");
      });
      s.concept("South");
      s.concept("Far");
    });
    const ids = ["root", "drink", "bean", "farm"];
    for (const order of [ids, [...ids].reverse()]) {
      const w = schema.newWorld();
      for (const id of order) w.individual(id, { type: "Link" });
      w.get("root").set("items", "drink");
      w.get("root").closeProperty("items");
      w.get("drink").set("beans", "bean");
      w.get("bean").set("origin", "farm");
      w.get("farm").set("code", 1);
      const snap = w.reason();
      assert.ok(isA(snap, "root", "Selected"), order.join(","));
      assert.ok(isA(snap, "root", "Qualified"), order.join(","));
      assert.ok(snap.explain("root", "Selected").includes(":farm"));
      assert.ok(schema.toTurtle().includes("owl:unionOf ( :North :South )"));
      w.get("farm").set("code", 0);
      assert.ok(!isA(w.reason(), "root", "Selected"));
      assert.ok(!isA(w.reason(), "root", "Qualified"));
    }
  });

  it("aliases share a nested guarantee and retraction", () => {
    const schema = define({ prefix: "urn:alias:" }, (s) => {
      s.concept("Box", (c) => {
        c.property("items", { multiple: true });
        c.property("beans", { multiple: true });
        c.subClassOf(someValuesFrom("items", { isA: someValuesFrom("beans", { isA: "Coffee" }) }));
      });
      s.concept("HasCoffee", (c) => c.equivalentTo(someValuesFrom("beans", { isA: "Coffee" })));
      s.concept("OneBean", (c) => c.equivalentTo(minCardinality("beans", 1, { isA: "Coffee" })));
      s.concept("Forbid", (c) => c.subClassOf(maxCardinality("beans", 0, { isA: "Coffee" })));
      s.concept("Coffee");
    });
    const w = schema.newWorld();
    const box = w.individual("box", { type: "Box" });
    box.set("items", ["a", "b"]);
    box.closeProperty("items");
    w.individual("a");
    w.individual("b");
    w.assertSame("a", "b");
    const snap = w.reason();
    for (const id of ["a", "b"]) {
      assert.ok(isA(snap, id, "HasCoffee"), id);
      assert.ok(isA(snap, id, "OneBean"), id);
    }
    w.get("b").assertType("Forbid");
    inconsistent(w);
    w.get("b").retractType("Forbid");
    w.retractSame("a", "b");
    assert.ok(!isA(w.reason(), "a", "HasCoffee"));
    assert.ok(!isA(w.reason(), "b", "OneBean"));
  });

  it("cycles have finite paths and anonymous guarantees follow subproperties", () => {
    const schema = define({ prefix: "urn:cycle:" }, (s) => {
      s.concept("Route", (c) => {
        c.property("link");
        c.property("main", { subPropertyOf: "link" });
        c.subClassOf(someValuesFrom("main", { isA: someValuesFrom("main", { isA: "Child" }) }));
      });
      s.concept("TwoSteps", (c) =>
        c.equivalentTo(someValuesFrom("link", { isA: someValuesFrom("link", { isA: "Base" }) })),
      );
      s.concept("Base");
      s.concept("Child", (c) => c.subClassOf("Base"));
    });
    const w = schema.newWorld();
    w.individual("x", { type: "Route" });
    w.individual("y").set("link", "y");
    const snap = w.reason();
    assert.ok(isA(snap, "x", "TwoSteps"));
    assert.deepEqual(values(snap, "x", "link"), []);
    assert.ok(!isA(snap, "y", "TwoSteps"));
    w.get("y").assertType("Base");
    assert.ok(isA(w.reason(), "y", "TwoSteps"));
    w.get("x").set("main", "x");
    w.get("x").closeProperty("main");
    assert.ok(isA(w.reason(), "x", "Child"));
  });

  it("turtle, schema keys and recursive nesting", () => {
    const build = (inner: string, leaf: string, method: typeof someValuesFrom | typeof allValuesFrom) =>
      define({ prefix: "urn:valid:" }, (s) => {
        s.concept("Box", (c) => {
          c.property("items");
          c.property("beans");
          c.property("seeds");
          c.property("price", { type: "integer" });
          c.equivalentTo(method("items", { isA: someValuesFrom(inner, { isA: leaf }) }));
        });
        s.concept("Coffee");
      });
    for (const [method, word] of [
      [someValuesFrom, "some"],
      [allValuesFrom, "all"],
    ] as const) {
      const schema = build("beans", "Coffee", method);
      assert.ok(
        schema
          .toTurtle()
          .includes(
            `owl:onProperty :items ; owl:${word}ValuesFrom [ a owl:Restriction ; owl:onProperty :beans ; owl:someValuesFrom :Coffee ]`,
          ),
      );
      assert.ok(schema.diff(build("beans", "Coffee", method)).directlyLoadable);
      assert.ok(!schema.diff(build("seeds", "Coffee", method)).directlyLoadable);
      for (const [prop, leaf] of [
        ["missing", "Coffee"],
        ["price", "Coffee"],
        ["beans", "Missing"],
      ] as const) {
        assert.throws(() => build(prop, leaf, method));
      }
    }
    const recursive = define({ prefix: "urn:recursive:" }, (s) => {
      s.concept("Box", (c) => {
        c.property("items");
        c.equivalentTo(minCardinality("items", 1, { isA: someValuesFrom("items", { isA: "Box" }) }));
      });
    });
    const world = recursive.newWorld();
    world.individual("a").set("items", ["b"]);
    world.individual("b").set("items", ["a"]);
    assert.equal(world.reason().status("a", "Box"), "unknown");
    world.get("a").assertType("Box");
    assert.equal(world.reason().status("a", "Box"), "entailed");
    world.get("a").retractType("Box");
    world.get("b").set("items", []);
    world.get("b").closeProperty("items");
    world.get("a").closeProperty("items");
    assert.equal(world.reason().status("a", "Box"), "refuted");
  });
});
