import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  checkOntologyRevision, compareOntologySuites, compileDecisionTable, extractOntologyTests, ontologyDocument,
  renderDecisionReport, replayAudit, schemaFromJSON, schemaToJSON, validateOntology, worldFromFacts,
  type DecisionTable, type Formulas, type OntologyTestJSON,
} from "../src/index.ts";

const read = (file: string) => readFileSync(new URL("../examples/" + file, import.meta.url), "utf8");
const note = read("purchase-policy.md");
const result = validateOntology(note);
assert.ok(result.ok);
const { schema } = result;
const table: DecisionTable = JSON.parse(read("purchase-table.json"));
const { expected, ...facts }: OntologyTestJSON = JSON.parse(extractOntologyTests(note)[0]!);
const snapshot = worldFromFacts(schema, facts).reason();
const formulas: Formulas = JSON.parse(read("purchase-formulas.json"));
const bindings = JSON.parse(read("purchase-bindings.json"));

describe("decision tables", () => {
  it("keeps exclusion, exceptions, defaults and missing high-priority answers separate from OWL", () => {
    const policy = compileDecisionTable(schema, { ...table, rows: [...table.rows].reverse() });
    for (const [id, outcome] of Object.entries({ approved: "simplified", specialItem: "manager", newVendor: "standard", limit: "standard" })) {
      const decision = policy.evaluate(facts, id);
      assert.equal(decision.status, "decided");
      assert.equal(decision.outcome, outcome);
      assert.ok(decision.report.concepts.some(c => c.citations.some(s => s.id === "policy")));
    }
    assert.equal(policy.evaluate(facts, "excluded").status, "notApplicable");
    assert.equal(policy.evaluate(facts, "pending").status, "unknown");
    assert.equal(policy.evaluate(facts, "pending").outcome, null);
    assert.equal(snapshot.status("specialItem", "FastTrack"), "entailed");
    assert.equal(schema.concepts.has("Personal"), false);
    assert.deepEqual(policy.diagnose().issues, []);
    const roundTrip = validateOntology(ontologyDocument(policy.schema));
    assert.ok(roundTrip.ok);
    assert.equal(roundTrip.schema.fingerprint, policy.schema.fingerprint);
    assert.throws(() => policy.evaluate({ individuals: { x: { types: ["Personal"] } } }, "x"), /Cannot assert/);
  });

  it("finds gaps, equivalent boundaries, conflicting matches and unreachable rules without guessing after truncation", () => {
    const row = (id: string, priority: number, amount: { lt?: number; gt?: number; lte?: number }) =>
      ({ id, priority, when: { amount }, outcome: id });
    const policy = compileDecisionTable(schema, { subject: "PurchaseRequest", rows: [
      row("Below", 2, { lt: 30000 }), row("Above", 2, { gt: 30000 }),
      row("Hidden", 1, { lt: 20000 }), row("Equal", 2, { lte: 29999 }),
    ] });
    assert.equal(policy.evaluate(facts, "approved").status, "conflict");
    assert.equal(policy.evaluate(facts, "limit").status, "noMatch");
    const { issues } = policy.diagnose();
    assert.equal(issues.find(i => i.code === "gap")?.example?.amount, 30000);
    assert.ok(issues.some(i => i.code === "duplicate"));
    assert.ok(issues.some(i => i.code === "conflict"));
    assert.deepEqual(issues.find(i => i.code === "unreachable")?.rows, ["Hidden"]);
    const short = policy.diagnose(1);
    assert.ok(short.truncated && short.issues.every(i => i.code !== "unreachable"));
    assert.throws(() => policy.diagnose(0));
  });

  it("validates expressions and finds the missing leap day", () => {
    const base = schemaFromJSON({ format: "onto-schema/1", prefix: schema.prefix, concepts: { Day: {} },
      properties: { date: { type: "date", functional: true }, text: { type: "string" } } });
    const before = { id: "Before", priority: 1, outcome: "A", when: { date: { lt: "2024-02-29" } } };
    const after = { ...before, id: "After", when: { date: { gte: "2024-03-01" } } };
    const compile = (rows: DecisionTable["rows"]) => compileDecisionTable(base, { subject: "Day", rows });
    assert.equal(compile([before, after]).diagnose().issues[0]?.example?.date, "2024-02-29");
    assert.throws(() => compile([before, before]));
    assert.throws(() => compile([{ ...before, when: { text: "name" } }]));
    assert.throws(() => compile([{ ...before, when: { date: "2025-02-29" } }]));
    assert.throws(() => compile([{ ...before, when: { date: { gte: "2024-02-29", typo: 2 } } } as typeof after]));
  });
});

