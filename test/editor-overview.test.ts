import assert from "node:assert/strict";
import { it } from "node:test";
import { overview, traceOverview } from "../packages/studio/src/editor-overview-model.ts";
import { schemaFromJSON, worldFromFacts, type SchemaJSON } from "../src/index.ts";

const model: SchemaJSON = {
  format: "onto-schema/1", prefix: "https://example.org/o#",
  properties: { seats: { type: "integer", functional: true }, requires: { multiple: true }, event: { functional: true } },
  concepts: {
    Event: { properties: ["seats", "requires"] },
    Owned: {},
    Laptop: { subClassOf: ["Owned"] },
    HasSeats: { equivalentTo: [{ op: "dataSome", property: "seats", range: { gte: 1 } }] },
    Ready: { equivalentTo: [{ op: "all", property: "requires", isA: "Owned" }] },
    Open: { equivalentTo: ["HasSeats"] },
    Fits: { equivalentTo: ["Open", "Ready"] },
    Accepted: { equivalentTo: [{ op: "some", property: "event", isA: "Open" }] },
    Either: { equivalentTo: [{ op: "union", of: ["Fits", { op: "not", of: "Laptop" }] }] },
  },
};
const graph = overview(model, "en");
const trace = (individual: string, concept: string) => traceOverview(graph, worldFromFacts(schemaFromJSON(model), { individuals: {
  e: { types: ["Event"], values: { seats: 0, requires: ["pen", "cup"] }, closed: ["requires"] },
  none: { types: ["Event"], closed: ["requires"] }, pen: { types: ["Owned"] }, cup: { notTypes: ["Owned"] }, a: { values: { event: "e" } },
} }).reason(), individual, concept);

it("puts each concept to the right of every concept that uses it, and leaves out those in no rule", () => {
  const column = (name: string) => graph.columns.findIndex(names => names.includes(name));
  for (const [name, node] of graph.nodes) for (const { to } of node.refs) assert.ok(column(name) < column(to), `${name} -> ${to}`);
  assert.deepEqual(graph.columns[0], ["Either", "Accepted"]);
  assert.deepEqual(graph.others, ["Event"]);
  assert.equal(graph.columns.flat().length, graph.nodes.size);
  assert.deepEqual(graph.nodes.get("HasSeats")!.lines, [{ text: "seats ≥ 1", property: "seats" }]);
  assert.deepEqual(graph.nodes.get("Fits")!.lines, [], "the arrows say it");
  assert.equal(graph.nodes.get("Laptop")!.refs[0]!.required, true);
});

it("draws concepts that refer to each other", () => {
  const cycle = overview({ ...model, concepts: { A: { subClassOf: ["B"] }, B: { subClassOf: ["A"] } } }, "en");
  assert.deepEqual(cycle.columns, [["A"], ["B"]]);
});

it("follows a result to the individuals behind it and the values that decided it", () => {
  const result = trace("e", "Fits");
  assert.deepEqual([...result.keys()].sort(), ["Fits", "HasSeats", "Open", "Owned", "Ready"]);
  assert.deepEqual(result.get("HasSeats"), { individuals: [{ id: "e", status: "refuted" }], values: [[0]] });
  assert.deepEqual(result.get("Owned")!.individuals, [{ id: "pen", status: "entailed" }, { id: "cup", status: "refuted" }]);
  assert.deepEqual(trace("a", "Accepted").get("Open")!.individuals, [{ id: "e", status: "refuted" }]);
  const none = trace("none", "Fits");
  assert.deepEqual(none.get("HasSeats")!.values, [null], "not given");
  assert.deepEqual(none.get("Ready")!.values, [[]], "given as an empty list");
  assert.deepEqual(none.get("Owned")!.individuals, []);
});
