import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { compileDecisionTable, evaluateBatch, evaluateFacts, parseBatchRows, schemaFromJSON, validateOntology, type DecisionTable } from "../src/index.ts";

const example = (name: string) => fileURLToPath(new URL("../examples/" + name, import.meta.url));
const load = (name: string) => {
  const result = validateOntology(readFileSync(example(name), "utf8"));
  assert.ok(result.ok);
  return result.schema;
};
const purchase = load("purchase.md");
const shipping = load("shipping.md");

const cli = fileURLToPath(new URL("../src/node/cli.ts", import.meta.url));
function run(code: number, args: string[], input?: string | Buffer) {
  const result = spawnSync(process.execPath, [cli, "batch", ...args], { input, encoding: "utf8", windowsHide: true });
  assert.equal(result.status, code, result.stderr || result.stdout);
  return result;
}

it("keeps blank, zero, false, invalid and missing inputs apart", () => {
  const { rows, summary } = evaluateBatch(purchase, [
    { no: 1, amount: 0, within_budget: true },
    { no: 2, amount: 29800, within_budget: false },
    { no: 3, amount: 29800, within_budget: null },
    { no: 4, amount: "29800" },
    { no: 5, amount: 1.5 },
    null,
    { amount: 1 },
  ], { id: "no" });
  assert.deepEqual(rows.map(r => r.status === "ok" ? r.concepts.FastTrack : r.status),
    ["entailed", "refuted", "unknown", "invalid_facts", "invalid_facts", "invalid_facts", "invalid_facts"]);
  assert.deepEqual(rows.map(r => r.id), ["1", "2", "3", "4", "5", undefined, undefined]);
  assert.ok(rows[2]!.status === "ok" && rows[3]!.status === "invalid_facts");
  assert.deepEqual(rows[2]!.missing, ["within_budget"]);
  assert.equal(rows[3]!.issues[0]!.path, "amount");
  assert.deepEqual([summary.rows, summary.ok, summary.invalid], [7, 3, 4]);
  assert.deepEqual(summary.missing.map(m => [m.key, m.rows]), [["within_budget", 1]]);
});

it("isolates contradictions and matches evaluating every row separately", () => {
  const schema = schemaFromJSON({ format: "onto-schema/1", prefix: "https://example.org/shop#",
    properties: { total: { type: "integer", functional: true }, vip: { type: "boolean", functional: true } },
    concepts: { Order: { properties: ["total"], subClassOf: [{ op: "dataAll", property: "total", range: { gte: 0 } }] },
      Free: { equivalentTo: ["Order", { op: "union", of: [
        { op: "dataSome", property: "total", range: { gte: 5000 } }, { op: "hasValue", property: "vip", value: true }] }] } } });
  const inputs = [{ total: 6000 }, { total: -1 }, { total: 10 }, { total: 10, vip: true }, { total: 10, vip: false }];
  const { rows, summary } = evaluateBatch(schema, inputs, { concept: "Order", judgements: ["Free"] });
  assert.throws(() => evaluateBatch(schema, inputs, { concept: "Order" }), /concepts to judge/);
  assert.deepEqual([summary.ok, summary.inconsistent], [4, 1]);
  rows.forEach((row, i) => {
    const single = evaluateFacts(schema, { individuals: { item: { types: ["Order"], values: inputs[i] } } }, { concepts: ["Free"] });
    assert.equal(row.status, single.status);
    if (row.status === "ok" && single.status === "ok") assert.equal(row.concepts.Free, single.individuals[0]!.concepts[0]!.status);
    if (row.status === "inconsistent" && single.status === "inconsistent") assert.deepEqual(row.conflicts, single.conflicts);
  });
});

it("applies decision tables and asks only about rows that can change the outcome", () => {
  const base = load("purchase-policy.md");
  const table: DecisionTable = JSON.parse(readFileSync(example("purchase-table.json"), "utf8"));
  const inputs = [
    { amount: 100, within_budget: true, personal: false, special: false, new_vendor: false },
    { personal: true },
    { personal: false, special: true },
    { personal: false, new_vendor: true },
  ];
  const { rows, summary } = evaluateBatch(base, inputs, { table, judgements: [], details: true });
  const policy = compileDecisionTable(base, table);
  rows.forEach((row, i) => {
    assert.ok(row.status === "ok");
    const { status, outcome, selected } = policy.evaluate({ individuals: { item: { types: ["PurchaseRequest"], values: inputs[i]! } } }, "item");
    assert.deepEqual(row.decision, { status, outcome, selected });
    assert.deepEqual(row.concepts, {});
    assert.deepEqual(row.reports!.map(r => r.concept), selected);
  });
  assert.deepEqual(rows.map(r => r.status === "ok" && r.missing), [[], [], [], ["special"]]);
  assert.deepEqual(summary.outcomes, { simplified: 1, manager: 1 });
  assert.equal(summary.decisions!.notApplicable, 1);
});

it("maps nested and dotted input, repeated form rows and reports unread keys", () => {
  const nested = evaluateBatch(purchase, [{ order: { price: 10 }, "ok.flag": true, typo: 1 }],
    { map: { amount: "order.price", within_budget: "ok.flag" } });
  assert.ok(nested.rows[0]?.status === "ok");
  assert.equal(nested.rows[0].concepts.FastTrack, "entailed");
  assert.deepEqual(nested.summary.ignored, ["typo"]);
  const required = evaluateBatch(purchase, [{ amount: 1 }], { map: { amount: "amount", within_budget: "budget" }, lang: "ja" });
  assert.ok(required.rows[0]?.status === "invalid_facts");
  assert.deepEqual(required.rows[0].issues, [{ path: "budget", message: "入力に項目がありません" }]);
  const lines = evaluateBatch(load("order-lines.md"), [
    { "lines/quantity": 1, "lines[1]/quantity": 2, "@closed/lines": true },
  ], { concept: "Order", details: true });
  assert.ok(lines.rows[0]?.status === "ok");
  assert.equal(Object.keys(lines.rows[0].facts!.individuals).length, 3);
  assert.deepEqual(lines.summary.ignored, []);
});

