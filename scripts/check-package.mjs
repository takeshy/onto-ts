// Exercise the published entry points in an isolated consumer. No network or global install is needed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const npm = process.env.npm_execpath;
assert.ok(npm, "Run npm run test:package.");
const consumer = mkdtempSync(join(tmpdir(), "onto-ts-consumer-"));
const run = (args, cwd = consumer) => execFileSync(process.execPath, args, {
  cwd, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
});
const read = file => readFileSync(file, "utf8");

try {
  // Give npm an explicit project and prefix even if the temp directory lives below another project.
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "onto-ts-consumer", private: true, type: "module" }));
  run([npm, "pack", "--silent", "--pack-destination", consumer], repo);
  const archives = readdirSync(consumer).filter(f => f.endsWith(".tgz"));
  assert.equal(archives.length, 1);
  run([npm, "install", "--prefix", consumer, "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    join(consumer, archives[0])]);

  const lib = join(consumer, "node_modules", "onto-ts");
  const manifest = JSON.parse(read(join(lib, "package.json")));
  assert.equal(manifest.version, JSON.parse(read(join(repo, "package.json"))).version);
  for (const file of ["editor/index.html", "editor/app.js", "dist/editor-table.js", "dist/editor-decision.js",
    "hermit/pom.xml", "hermit/src/main/java/HermitCheck.java", "CHANGELOG.md", "COMPATIBILITY.md"]) {
    assert.ok(existsSync(join(lib, file)), "Missing package file " + file);
  }
  for (const name of ["README.md", "README.ja.md"]) {
    for (const [, ref] of read(join(lib, name)).matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(?:[a-z]+:|#|\/\/)/i.test(ref)) continue;
      assert.ok(existsSync(join(lib, decodeURIComponent(ref.split(/[?#]/)[0]))), name + " missing link " + ref);
    }
  }

  writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions: {
    module: "NodeNext", target: "ES2023", lib: ["ES2023"], types: [], strict: true,
    exactOptionalPropertyTypes: true, noUncheckedIndexedAccess: true, skipLibCheck: false,
  }, files: ["consumer.ts"] }));
  writeFileSync(join(consumer, "consumer.ts"), `
import { schemaFromJSON, compileDecisionTable, renderDecisionReport, checkOntologyRevision } from "onto-ts";
import { checkWithHermit } from "onto-ts/hermit";
const schema = schemaFromJSON({ format: "onto-schema/1", prefix: "https://example.org/shop#",
  properties: { amount: { type: "integer", functional: true } }, concepts: { Order: { properties: ["amount"] } } });
const table = compileDecisionTable(schema, { subject: "Order", rows: [
  { id: "Free", priority: 1, when: { amount: { gte: 5000 } }, outcome: "free" }
] });
const facts = schema.form("Order").facts({ amount: 5000 });
const result = table.evaluate(facts, "item");
if (result.outcome !== "free" || !renderDecisionReport(result.report, { facts, decision: result }).includes("5000")) {
  throw new Error("Unexpected decision report");
}
const test = { ...facts, expected: { item: { Order: "entailed" } } };
if (!checkOntologyRevision(table.schema, table.schema, [test]).ok || checkWithHermit([]).length) {
  throw new Error("Consumer entry point failed");
}
`);
  run([join(repo, "node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.json"]);
  run(["consumer.js"]);
  const bin = join(consumer, "node_modules", ".bin", process.platform === "win32" ? "onto-ts.cmd" : "onto-ts");
  assert.ok(existsSync(bin), "Missing CLI executable");
  const cli = (...args) => JSON.parse(run([join(lib, manifest.bin["onto-ts"]), ...args]));
  const skill = join(lib, "skills", "onto-ts");
  for (const file of ["SKILL.md", "agents/openai.yaml", "references/modeling.md", "references/typescript.md"]) {
    assert.ok(existsSync(join(skill, file)), "Missing skill file " + file);
  }
  const rules = join(skill, "assets", "discount.schema.json");
  const cases = join(skill, "assets", "discount.tests.json");
  assert.equal(cli("test", rules, cases, "--coverage").passed, 4);
  assert.equal(cli("question", rules, cases, "--id", "pending", "--concept", "MemberDiscount").property, "member");
  const sample = name => join(lib, "examples", name);
  const policy = sample("purchase-policy.md"), table = sample("purchase-table.json");
  assert.equal(cli("test", policy).passed, 12);
  assert.equal(cli("table", policy, "--table", table, "--id", "specialItem").outcome, "manager");
  assert.equal(cli("ci", policy, policy, "--table", table).ok, true);
  assert.equal(cli("derive", policy, "--id", "approved", "--formulas", sample("purchase-formulas.json"),
    "--bind", sample("purchase-bindings.json")).applied.net, 14900);
  console.log("Verified onto-ts@" + manifest.version + " on " + process.version + " (tarball, types, CLI, agent skill, Studio files and README links)");
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