describe("decision input", () => {
  it("asks for membership without assuming the conclusion, and rejects misspelled mapping paths", () => {
    const form = schema.form("FastTrack");
    const input = { amount: 29800, within_budget: true };
    assert.deepEqual(form.evaluate(input).missing, ["@type/PurchaseRequest"]);
    for (const value of [true, false]) {
      const result = form.evaluate({ ...input, "@type/PurchaseRequest": value });
      assert.equal(result.concepts[0]?.status, value ? "entailed" : "refuted");
      assert.deepEqual(result.missing, []);
    }
    assert.throws(() => form.evaluate({ "@type/FastTrack": true }));
    const mapping = schema.mapping("PurchaseRequest", { amount: "transcation.amount" });
    assert.throws(() => mapping.answers({ transaction: input }), /transcation.amount/);
    assert.deepEqual(mapping.answers({ transcation: { amount: null } }), {});
  });

  it("uses distinct rows at multiple levels, supports closure, mappings, undo and saved sessions", () => {
    const sample = validateOntology(read("order-lines.md"));
    assert.ok(sample.ok);
    const shop = sample.schema;
    const form = shop.form("Order");
    const mapping = shop.mapping("Order", { "lines/product/price": "items.0", "lines[1]/product/price": "items.1" });
    const session = form.session(mapping.answers({ items: [99, 5000] }));
    assert.ok(session.result.missing.includes("@closed/lines"));
    const state = session.answer("@closed/lines", true);
    assert.deepEqual(state.facts.individuals.item?.values?.lines, ["item_lines", "item_lines_1"]);
    assert.deepEqual(state.facts.different, [["item_lines", "item_lines_1"]]);
    assert.ok(state.concepts.length === 2 && state.concepts.every(c => c.status === "entailed"));
    const resumed = form.resume(JSON.parse(JSON.stringify(session)));
    assert.equal(resumed.undo().concepts.find(c => c.concept === "Pair")?.status, "unknown");
    assert.throws(() => form.evaluate({ "lines/product[1]/price": 2 }));
    assert.equal(form.evaluate({ "lines[2]/product/price": 10 }).facts.individuals.item_lines, undefined);
  });
});

describe("calculation handoff and printed reports", () => {
  it("rejects mixed expression shapes even in nested JSON", () => {
    const invalid = [
      { field: "amount", op: "divide", left: { field: "amount" }, right: 2, rounding: "floor" },
      { ref: "a", field: "amount" }, { op: "add", left: 1, right: 2, rounding: "floor" },
      { op: "aggregate", property: "amount", method: "sum", where: "ignore" },
      { op: "daysBetween", start: "a", end: "b", field: "amount" },
    ];
    for (const value of invalid) assert.throws(() => snapshot.calculate("approved",
      { x: { op: "min", left: 1, right: value } } as Formulas), /expression keys/);
  });

  it("passes a derived value and its original sources to reasoning without changing the input", () => {
    const input = { sources: { slip: { name: "Invoice" } }, individuals: {
      x: { types: ["PurchaseRequest"], values: { amount: 29800 }, valueSources: { amount: ["slip"] } },
    } };
    const original = worldFromFacts(schema, input).reason();
    const next = original.derive("x", formulas, bindings);
    assert.deepEqual(next.applied, { net: 14900 });
    assert.equal(original.status("x", "LowNet"), "unknown");
    assert.equal(next.snapshot.status("x", "LowNet"), "entailed");
    assert.deepEqual(next.snapshot.valueEvidence("x", "net", 14900).sources, ["slip"]);
    assert.throws(() => next.snapshot.derive("x", formulas, bindings), /Already known/);
    assert.throws(() => original.derive("x", formulas, { net: "typo" }));
    const missing = worldFromFacts(schema, { individuals: { x: {} } }).reason().derive("x", formulas, bindings);
    assert.deepEqual(missing.skipped, ["net"]);
    assert.equal(missing.snapshot.status("x", "LowNet"), "unknown");
  });

  it("renders escaped standalone reports with inputs, explanations, sources and calculation expressions", () => {
    const decision = compileDecisionTable(schema, table).evaluate(facts, "approved");
    const calculations = snapshot.calculate("approved", formulas);
    const report = { ...decision.report, individual: "<script>bad()</script>" };
    const md = renderDecisionReport(report, { facts, decision, calculations, lang: "ja" });
    for (const text of ["入力", "計算過程", "divide floor(29800, 2) → 14900", "14900", "simplified", "29800", "Example purchase policy"]) assert.ok(md.includes(text));
    assert.ok(!md.includes("<script>"));
    const html = renderDecisionReport(report, { format: "html", decision, calculations });
    assert.match(html, /^<!doctype html>/);
    assert.ok(html.includes("&lt;script&gt;") && !html.includes("<script>"));
  });
});

