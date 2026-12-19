// Ruby 版 test/property_bounds_test.rb と test/qualified_property_bounds_test.rb の移植。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allValuesFrom,
  define,
  exactCardinality,
  hasValue,
  maxCardinality,
  minCardinality,
  someValuesFrom,
  type World,
} from "../src/index.ts";
import { DrinkOffer, GiftSet } from "./fixtures/demos.ts";
import { call, inconsistent, isA, responds, text, values } from "./helpers.ts";

function giftOrder(types: string[], item = false): World {
  const w = GiftSet.newWorld();
  w.individual("x");
  const o = w.individual("order", { type: ["Order", ...types] });
  if (item) o.set("items", ["x"]);
  return w;
}

describe("property bounds (ruby: property_bounds_test)", () => {
  it("disjoint lower bounds add without creating witnesses", () => {
    const s = giftOrder(["TwoPaid", "OneGift"]).reason();
    assert.equal(s.status("order", "Large"), "entailed");
    assert.deepEqual(values(s, "order", "items"), []);
    assert.equal(giftOrder(["TwoPaid", "OneFeatured"]).reason().status("order", "Large"), "unknown");
  });

  it("combined minimum exceeds total", () => {
    inconsistent(giftOrder(["TwoPaid", "OneGift", "MaxTwo"]));
  });

  it("remaining room does not force existence or membership", () => {
    assert.equal(giftOrder(["TwoPaid", "MaxThree"]).reason().status("order", "LimitedGift"), "entailed");
    const s = giftOrder(["TwoPaid", "MaxThree"], true).reason();
    assert.equal(s.status("order", "LimitedGift"), "entailed");
    assert.equal(s.status("order", "NoGifts"), "unknown");
    assert.equal(s.classifyValue("order", "paid_items", "x"), "unknown");
    assert.equal(s.classifyValue("order", "gifts", "x"), "unknown");
  });

  it("filled total implies the edge and excludes gifts", () => {
    const w = giftOrder(["TwoPaid", "MaxTwo"], true);
    const s = w.reason();
    assert.equal(s.classifyValue("order", "paid_items", "x"), "entailed");
    assert.equal(s.classifyValue("order", "gifts", "x"), "refuted");
    assert.equal(s.status("order", "NoGifts"), "entailed");
    assert.equal(s.status("order", "LimitedGift"), "entailed");
    assert.equal(s.classifyValue("order", "featured", "x"), "unknown");
    w.assertNot("order", "paid_items", "x");
    inconsistent(w);
  });

  it("full partition needs denial to identify a gift", () => {
    const w = giftOrder(["TwoPaid", "OneGift", "MaxThree"], true);
    assert.equal(w.reason().classifyValue("order", "gifts", "x"), "unknown");
    w.assertNot("order", "paid_items", "x");
    const before = w.reason();
    assert.equal(before.classifyValue("order", "gifts", "x"), "entailed");
    assert.equal(before.status("order", "LimitedGift"), "entailed");
    w.retractNot("order", "paid_items", "x");
    const after = w.reason({ previous: before });
    assert.equal(after.classifyValue("order", "gifts", "x"), "unknown");
    assert.deepEqual(values(before, "order", "gifts"), ["x"]);
  });

  it("range without a named target", () => {
    const s = giftOrder(["TwoDrinks"]).reason();
    assert.equal(s.status("order", "Pair"), "entailed");
    assert.equal(s.status("order", "AllDrinks"), "unknown");
    assert.deepEqual(values(s, "order", "drinks"), []);
  });

  it("range and full parent assign behavior until a limit is removed", () => {
    const w = giftOrder(["TwoDrinks", "MaxTwo"], true);
    const before = w.reason();
    assert.equal(before.status("order", "AllDrinks"), "entailed");
    assert.equal(before.classifyValue("order", "drinks", "x"), "entailed");
    assert.equal(call(before, "x", "serve"), "pour");
    w.get("order").retractType("MaxTwo");
    const after = w.reason({ previous: before });
    assert.ok(!responds(after, "x", "serve"));
    assert.equal(after.status("x", "Drink"), "unknown");
    assert.equal(call(before, "x", "serve"), "pour");
  });

  it("cake cannot fill a drink slot", () => {
    const w = giftOrder(["TwoDrinks", "MaxTwo"], true);
    w.get("x").assertType("Cake");
    inconsistent(w);
  });

  it("range rules out a candidate without a limit", () => {
    const w = giftOrder(["TwoDrinks"], true);
    w.get("x").assertType("Cake");
    const s = w.reason();
    assert.equal(s.classifyValue("order", "drinks", "x"), "refuted");
    assert.equal(s.negativeEvidence("order", "drinks", "x")!.kind, "range_refutation");
    assert.equal(s.status("order", "Large"), "entailed");
    assert.equal(s.status("order", "AllDrinks"), "refuted");
  });

  it("remaining place requires proof of difference", () => {
    const w = giftOrder(["TwoSpecials", "ExactlyThree"]);
    w.individual("y");
    w.get("order").set("items", ["x", "y"]);
    w.assertNot("order", "paid_items", "x");
    assert.equal(w.reason().classifyValue("order", "specials", "y"), "unknown");
    w.assertDifferent("x", "y");
    const s = w.reason();
    assert.equal(s.classifyValue("order", "specials", "y"), "entailed");
    assert.equal(s.classifyValue("order", "paid_items", "y"), "entailed");
    assert.equal(s.classifyValue("order", "gifts", "x"), "unknown");
    assert.equal(s.status("order", "LimitedGift"), "entailed");
  });

  it("observed lower bound counts distinct targets only", () => {
    let w = giftOrder(["MaxThree"]);
    w.individual("y");
    w.get("order").set("paid_items", ["x", "y"]);
    assert.equal(w.reason().status("order", "LimitedGift"), "unknown");
    w.assertDifferent("x", "y");
    assert.equal(w.reason().status("order", "LimitedGift"), "entailed");

    w = giftOrder(["MaxThree"]);
    w.individual("y");
    w.get("order").set("paid_items", ["x", "y"]);
    w.assertSame("x", "y");
    assert.equal(w.reason().status("order", "LimitedGift"), "unknown");
  });

  it("closed parent and denied alias", () => {
    const w = giftOrder(["TwoPaid", "OneGift"]);
    for (const id of ["alias_x", "y", "z"]) w.individual(id);
    w.assertSame("x", "alias_x");
    w.get("order").set("items", ["x", "alias_x", "y", "z"]);
    w.get("order").closeProperty("items");
    w.assertNot("order", "paid_items", "alias_x");
    const s = w.reason();
    assert.equal(s.classifyValue("order", "gifts", "x"), "entailed");
    assert.equal(s.status("order", "LimitedGift"), "entailed");
    assert.equal(s.classifyValue("order", "paid_items", "y"), "entailed");
    w.assertNot("order", "gifts", "x");
    inconsistent(w);
  });

  it("overlapping branches and repeated requirements are not double counted", () => {
    const schema = define({ prefix: "urn:overlap:" }, (s) => {
      s.concept("SetMenu", (c) => {
        c.subClassOf(minCardinality("a", 1));
        c.subClassOf(minCardinality("a", 2));
        c.subClassOf(minCardinality("b", 1));
        c.subClassOf(minCardinality("c", 2));
      });
      s.concept("Three", (c) => c.equivalentTo(minCardinality("items", 3)));
      s.concept("Four", (c) => c.equivalentTo(minCardinality("items", 4)));
      s.concept("Menu", (c) => {
        c.property("a", { subPropertyOf: "items", disjointWith: "b" });
        c.property("b", { subPropertyOf: "items" });
        c.property("c", { subPropertyOf: "items", disjointWith: "b" });
        c.property("items");
      });
    });
    assert.equal(schema.subsumption("SetMenu", "Three"), "entailed");
    const w = schema.newWorld();
    w.individual("o", { type: "SetMenu" });
    const s = w.reason();
    assert.equal(s.status("o", "Three"), "entailed");
    assert.equal(s.status("o", "Four"), "unknown");
  });

  it("schema uses inherited ranges, domains and disjointness", () => {
    const schema = define({ prefix: "urn:descendants:" }, (s) => {
      s.concept("Special", (c) => {
        c.subClassOf(minCardinality("coffee", 2));
        c.subClassOf(someValuesFrom("bonus", { isA: "Cake" }));
        c.subClassOf(maxCardinality("items", 3));
      });
      s.concept("TooSmall", (c) => {
        c.subClassOf("Special");
        c.subClassOf(maxCardinality("items", 2));
      });
      s.concept("Impossible", (c) => c.equivalentTo(someValuesFrom("coffee", { isA: "Cake" })));
      s.concept("Pair", (c) => c.equivalentTo(minCardinality("items", 2, { isA: "Drink" })));
      s.concept("Limited", (c) => c.equivalentTo(maxCardinality("gifts", 1)));
      s.concept("Drink", (c) => c.disjointWith("Cake"));
      s.concept("Cake");
      s.concept("Order", (c) => {
        c.property("coffee", { subPropertyOf: "sold" });
        c.property("bonus", { subPropertyOf: "gifts" });
        c.property("sold", { subPropertyOf: "items", range: "Drink", disjointWith: "gifts" });
        c.property("gifts", { subPropertyOf: "items" });
        c.property("items", { domain: "Order" });
      });
    });
    for (const name of ["Pair", "Order", "Limited"]) {
      assert.equal(schema.subsumption("Special", name), "entailed", name);
    }
    assert.ok(schema.unsatisfiableConcepts().includes("TooSmall"));
    assert.ok(schema.unsatisfiableConcepts().includes("Impossible"));
    const w = schema.newWorld();
    w.individual("o", { type: "Special" });
    const s = w.reason();
    assert.equal(s.status("o", "Order"), "entailed");
    assert.equal(s.status("o", "Impossible"), "refuted");
    assert.deepEqual(values(s, "o", "coffee"), []);
    w.get("o").assertType("Impossible");
    inconsistent(w);
  });
});

