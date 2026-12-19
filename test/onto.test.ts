import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  InconsistencyError,
  MethodConflictError,
  allValuesFrom,
  complementOf,
  dataAllValuesFrom,
  dataSomeValuesFrom,
  define,
  hasValue,
  intersectionOf,
  someValuesFrom,
  unionOf,
} from "../src/index.ts";

describe("onto-ts core", () => {
  it("classifies latte with open-world assumption and switch narrowing", () => {
    const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
      const Drink = s.concept("Drink", (c) => {
        c.property("ingredients", { multiple: true });
      });
      const Plant = s.concept("Plant", (c) => {
        c.disjointWith("Dairy");
      });
      const Dairy = s.concept("Dairy");
      const DairyFree = s.concept("DairyFree", (c) => {
        c.subClassOf(Drink);
        c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
        return {
          allergyBadge: () => "🌿 乳製品不使用",
        };
      });
      const ContainsDairy = s.concept("ContainsDairy", (c) => {
        c.subClassOf(Drink);
        c.equivalentTo(someValuesFrom("ingredients", { isA: Dairy }));
        return {
          allergenWarning: () => "⚠️ 乳製品を含みます",
        };
      });
      return { Drink, Plant, Dairy, DairyFree, ContainsDairy };
    });

    const { Drink, Plant, Dairy, DairyFree, ContainsDairy } = cafe.tokens;
    const world = cafe.newWorld();
    world.individual("oats", { type: Plant });
    world.individual("milk", { type: Dairy });
    const latte = world.individual("latte", { type: Drink });
    latte.set("ingredients", ["oats"]);

    // Unclosed property -> unknown
    const draft = world.reason();
    const draftRes = draft.classify("latte", DairyFree);
    assert.equal(draftRes.status, "unknown");
    if (draftRes.status === "unknown") {
      assert.match(draftRes.explain(), /values of :ingredients are not closed/);
      assert.match(draftRes.explain({ lang: "ja" }), /:ingredients が未閉鎖です。/);
    }

    // Close property -> entailed
    latte.closeProperty("ingredients");
    const before = world.reason();
    const beforeRes = before.classify("latte", DairyFree);
    assert.equal(beforeRes.status, "entailed");
    if (beforeRes.status === "entailed") {
      assert.equal(beforeRes.value.allergyBadge(), "🌿 乳製品不使用");
    }

    // Type guard & `as`
    const item = before.get("latte");
    assert.equal(before.is(item, DairyFree), true);
    if (before.is(item, DairyFree)) {
      assert.equal(item.allergyBadge(), "🌿 乳製品不使用");
    }
    assert.equal(before.as("latte", DairyFree)?.allergyBadge(), "🌿 乳製品不使用");

    // Mutate to milk -> DairyFree refuted, ContainsDairy entailed
    latte.set("ingredients", ["milk"]);
    const after = world.reason();
    assert.equal(after.status("latte", DairyFree), "refuted");
    assert.equal(after.as("latte", DairyFree), undefined);

    const matched = after.match("latte", [DairyFree, ContainsDairy]);
    assert.equal(matched.concept, "ContainsDairy");
    if (matched.concept === "ContainsDairy") {
      assert.equal(matched.value.allergenWarning(), "⚠️ 乳製品を含みます");
    }

    // Immutability of previous snapshot
    assert.equal(before.as("latte", DairyFree)?.allergyBadge(), "🌿 乳製品不使用");
  });

  it("supports allValuesFrom(isA), universal propagation, and domain/range", () => {
    const schema = define({ prefix: "https://example.org/shop#" }, (s) => {
      const Box = s.concept("Box", (c) => {
        c.property("items", { multiple: true, domain: "Box", range: "Item" });
      });
      const Item = s.concept("Item");
      const Fragile = s.concept("Fragile", (c) => {
        c.subClassOf(Item);
      });
      const FragileBox = s.concept("FragileBox", (c) => {
        c.subClassOf(Box);
        c.equivalentTo(allValuesFrom("items", { isA: Fragile }));
        return { label: () => "FRAGILE" };
      });
      return { Box, Item, Fragile, FragileBox };
    });

    const { Fragile, FragileBox } = schema.tokens;
    const world = schema.newWorld();
    world.individual("glass");
    const box = world.individual("box1", { type: FragileBox });
    box.set("items", ["glass"]);

    const snap = world.reason();
    // Universal propagation: box1 is FragileBox => glass is Fragile (and Item via inheritance + range)
    assert.equal(snap.status("glass", Fragile), "entailed");
    assert.equal(snap.status("glass", "Item"), "entailed");
    assert.equal(snap.status("box1", "Box"), "entailed");
  });

  it("supports relation closure: inverseOf, symmetric, transitive, subPropertyOf", () => {
    const schema = define({ prefix: "https://example.org/rel#" }, (s) => {
      const Node = s.concept("Node", (c) => {
        c.property("partOf", { multiple: true, transitive: true, inverseOf: "hasPart" });
        c.property("hasPart", { multiple: true });
        c.property("directParent", { multiple: true, subPropertyOf: "partOf" });
        c.property("sibling", { multiple: true, symmetric: true });
      });
      return { Node };
    });

    const world = schema.newWorld();
    world.individual("a", { type: "Node" }).set("directParent", ["b"]).set("sibling", ["d"]);
    world.individual("b", { type: "Node" }).set("partOf", ["c"]);
    world.individual("c", { type: "Node" });
    world.individual("d", { type: "Node" });

    const snap = world.reason();
    assert.deepEqual(snap.propertyValues("a", "partOf").slice().sort(), ["b", "c"]);
    assert.deepEqual(snap.propertyValues("c", "hasPart").slice().sort(), ["a", "b"]);
    assert.deepEqual(snap.propertyValues("d", "sibling"), ["a"]);
  });

  it("supports hasValue, unionOf, intersectionOf, complementOf, and data ranges", () => {
    const schema = define({ prefix: "https://example.org/rules#" }, (s) => {
      const Product = s.concept("Product", (c) => {
        c.property("price", { type: "integer", multiple: false, functional: true });
        c.property("code", { type: "string", multiple: false, functional: true });
        c.property("inStock", { type: "boolean", multiple: false, functional: true });
      });
      const Affordable = s.concept("Affordable", (c) => {
        c.subClassOf(Product);
        c.equivalentTo(dataSomeValuesFrom("price", { lte: 500 }));
      });
      const ShortCode = s.concept("ShortCode", (c) => {
        c.subClassOf(Product);
        c.equivalentTo(dataAllValuesFrom("code", { maxLength: 4 }));
      });
      const Available = s.concept("Available", (c) => {
        c.subClassOf(Product);
        c.equivalentTo(hasValue("inStock", true));
      });
      const Featured = s.concept("Featured", (c) => {
        c.equivalentTo(intersectionOf(Affordable, Available));
        return { tag: () => "FEATURED" };
      });
      const Special = s.concept("Special", (c) => {
        c.equivalentTo(unionOf(Featured, ShortCode));
      });
      const Unavailable = s.concept("Unavailable", (c) => {
        c.subClassOf(Product);
        c.equivalentTo(complementOf(Available));
      });
      return { Product, Affordable, ShortCode, Available, Featured, Special, Unavailable };
    });

    const { Product, Affordable, ShortCode, Featured, Special, Unavailable } = schema.tokens;
    const world = schema.newWorld();
    world
      .individual("p1", { type: Product })
      .set("price", 400)
      .set("code", "A12")
      .set("inStock", true);
    world
      .individual("p2", { type: Product })
      .set("price", 900)
      .set("code", "LONG-CODE")
      .set("inStock", false);

    const snap = world.reason();
    assert.equal(snap.status("p1", Affordable), "entailed");
    assert.equal(snap.status("p1", ShortCode), "entailed");
    assert.equal(snap.status("p1", Featured), "entailed");
    assert.equal(snap.status("p1", Special), "entailed");
    assert.equal(snap.status("p1", Unavailable), "refuted");
    assert.equal(snap.as("p1", Featured)?.tag(), "FEATURED");

    assert.equal(snap.status("p2", Affordable), "refuted");
    assert.equal(snap.status("p2", ShortCode), "refuted");
    assert.equal(snap.status("p2", Unavailable), "entailed");
  });

  it("detects inconsistencies (disjoint types and forbidden values)", () => {
    const schema = define({ prefix: "https://example.org/err#" }, (s) => {
      s.concept("Plant", (c) => c.disjointWith("Dairy"));
      s.concept("Dairy");
    });

    const world = schema.newWorld();
    world.individual("weird", { type: ["Plant", "Dairy"] });

    assert.throws(() => world.reason(), InconsistencyError);
  });

  it("detects method conflicts across independent concepts", () => {
    const schema = define({ prefix: "https://example.org/m#" }, (s) => {
      const A = s.concept("A", () => ({
        badge: () => "A",
      }));
      const B = s.concept("B", () => ({
        badge: () => "B",
      }));
      return { A, B };
    });

    const world = schema.newWorld();
    world.individual("x", { type: ["A", "B"] });

    const snap = world.reason();
    assert.deepEqual(snap.methodConflicts("x"), { badge: ["A", "B"] });
    assert.throws(() => world.reason({ strictMethods: true }), MethodConflictError);
  });
});
