// Ruby 版 test/menu_bounds_test.rb と test/expression_cardinality_test.rb の移植。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allValuesFrom,
  complementOf,
  define,
  exactCardinality,
  maxCardinality,
  minCardinality,
  someValuesFrom,
  unionOf,
  type World,
} from "../src/index.ts";
import { Flights, MenuBounds as Menu, flightsWorld } from "./fixtures/demos.ts";
import { call, conflictText, inconsistent, isA, responds, text, values } from "./helpers.ts";

function order(types: string[], item?: string): World {
  const w = Menu.newWorld();
  w.individual("x", { type: item ? [item] : [] });
  w.individual("order", { type: types }).set("items", ["x"]);
  return w;
}

describe("menu bounds (ruby: menu_bounds_test)", () => {
  it("full count entails a universal and retracts the method", () => {
    const w = order(["TwoDrinks", "MaxTwo"]);
    const before = w.reason();
    assert.equal(before.status("order", "OnlyDrinks"), "entailed");
    assert.equal(before.status("order", "NoCakes"), "entailed");
    assert.equal(before.status("order", "OnlyMenu"), "entailed");
    assert.equal(call(before, "x", "serve"), "pour");
    assert.ok(!w.factsToTurtle().includes(":x a :Drink"));
    w.get("order").retractType("MaxTwo");
    const after = w.reason({ previous: before });
    assert.equal(after.status("x", "Drink"), "unknown");
    assert.equal(after.status("order", "OnlyDrinks"), "unknown");
    assert.ok(!responds(after, "x", "serve"));
    assert.equal(call(before, "x", "serve"), "pour");
  });

  it("full count conflicts with a known cake", () => {
    const t = conflictText(inconsistent(order(["TwoDrinks", "MaxTwo"], "Cake")));
    assert.ok(t.includes(":TwoDrinks"));
    assert.ok(t.includes("Cake"));
  });

  it("remaining room limits disjoint values without asserting existence", () => {
    const s = order(["TwoDrinks", "MaxThree"]).reason();
    assert.equal(s.status("order", "LimitedCake"), "entailed");
    assert.equal(s.status("order", "OnlyDrinks"), "unknown");
    assert.equal(s.status("x", "Drink"), "unknown");
    assert.equal(s.status("x", "Cake"), "unknown");
    assert.equal(order(["TwoDrinks"]).reason().status("order", "LimitedCake"), "unknown");
  });

  it("lower bound needs the covering union", () => {
    const w = order(["MinThree", "OneCake"]);
    assert.equal(w.reason().status("order", "Pair"), "unknown");
    w.get("order").assertType("MenuOnly");
    const s = w.reason();
    assert.equal(s.status("order", "Pair"), "entailed");
    assert.equal(s.status("x", "Drink"), "unknown");
    assert.equal(s.status("x", "Cake"), "unknown");
  });

  it("insufficient capacity for union", () => {
    inconsistent(order(["MenuOnly", "MinThree", "OneCake", "OneDrink"]));
  });

  it("disjoint groups fill the total without choosing a branch", () => {
    const w = order(["TwoDrinks", "WithCake", "MaxThree"]);
    const s = w.reason();
    assert.equal(s.status("order", "OnlyMenu"), "entailed");
    assert.equal(s.status("order", "LimitedCake"), "entailed");
    assert.equal(s.status("x", "Drink"), "unknown");
    assert.equal(s.status("x", "Cake"), "unknown");
    assert.equal(s.status("x", "Cup"), "refuted");
    w.assertNotType("x", "Drink");
    assert.equal(w.reason().status("x", "Cake"), "entailed");
  });

  it("disjoint groups leave no room for a cup", () => {
    inconsistent(order(["TwoDrinks", "WithCake", "MaxThree"], "Cup"));
  });

  it("known member completes an anonymous count and preserves sources", () => {
    const w = Menu.newWorld();
    for (const key of ["stock", "policy"]) w.source(key, { name: key });
    w.individual("x").assertType("Cake", { source: "stock" });
    const o = w.individual("order", { type: "TwoDrinks" });
    o.assertType("MaxThree", { source: "policy" });
    o.set("items", ["x"]);
    const s = w.reason();
    assert.equal(s.status("order", "OnlyMenu"), "entailed");
    assert.deepEqual([...s.evidence("order", "OnlyMenu").sources].sort(), ["policy", "stock"]);
    assert.equal(order(["TwoDrinks", "MaxThree"], "Cup").reason().status("order", "NoCakes"), "entailed");
  });

  it("named values need distinctness to fill an open property", () => {
    const w = order(["MaxTwo"], "Drink");
    w.individual("y", { type: "Drink" });
    w.get("order").set("items", ["x", "y"]);
    assert.equal(w.reason().status("order", "OnlyDrinks"), "unknown");
    w.assertDifferent("x", "y");
    assert.equal(w.reason().status("order", "OnlyDrinks"), "entailed");
    w.retractDifferent("x", "y");
    w.assertSame("x", "y");
    assert.equal(w.reason().status("order", "OnlyDrinks"), "unknown");
  });

  it("capacity refutes only the universal until it is required", () => {
    const s = order(["MinThree", "OneCake", "OneDrink"]).reason();
    assert.equal(s.status("order", "OnlyMenu"), "refuted");
    assert.equal(s.status("order", "OnlyDrinks"), "refuted");
    assert.equal(s.status("order", "NoCakes"), "unknown");
  });

  it("schema and individuals share bounds across the property hierarchy", () => {
    const schema = define({ prefix: "urn:bounds:" }, (s) => {
      s.concept("AllDrinks", (c) => c.equivalentTo(allValuesFrom("items", { isA: "Drink" })));
      s.concept("Limited", (c) => c.equivalentTo(maxCardinality("items", 1, { isA: "Cake" })));
      s.concept("Pair", (c) => c.equivalentTo(minCardinality("main", 2, { isA: "Drink" })));
      s.concept("SetMenu", (c) => {
        c.subClassOf(minCardinality("main", 3));
        c.subClassOf(allValuesFrom("items", { isA: unionOf("Cake", "Drink", "Cup") }));
        c.subClassOf(maxCardinality("items", 1, { isA: "Cake" }));
        c.subClassOf(maxCardinality("items", 0, { isA: "Cup" }));
      });
      s.concept("Full", (c) => {
        c.subClassOf(minCardinality("main", 2, { isA: "Drink" }));
        c.subClassOf(maxCardinality("items", 2));
      });
      s.concept("Partial", (c) => {
        c.subClassOf(maxCardinality("items", 3));
        c.subClassOf(minCardinality("main", 2, { isA: "Drink" }));
      });
      s.concept("Impossible", (c) => {
        c.subClassOf("SetMenu");
        c.subClassOf(maxCardinality("main", 1, { isA: "Drink" }));
      });
      s.concept("Drink", (c) => c.disjointWith("Cake"));
      s.concept("Cake");
      s.concept("Cup");
      s.concept("Order", (c) => {
        c.property("items");
        c.property("main", { subPropertyOf: "items" });
      });
    });
    assert.equal(schema.subsumption("Full", "AllDrinks"), "entailed");
    assert.equal(schema.subsumption("Partial", "Limited"), "entailed");
    assert.equal(schema.subsumption("SetMenu", "Pair"), "entailed");
    assert.ok(schema.unsatisfiableConcepts().includes("Impossible"));
    const w = schema.newWorld();
    w.individual("o", { type: "Full" }).set("items", ["x"]);
    w.individual("x");
    assert.equal(w.reason().status("x", "Drink"), "entailed");
  });

  it("overlapping groups do not force a union or a residual limit", () => {
    const schema = define({ prefix: "urn:overlap:" }, (s) => {
      s.concept("Drink");
      s.concept("Hot");
      s.concept("Order", (c) => {
        c.property("items");
        c.subClassOf(minCardinality("items", 2, { isA: "Drink" }));
        c.subClassOf(someValuesFrom("items", { isA: "Hot" }));
        c.subClassOf(maxCardinality("items", 3));
      });
      s.concept("Limited", (c) => c.equivalentTo(maxCardinality("items", 1, { isA: "Hot" })));
      s.concept("Covered", (c) => c.equivalentTo(allValuesFrom("items", { isA: unionOf("Drink", "Hot") })));
    });
    const w = schema.newWorld();
    w.individual("o", { type: "Order" });
    const s = w.reason();
    assert.equal(s.status("o", "Limited"), "unknown");
    assert.equal(s.status("o", "Covered"), "unknown");
  });

  it("independent partitions both hold in either order", () => {
    const schema = define({ prefix: "urn:groups:" }, (s) => {
      s.concept("Drink", (c) => c.disjointWith("Cake"));
      s.concept("Cake");
      s.concept("Hot", (c) => c.disjointWith("Cold"));
      s.concept("Cold");
      s.concept("Order", (c) => {
        c.property("items");
        c.subClassOf(exactCardinality("items", 2));
      });
      s.concept("Menu", (c) => {
        c.subClassOf(someValuesFrom("items", { isA: "Drink" }));
        c.subClassOf(someValuesFrom("items", { isA: "Cake" }));
      });
      s.concept("Temperatures", (c) => {
        c.subClassOf(someValuesFrom("items", { isA: "Hot" }));
        c.subClassOf(someValuesFrom("items", { isA: "Cold" }));
      });
      s.concept("OnlyMenu", (c) => c.equivalentTo(allValuesFrom("items", { isA: unionOf("Drink", "Cake") })));
      s.concept("OnlyMeasured", (c) => c.equivalentTo(allValuesFrom("items", { isA: unionOf("Cold", "Hot") })));
    });
    for (const types of [["Order", "Menu", "Temperatures"], ["Temperatures", "Menu", "Order"]]) {
      const w = schema.newWorld();
      w.individual("o", { type: types });
      const snapshot = w.reason();
      assert.equal(snapshot.status("o", "OnlyMenu"), "entailed");
      assert.equal(snapshot.status("o", "OnlyMeasured"), "entailed");
      assert.deepEqual(values(snapshot, "o", "items"), []);
    }
  });
});

