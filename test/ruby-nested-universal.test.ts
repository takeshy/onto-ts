// Ruby 版 test/nested_universal_test.rb の移植。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allValuesFrom, complementOf, define, hasValue, someValuesFrom, unionOf } from "../src/index.ts";
import { Pantry as Cafe, pantryWorld } from "./fixtures/demos.ts";
import { inconsistent, isA, responds, text, values } from "./helpers.ts";

describe("nested universal (ruby: nested_universal_test)", () => {
  it("closure is local to each property and snapshots retract only one method", () => {
    const w = pantryWorld();
    assert.ok(!responds(w.reason(), "order", "plant_option"));
    w.get("tea").closeProperty("ingredients");
    const first = w.reason();
    assert.ok(responds(first, "order", "plant_option"));
    assert.ok(!responds(first, "order", "dairy_free_menu"));
    assert.ok(text(first.evidence("order", "PlantOption")).includes(":leaves"));
    w.get("order").closeProperty("items");
    const pending = w.reason();
    assert.equal(pending.status("order", "DairyFreeOrder"), "unknown");
    assert.ok(pending.explainNot("order", "DairyFreeOrder").includes(":latte"));
    w.get("latte").closeProperty("ingredients");
    const before = w.reason();
    assert.equal(before.status("order", "DairyFreeOrder"), "entailed");
    assert.ok(before.explain("order", "DairyFreeOrder").includes(":oats"));
    w.get("latte").set("ingredients", ["milk"]);
    w.get("latte").openProperty("ingredients");
    const after = w.reason();
    assert.equal(after.status("order", "DairyFreeOrder"), "refuted");
    assert.ok(after.explainNot("order", "DairyFreeOrder").includes(":milk"));
    assert.ok(responds(before, "order", "dairy_free_menu"));
  });

  it("empty lists do not create values and unregistered values stay unknown", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "Order" });
    order.closeProperty("items");
    const empty = w.reason();
    assert.ok(isA(empty, "order", "DairyFreeOrder"));
    assert.ok(!isA(empty, "order", "PlantOption"));
    order.set("items", ["tea"]);
    assert.equal(w.reason().status("order", "DairyFreeOrder"), "unknown");
    const tea = w.individual("tea");
    tea.closeProperty("ingredients");
    const snap = w.reason();
    assert.ok(isA(snap, "order", "PlantOption"));
    assert.ok(isA(snap, "order", "DairyFreeOrder"));
    assert.ok(!isA(snap, "tea", "Product"));
    assert.deepEqual(values(snap, "tea", "ingredients"), []);
    tea.set("ingredients", ["unknown"]);
    assert.ok(!isA(w.reason(), "order", "PlantOption"));
    w.individual("unknown");
    assert.ok(!isA(w.reason(), "order", "PlantOption"));
    assert.equal(w.reason().status("order", "DairyFreeOrder"), "unknown");
    w.get("unknown").assertType("Plant");
    assert.ok(isA(w.reason(), "order", "PlantOption"));
    order.retractType("Order");
    assert.ok(!isA(w.reason(), "order", "PlantOption"));
  });

  it("open universal propagates exclusion to two levels and detects conflict", () => {
    const w = Cafe.newWorld();
    w.individual("order", { type: "DairyFreeOrder" }).set("items", ["tea"]);
    w.individual("tea").set("ingredients", ["leaf"]);
    w.individual("leaf");
    const other = w.individual("other", { type: "Order" });
    other.set("items", ["tea"]);
    other.closeProperty("items");
    const before = w.reason();
    assert.ok(before.disjointFrom("leaf", "Dairy"));
    assert.ok(isA(before, "other", "DairyFreeOrder"));
    assert.ok(!isA(before, "other", "PlantOption"));
    assert.ok(before.explain("other", "DairyFreeOrder").includes(":order"));
    w.get("leaf").assertType("Dairy");
    inconsistent(w);
    w.get("leaf").retractType("Dairy");
    w.get("order").retractType("DairyFreeOrder");
    assert.ok(!isA(w.reason(), "other", "DairyFreeOrder"));
    assert.ok(before.disjointFrom("leaf", "Dairy"));
  });

  it("only possible witness gets the universal without closing its values", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "PlantOption" });
    order.set("items", ["a", "b"]);
    w.individual("a").set("ingredients", ["leaf"]);
    w.individual("leaf");
    w.individual("b").set("ingredients", ["milk"]);
    w.individual("milk");
    order.closeProperty("items");
    assert.ok(!isA(w.reason(), "leaf", "Plant"));
    w.get("milk").assertType("Dairy");
    const snap = w.reason();
    assert.ok(isA(snap, "leaf", "Plant"));
    assert.ok(!isA(snap, "milk", "Plant"));
    assert.ok(snap.explain("leaf", "Plant").includes(":order"));
    assert.ok(snap.explain("leaf", "Plant").includes(":b"));
    assert.ok(snap.differentFrom("a", "b"));
    w.get("leaf").assertType("Dairy");
    inconsistent(w);
    order.openProperty("items");
    assert.ok(!isA(w.reason(), "leaf", "Plant"));
    assert.ok(isA(w.reason(), "order", "PlantOption"));
    order.retractType("PlantOption");
    order.assertType("Order");
    assert.equal(w.reason().status("order", "PlantOption"), "unknown");
    order.closeProperty("items");
    assert.equal(w.reason().status("order", "PlantOption"), "refuted");
    assert.ok(isA(snap, "leaf", "Plant"));
  });

  it("aliases share universal guarantees without inventing domain or values", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "PlantOption" });
    order.set("items", ["a", "b"]);
    order.closeProperty("items");
    w.individual("a");
    w.individual("b");
    w.individual("other", { type: "Order" }).set("items", ["b"]);
    assert.ok(!isA(w.reason(), "other", "PlantOption"));
    w.assertSame("a", "b");
    const before = w.reason();
    assert.ok(isA(before, "other", "PlantOption"));
    assert.ok(!isA(before, "a", "Product"));
    assert.deepEqual(values(before, "b", "ingredients"), []);
    assert.equal(before.individuals.size, 4);
    w.retractSame("a", "b");
    assert.ok(!isA(w.reason(), "other", "PlantOption"));
  });

  it("only values shared by every remaining candidate are forced", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "PlantOption" });
    order.set("items", ["tea", "latte", "other"]);
    w.individual("tea").set("ingredients", ["x", "shared"]);
    w.individual("latte").set("ingredients", ["shared", "y"]);
    for (const id of ["x", "y", "shared"]) w.individual(id);
    order.closeProperty("items");
    assert.ok(!isA(w.reason(), "shared", "Plant"));
    w.individual("other").set("ingredients", ["milk"]);
    w.individual("milk");
    assert.ok(!isA(w.reason(), "shared", "Plant"));
    w.get("milk").assertType("Dairy");
    const snap = w.reason();
    assert.ok(isA(snap, "shared", "Plant"));
    assert.ok(snap.disjointFrom("shared", "Dairy"));
    for (const id of ["x", "y"]) assert.ok(!isA(snap, id, "Plant"), id);
    const t = snap.explain("shared", "Plant");
    for (const name of [":order", ":tea", ":latte", ":other", ":shared"]) assert.ok(t.includes(name), name);
    order.openProperty("items");
    assert.ok(!isA(w.reason(), "shared", "Plant"));
    order.closeProperty("items");
    w.get("tea").set("ingredients", ["x"]);
    assert.ok(!isA(w.reason(), "shared", "Plant"));
    assert.ok(isA(snap, "shared", "Plant"));
  });

  it("anonymous universal applies to new edges and constrains existence", () => {
    const schema = define({ prefix: "urn:negative:" }, (s) => {
      s.concept("Order", (c) => {
        c.property("items", { multiple: true });
        c.property("ingredients", { multiple: true });
        c.subClassOf(allValuesFrom("items", { isA: allValuesFrom("ingredients", { notA: "Milk" }) }));
      });
      s.concept("Plain", (c) => c.equivalentTo(allValuesFrom("ingredients", { notA: "Milk" })));
      s.concept("NeedsMilk", (c) => c.subClassOf(someValuesFrom("ingredients", { isA: "Milk" })));
      s.concept("Recipe", (c) => c.subClassOf(hasValue("ingredients", "x")));
      s.concept("Milk");
    });
    const w = schema.newWorld();
    w.individual("order", { type: "Order" }).set("items", ["tea"]);
    w.individual("tea");
    w.individual("x");
    const first = w.reason();
    assert.ok(isA(first, "tea", "Plain"));
    assert.deepEqual(values(first, "tea", "ingredients"), []);
    assert.ok(first.explain("tea", "Plain").includes(":order"));
    w.get("tea").assertType("NeedsMilk");
    inconsistent(w);
    w.get("tea").retractType("NeedsMilk");
    w.get("tea").assertType("Recipe");
    const snap = w.reason();
    assert.ok(snap.disjointFrom("x", "Milk"));
    assert.ok(!first.disjointFrom("x", "Milk"));
  });

  it("shared negative and nested guarantees do not pick a witness", () => {
    const schema = define({ prefix: "urn:shared:" }, (s) => {
      s.concept("Order", (c) => {
        c.property("items", { multiple: true });
        c.property("ingredients", { multiple: true });
        c.property("sources", { multiple: true });
        c.subClassOf(someValuesFrom("items", { isA: allValuesFrom("ingredients", { notA: "Milk" }) }));
        c.subClassOf(
          someValuesFrom("items", {
            isA: allValuesFrom("ingredients", { isA: allValuesFrom("sources", { isA: unionOf("A", "B") }) }),
          }),
        );
      });
      s.concept("Milk");
      s.concept("A", (c) => c.disjointWith("B"));
      s.concept("B");
      s.concept("NotA", (c) => c.subClassOf(complementOf("A")));
    });
    const w = schema.newWorld();
    const order = w.individual("order", { type: "Order" });
    order.set("items", ["a", "b"]);
    order.closeProperty("items");
    w.individual("a").set("ingredients", ["shared", "extra"]);
    w.individual("b").set("ingredients", ["shared"]);
    w.individual("extra");
    w.individual("shared").set("sources", ["origin"]);
    w.individual("origin", { type: "NotA" });
    const snap = w.reason();
    assert.ok(snap.disjointFrom("shared", "Milk"));
    assert.ok(!snap.disjointFrom("extra", "Milk"));
    assert.ok(isA(snap, "origin", "B"));
    assert.ok(!snap.sameAs("a", "b"));
    w.get("shared").assertType("Milk");
    inconsistent(w);
  });

  it("schema validation, turtle and structural comparison", () => {
    const build = (mode: string) =>
      define({ prefix: "urn:inner:" }, (s) => {
        s.concept("Box", (c) => {
          c.property("items");
          c.property("contents");
          c.property("price", { type: "integer" });
          const expression =
            mode === "positive"
              ? allValuesFrom("contents", { isA: "Thing" })
              : mode === "negative"
                ? allValuesFrom("contents", { notA: "Thing" })
                : mode === "complement"
                  ? allValuesFrom("contents", { isA: complementOf("Thing") })
                  : mode === "bad_prop"
                    ? allValuesFrom("missing", { isA: "Thing" })
                    : mode === "literal"
                      ? allValuesFrom("price", { isA: "Thing" })
                      : mode === "bad_class"
                        ? allValuesFrom("contents", { notA: "Missing" })
                        : someValuesFrom("contents", { isA: "Thing" });
          c.equivalentTo(someValuesFrom("items", { isA: expression }));
        });
        s.concept("Thing");
      });
    const schema = build("negative");
    assert.ok(
      schema
        .toTurtle()
        .includes(
          "owl:someValuesFrom [ a owl:Restriction ; owl:onProperty :contents ; owl:allValuesFrom [ a owl:Class ; owl:complementOf :Thing ]",
        ),
    );
    assert.ok(
      Cafe.toTurtle().includes(
        "owl:allValuesFrom [ a owl:Restriction ; owl:onProperty :ingredients ; owl:allValuesFrom",
      ),
    );
    assert.ok(schema.diff(build("complement")).directlyLoadable);
    for (const mode of ["some", "positive"]) assert.ok(!schema.diff(build(mode)).directlyLoadable);
    for (const mode of ["bad_prop", "literal", "bad_class"]) assert.throws(() => build(mode), mode);
  });

  it("universals narrow the property but widen the value type", () => {
    const schema = define({ prefix: "urn:guarantee:" }, (s) => {
      s.concept("Source", (c) => {
        c.property("items", { multiple: true });
        c.property("main", { subPropertyOf: "items" });
        c.subClassOf(allValuesFrom("items", { isA: "Child" }));
      });
      s.concept("Child", (c) => c.subClassOf("Base"));
      s.concept("Base");
      s.concept("AnyBase", (c) => c.equivalentTo(allValuesFrom("items", { isA: "Base" })));
      s.concept("MainBase", (c) => c.equivalentTo(allValuesFrom("main", { isA: "Base" })));
      s.concept("OnlyChildren", (c) => c.equivalentTo(allValuesFrom("items", { isA: "Child" })));
    });
    const w = schema.newWorld();
    w.individual("source", { type: "Source" });
    w.individual("limited", { type: "MainBase" });
    w.individual("general", { type: "AnyBase" });
    const snap = w.reason();
    assert.ok(isA(snap, "source", "MainBase"));
    assert.ok(isA(snap, "source", "AnyBase"));
    assert.ok(isA(snap, "source", "OnlyChildren"));
    assert.deepEqual(values(snap, "source", "main"), []);
    assert.ok(snap.explain("source", "MainBase").includes(":Source"));
    assert.ok(!isA(snap, "limited", "AnyBase"));
    assert.ok(!isA(snap, "general", "OnlyChildren"));
  });

  it("deep mixed path rechecks the root when the leaf type changes", () => {
    const schema = define({ prefix: "urn:path:" }, (s) => {
      s.concept("Root", (c) => {
        c.property("link", { multiple: true });
        c.property("marker", { type: "integer" });
        c.equivalentTo(
          someValuesFrom("link", {
            isA: allValuesFrom("link", {
              isA: someValuesFrom("link", { isA: allValuesFrom("link", { isA: unionOf("A", "B") }) }),
            }),
          }),
        );
      });
      s.concept("A", (c) => c.equivalentTo(hasValue("marker", 1)));
      s.concept("B");
    });
    for (const ids of [
      ["root", "a", "b", "c", "leaf"],
      ["leaf", "c", "b", "a", "root"],
    ]) {
      const w = schema.newWorld();
      for (const id of ids) w.individual(id);
      w.get("root").set("link", ["a"]);
      w.get("a").set("link", ["b"]);
      w.get("a").closeProperty("link");
      w.get("b").set("link", ["c"]);
      w.get("c").set("link", ["leaf"]);
      w.get("c").closeProperty("link");
      w.get("leaf").set("marker", 1);
      const snap = w.reason();
      assert.ok(isA(snap, "root", "Root"), ids.join(","));
      assert.ok(snap.explain("root", "Root").includes(":leaf"));
      w.get("leaf").set("marker", 0);
      assert.ok(!isA(w.reason(), "root", "Root"));
    }
  });
});
