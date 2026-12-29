import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { compileDecisionTable, createChecker, generateHTML, generateWebComponent, ontologyDocument, schemaFromJSON, schemaToJSON, validateOntology } from "../src/index.ts";
import { tableFor } from "../packages/studio/src/editor-table.js";
import { tableForm } from "../packages/core/src/page-table.ts";
import { schemaFromJSON as pageSchema } from "../packages/core/src/schema-json.ts";

const title = 'A & B </title><script>bad()</script>';
const schema = schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/test#",
  properties: { total: { type: "integer", functional: true, label: "</script><h1>Not markup</h1>" } },
  concepts: {
    Order: {},
    Free: { subClassOf: ["Order"], equivalentTo: [{ op: "dataSome", property: "total", range: { gte: 5000 } }] },
  },
});
const tests = {
  individuals: { privateOrder: { types: ["Order"], values: { total: 57327 } } },
  expected: { privateOrder: { Free: "entailed" } },
};

function configuration(html: string) {
  return JSON.parse(html.match(/<script type="application\/json" id="rules">([\s\S]*?)<\/script>/)![1]!);
}

it("exports a self-contained document with inert user text and no test records", () => {
  const options = { title, tests, lang: "ja", theme: "#123abc", diagram: false, print: false };
  const html = generateHTML(schema, options);
  assert.equal(html, generateHTML(schema, options));
  assert.match(html, /<html lang="ja">/);
  assert.match(html, /A &amp; B &lt;\/title&gt;/);
  assert.doesNotMatch(html, /<h1>Not markup|<script>bad|privateOrder|<script[^>]+src=|<link /i);
  assert.equal(html.match(/<\/script>/gi)?.length, 2);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)![1]!;
  const digest = createHash("sha256").update(script).digest("base64");
  assert.ok(html.includes("script-src 'sha256-" + digest + "'"));
  const data = configuration(html);
  assert.equal(data.title, title);
  assert.equal(data.definition.properties.total.label, "</script><h1>Not markup</h1>");
  assert.equal(data.diagram, false);
  assert.equal(data.print, false);
  assert.equal(data.theme, "#123abc");
  assert.equal(data.subject, "Order");
  assert.equal(data.concept, "Free");
  const form = schemaFromJSON(data.definition).form(data.concept, { subject: data.subject });
  assert.equal(form.evaluate({ total: 5000 }).concepts[0]!.status, "entailed");
  assert.deepEqual(form.evaluate({}).missing, ["total"]);
});

it("registers a standalone custom element without exposing test data or evaluating labels", () => {
  const options = { element: "onto-shipping", title, tests };
  const js = generateWebComponent(schema, options);
  assert.equal(js, generateWebComponent(schema, options));
  assert.doesNotMatch(js, /privateOrder|<script>bad|<\/script>/i);
  const registered = new Map<string, typeof HTMLElement>();
  const context = { TextEncoder, HTMLElement: class {}, customElements: { define: registered.set.bind(registered) } };
  runInNewContext(js, context);
  runInNewContext(generateWebComponent(schema, { element: "onto-other" }), context);
  assert.deepEqual([...registered.keys()], ["onto-shipping", "onto-other"]);
  const tag = registered.get("onto-shipping")!;
  assert.ok(tag.prototype instanceof context.HTMLElement);
  assert.equal(typeof Object.getOwnPropertyDescriptor(tag.prototype, "reset")?.value, "function");
  assert.equal(typeof Object.getOwnPropertyDescriptor(tag.prototype, "value")?.set, "function");
  assert.deepEqual(Object.keys(context), ["TextEncoder", "HTMLElement", "customElements"]);
  for (const element of ["", "nohyphen", "Bad-name", "-empty", "font-face", "a-b\"><script>"]) {
    assert.throws(() => generateWebComponent(schema, { element }), /custom element name/);
  }
  assert.throws(() => generateWebComponent(schema, { ...options,
    tests: { ...tests, expected: { privateOrder: { Free: "refuted" } } } }), /failing tests/);
});

