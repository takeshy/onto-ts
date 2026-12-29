import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { generateHTML, schemaFromJSON, validateOntology } from "../src/index.ts";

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

it("rejects invalid targets, failed expectations and unsupported colors before export", () => {
  assert.throws(() => generateHTML(schema, { concept: "Order" }), /No rules/);
  assert.throws(() => generateHTML(schema, { subject: "Free" }), /nothing to decide/);
  assert.throws(() => generateHTML(schema, { theme: "red; display:none" }), /theme/);
  assert.throws(() => generateHTML(schema, { tests: { ...tests, expected: { privateOrder: { Free: "refuted" } } } }), /failing tests/);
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
    writeFileSync(target, "<!doctype html>My page");
    assert.match(run(2, note).error, /Not a generated file/);
    assert.equal(readFileSync(target, "utf8"), "<!doctype html>My page");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
