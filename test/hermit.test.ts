import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { allValuesFrom, complementOf, define, extractOntologyTests, unionOf, validateOntology, worldFromFacts } from "../src/index.ts";
import { checkWithHermit, verifyUnknown } from "../src/node/hermit.ts";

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
    assert.equal(snap.status("aya", "Eligible"), "unknown");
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
      { world: negated, individual: "aya", concept: "Member" },
      { world: inconsistent, individual: "aya", concept: "Member" },
      { world: closed, individual: "box", concept: "OnlyItems" },
    ]), ["both_possible", "entailed", "refuted", "inconsistent", "entailed"]);
    const rules = validateOntology(readFileSync("examples/order-total.md", "utf8"));
    assert.ok(rules.ok);
    // OWL cannot calculate, so the values derived by the formulas are given to HermiT.
    const orders = extractOntologyTests(readFileSync("examples/order-total.md", "utf8")).map(text => {
      const { expected: _, ...facts } = JSON.parse(text);
      return { world: worldFromFacts(rules.schema, facts), individual: "order", concept: "ApprovalRequired" };
    });
    assert.deepEqual(checkWithHermit(orders), ["entailed", "refuted", "both_possible"]);
  });
