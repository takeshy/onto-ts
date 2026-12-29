// Exercise the published entry points in an isolated consumer. No network or global install is needed.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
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
const root = JSON.parse(read(join(repo, "package.json")));
const packages = [root, ...root.workspaces.map(dir => JSON.parse(read(join(repo, dir, "package.json"))))];
const installed = name => join(consumer, "node_modules", name);
function install(name, dependencies = []) {
  const { version } = packages.find(pkg => pkg.name === name);
  run([npm, "install", "--prefix", consumer, "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    join(consumer, name + "-" + version + ".tgz")]);
  const dir = installed(name);
  const manifest = JSON.parse(read(join(dir, "package.json")));
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, version);
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}).sort(), dependencies);
  for (const dep of dependencies) {
    assert.match(manifest.dependencies[dep], /^\^\d+\.\d+\.\d+$/, name + " must allow compatible releases of " + dep);
  }
  for (const file of ["LICENSE", "NOTICE", "README.md"]) assert.ok(existsSync(join(dir, file)), name + " missing " + file);
  for (const file of [".storybook", "stories", "storybook-static", "node_modules"]) {
    assert.ok(!existsSync(join(dir, file)), name + " unexpectedly includes " + file);
  }
  return manifest;
}

async function checkEditor(name, args) {
  const target = installed(name);
  const manifest = JSON.parse(read(join(target, "package.json")));
  const bin = join(consumer, "node_modules", ".bin", name + (process.platform === "win32" ? ".cmd" : ""));
  assert.ok(existsSync(bin), "Missing executable " + name);
  const child = spawn(process.execPath, [join(target, manifest.bin[name]), ...args, "--port", "0"], {
    cwd: consumer, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(child, "close");
  try {
    const signal = AbortSignal.timeout(15000);
    const [data] = await Promise.race([
      once(child.stdout, "data", { signal }),
      closed.then(() => { throw new Error(name + " exited before listening"); }),
    ]);
    const url = String(data).trim();
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    for (const path of ["", "start.js", "app.js", "examples/shipping.md", "dist/editor-page.js", "core/page-assets.js", "core/page-element.js", "dist/editor-view.js", "dist/editor-overview.js",
      "assistant.js", "dist/editor-chats.js", "dist/editor-markdown.js", "dist/markdown-it.js",
      "dist/editor-library.js", "dist/editor-context.js", "dist/editor-resources.js", "dist/onto-skill.js", "dist/pdfjs.js",
      "history.js", "dist/editor-history.js", "dist/editor-revision-graph.js", "dist/editor-files.js", "dist/editor-recovery.js", "dist/editor-projects.js",
      "core/index.js", "core/integration.js", "core/schema.js", "core/test-suite.js"]) {
      const response = await fetch(url + path, { signal });
      assert.equal(response.status, 200, name + " failed to serve " + path);
      const text = await response.text();
      if (!path) {
        assert.match(text, /"onto-ts-core":"\/core\/index.js"/);
        assert.match(text, /"markdown-it\/browser":"\/dist\/markdown-it.js"/);
      }
    }
    for (const path of ["package.json", "core/package.json", "dist/node/editor.js"]) {
      assert.equal((await fetch(url + path, { signal })).status, 404);
    }
  } finally {
    child.kill();
    await closed;
  }
}

try {
  // Give npm an explicit project and prefix even if the temp directory lives below another project.
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "onto-ts-consumer", private: true, type: "module" }));
  run([npm, "pack", "--silent", "--ignore-scripts", "--workspaces", "--include-workspace-root", "--pack-destination", consumer], repo);
  const archives = readdirSync(consumer).filter(f => f.endsWith(".tgz"));
  assert.equal(archives.length, 3);
  install("onto-ts-core");
  assert.ok(!existsSync(installed("onto-ts-studio")) && !existsSync(installed("onto-ts")));
  assert.ok(!existsSync(join(installed("onto-ts-core"), "editor")));
  assert.ok(!readdirSync(join(installed("onto-ts-core"), "dist")).some(f => /^(editor-|node$|ai\.)/.test(f)));
  run(["--input-type=module", "-e", 'import { define } from "onto-ts-core"; if (typeof define !== "function") process.exit(1)']);
  const studio = installed("onto-ts-studio");
  install("onto-ts-studio", ["onto-ts-core"]);
  assert.ok(!existsSync(installed("onto-ts")));
  await checkEditor("onto-ts-studio", []);
  for (const file of ["editor/index.html", "editor/start.js", "editor/app.js", "editor/assistant.js", "editor/chat.js",
    "editor/plugins.js", "editor/plugins.css", "editor/history.js", "editor/live.js", "editor/recorder.js", "editor/mcp.js", "editor/workspace.js",
    "editor/profiles.js", "dist/markdown-it.LICENSE", "dist/editor-history.js", "dist/editor-workspace.js", "dist/editor-providers.js", "dist/node/editor-cli.js",
    "dist/node/editor-mcp.js", "dist/node/editor-live.js", "dist/node/editor-profiles.js", "dist/node/editor-http.js",
    "dist/node/editor-mcp-client.js", "dist/node/editor-search.js", "dist/unpdf.LICENSE", "dist/pdfjs-licenses",
    "dist/editor-ai.js", "dist/node/editor-ai.js", "dist/editor-table.js", "dist/editor-decision.js", "dist/shipping.md"]) {
    assert.ok(existsSync(join(studio, file)), "Missing Studio file " + file);
  }
  const lib = installed("onto-ts");
  const manifest = install("onto-ts", ["onto-ts-core", "onto-ts-studio"]);
  // Let npm check each dependency range against the actual installed versions.
  run([npm, "ls", "--all", "--offline", "--prefix", consumer]);
  assert.ok(!existsSync(join(lib, "editor")));
  await checkEditor("onto-ts", ["editor"]);
  for (const file of ["hermit/pom.xml", "hermit/src/main/java/HermitCheck.java", "CHANGELOG.md", "COMPATIBILITY.md"]) {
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
import { ONTOLOGY_TOOLS, runOntologyTool } from "onto-ts/ai";
import * as core from "onto-ts-core";
import * as facade from "onto-ts";
import { ONTOLOGY_TOOLS as studioTools } from "onto-ts-studio/ai";
if (core.Schema !== facade.Schema || core.World !== facade.World || ONTOLOGY_TOOLS !== studioTools) {
  throw new Error("The package entry points must share the same instances");
}
const schema = schemaFromJSON({ format: "onto-schema/1", prefix: "https://example.org/shop#",
  properties: { amount: { type: "integer", functional: true } }, concepts: { Order: { properties: ["amount"] } } });
const table = compileDecisionTable(schema, { subject: "Order", rows: [
  { id: "Free", priority: 1, when: { amount: { gte: 5000 } }, outcome: "free" }
] });
const facts = schema.form("Order").facts({ amount: 5000 });
if (!ONTOLOGY_TOOLS.length || (await runOntologyTool("classify_with_ontology", { facts }, { schema })).status !== "ok") {
  throw new Error("AI entry point failed");
}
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
  const cli = (...args) => JSON.parse(run([join(lib, manifest.bin["onto-ts"]), ...args]));
  const skill = join(lib, "skills", "onto-ts");
  for (const file of ["SKILL.md", "agents/openai.yaml", "references/modeling.md", "references/typescript.md", "references/web.md"]) {
    assert.ok(existsSync(join(skill, file)), "Missing skill file " + file);
  }
  const rules = join(skill, "assets", "discount.schema.json");
  const cases = join(skill, "assets", "discount.tests.json");
  assert.equal(cli("test", rules, cases, "--coverage").passed, 4);
  assert.equal(cli("question", rules, cases, "--id", "pending", "--concept", "MemberDiscount").property, "member");
  for (const format of ["html", "js"]) {
    const args = ["generate", rules, cases, "--concept", "MemberDiscount", "--subject", "Order",
      "-o", join(consumer, "discount." + format)];
    if (format === "js") args.push("--element", "onto-discount");
    assert.equal(cli(...args).ok, true);
    assert.equal(cli(...args, "--check").ok, true);
  }
  const sample = name => join(lib, "examples", name);
  const page = join(consumer, "shipping.html");
  assert.equal(cli("generate", sample("shipping.md"), "-o", page).ok, true);
  assert.equal(cli("generate", sample("shipping.md"), "-o", page, "--check").ok, true);
  assert.match(read(page), /<script type="application\/json" id="rules">/);
  const policy = sample("purchase-policy.md"), table = sample("purchase-table.json");
  assert.equal(cli("generate", policy, "--table", table, "-o", join(consumer, "purchase.js"), "--element", "onto-purchase").ok, true);
  assert.equal(cli("generate", policy, "--table", table, "-o", join(consumer, "purchase.html")).ok, true);
  assert.equal(cli("test", policy).passed, 12);
  assert.equal(cli("table", policy, "--table", table, "--id", "specialItem").outcome, "manager");
  assert.equal(cli("ci", policy, policy, "--table", table).ok, true);
  assert.equal(cli("derive", policy, "--id", "approved", "--formulas", sample("purchase-formulas.json"),
    "--bind", sample("purchase-bindings.json")).applied.net, 14900);
  // A generated module must compile under strict settings and pass its own tests with only the published packages.
  assert.equal(cli("generate", sample("shipping.md"), "-o", join(consumer, "shipping.ts")).tests, 3);
  cli("generate", sample("shipping.md"), "--function", "Check", "-o", join(consumer, "custom.ts"), "--no-tests");
  writeFileSync(join(consumer, "consumer.ts"), `
import { checkFreeShipping } from "./shipping.js";
import { Check, type CheckResult } from "./custom.js";
const custom: CheckResult = Check({ total: 5000 });
if (custom.status !== "entailed") throw new Error("Unexpected custom checker result");
const result = checkFreeShipping({});
const missing: readonly "total"[] = result.missing;
if (result.status !== "unknown" || missing[0] !== "total") throw new Error("Unexpected generated result");
// @ts-expect-error Unknown inputs must not compile.
if (checkFreeShipping({ totl: 1 }).status !== "invalid") throw new Error("Expected invalid input");
`);
  run([join(repo, "node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.json"]);
  run(["consumer.js"]);
  run(["--test", join(consumer, "shipping.test.ts")]);
  const versions = packages.map(pkg => pkg.name + "@" + pkg.version).join(", ");
  console.log("Verified " + versions + " on " + process.version + " (offline installs, types, both CLIs, editor assets, skill and README links)");
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
