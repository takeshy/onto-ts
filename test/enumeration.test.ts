import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  complementOf, define, factsJSONSchema, FactsJSONError, generateTypes, hasValue, InconsistencyError,
  schemaFromJSON, schemaFromJSONLD, schemaToJSON, schemaToJSONLD, validateOntology, worldFromFacts, World,
} from "../src/index.ts";

const prefix = "https://example.org/e#";
const levels = define({ prefix }, (s) => {
  s.concept("Level", (c) => c.oneOf(["beginner", "intermediate", "advanced"]));
  s.concept("Session", (c) => {
    c.property("level", { range: "Level", multiple: true });
  });
  s.concept("ForBeginners", (c) => c.equivalentTo(hasValue("level", "beginner")));
  s.concept("NotForBeginners", (c) => c.equivalentTo(complementOf("ForBeginners")));
});
const session = (level: string[], closed = true) => worldFromFacts(levels, {
  individuals: { s: { types: ["Session"], values: { level }, ...(closed ? { closed: ["level"] } : {}) } },
}).reason();

describe("oneOf", () => {
  it("makes the listed individuals members that differ, without stating it in the facts", () => {
    const snap = session(["advanced"]);
    assert.equal(snap.status("advanced", "Level"), "entailed");
    assert.equal(snap.status("beginner", "Level"), "entailed");
    assert.equal(snap.status("s", "ForBeginners"), "refuted");
    assert.equal(snap.status("s", "NotForBeginners"), "entailed");
    assert.equal(session(["beginner", "advanced"]).status("s", "ForBeginners"), "entailed");
    assert.equal(session(["advanced"], false).status("s", "ForBeginners"), "unknown", "the list may go on");
  });

  it("reports an unknown name in JSON facts as an input error", () => {
    const bad = (individuals: object, path: string) => assert.throws(() => worldFromFacts(levels, { individuals }), (error: unknown) => {
      assert.ok(error instanceof FactsJSONError);
      assert.deepEqual(error.issues.map((i) => i.path), [path]);
      assert.match(error.issues[0]!.message, /beginner, intermediate, advanced/);
      return true;
    });
    bad({ s: { values: { level: ["beginner", "expert"] } } }, "$.individuals.s.values.level");
    bad({ s: { notValues: { level: "expert" } } }, "$.individuals.s.notValues.level");
    bad({ expert: { types: ["Level"] } }, "$.individuals.expert.types[0]");
  });

  it("follows OWL in the World API: another name is one of the members, until it differs from all of them", () => {
    const world = levels.newWorld();
    world.individual("s", { type: "Session" }).set("level", ["expert"]).closeProperty("level");
    world.individual("expert");
    assert.equal(world.reason().status("expert", "Level"), "entailed", "from the range");
    assert.equal(world.reason().status("s", "ForBeginners"), "unknown");
    world.assertDifferent("expert", "intermediate").assertDifferent("expert", "advanced");
    const one = world.reason();
    assert.ok(one.sameAs("expert", "beginner"), "only one is left");
    assert.equal(one.status("s", "ForBeginners"), "entailed");
    world.assertDifferent("expert", "beginner");
    assert.throws(() => world.reason(), InconsistencyError);

    const other = levels.newWorld();
    other.individual("x");
    for (const m of ["beginner", "intermediate"]) other.assertDifferent("x", m);
    assert.equal(other.reason().status("x", "Level"), "unknown");
    other.assertDifferent("x", "advanced");
    assert.equal(other.reason().status("x", "Level"), "refuted");
    assert.match(other.reason().explainNot("x", "Level"), /differs from every individual/);
  });

  it("does not let two listed individuals be the same", () => {
    const world = levels.newWorld();
    world.individual("beginner"); world.individual("advanced");
    world.assertSame("beginner", "advanced");
    assert.throws(() => world.reason(), InconsistencyError);
  });

  it("gives the same result when a later snapshot builds on an earlier one", () => {
    const world = levels.newWorld();
    world.individual("a", { type: "Session" }).set("level", ["advanced"]).closeProperty("level");
    world.individual("b", { type: "Session" }).set("level", ["beginner"]);
    const first = world.reason();
    world.get("b").set("level", ["advanced"]).closeProperty("level");
    const next = world.reason({ previous: first }), full = world.reason();
    for (const id of ["a", "b"]) assert.equal(next.status(id, "ForBeginners"), full.status(id, "ForBeginners"));
    assert.equal(World.fromSnapshot(full).reason().status("b", "ForBeginners"), "refuted");
    assert.equal(levels.worldFromJSON(JSON.parse(JSON.stringify(world.toJSON()))).reason().status("b", "ForBeginners"), "refuted");
  });

  it("refuses an empty or repeated list and a second definition", () => {
    const make = (concept: object) => () => schemaFromJSON({ format: "onto-schema/1", prefix, concepts: { A: {}, L: concept } });
    assert.throws(make({ oneOf: [] }));
    assert.throws(make({ oneOf: ["a", "a"] }));
    assert.throws(make({ oneOf: ["a"], equivalentTo: ["A"] }), /oneOf/);
  });

  it("survives JSON and JSON-LD, and offers the choices to forms and types", () => {
    for (const copy of [schemaFromJSON(schemaToJSON(levels)), schemaFromJSONLD(schemaToJSONLD(levels))]) {
      assert.equal(copy.fingerprint, levels.fingerprint);
      assert.deepEqual(copy.conceptMeta("Level").members, ["beginner", "intermediate", "advanced"]);
    }
    const graph = schemaToJSONLD(levels)["@graph"];
    assert.ok(graph.some((n) => n["@type"] === "owl:AllDifferent"));
    assert.equal(graph.filter((n) => n["@type"] === "owl:NamedIndividual").length, 3);
    assert.deepEqual(levels.valueChoices("level"), ["beginner", "intermediate", "advanced"]);
    assert.match(generateTypes(levels), /"level"\?: OneOrMany<"beginner" \| "intermediate" \| "advanced">/);
    assert.match(JSON.stringify(factsJSONSchema(levels)), /"enum":\["beginner","intermediate","advanced"\]/);
    assert.ok(levels.toTurtle().includes("owl:oneOf ( :beginner :intermediate :advanced )"));
  });

  it("wants the difference declared in JSON-LD, as OWL does not assume it", () => {
    const doc = schemaToJSONLD(levels);
    const without = { ...doc, "@graph": doc["@graph"].filter((n) => n["@type"] !== "owl:AllDifferent") };
    const result = validateOntology(without);
    assert.ok(!result.ok && /AllDifferent/.test(result.issues[0]!.message));
    const stray = { ...doc, "@graph": [...doc["@graph"], { "@id": "ex:someone", "@type": "owl:NamedIndividual" }] };
    assert.equal(validateOntology(stray).ok, false);
  });
});