it("rejects configurations that would leave every row undecided", () => {
  assert.throws(() => evaluateBatch(purchase, [{ Amount: 1 }]), /No input column matches/);
  assert.throws(() => evaluateBatch(purchase, [], { map: { nope: "x" } }), /Unknown form field/);
  assert.throws(() => evaluateBatch(purchase, [], { concept: "Nope" }));
  assert.deepEqual(evaluateBatch(purchase, []).rows, []);
  const broken = evaluateBatch(purchase, [{ a: 1, amount: 1 }, { a: { b: "x" }, amount: 1 }], { id: "a.b" });
  assert.deepEqual(broken.rows.map(r => r.status), ["invalid_facts", "ok"]);
});

it("reads quoted CSV cells and keeps malformed records in their place", () => {
  const csv = '\uFEFFid,note,total\r\n1,"a, ""b""\r\nc",5\r\n\r\n2,x\r\n3,,\r\n';
  const { columns, rows } = parseBatchRows(csv, "csv");
  assert.deepEqual(columns, ["id", "note", "total"]);
  assert.deepEqual(rows[0], { id: "1", note: 'a, "b"\r\nc', total: "5" });
  assert.ok(rows[1] instanceof Error);
  assert.deepEqual(rows[2], { id: "3", note: "", total: "" });
  assert.deepEqual(parseBatchRows("a,b\n1,", "csv").rows, [{ a: "1", b: "" }]);
  assert.deepEqual(parseBatchRows("a\tb\n1\t2", "tsv").rows, [{ a: "1", b: "2" }]);
  assert.throws(() => parseBatchRows('a\n"x', "csv"), /Unclosed quote/);
  assert.throws(() => parseBatchRows('a\n"x"y', "csv"), /after a quote/);
  assert.throws(() => parseBatchRows("a,a\n1,2", "csv"), /Duplicate column/);
  assert.throws(() => parseBatchRows("", "csv"), /header/);
  assert.throws(() => parseBatchRows("{}", "json"), /array/);
  const lines = parseBatchRows('{"total":5000}\n{bad\n', "jsonl");
  assert.deepEqual(evaluateBatch(shipping, lines.rows).rows.map(r => r.status), ["ok", "invalid_facts"]);
});

it("converts text only when it is unambiguous", () => {
  const evaluate = (cells: Record<string, string>) => evaluateBatch(purchase, [cells], { text: true, details: true }).rows[0]!;
  const ok = evaluate({ amount: " 0100 ", within_budget: "TRUE" });
  assert.ok(ok.status === "ok");
  assert.deepEqual(ok.facts!.individuals.item!.values, { amount: 100, within_budget: true });
  for (const amount of ["29,800", "1.0", "1e3", "99999999999999999999", "0x10"]) {
    assert.equal(evaluate({ amount }).status, "invalid_facts", amount);
  }
  assert.equal(evaluate({ within_budget: "1" }).status, "invalid_facts");
  const blank = evaluate({ amount: "", within_budget: " " });
  assert.ok(blank.status === "ok");
  assert.deepEqual(blank.missing, ["amount", "within_budget"]);
});

it("runs the CSV sample, writes CSV and separates row failures from usage errors", () => {
  const sample = [example("purchase.md"), example("purchases.csv"), "--map", example("purchases-map.json"), "--id-column", "request_no"];
  const { summary, rows } = JSON.parse(run(1, sample).stdout);
  assert.deepEqual(summary.concepts.FastTrack, { entailed: 1, refuted: 1, unknown: 1 });
  assert.deepEqual(summary.ignored, ["note"]);
  assert.equal(rows[3].id, "P-004");
  const csv = run(1, [...sample, "--format", "csv"]);
  assert.equal(JSON.parse(csv.stderr).invalid, 1);
  const table = parseBatchRows(csv.stdout, "csv");
  assert.deepEqual(table.columns, ["row", "id", "status", "FastTrack", "missing", "message"]);
  assert.equal(table.rows.length, 4);
  assert.match((table.rows[3] as { message: string }).message, /"29,800"/);
  assert.match(run(2, [sample[0]!, sample[1]!, "--id-column", "number"]).stderr, /Missing columns: number/);
  assert.match(run(2, [sample[0]!]).stderr, /file of rows/);
  assert.match(run(2, [sample[0]!, "-"], "").stderr, /--input/);
  const judged = run(0, [sample[0]!, "-", "--input", "jsonl", "--concept", "PurchaseRequest", "--judge", "FastTrack"], '{"amount":30000}\n');
  assert.equal(JSON.parse(judged.stdout).rows[0].concepts.FastTrack, "refuted");
});

it("decodes Shift_JIS when asked and refuses to guess", () => {
  const dir = mkdtempSync(join(tmpdir(), "onto-ts-batch-"));
  try {
    const rows = join(dir, "rows.csv"), map = join(dir, "map.json");
    // "金額\n30000\n" in Shift_JIS.
    writeFileSync(rows, Buffer.concat([Buffer.from([0x8b, 0xe0, 0x8a, 0x7a]), Buffer.from("\n30000\n")]));
    writeFileSync(map, JSON.stringify({ amount: "金額" }));
    const args = [example("purchase.md"), rows, "--map", map];
    assert.match(run(2, args).stderr, /--encoding/);
    assert.equal(JSON.parse(run(0, [...args, "--encoding", "shift_jis"]).stdout).summary.concepts.FastTrack.refuted, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
