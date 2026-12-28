import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createChecker, generateModule, ontologyDocument, schemaFromJSON, World, type GenerateModuleOptions, type OntologyTestJSON } from "../src/index.ts";

const definition = {
  format: "onto-schema/1", prefix: "https://example.org/shop#",
  sources: { policy: { title: "Shipping policy" } },
  properties: {
    total: { type: "integer", functional: true, label: "Total */ amount" },
    premium: { type: "boolean", functional: true },
    note: { type: "string", functional: true },
  },
  concepts: {
    Order: {},
    FreeShipping: { sources: ["policy"], subClassOf: ["Order"], equivalentTo: [{ op: "union", of: [
      { op: "dataSome", property: "total", range: { gte: 5000 } },
      { op: "hasValue", property: "premium", value: true },
    ] }] },
  },
};
const shop = schemaFromJSON(definition);
const facts: OntologyTestJSON = {
  individuals: {
    large: { types: ["Order"], values: { total: 6000, premium: false } },
    open: { types: ["Order"], values: { total: 3000 } },
    small: { types: ["Order"], values: { total: 3000, premium: false, note: "gift" } },
  },
  expected: { large: { FreeShipping: "entailed" }, open: { FreeShipping: "unknown" }, small: { FreeShipping: "refuted" } },
};

function generate(concepts: object, properties: object = {}, options: GenerateModuleOptions = {}, extra: object = {}) {
  const result = generateModule(schemaFromJSON({ format: definition.format, prefix: definition.prefix, ...extra, properties, concepts }), options);
  assert.ok(result.ok);
  return result;
}

it("decides from a flat object and names the inputs that are still missing", () => {
  const check = createChecker(definition, { concept: "FreeShipping", subject: "Order" });
  const large = check({ total: 6000, premium: false });
  assert.equal(large.status, "entailed");
  assert.deepEqual(large.citations.map(c => c.id), ["policy"]);
  assert.match(large.explanation, /6000/);
  assert.deepEqual([check({ total: 3000 }).status, check({ total: 3000 }).missing], ["unknown", ["premium"]]);
  assert.deepEqual(check({ total: null }).missing, ["total", "premium"]);
  assert.equal(check({ total: 3000, premium: false }).status, "refuted");
});

it("uses one reasoning pass for an unknown result and its missing inputs", t => {
  const check = createChecker(definition, { concept: "FreeShipping", subject: "Order" });
  const reason = t.mock.method(World.prototype, "reason");
  assert.deepEqual(check({ total: 3000 }).missing, ["premium"]);
  // The schema can also reason about a separate witness to rule out impossible classes.
  const inputs = reason.mock.calls.filter(call => call.this instanceof World && call.this.has("item"));
  assert.equal(inputs.length, 1);
});

it("throws engine failures instead of blaming valid input", t => {
  const check = createChecker(definition, { concept: "FreeShipping", subject: "Order" });
  t.mock.method(World.prototype, "reason", () => { throw new RangeError("engine failure"); });
  assert.throws(() => check({ total: 6000 }), { name: "RangeError", message: "engine failure" });
  assert.equal(check({ total: "6000" }).status, "invalid");
});

it("rejects a rule-free judgement and subjects that already imply the answer", () => {
  const plain = { ...definition, concepts: { Order: {}, Vip: { subClassOf: ["Order"] } } };
  const options = { concept: "Vip", subject: "Order" };
  assert.throws(() => generateModule(schemaFromJSON(plain), options), /No rules to decide Vip/);
  assert.throws(() => createChecker(plain, options), /No rules to decide Vip/);
  assert.throws(() => createChecker(definition, { concept: "FreeShipping", subject: "FreeShipping" }), /nothing to decide/);
});

