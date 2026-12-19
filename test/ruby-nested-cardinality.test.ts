// Ruby 版 test/nested_cardinality_test.rb の移植。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allValuesFrom,
  complementOf,
  define,
  exactCardinality,
  hasValue,
  maxCardinality,
  minCardinality,
  someValuesFrom,
  unionOf,
  type Axiom,
} from "../src/index.ts";
import { Bundles as Cafe, bundlesWorld } from "./fixtures/demos.ts";
import { inconsistent, isA, responds, text, values } from "./helpers.ts";

describe("nested cardinality (ruby: nested_cardinality_test)", () => {
  it("counts need distinctness for minimum and an upper bound for exact", () => {
    const w = bundlesWorld();
    assert.ok(!responds(w.reason(), "order", "group_offer"));
    w.assertDifferent("tea", "coffee");
    const open = w.reason();
    assert.ok(responds(open, "order", "group_offer"));
    assert.ok(!responds(open, "order", "pair_offer"));
    w.get("combo").closeProperty("contents");
    const pair = w.reason();
    assert.ok(responds(pair, "order", "pair_offer"));
    assert.ok(!responds(pair, "order", "small_menu"));
    w.get("order").closeProperty("sets");
    const before = w.reason();
    assert.ok(responds(before, "order", "small_menu"));
    const proof = text(before.evidence("order", "PairOrder"));
    for (const term of [":tea", ":coffee", ":cake"]) assert.ok(proof.includes(term), term);
    w.retractDifferent("tea", "coffee");
    assert.ok(!responds(w.reason(), "order", "pair_offer"));
    w.assertSame("tea", "coffee");
    const after = w.reason();
    assert.equal(after.status("order", "PairOrder"), "refuted");
    assert.ok(responds(after, "order", "small_menu"));
    assert.ok(before.differentFrom("tea", "coffee"));
    assert.ok(responds(before, "order", "pair_offer"));
  });

  it("a unique possible set imposes both bounds without writing facts", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "PairOrder" });
    order.set("sets", ["a", "b"]);
    for (const id of ["a", "b"]) w.individual(id).closeProperty("contents");
    w.get("a").set("contents", ["x", "y"]);
    w.get("b").set("contents", ["z"]);
    for (const id of ["x", "y", "z"]) w.individual(id);
    assert.ok(!isA(w.reason(), "x", "Drink"));
    order.closeProperty("sets");
    const snap = w.reason();
    for (const id of ["x", "y"]) assert.ok(isA(snap, id, "Drink"), id);
    assert.ok(!isA(snap, "z", "Drink"));
    assert.ok(snap.differentFrom("x", "y"));
    assert.ok(isA(snap, "order", "SmallOrder"));
    assert.ok(isA(snap, "order", "GroupOrder"));
    assert.ok(snap.explain("x", "Drink").includes(":PairOrder"));
    assert.ok(snap.explain("x", "Drink").includes(":b"));
    assert.ok(text(snap.differenceEvidence("x", "y")).includes(":contents"));
    assert.ok(!w.factsToTurtle().includes(":x a :Drink"));
    w.assertSame("x", "y");
    inconsistent(w);
    order.openProperty("sets");
    w.retractSame("x", "y");
    assert.ok(!isA(w.reason(), "x", "Drink"));
    assert.ok(isA(snap, "x", "Drink"));
  });

  it("no anonymous value is created and aliases share bounds", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "PairOrder" });
    assert.ok(isA(w.reason(), "order", "GroupOrder"));
    assert.deepEqual([...w.reason().individuals.keys()], ["order"]);
    order.set("sets", ["a", "b"]);
    order.closeProperty("sets");
    w.individual("a");
    w.individual("b");
    w.individual("other", { type: "Order" }).set("sets", ["b"]);
    assert.ok(!isA(w.reason(), "other", "GroupOrder"));
    w.assertSame("a", "b");
    const snap = w.reason();
    assert.ok(isA(snap, "other", "PairOrder"));
    assert.ok(isA(snap, "other", "GroupOrder"));
    assert.equal(snap.individuals.size, 4);
    for (const id of ["a", "b"]) {
      assert.ok(isA(snap, id, "Bundle"), id);
      assert.deepEqual(values(snap, id, "contents"), []);
    }
    w.retractSame("a", "b");
    assert.ok(!isA(w.reason(), "a", "Bundle"));
    assert.ok(!isA(w.reason(), "other", "PairOrder"));
  });

  it("upper bound applies to each set without implying values", () => {
    const w = Cafe.newWorld();
    w.individual("order", { type: "SmallOrder" }).set("sets", ["a", "empty"]);
    w.individual("empty");
    w.individual("a").set("contents", ["x", "y", "z"]);
    w.individual("x", { type: "Drink" });
    w.individual("y", { type: "Drink" });
    w.individual("z");
    w.assertDifferent("x", "y");
    w.assertDifferent("x", "z");
    w.assertDifferent("y", "z");
    const snap = w.reason();
    assert.ok(!isA(snap, "empty", "Bundle"));
    assert.ok(snap.disjointFrom("z", "Drink"));
    assert.ok(text(snap.exclusionEvidence("z", "Drink")).includes("SmallOrder"));
    assert.ok(isA(snap, "order", "PairOrder"));
    w.get("z").assertType("Drink");
    inconsistent(w);
    w.get("order").retractType("SmallOrder");
    w.get("order").assertType("Order");
    assert.equal(w.reason().status("order", "SmallOrder"), "refuted");
    w.get("order").set("sets", []);
    w.get("order").closeProperty("sets");
    assert.ok(isA(w.reason(), "order", "SmallOrder"));
    assert.ok(!isA(w.reason(), "order", "PairOrder"));
  });

  // 未実装: 証人の候補（閉鎖した :sets の各値）ごとに場合分けし、どの場合でも成り立つ結論
  // （:y と :z の相異性、候補 :first がちょうど 2 杯になること）を導く推論が必要。
  it("closed candidates can prove exact without identifying the set", () => {
    const w = Cafe.newWorld();
    const order = w.individual("order", { type: "GroupOrder" });
    order.set("sets", ["second", "first"]);
    order.closeProperty("sets");
    for (const [id, contents] of [["first", ["y", "z"]], ["second", ["x", "y", "z"]]] as const) {
      const r = w.individual(id);
      r.set("contents", [...contents]);
      r.closeProperty("contents");
    }
    w.individual("x");
    w.individual("y", { type: "Drink" });
    w.individual("z", { type: "Drink" });
    w.assertDifferent("x", "z");
    const snap = w.reason();
    assert.ok(isA(snap, "order", "PairOrder"));
    assert.match(snap.explain("order", "PairOrder", { lang: "ja" }), /増分は高々 1 個/);
    assert.ok(!isA(snap, "x", "Drink"));
    assert.ok(!snap.differentFrom("y", "z"));
    w.get("second").set("contents", ["x", "y", "z", "extra"]);
    w.individual("extra");
    assert.ok(!isA(w.reason(), "order", "PairOrder"));
    w.get("second").set("contents", ["x", "y", "z"]);
    w.get("second").openProperty("contents");
    assert.ok(!isA(w.reason(), "order", "PairOrder"));
    w.get("second").closeProperty("contents");
    order.openProperty("sets");
    assert.ok(!isA(w.reason(), "order", "PairOrder"));
    order.assertType("SmallOrder");
    assert.ok(isA(w.reason(), "order", "PairOrder"));
  });

  it("one merges only matching values and retraction restores identity", () => {
    const schema = define({ prefix: "urn:single:" }, (s) => {
      s.concept("Single", (c) => {
        c.property("sets", { multiple: true });
        c.property("items", { multiple: true });
        c.subClassOf(allValuesFrom("sets", { isA: maxCardinality("items", 1, { isA: unionOf("A", "B") }) }));
      });
      s.concept("OnlyOne", (c) => c.equivalentTo(exactCardinality("items", 1, { isA: unionOf("B", "A") })));
      s.concept("A");
      s.concept("B");
    });
    const w = schema.newWorld();
    w.individual("order", { type: "Single" }).set("sets", ["set"]);
    w.individual("set").set("items", ["x", "y", "z"]);
    w.individual("x", { type: "A" });
    w.individual("y", { type: "B" });
    w.individual("z");
    const snap = w.reason();
    assert.ok(snap.sameAs("x", "y"));
    assert.ok(!snap.sameAs("x", "z"));
    assert.ok(isA(snap, "set", "OnlyOne"));
    assert.ok(text(snap.identityEvidence("x", "y")).includes(":Single"));
    w.assertDifferent("x", "y");
    inconsistent(w);
    w.get("order").retractType("Single");
    assert.ok(!w.reason().sameAs("x", "y"));
    assert.ok(snap.sameAs("x", "y"));
  });

  it("unqualified lower bound implies domain and distinctness but zero does not", () => {
    const schema = define({ prefix: "urn:count:" }, (s) => {
      s.concept("Box", (c) => c.property("items", { multiple: true, domain: "Box" }));
      s.concept("Order", (c) => {
        c.property("sets", { multiple: true });
        c.subClassOf(allValuesFrom("sets", { isA: minCardinality("items", 2) }));
      });
      s.concept("Pair", (c) => c.equivalentTo(exactCardinality("items", 2)));
      s.concept("Minimum", (c) => c.subClassOf(minCardinality("items", 1)));
      s.concept("Empty", (c) => c.subClassOf(exactCardinality("items", 0)));
      s.concept("Blank", (c) => c.equivalentTo(someValuesFrom("sets", { isA: exactCardinality("items", 0) })));
    });
    const w = schema.newWorld();
    w.individual("order", { type: "Order" }).set("sets", ["set"]);
    w.individual("set");
    w.individual("m", { type: "Minimum" });
    w.individual("empty", { type: "Empty" });
    w.individual("other").set("sets", ["empty"]);
    const open = w.reason();
    assert.ok(isA(open, "set", "Box"));
    assert.ok(isA(open, "m", "Box"));
    assert.ok(!isA(open, "empty", "Box"));
    assert.ok(isA(open, "other", "Blank"));
    assert.deepEqual(values(open, "set", "items"), []);
    assert.ok(!isA(open, "set", "Pair"));
    w.get("set").set("items", ["x", "y"]);
    w.get("set").closeProperty("items");
    const snap = w.reason();
    assert.ok(snap.differentFrom("x", "y"));
    assert.ok(isA(snap, "set", "Pair"));
    w.get("set").set("items", ["x", "x"]);
    inconsistent(w);
  });

  it("unidentified witness inherits only compatible bounds", () => {
    const schema = define({ prefix: "urn:scope:" }, (s) => {
      s.concept("Package", (c) => {
        c.property("sets");
        c.property("items", { multiple: true });
        c.property("main", { multiple: true, subPropertyOf: "items" });
        c.subClassOf(someValuesFrom("sets", { isA: exactCardinality("items", 2, { isA: "Drink" }) }));
      });
      s.concept("HasDrink", (c) =>
        c.equivalentTo(someValuesFrom("sets", { isA: someValuesFrom("items", { isA: "Drink" }) })),
      );
      s.concept("AtMost", (c) =>
        c.equivalentTo(someValuesFrom("sets", { isA: maxCardinality("main", 2, { isA: "Coffee" }) })),
      );
      s.concept("AtLeast", (c) =>
        c.equivalentTo(someValuesFrom("sets", { isA: minCardinality("main", 2, { isA: "Coffee" }) })),
      );
      s.concept("Total", (c) => c.equivalentTo(someValuesFrom("sets", { isA: minCardinality("items", 2) })));
      s.concept("Limited", (c) => c.equivalentTo(someValuesFrom("sets", { isA: maxCardinality("items", 2) })));
      s.concept("Forbidden", (c) => c.subClassOf(allValuesFrom("sets", { isA: maxCardinality("items", 1) })));
      s.concept("Coffee", (c) => c.subClassOf("Drink"));
      s.concept("Drink");
    });
    const w = schema.newWorld();
    w.individual("order", { type: "Package" });
    const snap = w.reason();
    assert.ok(isA(snap, "order", "HasDrink"));
    assert.ok(isA(snap, "order", "AtMost"));
    assert.ok(isA(snap, "order", "Total"));
    assert.ok(!isA(snap, "order", "AtLeast"));
    assert.ok(!isA(snap, "order", "Limited"));
    assert.deepEqual(values(snap, "order", "sets"), []);
    w.get("order").assertType("Forbidden");
    inconsistent(w);
  });

  it("a circular disjointness argument does not prove its own premise", () => {
    const schema = define({ prefix: "urn:cycle:" }, (s) => {
      s.concept("Box", (c) => {
        c.property("links", { multiple: true });
        c.property("items", { multiple: true });
        c.subClassOf(allValuesFrom("links", { isA: maxCardinality("items", 1) }));
      });
      s.concept("Large", (c) => c.equivalentTo(minCardinality("items", 2)));
    });
    const w = schema.newWorld();
    w.individual("x", { type: "Box" });
    w.individual("y").set("links", ["v"]);
    w.individual("v").set("items", ["x", "y"]);
    const snap = w.reason();
    assert.ok(!snap.differentFrom("x", "y"));
    assert.ok(!isA(snap, "v", "Large"));
    w.assertDifferent("x", "y");
    assert.ok(isA(w.reason(), "v", "Large"));
    assert.ok(!snap.differentFrom("x", "y"));
  });

  it("late leaf types and differences reach a mixed path", () => {
    const schema = define({ prefix: "urn:late:" }, (s) => {
      s.concept("Matched", (c) => {
        c.property("sets");
        c.property("boxes");
        c.property("items", { multiple: true });
        c.property("source");
        c.property("flag", { type: "integer" });
        c.equivalentTo(
          someValuesFrom("sets", {
            isA: allValuesFrom("boxes", { isA: minCardinality("items", 2, { isA: complementOf("Snack") }) }),
          }),
        );
      });
      s.concept("CaffeineFree", (c) => c.subClassOf(allValuesFrom("source", { notA: "Coffee" })));
      s.concept("Coffee", (c) => c.equivalentTo(hasValue("flag", 1)));
      s.concept("Drink", (c) => c.disjointWith("Snack"));
      s.concept("Snack");
    });
    for (const ids of [
      ["order", "set", "box", "a", "b", "bean"],
      ["bean", "b", "a", "box", "set", "order"],
    ]) {
      const w = schema.newWorld();
      for (const id of ids) w.individual(id);
      w.get("order").set("sets", "set");
      w.get("set").set("boxes", "box");
      w.get("set").closeProperty("boxes");
      w.get("box").set("items", ["a", "b"]);
      w.get("a").assertType("Drink");
      w.get("a").assertType("CaffeineFree");
      w.get("b").assertType("Drink");
      w.get("b").set("source", "bean");
      w.get("bean").set("flag", 1);
      const snap = w.reason();
      assert.ok(isA(snap, "order", "Matched"), ids.join(","));
      assert.ok(snap.explain("order", "Matched").includes(":bean"));
      w.get("bean").set("flag", 0);
      assert.ok(!isA(w.reason(), "order", "Matched"));
    }
  });

  it("validation, structural keys and turtle", () => {
    type Kind = (prop: string, count: number, options: { isA: string }) => Axiom;
    const build = (kind: Kind, prop: string, count: number, target: string) =>
      define({ prefix: "urn:definition:" }, (s) => {
        s.concept("Order", (c) => {
          c.property("sets");
          c.property("items", { multiple: true });
          c.property("price", { type: "integer" });
          c.equivalentTo(someValuesFrom("sets", { isA: kind(prop, count, { isA: target }) }));
        });
        s.concept("Drink");
      });
    const base = build(exactCardinality, "items", 2, "Drink");
    assert.ok(base.diff(build(exactCardinality, "items", 2, "Drink")).directlyLoadable);
    assert.ok(
      base.toTurtle().includes(
        'owl:someValuesFrom [ a owl:Restriction ; owl:onProperty :items ; owl:qualifiedCardinality "2"^^xsd:nonNegativeInteger ; owl:onClass :Drink ]',
      ),
    );
    assert.ok(
      Cafe.toTurtle().includes(
        'owl:allValuesFrom [ a owl:Restriction ; owl:onProperty :contents ; owl:maxQualifiedCardinality "2"',
      ),
    );
    assert.ok(Cafe.toTurtle().includes('owl:minQualifiedCardinality "2"'));
    for (const kind of [minCardinality, maxCardinality, exactCardinality]) {
      assert.ok(!base.diff(build(kind, "items", 3, "Drink")).directlyLoadable);
      for (const [prop, count, target] of [
        ["missing", 2, "Drink"],
        ["price", 2, "Drink"],
        ["items", 2, "Unknown"],
        ["items", -1, "Drink"],
      ] as const) {
        assert.throws(() => build(kind, prop, count, target));
      }
    }
  });
});