describe("evidence and CI", () => {
  const original = read("purchase.md");
  const base = validateOntology(original);
  if (!base.ok) throw new Error("Invalid fixture");
  const before = base.schema;
  const changed = validateOntology(original.replace("Example purchase policy", "Revised policy"));
  if (!changed.ok) throw new Error("Invalid revision");
  const after = changed.schema;
  it("detects citation-only changes in a replay and comparison, independent of locale", () => {
    const { expected, ...input } = JSON.parse(extractOntologyTests(original)[0]!);
    const record = JSON.parse(JSON.stringify(worldFromFacts(before, input).reason().audit({ lang: "ja" })));
    assert.equal(before.fingerprint, after.fingerprint);
    assert.equal(replayAudit(before, record).matched, true);
    assert.equal(replayAudit(after, record).matched, false);
    delete record.lang;
    assert.equal(replayAudit(before, record).matched, true);
    record.reports[0].concepts[0].evidence.kind = "changed";
    assert.equal(replayAudit(before, record).matched, false);
    const diff = compareOntologySuites(before, after, original);
    assert.equal(diff.changed, 0);
    assert.equal(diff.basisChanges, 4);
    assert.equal(checkOntologyRevision(before, after, original).ok, true);
    assert.deepEqual(checkOntologyRevision(before, after, original, { failOnBasisChange: true }).failures, ["basis_change"]);
  });

  it("detects a proof change with unchanged classifications and source titles", () => {
    const revised = validateOntology(original.replace("30000", "29900"));
    assert.ok(revised.ok);
    const delta = compareOntologySuites(before, revised.schema, original);
    assert.equal(delta.changed, 0);
    assert.ok(delta.comparisons.some(c => c.individual === "approved" && c.basisChanged));
  });

  it("counts unavailable checks separately and blocks incompatible schema changes", () => {
    const removed = schemaFromJSON({ ...schemaToJSON(before), concepts: { PurchaseRequest: {} } });
    for (const [a,b] of [[before, removed], [removed, before]] as const) {
      const delta = compareOntologySuites(a,b,original);
      assert.equal(delta.uncomparable, 4);
      assert.deepEqual([delta.regressions, delta.fixed, delta.changed, delta.basisChanges], [0,0,0,0]);
    }
    assert.ok(checkOntologyRevision(before, removed, original).failures.includes("incompatible"));
  });

  it("checks baseline expectations and independently catches reduced coverage", () => {
    const candidate = JSON.parse(extractOntologyTests(original)[0]!);
    candidate.expected = { approved: { FastTrack: "entailed" } };
    const drop = checkOntologyRevision(before, before, original, { candidateTests: [candidate] });
    assert.ok(drop.coverageDrops.some(d => d.metric === "mcdc"));
    assert.deepEqual(drop.failures, ["coverage_drop"]);
    const next = validateOntology(original.replace("30000", "29000"));
    assert.ok(next.ok);
    const changed = checkOntologyRevision(before, next.schema, original);
    assert.ok(changed.failures.includes("regression"));
  });
});
