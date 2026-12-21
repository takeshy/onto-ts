import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { checkWorkspace, linkWorkspace, readWorkspace, workspaceSources } from "../packages/studio/src/editor-workspace.ts";
import { runStudioTool, sameDocument, type StudioState } from "../packages/studio/src/editor-ai.ts";

const shipping = readFileSync(new URL("../examples/shipping.md", import.meta.url), "utf8");
const base = { format: "onto-schema/1", prefix: "https://example.org/shop#", version: "v1", concepts: { Order: {} } };
const root = { ...base, concepts: { Paid: { subClassOf: ["Order"] } } };
const modules = { base: { path: "../common/order.json" }, main: { path: "order.json", requires: { base: "v1" } } };
const manifest = (parts: object) => JSON.stringify({ entry: "main", modules: parts });

it("keeps nested paths distinct, skips unrelated files and checks current drafts without sharing the original Markdown", () => {
  const project = readWorkspace([
    { path: "shop/policy.md", text: shipping + "\nPrivate note" },
    { path: "test/policy.md", text: shipping },
    { path: ".git/ignore.md", text: shipping },
    { path: "node_modules/other.md", text: shipping },
    { path: "other.json", text: '{"key":"unrelated"}' },
    { path: "notes.txt", text: "Private" },
    { path: "broken.jsonld", text: '{"@graph":' },
    { path: "../escape.md", text: shipping },
  ], "ja");
  assert.equal(project.skipped, 5);
  assert.equal(project.issues.size, 1);
  const current = project.documents.get("test/policy.md")!;
  current.definition = current.definition.replace("5000", "4000");
  const rows = checkWorkspace(project, "ja");
  const changed = rows.find(r => r.path === "test/policy.md")!;
  assert.equal(changed.passed, 2);
  assert.ok(changed.errors.length);
  assert.ok(changed.warnings.some(w => w.includes("shop/policy.md")));
  assert.equal(rows.find(r => r.path === "shop/policy.md")!.passed, 3);
  const shared = workspaceSources(project, false);
  assert.equal(shared.length, 2);
  assert.ok(!shared.some(doc => "tests" in doc));
  assert.doesNotMatch(JSON.stringify(shared), /Private|4200|unrelated/);
  current.definition = "{";
  assert.equal(workspaceSources(project, true).length, 1);
  assert.ok(checkWorkspace(project, "en").find(r => r.path === "test/policy.md")!.errors.length);
});

it("resolves local manifests against edited rule files and reports missing, escaped, cyclic and mismatched dependencies", () => {
  const path = "shop/manifest.json";
  const project = readWorkspace([
    { path: "common/order.json", text: JSON.stringify(base) },
    { path: "shop/order.json", text: JSON.stringify(root) },
    { path, text: manifest(modules) },
  ], "en");
  const report = () => checkWorkspace(project, "en").find(r => r.path === path)!;
  assert.deepEqual(report().links, ["common/order.json", "shop/order.json"]);
  assert.ok(linkWorkspace(project, path).schema.concepts.has("Paid"));
  assert.deepEqual(workspaceSources(project, false).find(doc => doc.path === path)?.dependencies, linkWorkspace(project, path).paths);
  for (const [other, expected] of [
    [{ path: "../../escape.json" }, /outside workspace/],
    [{ path: "https://example.com/base.json" }, /Invalid module path/],
    [{ path: "missing.json" }, /Missing/],
    [{ ...modules.base, requires: { main: "*" } }, /Circular/],
  ] as const) {
    project.manifests.set(path, manifest({ ...modules, base: other }));
    assert.match(report().errors.join(" "), expected);
    assert.ok(!workspaceSources(project, false).some(doc => doc.path === path));
  }
  project.manifests.set(path, manifest(modules));
  project.documents.get("common/order.json")!.definition = JSON.stringify({ ...base, version: "v2" });
  assert.match(report().errors.join(" "), /Version mismatch/);
});

it("allows opt-in AI file reads while limiting proposals and stale checks to the active file", async () => {
  const path = "a/order.md", other = "b/order.md";
  const project = readWorkspace([{ path, text: shipping }, { path: other, text: shipping }], "en");
  const current: StudioState = { ...project.documents.get(path)!, path, lang: "en", selection: {} };
  const next = project.documents.get(other)!;
  next.definition = next.definition.replace("5000", "4000");
  let proposed = false;
  const call = (name: string, args = {}) => runStudioTool(name, args, current, () => { proposed = true; });
  assert.ok((await call("list_workspace_files")).error);
  assert.ok((await call("get_current_schema", { filePath: other })).error);
  assert.equal(sameDocument(current, { ...current, path: other }), false);
  current.workspace = workspaceSources(project, true);
  assert.equal((await call("list_workspace_files")).active, path);
  assert.equal((await call("run_tests", { filePath: other })).passed, 2);
  assert.equal((await call("run_tests")).passed, 3);
  assert.ok((await call("get_current_schema", { filePath: "../other" })).error);
  assert.ok((await call("propose_changes", { filePath: other, mode: "edit", ontology: next.definition })).error);
  assert.equal(proposed, false);
});