it("checks standalone JS exports and protects existing files", () => {
  const dir = mkdtempSync(join(tmpdir(), "onto-component-"));
  const target = join(dir, "nested", "purchase.js");
  const cli = fileURLToPath(new URL("../src/node/cli.ts", import.meta.url));
  const args = ["--table", "examples/purchase-table.json", "--element", "onto-purchase"];
  const run = (status: number, ...flags: string[]) => {
    const result = spawnSync(process.execPath, [cli, "generate", "examples/purchase-policy.md", "-o", target, ...flags],
      { encoding: "utf8" });
    assert.equal(result.status, status, result.stderr || result.stdout);
    return JSON.parse(result.stdout || result.stderr);
  };
  try {
    assert.match(run(2).error, /--element/);
    assert.match(run(2, "--element", "bad").error, /custom element name/);
    assert.deepEqual(run(1, ...args, "--check").outdated, [target]);
    assert.equal(existsSync(join(dir, "nested")), false);
    assert.deepEqual(run(0, ...args).files, [target]);
    assert.equal(run(0, ...args, "--check").ok, true);
    assert.deepEqual(run(1, ...args.slice(0, -1), "onto-new", "--check").outdated, [target]);
    writeFileSync(target, "alert('mine')");
    assert.match(run(2, ...args).error, /Not a generated file/);
    assert.equal(readFileSync(target, "utf8"), "alert('mine')");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("rejects invalid targets, failed expectations and unsupported colors before export", () => {
  assert.throws(() => generateHTML(schema, { concept: "Order" }), /No rules/);
  assert.throws(() => generateHTML(schema, { subject: "Free" }), /nothing to decide/);
  assert.throws(() => generateHTML(schema, { theme: "red; display:none" }), /theme/);
  assert.throws(() => generateHTML(schema, { tests: { ...tests, expected: { privateOrder: { Free: "refuted" } } } }), /failing tests/);
});

it("validates shared subjects, distinct judgements and rule metadata", () => {
  const rules = schemaFromJSON(JSON.parse(readFileSync("test/fixtures/shori-kubun.json", "utf8")));
  const concepts = ["IkkatsuOption", "ChushoTokureiOption"];
  const data = configuration(generateHTML(rules, { concepts, ruleVersion: "v2", revisionDate: "2026-01-02" }));
  assert.deepEqual(data.concepts, concepts);
  assert.equal(data.subject, "Asset");
  assert.equal(data.ruleVersion, "v2");
  assert.equal(data.revisionDate, "2026-01-02");
  assert.equal(data.exportedOn, null);
  assert.throws(() => generateHTML(rules, { concepts: [] }), /distinct/);
  assert.throws(() => generateHTML(rules, { concepts: [...concepts, "IkkatsuOption"] }), /distinct/);
  assert.throws(() => generateHTML(rules, { concepts: [...concepts, "SmallBlueBusiness"] }), /shared input/);
  assert.throws(() => generateHTML(rules, { concepts, concept: "IkkatsuOption" }), /concept or concepts/);
  assert.throws(() => generateHTML(rules, { concepts, table: { subject: "Asset", rows: [] } }), /table or a concept/);
  assert.throws(() => generateHTML(rules, { concepts, revisionDate: "2026-02-29" }), /revision date/);
  const original = configuration(generateHTML(schema));
  assert.match(original.exportedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(original.ruleId);
  const versioned = schemaFromJSON({ ...schemaToJSON(schema), version: "2.0" });
  assert.equal(configuration(generateHTML(versioned)).ruleVersion, "2.0");
});

it("checks multiple CLI judgements across days and tracks explicit revision dates", () => {
  const dir = mkdtempSync(join(tmpdir(), "onto-options-"));
  const cli = fileURLToPath(new URL("../src/node/cli.ts", import.meta.url));
  try {
    for (const ext of ["html", "js"]) {
      const target = join(dir, "pc." + ext);
      const run = (status: number, ...args: string[]) => {
        const result = spawnSync(process.execPath, [cli, "generate", "test/fixtures/shori-kubun.json",
          "--concept", "IkkatsuOption", "--concept", "ChushoTokureiOption", "--rule-version", "2.1",
          "-o", target, ...(ext === "js" ? ["--element", "onto-pc"] : []), ...args], { encoding: "utf8" });
        assert.equal(result.status, status, result.stderr || result.stdout);
      };
      run(0);
      const source = readFileSync(target, "utf8");
      if (ext === "html") assert.deepEqual(configuration(source).concepts, ["IkkatsuOption", "ChushoTokureiOption"]);
      const old = source.replace(/(exportedOn.{1,6})\d{4}-\d{2}-\d{2}/, "$1" + "1999-01-01");
      assert.notEqual(old, source);
      writeFileSync(target, old);
      run(0, "--check");
      run(0, "--revision-date", "2026-01-02");
      run(1, "--check", "--revision-date", "2026-01-03");
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("supports repeated rows and requires an explicit judgement for multiple rules", () => {
  const checked = validateOntology(readFileSync("examples/order-lines.md", "utf8"));
  assert.ok(checked.ok);
  assert.throws(() => generateHTML(checked.schema), /Choose a concept/);
  const data = configuration(generateHTML(checked.schema, { concept: "Pair" }));
  const form = schemaFromJSON(data.definition).form(data.concept, { subject: data.subject });
  const answers = { "lines/quantity": 1, "lines[1]/quantity": 2 };
  assert.equal(form.evaluate(answers).concepts[0]!.status, "unknown");
  assert.equal(form.evaluate({ ...answers, "@closed/lines": true }).concepts[0]!.status, "entailed");
});

it("runs both external and embedded tables with the exported page data", () => {
  const checked = validateOntology(readFileSync("examples/purchase-policy.md", "utf8"));
  assert.ok(checked.ok);
  const table = JSON.parse(readFileSync("examples/purchase-table.json", "utf8"));
  const compiled = compileDecisionTable(checked.schema, table);
  const embedded = validateOntology(ontologyDocument(compiled.schema));
  assert.ok(embedded.ok);
  for (const html of [generateHTML(checked.schema, { table }), generateHTML(embedded.schema)]) {
    const data = configuration(html);
    assert.deepEqual(data.table, table);
    assert.equal(data.concept, undefined);
    const { evaluate } = tableForm(pageSchema(data.definition), data.table, "ja");
    const partial = evaluate({ special: true });
    assert.equal(partial.decision.status, "unknown");
    assert.deepEqual(partial.decision.selected, []);
    assert.deepEqual(partial.missing, ["personal"]);
    const decided = evaluate({ special: true, personal: false, new_vendor: true });
    assert.equal(decided.decision.outcome, "manager");
    assert.deepEqual(decided.decision.selected, ["Special"]);
    assert.deepEqual(decided.missing, []);
    const excluded = evaluate({ special: true, personal: true });
    assert.equal(excluded.decision.status, "notApplicable");
    assert.deepEqual(excluded.decision.selected, ["Personal"]);
    const base = { personal: false, special: false, new_vendor: false, within_budget: true };
    assert.equal(evaluate({ ...base, amount: 0 }).decision.outcome, "simplified");
    assert.equal(evaluate({ ...base, amount: 30000 }).decision.outcome, "standard");
  }
  assert.equal(configuration(generateHTML(embedded.schema, { concept: "Special" })).table, undefined);
  assert.throws(() => generateHTML(checked.schema, { table, subject: "Order" }), /requires subject/);
  assert.throws(() => generateHTML(checked.schema, { table, concept: "Special" }), /table or a concept/);
});

it("separates conflicts, agreeing ties and gaps and checks row expectations before export", () => {
  const when = { total: { gte: 5000 } };
  const table = { subject: "Order", rows: [
    { id: "A", when, outcome: title, priority: 5 },
    { id: "B", when, outcome: "other", priority: 5 },
    { id: "C", when, outcome: "lower", priority: 1 },
  ] };
  const html = generateHTML(schema, { table, tests: { ...tests, expected: { privateOrder: { A: "entailed" } } } });
  assert.doesNotMatch(html, /<script>bad|privateOrder/);
  const data = configuration(html);
  const { evaluate } = tableForm(pageSchema(data.definition), data.table, "en");
  assert.equal(evaluate({ total: 4999 }).decision.status, "noMatch");
  const clash = evaluate({ total: 5000 });
  assert.equal(clash.decision.status, "conflict");
  assert.deepEqual(clash.conflict, ["A", "B"]);
  assert.deepEqual(clash.decision.selected, []);
  table.rows[1]!.outcome = title;
  const tie = tableForm(pageSchema(data.definition), table, "en").evaluate({ total: 5000 });
  assert.deepEqual(tie.decision.selected, ["A", "B"]);
  assert.equal(tie.decision.outcome, title);
  assert.throws(() => generateHTML(schema, { table, tests: { ...tests, expected: { privateOrder: { A: "refuted" } } } }), /failing tests/);
});

it("generates and checks HTML with the CLI without overwriting unrelated files or exporting failed rules", () => {
  const dir = mkdtempSync(join(tmpdir(), "onto-page-"));
  const target = join(dir, "nested", "shipping.html");
  const cli = fileURLToPath(new URL("../src/node/cli.ts", import.meta.url));
  const note = readFileSync("examples/shipping.md", "utf8");
  const run = (status: number, input: string, ...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, "generate", "-", "-o", target, "--lang", "ja", "--no-citations", ...args],
      { input, encoding: "utf8" });
    assert.equal(result.status, status, result.stderr || result.stdout);
    return JSON.parse(result.stdout || result.stderr);
  };
  try {
    assert.deepEqual(run(1, note, "--check").outdated, [target]);
    assert.equal(existsSync(join(dir, "nested")), false);
    assert.deepEqual(run(0, note).files, [target]);
    const saved = readFileSync(target, "utf8");
    assert.equal(configuration(saved).citations, false);
    assert.equal(run(0, note, "--check").ok, true);
    assert.deepEqual(run(1, note, "--title", "New", "--check").outdated, [target]);
    assert.equal(run(1, note.replace('"refuted"', '"entailed"')).suite.failed, 1);
    assert.equal(readFileSync(target, "utf8"), saved);
    const table = join(dir, "table.json");
    const row = { id: "Default", when: {}, priority: 10, outcome: "standard" };
    const write = () => writeFileSync(table, JSON.stringify({ subject: "Order", rows: [row] }));
    write();
    assert.equal(run(0, note, "--table", table).ok, true);
    assert.equal(run(0, note, "--table", table, "--check").ok, true);
    row.priority++;
    write();
    assert.deepEqual(run(1, note, "--table", table, "--check").outdated, [target]);
    row.priority--;
    row.outcome = "revised";
    write();
    assert.deepEqual(run(1, note, "--table", table, "--check").outdated, [target]);
    assert.match(run(2, note, "--table", table, "--concept", "FreeShipping").error, /--table or --concept/);
    assert.equal(configuration(readFileSync(target, "utf8")).table.rows[0].outcome, "standard");
    writeFileSync(target, "<!doctype html>My page");
    assert.match(run(2, note).error, /Not a generated file/);
    assert.equal(readFileSync(target, "utf8"), "<!doctype html>My page");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("asks for the facts behind a negated condition", () => {
  const { definition } = configuration(generateHTML(schema));
  const negated = (of: unknown) => ({ ...definition, concepts: { ...definition.concepts,
    Paid: { subClassOf: ["Order"], equivalentTo: [{ op: "not", of }] } } });
  for (const target of ["Free", { op: "dataSome", property: "total", range: { gte: 5000 } }]) {
    const check = createChecker(negated(target), { concept: "Paid", subject: "Order" });
    assert.deepEqual(check({}).missing, ["total"]);
    assert.equal(check({ total: 100 }).status, "entailed");
    assert.equal(check({ total: 5000 }).status, "refuted");
  }
});

it("does not ask a table for parent types that its subject implies", () => {
  const table = { subject: "Order", rows: [{ id: "A", when: { total: { gte: 5 } }, outcome: "x", priority: 1 }] };
  const child = pageSchema({ ...configuration(generateHTML(schema)).definition,
    concepts: { Document: {}, Order: { subClassOf: ["Document"] } } });
  const { form, evaluate } = tableForm(child, table, "en");
  assert.deepEqual(form.layout().fields.map(field => field.key), ["total"]);
  assert.equal(evaluate({ total: 5 }).decision.outcome, "x");
});

it("edits a table embedded in a Studio document and keeps the draft with that document", () => {
  const checked = validateOntology(readFileSync("examples/purchase-policy.md", "utf8"));
  assert.ok(checked.ok);
  const table = JSON.parse(readFileSync("examples/purchase-table.json", "utf8"));
  const original = ontologyDocument(compileDecisionTable(checked.schema, table).schema,
    { body: "```decision-table\n" + JSON.stringify(table) + "\n```" });
  const opened = () => {
    const document = validateOntology(original);
    assert.ok(document.ok);
    return schemaFromJSON(schemaToJSON(document.schema));
  };
  const source = {}, state = { original, source };
  const current = tableFor(opened(), state);
  assert.deepEqual(current.table, table);
  const next = structuredClone(table);
  next.rows.find((row: { id: string }) => row.id === "Simplified").when.amount.lt = 50000;
  next.rows = next.rows.filter((row: { id: string }) => row.id !== "NewVendor");
  next.rows.push({ id: "Large", priority: 15, when: { amount: { gte: 900000 } }, outcome: "board" });
  const compiled = current.compile(next)!;
  assert.equal(compiled.schema.concepts.has("NewVendor"), false);
  current.keep(next);

  // A language switch or an unrelated edit rebuilds the schema.
  const later = tableFor(opened(), state);
  assert.deepEqual(later.table, next);
  assert.deepEqual(tableFor(opened(), { original, source: {} }).table, table);
  const { definition, table: exported } = configuration(generateHTML(later.rules(next), { table: next }));
  const { evaluate } = tableForm(pageSchema(definition), exported, "en");
  const answers = { personal: false, special: false, new_vendor: false, within_budget: true };
  assert.equal(evaluate({ ...answers, amount: 40000 }).decision.outcome, "simplified");
  assert.equal(evaluate({ ...answers, amount: 900000 }).decision.outcome, "board");

  // Never overwrite a row that was changed outside the table.
  const definitions = schemaToJSON(opened());
  const changed = schemaFromJSON({ ...definitions, concepts: { ...definitions.concepts,
    Special: { ...definitions.concepts.Special, subClassOf: ["Default"] } } });
  assert.throws(() => tableFor(changed, { original, source: {} }).compile(next), /disagrees with the exported row predicates/);
});