it("keeps the anonymous input distinct from oneOf members and skips tests without explicit rows", () => {
  const enumerated = { ...definition, concepts: {
    Order: {}, Vip: { oneOf: ["item", "item1", "x"] },
    Eligible: { subClassOf: ["Order"], equivalentTo: ["Vip"] },
  } };
  const check = createChecker(enumerated, { concept: "Eligible", subject: "Order" });
  assert.equal(check({}).status, "unknown");
  assert.throws(() => createChecker(enumerated, { concept: "Eligible", subject: "Vip" }), /enumerated subject/);
  const result = generateModule(schemaFromJSON(enumerated), { tests: {
    individuals: { order: { types: ["Order"] } },
    expected: { x: { Eligible: "unknown" }, order: { Eligible: "unknown" } },
  } });
  assert.ok(result.ok);
  assert.equal(result.tests, 1);
  assert.deepEqual(result.skipped.map(t => t.individual), ["x"]);
  assert.match(result.testCode!, /skip: "No explicit input facts for x/);
});

it("returns bad input and contradictions as results", () => {
  const check = createChecker(definition, { concept: "FreeShipping", subject: "Order", lang: "ja" });
  for (const input of [{ total: 1.5 }, { total: "5000" }, { total: [1, 2] }, { totl: 1 }, null, []]) {
    const result = check(input as never);
    assert.ok(result.status === "invalid" && result.issues.length && result.explanation, JSON.stringify(input));
  }
  const conflicting = createChecker({ ...definition, concepts: {
    Order: {}, Small: { subClassOf: ["Order", { op: "dataSome", property: "total", range: { lt: 1000 } }] },
    Free: { subClassOf: ["Order"], equivalentTo: [{ op: "dataSome", property: "total", range: { gte: 5000 } }] },
  }, sources: {} }, { concept: "Free", subject: "Small" })({ total: 6000 });
  assert.equal(conflicting.status, "inconsistent");
  assert.match(conflicting.explanation, /6000/);
});

it("infers names, limits inputs to the judgement and records where the code came from", () => {
  const result = generateModule(shop, { source: "rules/ship\nping.md", tests: facts });
  assert.ok(result.ok);
  assert.deepEqual([result.functionName, result.subject, result.concept, result.tests], ["checkFreeShipping", "Order", "FreeShipping", 3]);
  assert.match(result.code, /^\/\/ Generated by onto-ts\. Do not edit\..*\n\/\/ Source: rules\/ship ping\.md\n\/\/ Subject: Order\n\/\/ Judgement: FreeShipping\n/);
  assert.match(result.code, /\/\*\* Total \*\\\/ amount, integer \*\/\n  readonly total\?: number \| null;/);
  assert.doesNotMatch(result.code, /readonly note/);
  assert.match(result.testCode!, /Not inputs of this function: note/);
  assert.equal(generate({ "fast_track-2": { equivalentTo: [{ op: "hasValue", property: "ok", value: true }] } },
    { ok: { type: "boolean" } }).functionName, "checkFastTrack2");
});

it("copies the original expectations and refuses rules that contradict them", () => {
  const wrong = { ...facts, expected: { large: { FreeShipping: "refuted" as const } } };
  const result = generateModule(shop, { tests: [facts, wrong] });
  assert.ok(!result.ok);
  assert.deepEqual([result.suite.failed, result.suite.checks.at(-1)!.expected], [1, "refuted"]);
});

it("reports tests that need facts outside the function instead of dropping them", () => {
  const concepts = {
    Order: {}, Vip: { subClassOf: ["Order"] },
    Free: { subClassOf: ["Order"], equivalentTo: [{ op: "dataSome", property: "total", range: { gte: 5000 } }] },
    Other: { subClassOf: ["Free"] },
  };
  const result = generate(concepts, { total: { type: "integer", functional: true } }, { tests: {
    individuals: { hidden: { types: ["Order", "Other"] }, untyped: { values: { total: 1 } }, vip: { types: ["Vip"], values: { total: 5000 } } },
    expected: { hidden: { Free: "entailed" }, untyped: { Free: "refuted" }, vip: { Free: "entailed", Other: "unknown" } },
  } });
  assert.deepEqual([result.concept, result.tests], ["Free", 1]);
  assert.deepEqual(result.skipped.map(s => s.individual), ["hidden", "untyped"]);
  assert.match(result.skipped[0]!.reason, /type Other/);
  assert.equal(result.testCode!.match(/\{ skip: /g)?.length, 2);
  assert.deepEqual(generateModule(shop).ok && generateModule(shop), { ...generateModule(shop), testCode: null, warnings: ["No test checks checkFreeShipping."] });
});

it("types choices, lists and memberships, and never assumes a type that a rule asks about", () => {
  const choices = generate({ Local: { equivalentTo: [{ op: "hasValue", property: "origin", value: "jp" }] } },
    { origin: { vocabulary: "places", multiple: true } }, {}, { vocabularies: { places: { terms: { jp: {}, us: {} } } } });
  assert.match(choices.code, /readonly origin\?: readonly \("jp" \| "us"\)\[\] \| null;/);
  assert.match(choices.code, /readonly "@closed\/origin"\?: boolean \| null;/);
  const numbers = generate({ Good: { equivalentTo: [{ op: "dataAll", property: "score", range: { gte: 5 } }] } }, { score: { type: "integer", multiple: true } });
  assert.match(numbers.code, /readonly score\?: readonly number\[\] \| null;/);
  assert.doesNotMatch(numbers.code, /@closed/);
  const blocked = generate({ Order: {}, Blocked: {}, Ok: { subClassOf: ["Order"], equivalentTo: [{ op: "not", of: "Blocked" }] } });
  assert.equal(blocked.subject, "Order");
  assert.match(blocked.code, /readonly "@type\/Blocked"\?: boolean \| null;/);
});

it("rejects ambiguous, nested and unsafe requests", () => {
  const rule = { equivalentTo: [{ op: "not", of: "C" }] };
  assert.throws(() => generate({ A: rule, B: rule, C: {} }), /Choose a concept to decide: A, B/);
  assert.throws(() => generate({ X: {}, Y: {}, C: {}, A: { subClassOf: ["X", "Y"], ...rule } }), /Choose the subject of the input: X, Y/);
  assert.throws(() => generate({ A: {} }), /No concept has rules/);
  assert.throws(() => generate({ Line: {}, Big: { equivalentTo: [{ op: "min", property: "lines", count: 2 }] } },
    { lines: { range: "Line", multiple: true } }), /Only flat inputs are supported.*lines/);
  assert.throws(() => generateModule(shop, { subject: "FreeShipping" }), /nothing to decide/);
  for (const functionName of ["class", "check", "a();//", ""]) {
    assert.throws(() => generateModule(shop, { functionName }), /Invalid function name/);
  }
});

const cli = fileURLToPath(new URL("../src/node/cli.ts", import.meta.url));
const run = (code: number, ...args: string[]) => {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", windowsHide: true });
  assert.equal(result.status, code, result.stderr || result.stdout);
  return JSON.parse(result.stdout || result.stderr);
};

it("writes runnable files from the CLI, detects outdated ones and protects handwritten code", async () => {
  // Inside the repository, so that the generated import resolves to the workspace package.
  const dir = mkdtempSync(join(fileURLToPath(new URL(".", import.meta.url)), ".generated-"));
  try {
    const source = join(dir, "shipping.md"), target = join(dir, "shipping.ts"), testFile = join(dir, "shipping.test.ts");
    writeFileSync(source, ontologyDocument(shop, { facts }));
    assert.deepEqual(run(1, "generate", source, "-o", target, "--check").outdated, [target, testFile]);
    assert.deepEqual(run(0, "generate", source, "-o", target).files, [target, testFile]);
    assert.match(readFileSync(target, "utf8"), /^\/\/ Source: shipping\.md$/m);
    const { checkFreeShipping } = await import(pathToFileURL(target).href);
    assert.deepEqual(checkFreeShipping({ total: 3000 }).missing, ["premium"]);
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const tested = spawnSync(process.execPath, ["--test", "--test-reporter=tap", testFile], { encoding: "utf8", windowsHide: true, env });
    assert.equal(tested.status, 0, tested.stdout);
    assert.match(tested.stdout, /^# pass 3$/m);

    writeFileSync(target, readFileSync(target, "utf8").replaceAll("\n", "\r\n"));
    assert.equal(run(0, "generate", source, "-o", target, "--check").ok, true);
    const raised = { ...definition, version: "2" };
    writeFileSync(source, ontologyDocument(schemaFromJSON(raised), { facts }));
    assert.deepEqual(run(1, "generate", source, "-o", target, "--check").outdated, [target]);

    writeFileSync(testFile, "// My own test\n");
    const before = readFileSync(target, "utf8");
    assert.match(run(2, "generate", source, "-o", target).error, /Not a generated file/);
    assert.equal(readFileSync(target, "utf8"), before);
    assert.deepEqual(run(0, "generate", source, "-o", target, "--no-tests").files, [target]);
    assert.equal(readFileSync(testFile, "utf8"), "// My own test\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("checks obsolete generated tests, preserves handwritten tests and creates output directories only on write", () => {
  const dir = mkdtempSync(join(tmpdir(), "onto-generate-"));
  try {
    const source = join(dir, "shop.md"), out = join(dir, "rules");
    const target = join(out, "ship.mts"), testFile = join(out, "ship.test.mts");
    const args = ["generate", source, "-o", target];
    writeFileSync(source, ontologyDocument(shop, { facts }));
    assert.match(run(2, "generate", source, "-o", join(out, "ship.cts")).error, /ES module/);
    assert.deepEqual(run(1, ...args, "--check").outdated, [target, testFile]);
    assert.equal(existsSync(out), false);
    assert.deepEqual(run(0, ...args).files, [target, testFile]);
    const previous = readFileSync(testFile, "utf8");
    writeFileSync(source, ontologyDocument(shop));
    assert.deepEqual(run(1, ...args, "--check").outdated, [testFile]);
    assert.equal(run(0, ...args, "--no-tests", "--check").ok, true);
    run(0, ...args, "--no-tests");
    assert.equal(readFileSync(testFile, "utf8"), previous);
    assert.deepEqual(run(0, ...args).removed, [testFile]);
    assert.equal(existsSync(testFile), false);
    assert.equal(run(0, ...args, "--check").ok, true);
    writeFileSync(testFile, "// My own test\n");
    run(0, ...args);
    assert.equal(readFileSync(testFile, "utf8"), "// My own test\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("prints the module without -o and stops when a saved test fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "onto-generate-"));
  try {
    const stdout = spawnSync(process.execPath, [cli, "generate", "examples/shipping.md"], { encoding: "utf8", windowsHide: true });
    assert.equal(stdout.status, 0, stdout.stderr);
    assert.match(stdout.stdout, /export function checkFreeShipping/);
    assert.match(run(2, "generate", "examples/shipping.md", "--check").error, /-o/);
    const source = join(dir, "broken.md"), target = join(dir, "broken.ts");
    writeFileSync(source, readFileSync("examples/shipping.md", "utf8").replace('"refuted"', '"entailed"'));
    assert.equal(run(1, "generate", source, "-o", target).suite.failed, 1);
    assert.throws(() => readFileSync(target), { code: "ENOENT" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
