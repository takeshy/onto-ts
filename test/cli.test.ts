import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { compileDecisionTable, extractOntologyTests, ontologyDocument, schemaFromJSON, schemaToJSON, validateOntology, type DecisionTable } from "../src/index.ts";

const cli = fileURLToPath(new URL("../src/node/cli.ts", import.meta.url));
function run(code: number, args: string[], input?: string) {
  const result = spawnSync(process.execPath, [cli, ...args], { input, encoding: "utf8", windowsHide: true });
  assert.equal(result.status, code, result.stderr || result.stdout);
  return JSON.parse(result.stdout || result.stderr);
}

const shop = (gte: number) => schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/shop#",
  properties: { total: { type: "integer", functional: true } },
  concepts: { Free: { equivalentTo: [{ op: "dataSome", property: "total", range: { gte } }] } },
});
const facts = {
  individuals: { order: { values: { total: 4200 } } },
  expected: { order: { Free: "refuted" } },
} as const;
const note = ontologyDocument(shop(5000), { facts });

it("reads stdin and Markdown, returns machine-readable results and signals failed expectations", () => {
  assert.equal(run(0, ["validate", "-"], note).ok, true);
  assert.deepEqual(run(0, ["lint", "-"], note), []);
  assert.equal(run(0, ["test", "-"], note).passed, 1);
  assert.equal(run(1, ["test", "-"], note.replace('"refuted"', '"unknown"')).failed, 1);
  assert.match(run(2, ["test", "-"], JSON.stringify(schemaToJSON(shop(5000)))).error, /Provide facts/);
  assert.equal(run(1, ["validate", "-"], "missing").ok, false);
  assert.equal(run(0, ["reason", "-", "--id", "order", "--concept", "Free", "--lang", "ja"], note)
    .individuals[0].concepts[0].status, "refuted");
  assert.equal(run(0, ["facts-schema", "-"], note).required[0], "individuals");
  assert.equal(run(0, ["counterfactuals", "-", "--id", "order", "--concept", "Free"], note)
    .candidates[0].changes[0].difference, 800);
  assert.match(run(2, ["verify", "-", "--id", "order", "--concept", "Free"], note).error, /unknown/);
});

it("checks every block and exposes coverage, boundary examples, questions, audits and types", () => {
  const combined = ontologyDocument(shop(5000), { facts: [facts, { ...facts, expected: { order: { Free: "unknown" } } }] });
  const suite = run(1, ["test", "-", "--coverage"], combined);
  assert.equal(suite.cases, 2);
  assert.equal(suite.failed, 1);
  assert.equal(suite.checks[1].caseNumber, 2);
  assert.equal(suite.coverage.rules.covered, 1);
  const generated = run(0, ["boundaries", "-", "--concept", "Free"], note);
  assert.equal(run(0, ["test", "examples/shipping.md", "-"], JSON.stringify(
    run(0, ["boundaries", "examples/shipping.md"]))).passed, 3);
  assert.equal(generated[1].individuals.example.values.total, 5000);
  const file = "examples/shipping.md";
  assert.equal(run(0, ["question", file, "--id", "pending", "--concept", "FreeShipping"]).property, "total");
  assert.equal(run(0, ["audit", file, "--id", "order"]).format, "onto/audit/1");
  assert.equal(run(0, ["aggregate", file, "--id", "order", "--op", "sum", "--property", "total",
    "--range", '{"gte":5000}']).status, "refuted");
  const types = spawnSync(process.execPath, [cli, "types", file], { encoding: "utf8", windowsHide: true });
  assert.equal(types.status, 0);
  assert.match(types.stdout, /export type ConceptName = "Order" \| "FreeShipping"/);
});

