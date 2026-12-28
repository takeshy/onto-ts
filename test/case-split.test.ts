import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InconsistencyError, define, intersectionOf, unionOf } from "../src/index.ts";
import { caseExamples, limitExamples } from "./case-examples.ts";

describe("reasoning by cases", () => {
  for (const { name, world, individual, concept, expected } of caseExamples()) {
    it(name, () => {
      if (expected === "inconsistent") assert.throws(() => world.reason(), InconsistencyError);
      else assert.equal(world.reason().status(individual, concept), expected);
    });
  }

  const shop = define({ prefix: "https://example.org/shop#" }, s => {
    s.source("rule", { title: "Discount rule" });
    s.concept("Student");
    s.concept("Senior");
    s.concept("Member");
    s.concept("Reduced", c => c.equivalentTo(unionOf("Student", "Senior")));
    s.concept("Discount", c => c.equivalentTo(
      unionOf(intersectionOf("Student", "Member"), intersectionOf("Senior", "Member")), { sources: ["rule"] }));
  });

  it("explains the assumption of each case and cites the rule", () => {
    const world = shop.newWorld();
    world.individual("aya", { type: ["Reduced", "Member"] });
    const snap = world.reason();
    const text = snap.explain("aya", "Discount");
    assert.match(text, /^Every possible case places :aya in :Discount\./);
    for (const name of ["Student", "Senior"]) {
      assert.match(text, new RegExp(`If :aya belongs to :${name}:`));
      assert.match(text, new RegExp(`Assume that :aya belongs to :${name}\\.`));
      assert.equal(snap.status("aya", name), "unknown");
    }
    assert.match(snap.explain("aya", "Discount", { lang: "ja" }), /あり得るどの場合でも :aya は :Discount に属します（場合分け）。/);
    assert.deepEqual(snap.citations(snap.evidence("aya", "Discount")).map(c => c.id), ["rule"]);
    assert.deepEqual(snap.missingFacts("aya", "Discount"), []);
  });

  it("explains double negation and a condition that always holds", () => {
    const explain = (concept: string, name: string, lang: "en" | "ja") =>
      caseExamples().find(e => e.name === name)!.world.reason().explain("x", concept, { lang });
    const always = "knows that everything is A or not A";
    assert.match(explain("A", "resolves double negation", "en"), /Double negation places :x in :A\./);
    assert.match(explain("AllDecided", always, "en"), /Every individual satisfies .*:A or the complement of :A/);
    assert.match(explain("AllDecided", always, "ja"), /どの個体でも必ず成り立ちます。/);
  });

  it("gives the same answer when reasoning incrementally", () => {
    const world = shop.newWorld();
    world.individual("aya", { type: "Reduced" });
    world.individual("ben", { type: ["Reduced", "Member"] });
    const before = world.reason();
    assert.equal(before.status("aya", "Discount"), "unknown");
    world.get("aya").assertType("Member");
    const after = world.reason({ previous: before });
    assert.equal(after.incremental, true);
    assert.equal(after.status("aya", "Discount"), "entailed");
    assert.equal(after.status("ben", "Discount"), "entailed");
    world.get("aya").retractType("Member");
    assert.equal(world.reason({ previous: after }).status("aya", "Discount"), "unknown");
  });

  it("leaves a result unknown beyond the limit, whatever unrelated individuals exist", () => {
    const wide = (count: number) => {
      const names = Array.from({ length: count }, (_, i) => `T${i}`);
      const schema = define({ prefix: "https://example.org/wide#" }, s => {
        s.concept("K");
        for (const name of names) s.concept(name);
        s.concept("Some", c => c.subClassOf(unionOf(...names)));
        s.concept("Goal", c => c.equivalentTo(unionOf(...names.map(name => intersectionOf(name, "K")))));
      });
      const world = schema.newWorld();
      for (let i = 0; i < 5; i++) world.individual(`x${i}`, { type: ["Some", "K"] });
      const snap = world.reason();
      return Array.from({ length: 5 }, (_, i) => snap.status(`x${i}`, "Goal"));
    };
    assert.deepEqual(wide(64), Array(5).fill("entailed"));
    assert.deepEqual(wide(65), Array(5).fill("unknown"));
  });
});

describe("requirements of a property with at most one value", () => {
  for (const { name, world, individual, concept, expected } of limitExamples()) {
    it(`${name}: ${expected}`, () => {
      if (expected === "inconsistent") assert.throws(() => world.reason(), InconsistencyError);
      else assert.equal(world.reason().status(individual, concept), expected);
    });
  }

  it("explains which limit is exceeded", () => {
    const { world } = limitExamples()[0]!;
    assert.throws(() => world.reason(), (error: unknown) => {
      assert.ok(error instanceof InconsistencyError);
      const text = error.conflicts.map(c => c.toText()).join("\n");
      assert.match(text, /count of :one values for :x is below the minimum of 2/);
      assert.match(text, /:one allows at most one value/);
      return true;
    });
  });
});