function drinkOrder(types: string[]): World {
  const w = DrinkOffer.newWorld();
  w.individual("order", { type: types });
  return w;
}

describe("qualified property bounds (ruby: qualified_property_bounds_test)", () => {
  it("empty property makes a required reference impossible", () => {
    inconsistent(drinkOrder(["NeedBoth"]));
    assert.ok(DrinkOffer.unsatisfiableConcepts().includes("NeedBoth"));
    assert.ok(DrinkOffer.explainUnsatisfiable("NeedBoth")!.includes(":paid"));
    const s = drinkOrder(["Order"]).reason();
    assert.equal(s.classifyValue("order", "both", "unknown"), "refuted");
    assert.equal(s.classifyValue("order", "paid", "unknown"), "unknown");
  });

  it("typed minima on disjoint properties add", () => {
    const s = drinkOrder(["TwoPaidDrinks", "FreeDrink"]).reason();
    assert.equal(s.status("order", "ThreeDrinks"), "entailed");
    assert.ok(text(s.evidence("order", "ThreeDrinks")).includes("Drink"));
    assert.deepEqual(values(s, "order", "items"), []);
  });

  it("typed minimum conflicts with typed upper bound", () => {
    inconsistent(drinkOrder(["TwoPaidDrinks", "FreeDrink", "MaxTwoDrinks"]));
  });

  it("typed limit does not forbid a free cake", () => {
    const w = drinkOrder(["TwoPaidDrinks", "MaxTwoDrinks"]);
    w.individual("coffee", { type: "Coffee" });
    w.individual("cake", { type: "Cake" });
    w.get("order").set("gifts", ["cake"]);
    const before = w.reason();
    assert.equal(before.status("order", "NoFreeDrink"), "entailed");
    assert.equal(before.classifyValue("order", "gifts", "coffee"), "refuted");
    assert.equal(before.classifyValue("order", "gifts", "cake"), "entailed");
    w.get("order").retractType("MaxTwoDrinks");
    const after = w.reason({ previous: before });
    assert.equal(after.status("order", "NoFreeDrink"), "unknown");
    assert.equal(before.status("order", "NoFreeDrink"), "entailed");
  });

  it("range implies universal even without values", () => {
    const s = drinkOrder(["Order"]).reason();
    assert.equal(s.status("order", "BeveragesAreDrinks"), "entailed");
    assert.equal(DrinkOffer.subsumption("Order", "BeveragesAreDrinks"), "entailed");
    assert.deepEqual(values(s, "order", "beverages"), []);
  });

  it("empty branch propagates to descendants and allows zero values", () => {
    const schema = define({ prefix: "urn:empty:" }, (s) => {
      s.concept("Required", (c) => c.subClassOf(someValuesFrom("child", { isA: "Item" })));
      s.concept("Named", (c) => c.subClassOf(hasValue("child", "cake")));
      s.concept("None", (c) => c.equivalentTo(exactCardinality("child", 0)));
      s.concept("OnlyItems", (c) => c.equivalentTo(allValuesFrom("child", { isA: "Item" })));
      s.concept("Item");
      s.concept("Order", (c) => {
        c.property("child", { subPropertyOf: "both" });
        c.property("both", { subPropertyOf: ["left", "right"] });
        c.property("left");
        c.property("right", { disjointWith: "left" });
      });
    });
    assert.deepEqual(schema.unsatisfiableConcepts(), ["Named", "Required"]);
    assert.equal(schema.subsumption("Order", "None"), "entailed");
    const w = schema.newWorld();
    w.individual("order", { type: "Order" });
    const s = w.reason();
    assert.equal(s.status("order", "None"), "entailed");
    assert.equal(s.status("order", "OnlyItems"), "entailed");
    assert.equal(s.status("order", "Required"), "refuted");
    assert.equal(s.classifyValue("order", "child", "cake"), "refuted");
    w.get("order").set("child", "cake");
    inconsistent(w);
  });

  it("only known drinks are forced into the paid branch", () => {
    const w = drinkOrder(["MaxTwoDrinks", "TwoPaidDrinks"]);
    w.individual("x", { type: "Coffee" });
    w.individual("y");
    w.individual("cake", { type: "Cake" });
    w.get("order").set("items", ["x", "y", "cake"]);
    const before = w.reason();
    assert.equal(before.classifyValue("order", "paid", "x"), "entailed");
    assert.equal(before.classifyValue("order", "paid", "y"), "unknown");
    assert.equal(before.classifyValue("order", "paid", "cake"), "unknown");
    assert.ok(text(before.valueEvidence("order", "paid", "x")).includes("Coffee"));
    w.get("x").retractType("Coffee");
    const after = w.reason({ previous: before });
    assert.equal(after.classifyValue("order", "paid", "x"), "unknown");
    assert.deepEqual(values(before, "order", "paid"), ["x"]);
  });

  it("observed paid drinks must be distinct", () => {
    const w = drinkOrder(["MaxTwoDrinks"]);
    w.individual("a", { type: "Drink" });
    w.individual("b", { type: "Coffee" });
    w.get("order").set("paid", ["a", "b"]);
    assert.equal(w.reason().status("order", "NoFreeDrink"), "unknown");
    w.assertDifferent("a", "b");
    assert.equal(w.reason().status("order", "NoFreeDrink"), "entailed");
  });

  it("denied branch excludes the type only when full", () => {
    const w = drinkOrder(["TwoPaidDrinks", "MaxTwoDrinks"]);
    w.individual("x");
    w.get("order").set("items", ["x"]);
    w.assertNot("order", "paid", "x");
    const s = w.reason();
    assert.equal(s.status("x", "Drink"), "refuted");
    assert.equal(s.classifyValue("order", "beverages", "x"), "refuted");
    w.get("order").retractType("MaxTwoDrinks");
    assert.equal(w.reason({ previous: s }).status("x", "Drink"), "unknown");
    assert.equal(s.status("x", "Drink"), "refuted");
  });

  it("qualified bounds are independent of stronger unqualified counts", () => {
    const schema = define({ prefix: "urn:offers:" }, (s) => {
      s.concept("Drink");
      s.concept("Coffee", (c) => c.subClassOf("Drink"));
      s.concept("Tea", (c) => c.subClassOf("Drink"));
      s.concept("Cake", (c) => c.disjointWith("Drink"));
      s.concept("Order", (c) => {
        c.property("items");
        c.property("paid", { subPropertyOf: "items", disjointWith: "gifts" });
        c.property("gifts", { subPropertyOf: "items" });
        c.property("special", { subPropertyOf: "paid" });
        c.property("featured", { subPropertyOf: "items" });
      });
      s.concept("Offer", (c) => {
        c.subClassOf(minCardinality("special", 5));
        c.subClassOf(minCardinality("special", 2, { isA: "Coffee" }));
        c.subClassOf(exactCardinality("items", 3, { isA: "Drink" }));
        c.subClassOf(minCardinality("gifts", 4, { isA: "Cake" }));
      });
      s.concept("TeaOffer", (c) => {
        c.subClassOf("Offer");
        c.subClassOf(someValuesFrom("gifts", { isA: "Tea" }));
      });
      s.concept("Impossible", (c) => {
        c.subClassOf("Offer");
        c.subClassOf(minCardinality("gifts", 2, { isA: "Tea" }));
      });
      s.concept("OneFreeTea", (c) => c.equivalentTo(exactCardinality("gifts", 1, { isA: "Tea" })));
      s.concept("FewGifts", (c) => c.equivalentTo(maxCardinality("gifts", 1)));
      s.concept("FewFeatured", (c) => c.equivalentTo(maxCardinality("featured", 1, { isA: "Drink" })));
      s.concept("Limited", (c) => c.equivalentTo(maxCardinality("gifts", 1, { isA: "Drink" })));
    });
    assert.equal(schema.subsumption("Offer", "Limited"), "entailed");
    assert.equal(schema.subsumption("TeaOffer", "OneFreeTea"), "entailed");
    assert.ok(schema.unsatisfiableConcepts().includes("Impossible"));
    assert.ok(!schema.unsatisfiableConcepts().includes("TeaOffer"));
    const w = schema.newWorld();
    w.individual("order", { type: "Offer" });
    const s = w.reason();
    assert.equal(s.status("order", "Limited"), "entailed");
    assert.equal(s.status("order", "FewGifts"), "refuted");
    assert.equal(s.status("order", "FewFeatured"), "unknown");
    assert.equal(s.status("order", "OneFreeTea"), "unknown");
  });

  it("inherited range only proves compatible universals in the downward direction", () => {
    const schema = define({ prefix: "urn:ranges:" }, (s) => {
      s.concept("Drink", (c) => c.disjointWith("Cake"));
      s.concept("Coffee", (c) => c.subClassOf("Drink"));
      s.concept("Cake");
      s.concept("Order", (c) => {
        c.property("items");
        c.property("beverages", { subPropertyOf: "items", range: "Coffee" });
        c.property("special", { subPropertyOf: "beverages" });
      });
      s.concept("Drinks", (c) => c.equivalentTo(allValuesFrom("special", { isA: "Drink" })));
      s.concept("NoCake", (c) => c.equivalentTo(allValuesFrom("special", { notA: "Cake" })));
      s.concept("OnlyDrinks", (c) => c.equivalentTo(allValuesFrom("items", { isA: "Drink" })));
      s.concept("AnyDrink", (c) => c.equivalentTo(someValuesFrom("special", { isA: "Drink" })));
      s.concept("Member", (c) => c.subClassOf("Order"));
      s.concept("MemberDrinks", (c) => {
        c.subClassOf("Member");
        c.equivalentTo(allValuesFrom("special", { isA: "Drink" }));
        return { serve: () => "pour" };
      });
    });
    const w = schema.newWorld();
    w.individual("order", { type: "Order" });
    const s = w.reason();
    assert.equal(s.status("order", "Drinks"), "entailed");
    assert.equal(s.status("order", "NoCake"), "entailed");
    assert.equal(s.status("order", "OnlyDrinks"), "unknown");
    assert.equal(s.status("order", "AnyDrink"), "unknown");
    assert.equal(s.status("order", "MemberDrinks"), "unknown");
    assert.ok(!responds(s, "order", "serve"));
    w.get("order").assertType("Member");
    assert.equal(call(w.reason(), "order", "serve"), "pour");
    assert.ok(!responds(s, "order", "serve"));
    assert.ok(isA(s, "order", "Order"));
  });
});
