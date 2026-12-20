import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import {
  checkOntologyRevision, compareOntologySuites, compileDecisionTable, extractOntologyTests,
  ontologyDocument, updateOntologyDocument, renderDecisionReport, schemaFromJSON, validateOntology, worldFromFacts,
  type DecisionTable, type FactsJSON,
} from "../src/index.ts";

const example = (name: string) => readFileSync(new URL("../examples/" + name, import.meta.url), "utf8");
const note = example("purchase-policy.md");
const parsed = validateOntology(note);
assert.ok(parsed.ok);
const base = parsed.schema;
const original: DecisionTable = JSON.parse(example("purchase-table.json"));
const revised = { ...original, rows: original.rows.map(row => row.id === "Special" ? { ...row, priority: 15 } : row) };
const oldPolicy = compileDecisionTable(base, original);
const nextPolicy = compileDecisionTable(base, revised);
const sample = JSON.parse(extractOntologyTests(note)[0]!);

it("compares final outcomes even when row predicates and their fingerprints are identical", () => {
  assert.equal(oldPolicy.schema.fingerprint, nextPolicy.schema.fingerprint);
  const result = checkOntologyRevision(oldPolicy.schema, nextPolicy.schema, note);
  assert.equal(result.ok, false);
  assert.ok(result.failures.includes("decision_change"));
  const changes = result.comparison.decisions!.comparisons.filter(c => c.changed);
  assert.deepEqual(changes.map(c => [c.individual, c.before.outcome, c.after.outcome]), [["specialItem", "manager", "standard"]]);
  const same = checkOntologyRevision(base, base, note, {
    beforeTable: original, afterTable: { ...original, rows: [...original.rows].reverse() }, failOnBasisChange: true,
  });
  assert.equal(same.ok, true);
});

it("replays all original blocks with embedded tables and refuses missing tables or inconsistent exports", () => {
  const cases = [sample, sample];
  const markdown = (table: DecisionTable) => ontologyDocument(oldPolicy.schema, { facts: cases,
    body: "```decision-table\n" + JSON.stringify(table) + "\n```" });
  const before = validateOntology(markdown(original)), after = validateOntology(markdown(revised));
  assert.ok(before.ok && after.ok);
  const result = compareOntologySuites(before.schema, after.schema, markdown(original));
  assert.equal(result.decisions?.changed, 2);
  assert.equal(result.decisions?.comparisons.length, 12);
  assert.ok(checkOntologyRevision(before.schema, base, note).failures.includes("decision_unavailable"));
  assert.equal(validateOntology(markdown(original).replace('"special":true', '"special":false')).ok, false);
  assert.equal(validateOntology(markdown(original).replace('"subject":', '"unknown":')).ok, false);
});