const subjects = (distinct: boolean) => define({ prefix }, (s) => {
  s.vocabulary("subjects", (v) => {
    if (distinct) v.distinct();
    v.term("programming"); v.term("typescript", {}, (t) => t.broader("programming"));
    v.term("ts", { deprecated: true, replacedBy: "typescript" }); v.term("old", { deprecated: true });
    v.term("jazz");
  });
  s.concept("Session", (c) => { c.property("subject", { vocabulary: "subjects", multiple: true }); });
  s.concept("Programming", (c) => c.equivalentTo(hasValue("subject", "programming", { includeNarrower: true })));
  s.concept("Typescript", (c) => c.equivalentTo(hasValue("subject", "typescript")));
  s.concept("NeedsJazz", (c) => c.subClassOf(hasValue("subject", "jazz")));
});
const about = (distinct: boolean, subject: string[], more: object = { closed: ["subject"] }) =>
  worldFromFacts(subjects(distinct), { individuals: { s: { types: ["Session"], values: { subject }, ...more } } }).reason();

describe("closed vocabulary values", () => {
  it("refutes a term outside a closed list only when the terms are declared distinct", () => {
    assert.equal(about(true, ["jazz"]).status("s", "Programming"), "refuted");
    assert.equal(about(true, ["jazz"]).status("s", "Typescript"), "refuted");
    assert.equal(about(true, []).status("s", "Typescript"), "refuted");
    assert.equal(about(false, ["jazz"]).status("s", "Programming"), "unknown", "SKOS does not say that terms differ");
    assert.equal(about(true, ["jazz"], {}).status("s", "Programming"), "unknown", "the list may go on");
    assert.match(about(true, ["jazz"]).explainNot("s", "Typescript"), /closed set of :subject values excludes :typescript/);
  });

  it("keeps the hierarchy and compares deprecated terms by their replacement", () => {
    assert.equal(about(true, ["typescript"]).status("s", "Programming"), "entailed");
    assert.equal(about(true, ["programming"]).status("s", "Typescript"), "refuted");
    assert.equal(about(true, ["ts"]).status("s", "Typescript"), "unknown", "the old name of the same subject");
    assert.equal(about(true, ["ts"]).status("s", "Programming"), "unknown");
    assert.equal(about(true, ["old"]).status("s", "Typescript"), "unknown", "nothing says what it became");
  });

  it("finds a required term outside the closed list", () => {
    const facts = { individuals: { s: { types: ["Session", "NeedsJazz"], values: { subject: ["typescript"] }, closed: ["subject"] } } };
    assert.throws(() => worldFromFacts(subjects(true), facts).reason(), InconsistencyError);
    worldFromFacts(subjects(false), facts).reason();
  });

  it("survives JSON and JSON-LD, and changes the fingerprint", () => {
    const schema = subjects(true);
    for (const copy of [schemaFromJSON(schemaToJSON(schema)), schemaFromJSONLD(schemaToJSONLD(schema))]) assert.equal(copy.fingerprint, schema.fingerprint);
    assert.equal(schemaFromJSONLD(schemaToJSONLD(schema)).vocabulary("subjects").distinct, true);
    assert.equal(schemaFromJSONLD(schemaToJSONLD(subjects(false))).vocabulary("subjects").distinct, false);
    assert.notEqual(schema.fingerprint, subjects(false).fingerprint);
  });

  it("does not take terms linked as exact matches for different ones", () => {
    assert.throws(() => define({ prefix }, (s) => {
      s.vocabulary("other", (v) => v.term("x"));
      s.vocabulary("mine", (v) => {
        v.distinct();
        for (const name of ["a", "b"]) v.term(name, {}, (t) => t.exactMatch("other", "x"));
      });
    }), /exact matches/);
  });

  it("still closes only object and vocabulary properties", () => {
    const schema = define({ prefix }, (s) => { s.concept("A", (c) => { c.property("n", { type: "integer" }); }); });
    assert.throws(() => schema.newWorld().individual("a").closeProperty("n"));
  });
});