describe("expression cardinality (ruby: expression_cardinality_test)", () => {
  it("overlapping members count once and unknown is retained in the upper bound", () => {
    const world = flightsWorld();
    const tray = world.get("tray");
    tray.set("items", ["coffee", "blend", "blend", "cake"]);
    const before = world.reason();
    assert.equal(call(before, "tray", "pair_discount"), "コーヒー・紅茶の2杯割引");
    assert.equal(call(before, "tray", "share_card"), "菓子以外が2点以上");
    world.get("cake").retractType("Sweet");
    const after = world.reason();
    assert.ok(isA(after, "tray", "TwoOrMoreBrews"));
    assert.ok(responds(after, "tray", "share_card"));
    assert.ok(!responds(after, "tray", "pair_discount"));
    assert.ok(responds(before, "tray", "pair_discount"));
    tray.set("items", ["blend", "blend"]);
    assert.equal(world.reason().status("tray", "BrewPair"), "refuted");
  });

  it("unregistered values, aliases and open world", () => {
    const w = flightsWorld();
    const tray = w.get("tray");
    tray.openProperty("items");
    assert.ok(isA(w.reason(), "tray", "TwoOrMoreBrews"));
    assert.ok(!isA(w.reason(), "tray", "BrewPair"));
    tray.set("items", ["coffee", "blend", "other"]);
    tray.closeProperty("items");
    assert.ok(!isA(w.reason(), "tray", "BrewPair"));
    w.assertSame("other", "coffee");
    assert.ok(isA(w.reason(), "tray", "BrewPair"));
    w.retractDifferent("coffee", "blend");
    assert.ok(!isA(w.reason(), "tray", "TwoOrMoreBrews"));
    w.assertSame("coffee", "blend");
    assert.equal(w.reason().status("tray", "TwoOrMoreBrews"), "refuted");
  });

  it("required union on closed candidates proves difference, not a branch", () => {
    const w = Flights.newWorld();
    const tray = w.individual("tray", { type: "BrewPair" });
    tray.set("items", ["a", "b", "cake"]);
    w.individual("a");
    w.individual("b");
    w.individual("cake", { type: "Sweet" });
    assert.ok(!isA(w.reason(), "a", "Drink"));
    tray.closeProperty("items");
    const snap = w.reason();
    assert.ok(isA(snap, "a", "Drink"));
    assert.ok(!isA(snap, "a", "Coffee"));
    assert.ok(!isA(snap, "a", "Tea"));
    assert.ok(snap.differentFrom("a", "b"));
    assert.equal(snap.differentPairs.size, 0);
    assert.ok(!w.factsToTurtle().includes("owl:differentFrom"));
    w.assertSame("a", "b");
    inconsistent(w);
  });

  it("saturated union excludes every branch or merges known members", () => {
    const w = Flights.newWorld();
    w.individual("tray", { type: "SingleBrew" }).set("items", ["a", "b", "c"]);
    w.individual("a", { type: "Coffee" });
    w.individual("b", { type: "Tea" });
    w.individual("c");
    const snap = w.reason();
    assert.ok(snap.sameAs("a", "b"));
    assert.ok(!snap.sameAs("a", "c"));
    assert.ok(!snap.disjointFrom("c", "Tea"));
    w.assertDifferent("a", "c");
    const after = w.reason();
    assert.ok(after.disjointFrom("c", "Coffee"));
    assert.ok(after.disjointFrom("c", "Tea"));
    assert.ok(!after.disjointFrom("c", "Drink"));
    w.get("c").assertType("Coffee");
    inconsistent(w);
  });

  it("complement requires exclusion and can force positive membership", () => {
    const schema = define({ prefix: "urn:outside:" }, (s) => {
      s.concept("Tray", (c) => c.property("items", { multiple: true }));
      s.concept("A");
      s.concept("Child", (c) => c.subClassOf("A"));
      s.concept("NotA", (c) => c.equivalentTo(complementOf("A")));
      s.concept("One", (c) => c.equivalentTo(exactCardinality("items", 1, { isA: complementOf("A") })));
      s.concept("None", (c) => c.equivalentTo(maxCardinality("items", 0, { isA: complementOf("A") })));
    });
    const w = schema.newWorld();
    const tray = w.individual("tray", { type: "Tray" });
    tray.set("items", ["x", "child"]);
    tray.closeProperty("items");
    w.individual("x");
    w.individual("child", { type: "Child" });
    let snap = w.reason();
    assert.ok(!isA(snap, "tray", "One"));
    assert.ok(!isA(snap, "tray", "None"));
    tray.assertType("One");
    const forced = w.reason();
    assert.ok(forced.disjointFrom("x", "A"));
    assert.ok(isA(forced, "x", "NotA"));
    tray.retractType("One");
    tray.assertType("None");
    tray.openProperty("items");
    snap = w.reason();
    assert.ok(isA(snap, "x", "A"));
    assert.ok(!isA(snap, "x", "NotA"));
    w.get("x").assertType("NotA");
    inconsistent(w);
  });

  it("unknown is not counted or merged by an upper bound on a complement", () => {
    const schema = define({ prefix: "urn:cap:" }, (s) => {
      s.concept("Tray", (c) => {
        c.property("items", { multiple: true });
        c.subClassOf(maxCardinality("items", 1, { isA: complementOf("Sweet") }));
      });
      s.concept("Drink", (c) => c.disjointWith("Sweet"));
      s.concept("Sweet");
    });
    const w = schema.newWorld();
    w.individual("tray", { type: "Tray" }).set("items", ["a", "b", "x"]);
    w.individual("a", { type: "Drink" });
    w.individual("b", { type: "Drink" });
    w.individual("x");
    const snap = w.reason();
    assert.ok(snap.sameAs("a", "b"));
    assert.ok(!snap.sameAs("a", "x"));
    assert.ok(!isA(snap, "x", "Sweet"));
    w.assertDifferent("a", "x");
    assert.ok(isA(w.reason(), "x", "Sweet"));
  });

  it("universal and anonymous minimum proofs narrow without inventing ids", () => {
    const schema = define({ prefix: "urn:narrow:" }, (s) => {
      s.concept("Tray", (c) => {
        c.property("items", { multiple: true });
        c.property("main", { multiple: true, subPropertyOf: "items" });
      });
      s.concept("Flight", (c) => c.subClassOf(minCardinality("main", 2, { isA: unionOf("A", "B") })));
      s.concept("NoB", (c) => c.subClassOf(maxCardinality("items", 0, { isA: "B" })));
      s.concept("PairA", (c) => c.equivalentTo(minCardinality("items", 2, { isA: "A" })));
      s.concept("HasA", (c) => c.equivalentTo(someValuesFrom("items", { isA: "A" })));
      s.concept("AtLeastTwo", (c) => c.subClassOf(minCardinality("main", 2)));
      s.concept("OnlyAB", (c) => c.subClassOf(allValuesFrom("items", { isA: unionOf("A", "B") })));
      s.concept("TwoAB", (c) => c.equivalentTo(minCardinality("items", 2, { isA: unionOf("B", "A") })));
      s.concept("TwoOutside", (c) => c.equivalentTo(minCardinality("items", 2, { isA: complementOf("C") })));
      s.concept("A", (c) => c.disjointWith("C"));
      s.concept("B", (c) => c.disjointWith("C"));
      s.concept("C");
    });
    const w = schema.newWorld();
    w.individual("x", { type: ["Tray", "Flight"] });
    w.individual("y", { type: ["Tray", "AtLeastTwo", "OnlyAB"] });
    let snap = w.reason();
    assert.ok(isA(snap, "x", "TwoAB"));
    assert.ok(isA(snap, "y", "TwoAB"));
    assert.ok(isA(snap, "x", "TwoOutside"));
    assert.ok(!isA(snap, "x", "PairA"));
    assert.ok(!isA(snap, "x", "HasA"));
    w.get("x").assertType("NoB");
    snap = w.reason();
    assert.ok(isA(snap, "x", "PairA"));
    assert.ok(isA(snap, "x", "HasA"));
    assert.ok(text(snap.evidence("x", "PairA")).includes("NoB"));
    assert.deepEqual(values(snap, "x", "items"), []);
    assert.deepEqual([...snap.individuals.keys()], ["x", "y"]);
  });

  it("branch upper bounds can be added even if the branches overlap", () => {
    const schema = define({ prefix: "urn:limits:" }, (s) => {
      s.concept("Limits", (c) => {
        c.property("items");
        c.subClassOf(maxCardinality("items", 2, { isA: "A" }));
        c.subClassOf(maxCardinality("items", 1, { isA: "A" }));
        c.subClassOf(maxCardinality("items", 1, { isA: "B" }));
      });
      s.concept("AtMostTwo", (c) => c.equivalentTo(maxCardinality("items", 2, { isA: unionOf("A", "B") })));
      s.concept("Three", (c) => c.subClassOf(minCardinality("items", 3, { isA: unionOf("A", "B") })));
      s.concept("NeedBoth", (c) => {
        c.subClassOf(minCardinality("items", 1, { isA: "A" }));
        c.subClassOf(minCardinality("items", 1, { isA: "B" }));
      });
      s.concept("Two", (c) => c.equivalentTo(minCardinality("items", 2, { isA: unionOf("A", "B") })));
      s.concept("A");
      s.concept("B");
    });
    const w = schema.newWorld();
    const item = w.individual("x", { type: ["Limits", "NeedBoth"] });
    const snap = w.reason();
    assert.ok(isA(snap, "x", "AtMostTwo"));
    assert.ok(!isA(snap, "x", "Two"));
    item.assertType("Three");
    inconsistent(w);
  });

  it("turtle and validation of qualified expressions", () => {
    const build = (method: "min" | "max" | "exact", names: string[], type: "object" | "string" = "object") =>
      define({ prefix: "urn:card:" }, (s) => {
        s.concept("Box", (c) => {
          c.property("items", { type });
          const expr = names.length === 1 ? complementOf(names[0]!) : unionOf(...names);
          const rule =
            method === "min"
              ? minCardinality("items", 2, { isA: expr })
              : method === "max"
                ? maxCardinality("items", 2, { isA: expr })
                : exactCardinality("items", 2, { isA: expr });
          c.equivalentTo(rule);
        });
        s.concept("A");
        s.concept("B");
        s.concept("C");
      });
    const predicates = { min: "minQualifiedCardinality", max: "maxQualifiedCardinality", exact: "qualifiedCardinality" } as const;
    for (const method of ["min", "max", "exact"] as const) {
      const base = build(method, ["A", "B"]);
      assert.ok(
        base.toTurtle().includes(
          `owl:${predicates[method]} "2"^^xsd:nonNegativeInteger ; owl:onClass [ a owl:Class ; owl:unionOf ( :A :B ) ]`,
        ),
      );
      assert.ok(build(method, ["A"]).toTurtle().includes("owl:onClass [ a owl:Class ; owl:complementOf :A ]"));
      assert.ok(base.diff(build(method, ["B", "A", "A"])).directlyLoadable);
      assert.throws(() => build(method, ["A", "Missing"]));
      assert.throws(() => build(method, ["Missing"]));
      assert.throws(() => build(method, ["A", "B"], "string"));
    }
  });
});
