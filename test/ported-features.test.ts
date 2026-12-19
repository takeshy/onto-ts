import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FactDiff,
  InconsistencyError,
  SpecFailure,
  Timeline,
  allValuesFrom,
  contract,
  dataExactCardinality,
  dataMaxCardinality,
  dataMinCardinality,
  define,
  exactCardinality,
  fragment,
  hasValue,
  maxCardinality,
  minCardinality,
  profile,
  someValuesFrom,
  spec,
  unionOf,
} from "../src/index.ts";

describe("onto-ts ported features", () => {
  it("supports fragments, annotations, SKOS vocabularies, and term replacements", () => {
    const baseFrag = fragment("base", (s) => {
      s.vocabulary("origins", (v) => {
        v.title("Coffee Origins");
        v.term("africa", { code: "AF" }, (t) => {
          t.prefLabel("アフリカ", { lang: "ja" });
        });
        v.term("ethiopia", { code: "ET" }, (t) => {
          t.prefLabel("エチオピア", { lang: "ja" });
          t.altLabel("Ethiopia", { lang: "en" });
          t.broader("africa");
        });
        v.term("abyssinia", { deprecated: true, replacedBy: "ethiopia" });
      });

      s.concept("Bean", (c) => {
        c.prefLabel("コーヒー豆", { lang: "ja" });
        c.altLabel("ビーン", { lang: "ja" });
        c.property("origin", { vocabulary: "origins" });
      });
    });

    const schema = define({ prefix: "https://example.org/roast#", fragments: [baseFrag] }, (s) => {
      s.title("Roast Schema");
      s.version("1.0.0");
      const AfricanBean = s.concept("AfricanBean", (c) => {
        c.subClassOf("Bean");
        c.equivalentTo(hasValue("origin", "africa", { includeNarrower: true }));
      });
      return { AfricanBean };
    });

    assert.equal(schema.title, "Roast Schema");
    assert.equal(schema.version, "1.0.0");
    assert.equal(schema.fragments.has("base"), true);
    assert.equal(schema.lookup("ビーン", { lang: "ja" })[0]?.name, "Bean");
    assert.deepEqual(schema.childrenOf("Bean"), ["AfricanBean"]);
    assert.equal(schema.vocabulary("origins").byCode("ET")?.name, "ethiopia");
    assert.equal(schema.vocabulary("origins").get("abyssinia").replacement?.name, "ethiopia");
    assert.equal(schema.fingerprint.length, 64);

    const world = schema.newWorld();
    world.individual("b1", { type: "Bean" }).set("origin", "abyssinia");
    const migrated = world.withTermReplacements();
    assert.equal(migrated.get("b1").get("origin"), "ethiopia");

    const snap = migrated.reason();
    assert.equal(snap.status("b1", schema.tokens.AfricanBean), "entailed");
  });

  it("supports object & data cardinality, cardinality-induced identity/distinctness, and hasValue consequences", () => {
    const schema = define({ prefix: "https://example.org/cafe#" }, (s) => {
      const Item = s.concept("Item");
      const Coffee = s.concept("Coffee", (c) => c.subClassOf(Item));
      const Order = s.concept("Order", (c) => {
        c.property("items", { multiple: true });
        c.property("tags", { type: "string", multiple: true });
        c.property("rating", { type: "integer", functional: true });
        c.property("status", { type: "string", functional: true });
      });
      const PairOrder = s.concept("PairOrder", (c) => {
        c.subClassOf(Order);
        c.equivalentTo(minCardinality("items", 2, { isA: Coffee }));
      });
      const SingleItemOrder = s.concept("SingleItemOrder", (c) => {
        c.subClassOf(Order);
        c.subClassOf(maxCardinality("items", 1));
      });
      const ExactTwoOrder = s.concept("ExactTwoOrder", (c) => {
        c.subClassOf(Order);
        c.equivalentTo(exactCardinality("items", 2));
      });
      const TaggedOrder = s.concept("TaggedOrder", (c) => {
        c.subClassOf(Order);
        c.equivalentTo(dataMinCardinality("tags", 2));
      });
      const RatedOrder = s.concept("RatedOrder", (c) => {
        c.subClassOf(Order);
        c.equivalentTo(dataExactCardinality("rating", 1));
      });
      const MaxOneRating = s.concept("MaxOneRating", (c) => {
        c.subClassOf(Order);
        c.equivalentTo(dataMaxCardinality("rating", 1));
      });
      const PaidOrder = s.concept("PaidOrder", (c) => {
        c.subClassOf(Order);
        c.subClassOf(hasValue("status", "paid"));
      });
      return {
        Item,
        Coffee,
        Order,
        PairOrder,
        SingleItemOrder,
        ExactTwoOrder,
        TaggedOrder,
        RatedOrder,
        MaxOneRating,
        PaidOrder,
      };
    });

    const w = schema.newWorld();
    w.individual("c1", { type: "Coffee" });
    w.individual("c2", { type: "Coffee" });
    w.assertDifferent("c1", "c2");
    const o1 = w.individual("o1", { type: ["Order", "PaidOrder"] });
    o1.set("items", ["c1", "c2"]).closeProperty("items");
    o1.set("tags", ["hot", "morning"]);
    o1.set("rating", 5);

    // SingleItemOrder forces identity between x1 and x2
    w.individual("x1", { type: "Item" });
    w.individual("x2", { type: "Item" });
    w.individual("o2", { type: "SingleItemOrder" }).set("items", ["x1", "x2"]);

    const snap = w.reason();
    assert.equal(snap.status("o1", schema.tokens.PairOrder), "entailed");
    assert.equal(snap.status("o1", schema.tokens.ExactTwoOrder), "entailed");
    assert.equal(snap.status("o1", schema.tokens.TaggedOrder), "entailed");
    assert.equal(snap.status("o1", schema.tokens.RatedOrder), "entailed");
    assert.equal(snap.status("o1", schema.tokens.MaxOneRating), "entailed");
    assert.equal(snap.classifyValue("o1", "status", "paid"), "entailed");
    assert.equal(snap.sameAs("x1", "x2"), true);
  });

  it("supports inverseFunctional, hasKey, propertyChain, reflexive/irreflexive/asymmetric, disjointProperties, and classifyValue", () => {
    const schema = define({ prefix: "https://example.org/org#" }, (s) => {
      s.concept("Person", (c) => {
        c.property("ssn", { inverseFunctional: true });
        c.property("org");
        c.property("empNo", { type: "integer" });
        c.property("parent");
        c.property("grandparent");
        c.property("likes", { disjointWith: "dislikes", asymmetric: true });
        c.property("dislikes");
        c.property("selfRef", { reflexive: true });
        c.hasKey("org", "empNo");
      });
      s.concept("SSN");
      s.concept("Org");
      s.propertyChain(["parent", "parent"], { implies: "grandparent" });
    });

    const w = schema.newWorld();
    w.individual("s1", { type: "SSN" });
    w.individual("acme", { type: "Org" });
    w.individual("p1", { type: "Person" }).set("ssn", "s1").set("org", "acme").set("empNo", 42);
    w.individual("p2", { type: "Person" }).set("ssn", "s1");
    w.individual("p3", { type: "Person" }).set("org", "acme").set("empNo", 42);
    w.individual("gp", { type: "Person" });
    w.individual("par", { type: "Person" }).set("parent", "gp");
    w.individual("child", { type: "Person" }).set("parent", "par").set("likes", "par");

    const snap = w.reason();
    assert.equal(snap.sameAs("p1", "p2"), true);
    assert.equal(snap.sameAs("p1", "p3"), true);
    assert.equal(snap.classifyValue("child", "grandparent", "gp"), "entailed");
    assert.equal(snap.classifyValue("child", "selfRef", "child"), "entailed");
    assert.equal(snap.classifyValue("child", "dislikes", "par"), "refuted");
    assert.equal(snap.classifyValue("par", "likes", "child"), "refuted");
    assert.equal(snap.classifyValue("child", "likes", "child"), "refuted");
    assert.ok(snap.negativeEvidence("child", "dislikes", "par"));
    assert.ok(snap.relationEvidence("child", "grandparent", "gp"));

    // Asymmetric conflict
    const bad = w.clone();
    bad.get("par").set("likes", "child");
    assert.throws(() => bad.reason(), InconsistencyError);
  });

  it("supports querying, sources, proofs, incremental reasoning, and Mermaid export", () => {
    const schema = define({ prefix: "https://example.org/q#" }, (s) => {
      const Node = s.concept("Node", (c) => {
        c.property("next", { multiple: true });
      });
      const Special = s.concept("Special", (c) => {
        c.subClassOf(Node);
        c.equivalentTo(someValuesFrom("next", { isA: Node }));
        return { label: () => "special" };
      });
      return { Node, Special };
    });

    const w = schema.newWorld();
    w.source("srcA", { name: "Source A", url: "https://example.org/a" });
    w.source("srcB", { name: "Source B" });
    w.individual("n1", { type: "Node", source: "srcA" }).set("next", ["n2"], { source: "srcB" });
    w.individual("n2", { type: "Node", source: "srcA" }).set("next", ["n3"]);
    w.individual("n3", { type: "Node", source: "srcA" });

    const snap1 = w.reason();
    assert.equal(snap1.instancesOf(schema.tokens.Special).length, 2);
    assert.equal(snap1.subjects("next", "n2")[0]?.id, "n1");
    const path = snap1.shortestPath("n1", "n3", "next");
    assert.equal(path?.length, 2);
    assert.deepEqual(snap1.essentialSources("n1", "Special"), ["srcA", "srcB"]);
    assert.equal(snap1.dependsOn("n1", "Special", "srcB"), true);
    assert.equal(snap1.factsFrom("srcB").length, 1);
    assert.ok(snap1.evidence("n1", "Special").toMermaid().includes("graph TD"));
    assert.ok(snap1.methodEvidence("n1", "label"));
    assert.ok(snap1.proofs("n1", "Special").proofs.length >= 1);

    // Incremental reasoning when only one individual changes
    w.individual("n4", { type: "Node" });
    const snap2 = w.reason({ previous: snap1 });
    assert.equal(snap2.incremental, true);
    assert.deepEqual(snap2.recomputedIds, ["n4"]);
  });

  it("supports Taxonomy, unsatisfiable concepts, SchemaDiff, SemanticDiff, and SchemaPreview", () => {
    const v1 = define({ prefix: "https://example.org/tax#" }, (s) => {
      s.concept("A", (c) => c.disjointWith("B"));
      s.concept("B");
      s.concept("C");
      s.concept("AB", (c) => {
        c.subClassOf("A");
        c.subClassOf("B");
      });
      s.concept("SubA", (c) => {
        c.subClassOf("A");
      });
      s.concept("RedundantSub", (c) => {
        c.subClassOf("SubA");
        c.subClassOf("A");
      });
    });

    assert.deepEqual(v1.unsatisfiableConcepts(), ["AB"]);
    assert.ok(v1.explainUnsatisfiable("AB"));
    assert.equal(v1.subsumption("SubA", "A"), "entailed");
    assert.equal(v1.disjointness("SubA", "B"), "entailed");
    assert.equal(v1.redundantAxioms().length, 1);
    assert.ok(v1.taxonomyToMermaid({ inferred: true }).includes("graph BT"));

    const v2 = define({ prefix: "https://example.org/tax#" }, (s) => {
      s.concept("A", (c) => c.disjointWith("B"));
      s.concept("B");
      s.concept("C");
      s.concept("D");
      s.concept("SubA", (c) => {
        c.subClassOf("A");
        c.subClassOf("C");
      });
    });

    const diff = v1.diff(v2);
    assert.equal(diff.directlyLoadable, false);
    const sem = diff.semanticDiff();
    assert.equal(sem.empty, false);
    assert.deepEqual(sem.addedConcepts, ["D"]);
    assert.ok(sem.addedSubsumptions.some(([c, p]) => c === "SubA" && p === "C"));

    const w1 = v1.newWorld();
    w1.individual("x", { type: "SubA" });
    const snap1 = w1.reason();
    const prev = diff.preview(snap1);
    assert.equal(prev.success, true);
    assert.equal(prev.after?.status("x", "C"), "entailed");
  });

  it("supports ValidationProfile, SHACL export, Contract, and Spec", () => {
    const schema = define({ prefix: "https://example.org/val#" }, (s) => {
      s.concept("Product", (c) => {
        c.property("sku", { type: "string", functional: true });
        c.property("price", { type: "integer", functional: true });
        c.property("items", { multiple: true });
        return { label: () => "product" };
      });
      s.concept("Part");
    });

    const prof = profile(schema, (p) => {
      p.concept("Product", (r) => {
        r.required("sku");
        r.pattern("sku", /^[A-Z]{2}-\d+$/);
        r.minValue("price", 100);
        r.maxValue("price", 10000);
        r.closed("items");
        r.registered("items");
      });
    });

    const w = schema.newWorld();
    w.individual("p1", { type: "Product" }).set("sku", "bad").set("price", 50).set("items", ["missing"]);
    const violations = prof.validate(w);
    assert.equal(violations.length, 4);
    assert.ok(prof.toShacl().includes("sh:NodeShape"));

    const c = contract(schema, (cb) => {
      cb.entails("p1", "Product");
      cb.respondsTo("p1", "label", { providedBy: "Product" });
      cb.entailsValue("p1", "price", 50);
    });
    assert.equal(c.validate(w.reason()).length, 0);

    const specRes = spec(schema, (sb) => {
      sb.scenario("product responds to label", (sc) => {
        sc.world.individual("p1", { type: "Product" });
        sc.entails("p1", "Product");
        sc.respondsTo("p1", "label", { providedBy: "Product" });
      });
    });
    assert.equal(specRes.scenarios, 1);
    assert.equal(specRes.assertions, 2);

    assert.throws(
      () =>
        spec(schema, (sb) => {
          sb.scenario("failing scenario", (sc) => {
            sc.world.individual("p1", { type: "Part" });
            sc.entails("p1", "Product");
          });
        }),
      SpecFailure,
    );
  });

  it("supports SnapshotDiff, whatIf, transaction, FactDiff, and 3-way merge", () => {
    const schema = define({ prefix: "https://example.org/edit#" }, (s) => {
      s.concept("Drink", (c) => {
        c.property("price", { type: "integer", functional: true });
        c.property("name", { type: "string", functional: true });
      });
      s.concept("Dairy", (c) => c.disjointWith("Plant"));
      s.concept("Plant");
    });

    const base = schema.newWorld();
    base.individual("d1", { type: "Drink" }).set("price", 500).set("name", "Latte");
    const snapBefore = base.reason();

    // whatIf
    const prev = base.whatIf((copy) => {
      copy.get("d1").set("price", 600);
    });
    assert.equal(prev.success, true);
    assert.equal(base.get("d1").get("price"), 500);

    // transaction rollback on conflict
    const txFail = base.transaction({}, (copy) => {
      copy.get("d1").assertType("Dairy").assertType("Plant");
    });
    assert.equal(txFail.committed, false);
    assert.ok(txFail.conflicts.length > 0);

    // FactDiff apply & reverse & JSON roundtrip
    const modified = base.clone();
    modified.get("d1").set("price", 550);
    const fd = base.factDiff(modified);
    assert.equal(fd.empty, false);
    const fdRoundtrip = FactDiff.fromJSON(
      schema,
      fd.toJSON({ compact: true }) as Record<string, unknown>,
      { base },
    );
    fdRoundtrip.applyTo(base);
    assert.equal(base.get("d1").get("price"), 550);
    fdRoundtrip.reverse().applyTo(base);
    assert.equal(base.get("d1").get("price"), 500);

    // SnapshotDiff
    const snapAfter = modified.reason();
    const sDiff = snapBefore.diff(snapAfter);
    assert.ok(sDiff);

    // 3-way merge with conflict resolution
    const local = base.clone();
    local.get("d1").set("price", 520).set("name", "Oat Latte");
    const remote = base.clone();
    remote.get("d1").set("price", 580);

    const m1 = base.merge(local, remote);
    assert.equal(m1.success, false);
    assert.equal(m1.conflicts.length, 1);
    const m2 = m1.resolve(() => "remote");
    assert.equal(m2.success, true);
    m2.applyTo(local);
    assert.equal(local.get("d1").get("price"), 580);
    assert.equal(local.get("d1").get("name"), "Oat Latte");
  });

  it("supports repairs, repairsFor, and temporal Timeline", () => {
    const schema = define({ prefix: "https://example.org/rep#" }, (s) => {
      const Drink = s.concept("Drink", (c) => {
        c.property("ingredients", { multiple: true });
      });
      const Dairy = s.concept("Dairy", (c) => c.disjointWith("Plant"));
      const Plant = s.concept("Plant");
      const DairyFree = s.concept("DairyFree", (c) => {
        c.subClassOf(Drink);
        c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
      });
      return { Drink, Dairy, Plant, DairyFree };
    });

    const w = schema.newWorld();
    w.individual("oats", { type: "Plant" });
    w.individual("milk", { type: "Dairy" });
    w.individual("latte", { type: ["Drink", "DairyFree"] })
      .set("ingredients", ["oats", "milk"])
      .closeProperty("ingredients");

    const report = w.repairs({ protectTypes: [["latte", "DairyFree"]] });
    assert.equal(report.resolved, false);
    assert.ok(report.candidates.length > 0);
    const best = report.candidates[0]!;
    const recheck = report.recheck(w, best);
    assert.equal(recheck.matched, true);
    const tx = report.applyTo(w, best);
    assert.equal(tx.committed, true);
    assert.equal(w.reason().status("latte", "DairyFree"), "entailed");

    // Timeline
    const tl = schema.newWorld().timeline();
    tl.assertType("oats", "Plant");
    tl.assertType("milk", "Dairy");
    tl.assertType("latte", "Drink");
    tl.set("latte", "ingredients", ["oats"], {
      closed: true,
      validFrom: "2026-01-01T00:00:00Z",
      validUntil: "2026-06-01T00:00:00Z",
    });
    tl.set("latte", "ingredients", ["milk"], {
      closed: true,
      validFrom: "2026-06-01T00:00:00Z",
      validUntil: "2026-12-01T00:00:00Z",
    });

    assert.equal(tl.reason({ at: "2026-03-01T00:00:00Z" }).status("latte", "DairyFree"), "entailed");
    assert.equal(tl.reason({ at: "2026-08-01T00:00:00Z" }).status("latte", "DairyFree"), "refuted");

    const intervals = tl.intervals("latte", {
      type: "DairyFree",
      status: "entailed",
      during: ["2026-01-01T00:00:00Z", "2026-12-01T00:00:00Z"],
    });
    assert.equal(intervals.length, 1);
    assert.equal(intervals[0]!.from.toISOString(), "2026-01-01T00:00:00.000Z");
    assert.equal(intervals[0]!.until.toISOString(), "2026-06-01T00:00:00.000Z");

    const tlDiff = tl.diff({ from: "2026-01-01T00:00:00Z", to: "2026-12-01T00:00:00Z" });
    assert.ok(tlDiff.events.length >= 1);

    const tlRoundtrip = Timeline.fromJSON(schema, tl.toJSON() as Record<string, unknown>);
    assert.equal(tlRoundtrip.facts.length, tl.facts.length);
  });

  it("supports JSON storage, Turtle export/import, and SPARQL SELECT/ASK", () => {
    const schema = define({ prefix: "https://example.org/sp#" }, (s) => {
      s.concept("Drink", (c) => {
        c.property("price", { type: "integer", functional: true });
        c.property("name", { type: "string", functional: true });
      });
      s.concept("Coffee", (c) => c.subClassOf("Drink"));
      s.concept("Tea", (c) => c.subClassOf("Drink"));
      s.concept("HotBeverage", (c) => c.equivalentTo(unionOf("Coffee", "Tea")));
    });

    const w = schema.newWorld();
    w.individual("latte", { type: "Coffee" }).set("price", 550).set("name", "Latte");
    w.individual("matcha", { type: "Tea" }).set("price", 480).set("name", "Matcha");
    w.assertDifferent("latte", "matcha");

    // JSON roundtrip
    const json = w.toJSON();
    const wFromJson = schema.worldFromJSON(json as unknown as Record<string, unknown>);
    assert.equal(w.sameFacts(wFromJson), true);

    // Turtle export & import roundtrip
    const schemaTtl = schema.toTurtle();
    assert.ok(schemaTtl.includes(":Coffee rdfs:subClassOf :Drink ."));
    const worldTtl = w.toTurtle();
    const wFromTtl = schema.worldFromTurtle(worldTtl);
    assert.equal(wFromTtl.get("latte").get("price"), 550);
    assert.equal(wFromTtl.get("matcha").get("name"), "Matcha");

    const snap = w.reason();
    assert.ok(snap.toTurtle().includes(":latte a :HotBeverage ."));

    // SPARQL SELECT with FILTER & ASK
    const rows = snap.sparql(`
      SELECT ?drink ?price WHERE {
        ?drink a :HotBeverage .
        ?drink :price ?price .
        FILTER (?price >= 500)
      }
    `);
    assert.ok(Array.isArray(rows));
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!["drink"], "latte");
    assert.equal(rows[0]!["price"], 550);

    const askRes = snap.sparql(`ASK WHERE { :matcha a :HotBeverage . }`);
    assert.equal(askRes, true);
  });
});
