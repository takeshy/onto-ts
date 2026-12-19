import assert from "node:assert/strict";
import { it } from "node:test";
import {
  evaluateFacts, evaluateOntologyTest, lintSchema, ontologyDocument,
  schemaFromJSON, validateOntology, worldFromFacts,
} from "../src/index.ts";

const draft = {
  format: "onto-schema/1",
  prefix: "https://example.org/shipping#",
  properties: { total: { type: "integer", functional: true } },
  concepts: {
    FreeShipping: {
      equivalentTo: [{ op: "dataSome", property: "total", range: { gte: 5000 } }],
    },
  },
};
const schema = schemaFromJSON(draft);
const facts = {
  individuals: { below: { values: { total: 4999 } }, exact: { values: { total: 5000 } }, missing: {} },
};
const input = {
  ...facts,
  expected: {
    below: { FreeShipping: "refuted" },
    exact: { FreeShipping: "entailed" },
    missing: { FreeShipping: "unknown" },
  },
};
const ja = { lang: "ja" };
const japanese = /[ぁ-んァ-ン一-龯]/u;

it("defaults to English throughout the evidence tree and localizes all three outcomes per call", () => {
  const en = evaluateOntologyTest(schema, input);
  const jp = evaluateOntologyTest(schema, input, ja);
  assert.equal(en.status, "ok");
  assert.equal(jp.status, "ok");
  assert.deepEqual(en.checks, jp.checks);
  assert.deepEqual(en.checks?.map(c => c.actual), ["refuted", "entailed", "unknown"]);
  assert.doesNotMatch(JSON.stringify(en), japanese);
  assert.match(en.individuals[1]!.concepts[0]!.explanation, /at least 5000/);
  assert.match(en.individuals[2]!.concepts[0]!.missing![0]!.message, /No known :total value/);
  assert.match(jp.individuals[0]!.concepts[0]!.explanation, /範囲外/);
  assert.match(jp.individuals[1]!.concepts[0]!.explanation, /5000 以上/);
  assert.match(jp.individuals[2]!.concepts[0]!.missing![0]!.message, /確認されていません/);
  assert.deepEqual(evaluateOntologyTest(schema, input, { lang: "ja-JP" }), jp);
  for (const lang of ["en", "en-US", null]) {
    assert.deepEqual(evaluateOntologyTest(schema, JSON.stringify(input), { lang }), en);
  }
});

it("renders the same snapshot and proof in both languages without mutating either", () => {
  const snap = worldFromFacts(schema, facts).reason();
  const proof = snap.evidence("missing", "FreeShipping");
  assert.match(proof.toMermaid(ja), /確認されていません/);
  assert.doesNotMatch(proof.toMermaid(), japanese);
  assert.match(proof.toText(ja), /証明できません/);
  assert.match(proof.toText(), /available facts/);
  assert.deepEqual(proof.toJSON(), JSON.parse(JSON.stringify(proof)));
  assert.match(snap.explainNot("missing", "FreeShipping", ja), /5000 以上/);
  assert.match(snap.explainNot("missing", "FreeShipping"), /at least 5000/);
  assert.match(snap.missingFacts("missing", "FreeShipping", ja)[0]!.message, /確認されていません/);
  assert.match(snap.report("missing").concepts[0]!.missing![0]!.message, /at least 5000/);
});

it("uses localized labels and preserves untagged user content", () => {
  const named = { ...draft, title: "配送規定", concepts: {
    Member: { annotations: [
      { kind: "pref_label", lang: "ja", text: "会員" },
      { kind: "pref_label", lang: "en", text: "Member" },
    ] },
    Other: { label: "その他" },
  } };
  const en = validateOntology(named, { draft: true });
  const jp = validateOntology(named, { draft: true, lang: "ja-JP" });
  assert.ok(en.ok && jp.ok);
  assert.deepEqual(en.summary.concepts.map(c => c.label), ["Member", "その他"]);
  assert.deepEqual(jp.summary.concepts.map(c => c.label), ["会員", "その他"]);
  assert.equal(en.summary.title, "配送規定");
  const snap = en.schema.newWorld();
  snap.individual("person");
  assert.match(snap.reason().report("person", { lang: "en-US" }).concepts[0]!.missing![0]!.message, /Specify whether.*Member/);
  assert.match(snap.reason().report("person", ja).concepts[0]!.missing![0]!.message, /会員/);
});

it("localizes schema diagnostics and lint while preserving issue paths", () => {
  for (const bad of ["# empty", "{", { "@graph": [] }, { ...draft, concepts: { Order: { subClassOf: ["Missing"] } } },
    { ...draft, concepts: { Order: { equivalentTo: [{ op: "typo" }] } } }]) {
    const en = validateOntology(bad, { draft: true });
    const jp = validateOntology(bad, { draft: true, ...ja });
    assert.ok(!en.ok && !jp.ok);
    assert.deepEqual(en.issues.map(i => i.path), jp.issues.map(i => i.path));
    assert.doesNotMatch(JSON.stringify(en.issues), japanese);
    assert.match(jp.issues[0]!.message, japanese);
  }
  const unused = schemaFromJSON({ ...draft, properties: { ...draft.properties, unused: { type: "string" } } });
  const note = ontologyDocument(unused);
  const jp = validateOntology(note, ja);
  assert.ok(jp.ok);
  assert.deepEqual(jp.lint, lintSchema(unused, ja));
  assert.equal(jp.lint[0]!.code, "unused_property");
  assert.match(jp.lint[0]!.message, japanese);
  assert.doesNotMatch(JSON.stringify(lintSchema(unused)), japanese);
});

it("localizes malformed facts, invalid expectations and contradictions", () => {
  for (const bad of [
    "{", {}, { individuals: { order: { values: { total: "wrong" } } } },
    { individuals: { order: { types: ["Missing"] } } },
    { ...input, expected: { exact: { FreeShipping: "maybe" } } },
  ]) {
    const en = evaluateOntologyTest(schema, bad);
    const jp = evaluateOntologyTest(schema, bad, ja);
    assert.equal(en.status, "invalid_facts");
    assert.equal(jp.status, "invalid_facts");
    assert.deepEqual(en.issues.map(i => i.path), jp.issues.map(i => i.path));
    assert.doesNotMatch(JSON.stringify(en.issues), japanese);
    assert.match(jp.issues[0]!.message, japanese);
  }
  const conflict = { individuals: { order: { types: ["FreeShipping"], values: { total: 10 } } } };
  const en = evaluateFacts(schema, conflict);
  const jp = evaluateFacts(schema, conflict, ja);
  assert.equal(en.status, "inconsistent");
  assert.equal(jp.status, "inconsistent");
  assert.doesNotMatch(JSON.stringify(en.conflicts), japanese);
  assert.match(jp.conflicts[0]!.explanation, /5000 以上/);
});
