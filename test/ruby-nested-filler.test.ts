// Ruby 版 test/nested_filler_test.rb の移植。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allValuesFrom,
  complementOf,
  define,
  maxCardinality,
  minCardinality,
  someValuesFrom,
  unionOf,
} from "../src/index.ts";
import { Tasting as Menu, tastingWorld } from "./fixtures/demos.ts";
import { call, inconsistent, isA, responds, values } from "./helpers.ts";

describe("nested filler (ruby: nested_filler_test)", () => {
  it("open box proves existentials but all needs closure", () => {
    const w = Menu.newWorld();
    const box = w.individual("box", { type: "Box" });
    box.set("items", ["coffee", "tea"]);
    w.individual("coffee", { type: "Coffee" });
    w.individual("tea", { type: "Tea" });
    const snap = w.reason();
    assert.ok(isA(snap, "box", "HasDrinkChoice"));
    assert.ok(isA(snap, "box", "HasNonCoffee"));
    assert.ok(!isA(snap, "box", "TastingBox"));
    box.closeProperty("items");
    const complete = w.reason();
    assert.equal(call(complete, "box", "menu_card"), "コーヒー・紅茶の飲み比べ");
    assert.equal(complete.status("box", "CoffeeFreeBox"), "refuted");
    box.set("items", []);
    const empty = w.reason();
    assert.ok(isA(empty, "box", "TastingBox"));
    assert.ok(isA(empty, "box", "CoffeeFreeBox"));
    assert.equal(empty.status("box", "HasDrinkChoice"), "refuted");
    assert.ok(!isA(empty, "box", "HasNonCoffee"));
  });

  it("universal union supplies anonymous evidence and retracts", () => {
    const w = tastingWorld();
    const before = w.reason();
    assert.ok(isA(before, "sample", "Drink"));
    assert.ok(isA(before, "sample", "DrinkChoice"));
    assert.ok(!isA(before, "sample", "Tea"));
    assert.ok(!isA(before, "sample", "Coffee"));
    assert.equal(call(before, "gift", "brew_guide"), "抽出ガイド付き");
    w.get("sample").assertType("NoCoffee");
    const after = w.reason();
    assert.equal(call(after, "sample", "steep"), "茶葉を蒸らす");
    assert.equal(call(after, "gift", "alternative"), "コーヒー以外もあり");
    assert.ok(after.explainMethod("sample", "steep").includes("NoCoffee"));
    assert.ok(!w.factsToTurtle().includes(":sample a :Tea"));
    w.get("sample").retractType("NoCoffee");
    assert.ok(!responds(w.reason(), "sample", "steep"));
    assert.ok(responds(after, "sample", "steep"));
    assert.ok(!responds(before, "sample", "steep"));
    w.get("gift").retractType("TastingBox");
    assert.ok(!isA(w.reason(), "sample", "DrinkChoice"));
  });

  it("unregistered and unknown are not negative evidence", () => {
    const w = Menu.newWorld();
    const box = w.individual("box", { type: "Box" });
    box.set("items", ["unknown"]);
    box.closeProperty("items");
    assert.equal(w.reason().status("box", "TastingBox"), "unknown");
    w.individual("unknown");
    const snap = w.reason();
    assert.equal(snap.status("box", "TastingBox"), "unknown");
    assert.equal(snap.status("box", "HasNonCoffee"), "unknown");
    w.get("unknown").assertType("Coffee");
    assert.equal(w.reason().status("box", "HasNonCoffee"), "refuted");
    box.openProperty("items");
    assert.equal(w.reason().status("box", "HasNonCoffee"), "unknown");
    w.get("unknown").retractType("Coffee");
    w.get("unknown").assertType("Snack");
    assert.equal(w.reason().status("box", "TastingBox"), "refuted");
    box.assertType("TastingBox");
    inconsistent(w);
  });

  it("only remaining union witness is required after closure", () => {
    const w = Menu.newWorld();
    const box = w.individual("box", { type: "HasDrinkChoice" });
    box.set("items", ["cake", "x", "unknown"]);
    w.individual("cake", { type: "Snack" });
    w.individual("x");
    box.closeProperty("items");
    assert.ok(!isA(w.reason(), "x", "DrinkChoice"));
    w.individual("unknown");
    assert.ok(!isA(w.reason(), "x", "DrinkChoice"));
    w.get("unknown").assertType("Snack");
    const snap = w.reason();
    assert.ok(isA(snap, "x", "DrinkChoice"));
    assert.ok(!isA(snap, "x", "Coffee"));
    assert.ok(snap.explain("x", "DrinkChoice").includes(":cake"));
    box.openProperty("items");
    assert.ok(!isA(w.reason(), "x", "DrinkChoice"));
    w.get("x").assertType("Snack");
    box.closeProperty("items");
    inconsistent(w);
  });

  it("complement witness and named witness are forced only when unique", () => {
    const schema = define({ prefix: "urn:forced:" }, (s) => {
      s.concept("Box", (c) => {
        c.property("items", { multiple: true });
        c.subClassOf(someValuesFrom("items", { isA: complementOf("Coffee") }));
      });
      s.concept("NeedsTea", (c) => c.subClassOf(someValuesFrom("items", { isA: "Tea" })));
      s.concept("Tea", (c) => c.disjointWith("Coffee"));
      s.concept("Coffee");
    });
    const w = schema.newWorld();
    const box = w.individual("box", { type: "Box" });
    box.set("items", ["known", "sample"]);
    w.individual("known", { type: "Coffee" });
    w.individual("sample");
    assert.ok(!w.reason().disjointFrom("sample", "Coffee"));
    box.closeProperty("items");
    const snap = w.reason();
    assert.ok(snap.disjointFrom("sample", "Coffee"));
    box.assertType("NeedsTea");
    assert.ok(isA(w.reason(), "sample", "Tea"));
    box.openProperty("items");
    assert.ok(!isA(w.reason(), "sample", "Tea"));
  });

  it("unnamed union is reused without a named union class", () => {
    const schema = define({ prefix: "urn:anonymous:" }, (s) => {
      s.concept("OtherBox", (c) => c.equivalentTo(allValuesFrom("items", { isA: unionOf("A", "B", "C") })));
      s.concept("HasChoice", (c) => c.equivalentTo(someValuesFrom("items", { isA: unionOf("A", "B") })));
      s.concept("Selection", (c) => {
        c.property("items", { multiple: true });
        c.subClassOf(allValuesFrom("items", { isA: unionOf("Child", "B") }));
      });
      s.concept("Child", (c) => c.subClassOf("A"));
      s.concept("A", (c) => c.subClassOf("Base"));
      s.concept("B", (c) => c.subClassOf("Base"));
      s.concept("Base");
      s.concept("C");
    });
    const w = schema.newWorld();
    const other = w.individual("other");
    other.set("items", ["item"]);
    other.closeProperty("items");
    w.individual("item");
    w.individual("source", { type: "Selection" }).set("items", ["item"]);
    const snap = w.reason();
    assert.ok(isA(snap, "item", "Base"));
    assert.ok(isA(snap, "other", "OtherBox"));
    assert.ok(isA(snap, "other", "HasChoice"));
    assert.ok(snap.explain("other", "OtherBox").includes("Selection"));
    assert.ok(isA(snap, "source", "OtherBox"));
    assert.ok(snap.explain("source", "OtherBox").includes("Selection"));
    w.get("source").retractType("Selection");
    w.get("item").assertType("A");
    assert.ok(!isA(w.reason(), "source", "OtherBox"));
  });

  it("unnamed existence entails broader ranges and detects incompatible requirements", () => {
    const schema = define({ prefix: "urn:bounds:" }, (s) => {
      s.concept("Selection", (c) => {
        c.property("items", { multiple: true });
        c.subClassOf(someValuesFrom("items", { isA: unionOf("A", "B") }));
      });
      s.concept("HasBase", (c) => c.equivalentTo(someValuesFrom("items", { isA: "Base" })));
      s.concept("One", (c) => c.equivalentTo(minCardinality("items", 1, { isA: "Base" })));
      s.concept("NotC", (c) => c.equivalentTo(someValuesFrom("items", { isA: complementOf("C") })));
      s.concept("NoBase", (c) => c.subClassOf(maxCardinality("items", 0, { isA: "Base" })));
      s.concept("NoA", (c) => c.subClassOf(allValuesFrom("items", { notA: "A" })));
      s.concept("NoB", (c) => c.subClassOf(allValuesFrom("items", { isA: complementOf("B") })));
      s.concept("HasB", (c) => c.equivalentTo(someValuesFrom("items", { isA: "B" })));
      s.concept("OnlyC", (c) => c.subClassOf(allValuesFrom("items", { isA: "C" })));
      s.concept("A", (c) => c.subClassOf("Base"));
      s.concept("B", (c) => c.subClassOf("Base"));
      s.concept("Base", (c) => c.disjointWith("C"));
      s.concept("C");
    });
    let w = schema.newWorld();
    const item = w.individual("box", { type: "Selection" });
    const snap = w.reason();
    assert.deepEqual(values(snap, "box", "items"), []);
    assert.ok(isA(snap, "box", "HasBase"));
    assert.ok(isA(snap, "box", "One"));
    assert.ok(isA(snap, "box", "NotC"));
    for (const type of ["OnlyC", "NoBase"]) {
      item.assertType(type);
      inconsistent(w);
      item.retractType(type);
    }
    item.assertType("NoA");
    assert.ok(isA(w.reason(), "box", "HasB"));
    assert.ok(w.reason().explain("box", "HasB").includes("NoA"));
    item.assertType("NoB");
    inconsistent(w);
    w = schema.newWorld();
    w.individual("box", { type: ["NotC", "OnlyC"] });
    inconsistent(w);
  });

  it("existence and universal condition combine without creating individuals", () => {
    const w = Menu.newWorld();
    w.individual("a", { type: ["HasDrinkChoice", "CoffeeFreeBox"] });
    w.individual("b", { type: ["TastingBox", "HasNonCoffee"] });
    w.individual("c", { type: "TastingBox" });
    const snap = w.reason();
    assert.ok(isA(snap, "a", "HasNonCoffee"));
    assert.ok(isA(snap, "b", "HasDrinkChoice"));
    assert.ok(!isA(snap, "c", "HasDrinkChoice"));
    assert.ok(snap.explain("a", "HasNonCoffee").includes("CoffeeFreeBox"));
    assert.deepEqual([...snap.individuals.keys()], ["a", "b", "c"]);
  });

  it("aliases share anonymous choices and exclusions without choosing a branch", () => {
    const schema = define({ prefix: "urn:alias:" }, (s) => {
      s.concept("Box", (c) => {
        c.property("items", { multiple: true });
        c.subClassOf(someValuesFrom("items", { isA: complementOf("C") }));
        c.subClassOf(someValuesFrom("items", { isA: unionOf("A", "B") }));
      });
      s.concept("A");
      s.concept("B");
      s.concept("C");
    });
    const w = schema.newWorld();
    w.individual("x");
    w.individual("y");
    const box = w.individual("box", { type: "Box" });
    box.set("items", ["x", "y"]);
    box.closeProperty("items");
    w.assertSame("x", "y");
    const snap = w.reason();
    const rule = unionOf("A", "B");
    for (const id of ["x", "y"]) {
      assert.ok(snap.disjointFrom(id, "C"), id);
      assert.ok(rule.satisfied(snap, id), id);
    }
    w.retractSame("x", "y");
    assert.ok(!w.reason().disjointFrom("y", "C"));
    assert.ok(!rule.satisfied(w.reason(), "x"));
    assert.ok(rule.satisfied(snap, "x"));
  });

  it("turtle, validation and schema diff", () => {
    const ttl = Menu.toTurtle();
    assert.ok(ttl.includes("owl:someValuesFrom [ a owl:Class ; owl:unionOf ( :Coffee :Tea ) ]"));
    assert.ok(ttl.includes("owl:allValuesFrom [ a owl:Class ; owl:unionOf ( :Coffee :Tea ) ]"));
    assert.ok(ttl.includes("owl:someValuesFrom [ a owl:Class ; owl:complementOf :Coffee ]"));
    assert.ok(ttl.includes("owl:allValuesFrom [ a owl:Class ; owl:complementOf :Coffee ]"));
    const make = (mode: string, type: "object" | "string", ...names: string[]) =>
      define({ prefix: "urn:filler:" }, (s) => {
        s.concept("Box", (c) => {
          c.property("items", { type });
          const rule =
            mode === "old"
              ? allValuesFrom("items", { notA: names[0]! })
              : mode === "new"
                ? allValuesFrom("items", { isA: complementOf(names[0]!) })
                : mode === "deep"
                  ? someValuesFrom("items", { isA: someValuesFrom("items", { isA: "A" }) })
                  : mode === "some"
                    ? someValuesFrom("items", { isA: unionOf(...names) })
                    : allValuesFrom("items", { isA: unionOf(...names) });
          c.equivalentTo(rule);
        });
        s.concept("A");
        s.concept("B");
        s.concept("C");
      });
    assert.ok(make("old", "object", "A").diff(make("new", "object", "A")).directlyLoadable);
    assert.ok(make("deep", "object").toTurtle().includes("owl:someValuesFrom [ a owl:Restriction"));
    for (const mode of ["some", "all"]) {
      assert.throws(() => make(mode, "object", "A", "Missing"));
      assert.throws(() => make(mode, "string", "A", "B"));
      const schema = make(mode, "object", "A", "B");
      assert.ok(schema.diff(make(mode, "object", "B", "A")).directlyLoadable);
      assert.ok(!schema.diff(make(mode, "object", "A", "C")).directlyLoadable);
    }
  });
});
