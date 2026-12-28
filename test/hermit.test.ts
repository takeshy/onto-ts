import assert from "node:assert/strict";
import { it } from "node:test";
import { allValuesFrom, complementOf, dataMinCardinality, dataSomeValuesFrom, define, unionOf } from "../src/index.ts";
import { checkWithHermit, verifyUnknown } from "../src/node/hermit.ts";
import { caseExamples, limitExamples } from "./case-examples.ts";

const shop = define({ prefix: "https://example.org/shop#" }, s => {
  s.concept("Member");
  s.concept("Eligible");
  s.concept("Customer", c => {
    c.subClassOf(unionOf("Member", "Eligible"));
    c.subClassOf(unionOf(complementOf("Member"), "Eligible"));
  });
});
const world = shop.newWorld();
world.individual("aya", { type: "Customer" });

it("rejects known classifications before starting Maven", () => {
  assert.throws(() => verifyUnknown(world.reason(), "aya", "Customer"), /unknown/);
});

it("distinguishes incomplete inference, open facts, refutation, closure and inconsistency",
  { skip: !process.env.ONTO_HERMIT }, () => {
    const snap = world.reason();
    assert.equal(snap.status("aya", "Member"), "unknown");
    assert.equal(snap.status("aya", "Eligible"), "entailed");
    // The two ranges cover every integer, but the reasoner does not split data ranges.
    const priced = define({ prefix: "https://example.org/priced#" }, s => {
      s.concept("Order", c => { c.property("total", { type: "integer" }); c.subClassOf(dataMinCardinality("total", 1)); });
      s.concept("Any", c => c.equivalentTo(unionOf(dataSomeValuesFrom("total", { gte: 5 }), dataSomeValuesFrom("total", { lt: 5 }))));
    });
    const orders = priced.newWorld();
    orders.individual("order", { type: "Order" });
    assert.equal(orders.reason().status("order", "Any"), "unknown");
    const negated = world.clone();
    negated.get("aya").assertNotType("Member");
    const inconsistent = negated.clone();
    inconsistent.get("aya").assertType("Member");
    const s = define({ prefix: "https://example.org/closed#" }, s => {
      s.concept("Item", c => c.property("items", { multiple: true }));
      s.concept("OnlyItems", c => c.equivalentTo(allValuesFrom("items", { isA: "Item" })));
    });
    const closed = s.newWorld();
    closed.individual("box").closeProperty("items");
    assert.deepEqual(checkWithHermit([
      { world, individual: "aya", concept: "Member" },
      { world, individual: "aya", concept: "Eligible" },
      { world: orders, individual: "order", concept: "Any" },
      { world: negated, individual: "aya", concept: "Member" },
      { world: inconsistent, individual: "aya", concept: "Member" },
      { world: closed, individual: "box", concept: "OnlyItems" },
    ]), ["both_possible", "entailed", "entailed", "refuted", "inconsistent", "entailed"]);
  });

it("agrees with HermiT on cases and value limits", { skip: !process.env.ONTO_HERMIT }, () => {
  const queries = [...caseExamples(), ...limitExamples()];
  assert.deepEqual(checkWithHermit(queries.map(({ world, individual, concept }) => ({ world, individual, concept }))),
    queries.map(q => q.expected === "unknown" ? "both_possible" : q.expected));
});