it("previews the change against embedded facts, or accepts an explicit facts file", () => {
  const dir = mkdtempSync(join(tmpdir(), "onto-ts-cli-"));
  try {
    const other = join(dir, "new note.md");
    writeFileSync(other, ontologyDocument(shop(4000)));
    assert.deepEqual(run(0, ["diff", "-", other], note).impact.changed[0].changedClassifications.Free, ["refuted", "entailed"]);
    assert.equal(run(1, ["test", other, "-"], JSON.stringify(facts)).failed, 1);
    assert.match(run(2, ["test", other, "-"], JSON.stringify({ individuals: {} })).error, /expected/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("checks the decision and revision commands against the same test files", () => {
  const dir = mkdtempSync(join(tmpdir(), "onto-commands-"));
  const save = (name: string, data: unknown) => {
    const file = join(dir, name);
    writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
    return file;
  };
  try {
    const file = save("rules.md", note);
    const changed = save("updated.md", ontologyDocument(shop(4000)));
    const mapping = save("map.json", { total: "cart.amount" });
    const formulas = save("formulas.json", { double: { op: "multiply", left: { field: "total" }, right: 2 } });
    assert.equal(run(0, ["form", file, "--concept", "Free"]).fields[0].property, "total");
    assert.equal(run(0, ["form", file, "-", "--concept", "Free", "--map", mapping],
      JSON.stringify({ cart: { amount: 5000 } })).concepts[0].status, "entailed");
    assert.equal(run(0, ["calculate", file, "--id", "order", "--formulas", formulas]).values.double, 8400);
    const tests = run(0, ["combinations", file, "--limit", "4"]);
    assert.equal(tests.length, 4);
    assert.equal(run(0, ["test", file, "-", "--coverage"], JSON.stringify(tests)).coverage.mcdc.covered, 1);
    assert.equal(run(1, ["compare", file, changed]).regressions, 1);
    assert.equal(run(0, ["compare", file, file]).changed, 0);
    const manifest = save("manifest.json", { entry: "shop", modules: { shop: { path: "rules.md" } } });
    assert.equal(run(0, ["compose", manifest]).concepts.Free.equivalentTo[0].range.gte, 5000);
    assert.match(run(2, ["combinations", file, "--limit", "0"]).error, /positive/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("executes policy, derived reasoning, report and CI commands", () => {
  const file = "examples/purchase-policy.md";
  const table = ["--table", "examples/purchase-table.json"];
  const bind = ["--formulas", "examples/purchase-formulas.json", "--bind", "examples/purchase-bindings.json"];
  assert.equal(run(0, ["table", file, ...table, "--id", "specialItem"]).outcome, "manager");
  assert.equal(run(1, ["table", file, ...table, "--limit", "1"]).truncated, true);
  assert.ok(run(0, ["table", file, ...table, "--compile"]).concepts.Personal);
  assert.equal(run(0, ["derive", file, "--id", "approved", ...bind]).applied.net, 14900);
  const report = spawnSync(process.execPath, [cli, "report", file, "--id", "approved", ...table, ...bind,
    "--format", "html"], { encoding: "utf8", windowsHide: true });
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /14900/);
  assert.match(report.stdout, /simplified/);
  assert.equal(run(0, ["ci", file, file]).ok, true);
  assert.ok(run(1, ["ci", file, "examples/purchase.md"]).failures.includes("incompatible"));
});

it("compares standalone and Studio decision tables, including an outcome-only regression", () => {
  const file = "examples/purchase-policy.md", table = "examples/purchase-table.json";
  const md = readFileSync(file, "utf8"), saved = validateOntology(md);
  assert.ok(saved.ok);
  const before: DecisionTable = JSON.parse(readFileSync(table, "utf8"));
  const after = { ...before, rows: before.rows.map(row => row.id === "Special" ? { ...row, priority: 15 } : row) };
  const args = [file, file, "--before-table", table, "--after-table", "-"];
  const checked = run(1, ["ci", ...args, "--strict-basis"], JSON.stringify(after));
  assert.ok(checked.failures.includes("decision_change"));
  assert.equal(checked.comparison.decisions.changed, 1);
  assert.equal(run(0, ["ci", file, file, "--table", table]).comparison.decisions.changed, 0);
  assert.equal(run(1, ["compare", ...args], JSON.stringify(after)).decisions.changed, 1);
  const doc = (policy: DecisionTable) => ontologyDocument(compileDecisionTable(saved.schema, policy).schema,
    { facts: JSON.parse(extractOntologyTests(md)[0]!) });
  const dir = mkdtempSync(join(tmpdir(), "onto-ci-"));
  try {
    const candidate = join(dir, "candidate.md");
    writeFileSync(candidate, doc(after));
    const result = run(1, ["ci", "-", candidate, "--strict-basis"], doc(before));
    assert.equal(result.comparison.decisions.changed, 1);
    assert.equal(run(0, ["table", candidate, "--id", "specialItem"]).outcome, "standard");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("writes only the selected report inputs unless the caller explicitly requests the whole block", () => {
  for (const format of ["markdown", "html"]) {
    const args = [cli, "report", "examples/purchase-policy.md", "--id", "approved", "--format", format];
    const single = spawnSync(process.execPath, args, { encoding: "utf8", windowsHide: true });
    assert.equal(single.status, 0, single.stderr);
    assert.match(single.stdout, /approved/);
    assert.doesNotMatch(single.stdout, /specialItem|newVendor|excluded|pending|limit/);
    const all = spawnSync(process.execPath, [...args, "--all-facts"], { encoding: "utf8", windowsHide: true });
    assert.equal(all.status, 0, all.stderr);
    assert.match(all.stdout, /specialItem/);
  }
});