it("persists priority edits on Markdown updates and keeps a single table block", () => {
  const before = ontologyDocument(oldPolicy.schema, { body: "Keep this text.", facts: sample }).replaceAll("\n", "\r\n");
  const updated = updateOntologyDocument(before, nextPolicy.schema, [sample]);
  assert.equal(updated.match(/```decision-table/g)?.length, 1);
  assert.ok(updated.includes("Keep this text.") && !/(?<!\r)\n/.test(updated));
  const after = validateOntology(updated);
  assert.ok(after.ok);
  const result = checkOntologyRevision(oldPolicy.schema, after.schema, before);
  assert.equal(result.comparison.decisions!.changed, 1);
  assert.equal(result.comparison.decisions!.comparisons.find(c => c.individual === "approved")?.basisChanged, false);
  assert.equal(validateOntology(updateOntologyDocument(note, nextPolicy.schema, [sample])).ok, true);
});

it("distinguishes evidence changes, unavailable inputs and changes to exclusion status", () => {
  const priority = { ...original, rows: original.rows.map(r => r.id === "Special" ? { ...r, priority: 31 } : r) };
  const options = { beforeTable: original, afterTable: priority };
  assert.equal(checkOntologyRevision(base, base, note, options).ok, true);
  assert.ok(checkOntologyRevision(base, base, note, { ...options, failOnBasisChange: true }).failures.includes("basis_change"));
  const exclude = { ...original, rows: original.rows.map(r => r.id === "Personal" ? { ...r, outcome: "standard" } : r) };
  const result = checkOntologyRevision(base, base, note, { beforeTable: original, afterTable: exclude });
  assert.equal(result.comparison.decisions?.comparisons.find(c => c.individual === "excluded")?.before.status, "notApplicable");
  assert.equal(result.ok, false);
  const bad = checkOntologyRevision(base, base, [{ individuals: { x: { types: ["Missing"] } } }], options);
  assert.ok(bad.comparison.decisions!.errors.length);
  assert.equal(bad.ok, false);
});

it("detects deleted vocabulary terms even when no baseline case uses them", () => {
  const colors = (names: string[]) => schemaFromJSON({ format: "onto-schema/1", prefix: base.prefix,
    vocabularies: { Colors: { terms: Object.fromEntries(names.map(name => [name, {}])) } },
    properties: { color: { vocabulary: "Colors", multiple: false } }, concepts: { Item: { properties: ["color"] } } });
  const before = colors(["blue", "red"]), after = colors(["blue"]);
  const input = (color: string) => ({ individuals: { x: { types: ["Item"], values: { color } } } });
  const cases = [{ ...input("blue"), expected: { x: { Item: "entailed" } } }];
  assert.throws(() => worldFromFacts(after, input("red")));
  const checked = checkOntologyRevision(before, after, cases);
  assert.equal(before.diff(after).storageCompatible, false);
  assert.deepEqual(checked.compatibility.removedTerms, [{ vocabulary: "Colors", term: "red" }]);
  assert.deepEqual(checked.failures, ["incompatible"]);
  assert.equal(checkOntologyRevision(after, before, cases).ok, true);
  const empty = schemaFromJSON({ format: "onto-schema/1", prefix: base.prefix, concepts: { Item: {} } });
  assert.deepEqual(before.diff(empty).removedVocabularies, ["Colors"]);
  assert.equal(before.diff(empty).removedTerms.length, 2);
});

it("scopes inputs, fact sources and relation pairs in both report formats", () => {
  const facts: FactsJSON = {
    individuals: { a: { types: ["PurchaseRequest"], values: { amount: 29800 }, valueSources: { amount: ["slip"] } },
      unrelated: { values: { amount: 1234567 }, valueSources: { amount: ["hidden"] } } },
    different: [["a", "unrelated"]], sources: { slip: { name: "Receipt A" }, hidden: { name: "Private file" } },
  };
  const report = worldFromFacts(base, facts).reason().report("a", { concepts: ["FastTrack"] });
  for (const format of ["markdown", "html"] as const) {
    const output = renderDecisionReport(report, { format, facts });
    assert.match(output, /Receipt A/);
    assert.doesNotMatch(output, /unrelated|1234567|Private file|hidden/);
    assert.match(renderDecisionReport(report, { format, facts, scope: "all" }), /Private file/);
  }
  assert.doesNotMatch(renderDecisionReport({ ...report, facts } as typeof report), /unrelated/);
});

it("encodes paths and row indices distinctly in layout, facts, mapping and resumed sessions", () => {
  const schema = schemaFromJSON({ format: "onto-schema/1", prefix: base.prefix,
    properties: { bill: { type: "object", range: "Bill", multiple: true }, bill_to: { type: "object", range: "Person" },
      bill_1: { type: "object", range: "Person" }, to: { type: "object", range: "Person" }, amount: { type: "integer", functional: true } },
    concepts: { Order: { properties: ["bill", "bill_to", "bill_1"] }, Bill: { properties: ["to"] }, Person: { properties: ["amount"] } } });
  const form = schema.form("Order");
  const answers = schema.mapping("Order", { "bill/to/amount": "nested", "bill_to/amount": "direct",
    "bill[1]/to/amount": "second", "bill_1/amount": "literal" }).answers({ nested: 1, direct: 2, second: 3, literal: 4 });
  const session = form.session(answers);
  const groups = form.layout(answers).groups;
  assert.equal(new Set(groups.map(g => g.individual)).size, groups.length);
  for (const g of form.groups) assert.equal(g.individual, groups.find(h => h.key === g.key)?.individual);
  const restored = form.resume(JSON.parse(JSON.stringify(session))).result;
  for (const [key, value] of Object.entries(answers)) {
    const group = groups.find(g => g.key === key.slice(0, key.lastIndexOf("/")))!;
    assert.equal(restored.facts.individuals[group.individual]!.values?.amount, value);
  }
});
