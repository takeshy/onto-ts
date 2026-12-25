import assert from "node:assert/strict";
import { it } from "node:test";
import { renameIndividual } from "../packages/studio/src/editor-cases.ts";
import { editDiagram, removeMember, renameMember, valueChoices } from "../packages/studio/src/editor-model.ts";
import { evaluateOntologySuite, schemaFromJSON, type OntologyTestJSON, type SchemaJSON } from "../src/index.ts";

const model: SchemaJSON = {
  format: "onto-schema/1", prefix: "https://example.org/e#",
  properties: { level: { range: "Level", multiple: true }, note: { type: "string", multiple: true }, near: { multiple: true } },
  concepts: {
    Level: { oneOf: ["low", "high"] },
    Session: { properties: ["level", "note", "near"] },
    Easy: { equivalentTo: [{ op: "union", of: [{ op: "hasValue", property: "level", value: "low" }, { op: "hasValue", property: "note", value: "low" }] }] },
  },
};
const cases: OntologyTestJSON[] = [{
  individuals: { low: { types: ["Level"] }, s: { types: ["Session"], values: { level: ["low"], note: ["low"] } }, t: { values: { near: "low" } } },
  different: [["low", "s"]], expected: { s: { Easy: "entailed" }, low: { Level: "entailed" } },
}];

it("offers the listed individuals for a condition, and nothing where any individual fits", () => {
  assert.deepEqual(valueChoices(model, "level"), ["low", "high"]);
  assert.equal(valueChoices(model, "near"), null);
});

it("renames a listed individual in the list, the conditions and the test data, but not in text", () => {
  const next: SchemaJSON = JSON.parse(editDiagram(model, renameMember(model, "low", "beginner")));
  assert.deepEqual(next.concepts.Level!.oneOf, ["beginner", "high"]);
  assert.deepEqual(next.concepts.Easy!.equivalentTo, [{ op: "union", of: [
    { op: "hasValue", property: "level", value: "beginner" }, { op: "hasValue", property: "note", value: "low" }] }]);
  const schema = schemaFromJSON(model), renamed = renameIndividual(schema, cases, "low", "beginner");
  assert.deepEqual(renamed, [{
    individuals: { beginner: { types: ["Level"] }, s: { types: ["Session"], values: { level: ["beginner"], note: ["low"] } }, t: { values: { near: "beginner" } } },
    different: [["beginner", "s"]], expected: { s: { Easy: "entailed" }, beginner: { Level: "entailed" } },
  }]);
  assert.equal(evaluateOntologySuite(schemaFromJSON(next), renamed).failed, 0);
  assert.deepEqual(renameIndividual(schema, renamed, "beginner", "low"), cases, "and back");
  assert.throws(() => renameIndividual(schema, cases, "low", "s", "en"), /already has an individual named s/);
});

it("does not merge two listed individuals or remove one that a condition uses", () => {
  assert.throws(() => editDiagram(model, renameMember(model, "low", "high")));
  assert.throws(() => removeMember(model, "Level", "low", "en"), /condition of Easy uses low/);
  const next: SchemaJSON = JSON.parse(editDiagram(model, [removeMember(model, "Level", "high")]));
  assert.deepEqual(next.concepts.Level!.oneOf, ["low"]);
  const plain: SchemaJSON = { ...next, concepts: { ...next.concepts, Easy: {} } };
  assert.equal(JSON.parse(editDiagram(plain, [removeMember(plain, "Level", "low")])).concepts.Level.oneOf, undefined);
});
