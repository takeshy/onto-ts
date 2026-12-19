import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  InconsistencyError,
  allValuesFrom,
  complementOf,
  intersectionOf,
  dataAllValuesFrom,
  dataSomeValuesFrom,
  define,
  exactCardinality,
  maxCardinality,
  minCardinality,
  someValuesFrom,
} from "../src/index.ts";

it("refutes a universal with an impossible intersection and an untyped target (HermiT seed 1775)", () => {
  const schema = define({ prefix: "urn:intersection:" }, s => {
    s.concept("A", c => { c.property("p", { multiple: true }); c.disjointWith("B"); });
    s.concept("B");
    s.concept("Target", c => c.equivalentTo(
      complementOf(allValuesFrom("p", { isA: intersectionOf("B", "A") })),
    ));
  });
  const w = schema.newWorld();
  w.individual("y");
  const x = w.individual("x");
  assert.equal(w.reason().status("x", "Target"), "unknown");
  x.set("p", ["y"]);
  assert.equal(w.reason().status("x", "Target"), "entailed");
  x.set("p", []).closeProperty("p");
  assert.equal(w.reason().status("x", "Target"), "refuted");
});

describe("nested someValuesFrom", () => {
  const family = define({ prefix: "https://example.org/family#" }, (s) => {
    s.concept("Person", (c) => c.property("parentOf", { multiple: true }));
    s.concept("Grandparent", (c) => {
      c.equivalentTo(someValuesFrom("parentOf", { isA: someValuesFrom("parentOf", { isA: "Person" }) }));
    });
  });

  it("classifies through a path of existential restrictions", () => {
    const world = family.newWorld();
    world.individual("ann").set("parentOf", ["bob"]);
    world.individual("bob").set("parentOf", ["cid"]);
    world.individual("cid", { type: "Person" });
    const snap = world.reason();
    assert.equal(snap.status("ann", "Grandparent"), "entailed");
    assert.equal(snap.status("bob", "Grandparent"), "unknown");
    assert.match(snap.explain("ann", "Grandparent"), /:parentOf.*some :parentOf value belongs to :Person/);
    assert.match(snap.explain("ann", "Grandparent", { lang: "ja" }), /:parentOf に （:parentOf に :Person の値が存在） の値が存在/);
  });

  it("refutes when every closed value fails the nested expression", () => {
    const world = family.newWorld();
    world.individual("dan").set("parentOf", ["eve"]).closeProperty("parentOf");
    world.individual("eve").closeProperty("parentOf");
    assert.equal(world.reason().status("dan", "Grandparent"), "refuted");
  });

  it("serializes nested fillers in Turtle", () => {
    assert.match(family.toTurtle(), /owl:someValuesFrom \[ a owl:Restriction ; owl:onProperty :parentOf ; owl:someValuesFrom :Person \]/);
  });
});

describe("cardinality implied by type requirements", () => {
  const schema = define({ prefix: "https://example.org/pairs#" }, (s) => {
    s.concept("Thing", (c) => c.property("member", { multiple: true }));
    s.concept("Pair", (c) => c.subClassOf(exactCardinality("member", 2)));
    s.concept("NonEmpty", (c) => c.equivalentTo(minCardinality("member", 1)));
    s.concept("Small", (c) => c.equivalentTo(maxCardinality("member", 3)));
    s.concept("Single", (c) => c.equivalentTo(maxCardinality("member", 1)));
    s.concept("Broken", (c) => {
      c.subClassOf(minCardinality("member", 2));
      c.subClassOf(maxCardinality("member", 1));
    });
  });

  it("derives lower and upper bounds without known values", () => {
    const world = schema.newWorld();
    world.individual("p", { type: "Pair" });
    const snap = world.reason();
    assert.equal(snap.status("p", "NonEmpty"), "entailed");
    assert.equal(snap.status("p", "Small"), "entailed");
    assert.equal(snap.status("p", "Single"), "refuted");
    assert.match(snap.explain("p", "NonEmpty", { lang: "ja" }), /必要条件/);
    assert.match(snap.explain("p", "NonEmpty"), /:Pair/);
  });

  it("reports contradicting bounds as an inconsistency", () => {
    const world = schema.newWorld();
    world.individual("b", { type: "Broken" });
    assert.throws(() => world.reason(), InconsistencyError);
  });
});

describe("data range conflicts", () => {
  const schema = define({ prefix: "https://example.org/ages#" }, (s) => {
    s.concept("Person", (c) => c.property("age", { type: "integer", multiple: true }));
    s.concept("Adult", (c) => c.subClassOf(dataSomeValuesFrom("age", { gte: 18 })));
    s.concept("Child", (c) => c.subClassOf(dataAllValuesFrom("age", { lte: 10 })));
    s.concept("Teen", (c) => c.equivalentTo(dataSomeValuesFrom("age", { gte: 13, lte: 19 })));
  });

  it("rejects an individual that must and cannot have a value in range", () => {
    const world = schema.newWorld();
    world.individual("x", { type: ["Adult", "Child"] });
    assert.throws(
      () => world.reason(),
      (error: unknown) =>
        error instanceof InconsistencyError &&
        error.conflicts.some((c) => c.message.includes("can satisfy the range at least 18") &&
          c.toJSON({ lang: "ja" }).message.includes("範囲条件（18 以上）を満たす値は存在できません")),
    );
  });

  it("refutes a defined range that the universal restriction excludes", () => {
    const world = schema.newWorld();
    world.individual("kid", { type: "Child" });
    world.individual("grownup", { type: "Adult" });
    const snap = world.reason();
    assert.equal(snap.status("kid", "Teen"), "refuted");
    assert.equal(snap.status("grownup", "Teen"), "unknown");
  });
});

describe("differences from (inverse-)functional properties", () => {
  const schema = define({ prefix: "https://example.org/ids#" }, (s) => {
    s.concept("Person", (c) => {
      c.property("birthplace", { functional: true });
      c.property("passport", { inverseFunctional: true, multiple: true });
    });
  });

  it("separates subjects whose functional values differ", () => {
    const world = schema.newWorld();
    world.individual("tokyo");
    world.individual("osaka");
    world.individual("x").set("birthplace", "tokyo");
    world.individual("y").set("birthplace", "osaka");
    world.assertDifferent("tokyo", "osaka");
    const snap = world.reason();
    assert.equal(snap.differentFrom("x", "y"), true);
    assert.match(snap.differenceEvidence("x", "y")!.toText(), /functional property :birthplace/);
    assert.match(snap.differenceEvidence("x", "y")!.toText({ lang: "ja" }), /機能性 :birthplace/);
  });

  it("separates values of different subjects under an inverse-functional property", () => {
    const world = schema.newWorld();
    world.individual("p1").set("passport", ["n1"]);
    world.individual("p2").set("passport", ["n2"]);
    world.individual("n1");
    world.individual("n2");
    world.assertDifferent("p1", "p2");
    assert.equal(world.reason().differentFrom("n1", "n2"), true);
  });
});
