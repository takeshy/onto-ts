import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { extractOntologyTests, schemaToJSON, validateOntology } from "onto-ts-core";
import { copyPath, directoryFiles, newWorkspaceFile, readSource, serializeFile, workspaceSaveState, writeFile } from "../packages/studio/dist/editor-files.js";
import { packDocument, unpackDocument, unpackProject } from "../packages/studio/dist/editor-recovery.js";
import { upgradeSample } from "../packages/studio/dist/editor-projects.js";
import { revisionLog } from "../packages/studio/src/editor-history.ts";

const sample = readFileSync(new URL("../examples/shipping.md", import.meta.url), "utf8");

it("keeps nested paths and replaces only the last extension for format copies", () => {
  assert.equal(copyPath("orders/v1.1/tax.rules.md", "ttl"), "orders/v1.1/tax.rules.ttl");
  assert.equal(copyPath("policy.jsonld", "md"), "policy.md");
  assert.equal(copyPath("policy.txt", "json"), "policy.json");
  assert.equal(copyPath("v2.0/policy", "ttl"), "v2.0/policy.ttl");
});

it("restores legacy single files as tree entries with the original handle and draft", () => {
  const source = { format: "md", handle: { name: "orders.md" } };
  const initial = { filename: "orders.md", definition: "{}", tests: "[]", original: sample, source };
  const record = packDocument({ path: "", doc: { ...initial, definition: '{"pending":' }, original: undefined,
    entries: [{ id: 1, state: initial }] });
  const restored = unpackProject({ enabled: true, header: { name: "Orders" }, documents: [record] });
  assert.equal(restored?.folder.root, "Orders");
  assert.equal(restored?.folder.active, "orders.md");
  assert.equal(restored?.files[0]?.path, "orders.md");
  assert.equal(restored?.files[0]?.doc.source.handle, source.handle);
  assert.equal(restored?.files[0]?.original.definition, "{}");
  assert.equal(restored?.files[0]?.doc.definition, '{"pending":');
});

it("moves the old single-file sample into default with its original content, dirty draft and revisions", () => {
  const header = { id: "old", name: "shipping.md", version: "old" };
  const first = { filename: "shipping.md", definition: "{}", tests: "[]", original: sample, source: { format: "md" } };
  const file = packDocument({ path: "", doc: { ...first, definition: '{"unfinished":' }, original: undefined,
    entries: [{ id: 1, state: first }] });
  const moved = upgradeSample(header, [file]);
  assert.ok(moved);
  assert.equal(moved.header.name, "default");
  assert.equal(moved.header.id, header.id);
  assert.deepEqual(moved.header.folder.tabs, ["shipping.md"]);
  assert.equal(moved.header.folder.active, moved.file.path);
  const restored = unpackDocument(moved.file);
  assert.equal(restored.doc.definition, '{"unfinished":');
  assert.equal(restored.original.definition, "{}");
  assert.equal(restored.log.entries.length, 1);
  assert.equal(restored.doc.source, restored.original.source);
  assert.equal(upgradeSample(moved.header, [moved.file]), undefined);
  assert.equal(upgradeSample({ ...header, id: "default", name: "My rules" }, [file])?.header.folder.root, "My rules");
  const local = { ...first, source: { format: "md", handle: {} } };
  assert.equal(upgradeSample(header, [packDocument({ path: "", doc: local, original: undefined, entries: [] })]), undefined);
});

it("validates an inactive file independently before a batch save", () => {
  const content = { original: sample, definition: sample, tests: "[]" };
  const result = workspaceSaveState(content, "a/sample.md", "en", () => ({ errors: [] }), assert.fail);
  assert.equal(result.path, "a/sample.md");
  assert.equal(result.basename, "sample");
  assert.throws(() => workspaceSaveState({ ...content, tests: "{" }, "a/sample.md", "en", assert.fail, assert.fail));
  assert.throws(() => workspaceSaveState(content, "a/sample.md", "en",
    () => ({ errors: [{ message: "Invalid case" }] }), assert.fail), /Invalid case/);
  assert.throws(() => workspaceSaveState({ ...content, definition: "{" }, "a/sample.md", "en", assert.fail, assert.fail));
});

it("keeps paths in a batch destination and refuses collisions or traversal", async () => {
  const names = new Set(["existing.md"]);
  const subdir = { async getFileHandle(name: string, options?: { create: boolean }) {
    if (options?.create) names.add(name);
    if (!names.has(name)) throw new DOMException("missing", "NotFoundError");
    return { name };
  } };
  const dir = { async getDirectoryHandle(name: string) { assert.equal(name, "orders"); return subdir; } };
  assert.equal((await newWorkspaceFile(dir, "orders/new.md", "en")).name, "new.md");
  await assert.rejects(newWorkspaceFile(dir, "orders/existing.md", "en"), /already exists/);
  await assert.rejects(newWorkspaceFile(dir, "../outside.md", "en"), /Invalid file path/);
});

it("restores a named empty project without loading the sample or treating missing files as an empty project", () => {
  const data = { enabled: true, header: { name: "Orders", empty: true }, documents: [] };
  assert.deepEqual(unpackProject(data), { empty: true, files: [] });
  assert.equal(unpackProject({ ...data, enabled: false }), undefined);
  assert.equal(unpackProject({ ...data, header: undefined }), undefined);
  assert.equal(unpackProject({ ...data, header: { name: "Orders" } }), undefined);
  const doc = { source: { format: "md" }, filename: "rules.md", definition: "{}", tests: "[]" };
  const file = packDocument({ path: "rules.md", doc, original: doc, entries: [] });
  const populated = unpackProject({ ...data, header: { name: "Orders", folder: { active: file.path } }, documents: [file] });
  assert.equal(populated?.folder.active, file.path);
  assert.equal(populated?.files[0]?.doc.filename, "rules.md");
});

it("retains manifests and read errors after the last editable file is deleted", () => {
  const folder = { root: "Orders", active: undefined, tabs: [], manifests: new Map([["manifest.json", "{}"]]),
    issues: new Map([["broken.jsonld", "Invalid JSON"]]) };
  const data = { enabled: true, header: { name: "Orders", empty: true, folder }, documents: [] };
  assert.deepEqual(unpackProject(data), { empty: true, folder, files: [] });
  assert.equal(unpackProject({ ...data, header: { ...data.header, empty: false } }), undefined);
});

it("recovers incomplete JSON separately from valid revisions and keeps the same write target through undo", () => {
  const source = { format: "md", raw: sample };
  const original = { source, original: sample, definition: "{}", tests: "[]", baselineDefinition: "{}",
    baseline: { runtimeMethod() {} }, filename: "shipping.md", basename: "shipping" };
  const log = revisionLog<typeof original>();
  for (let i = 0; i < 34; i++) log.record({ ...original, definition: JSON.stringify({ index: i }) }, "AI");
  const doc = { ...original, definition: '{"unfinished":', tab: "definition", selected: 1, scrollTop: 80 };
  const packed = packDocument({ path: "a/shipping.md", doc, original, entries: log.entries });
  assert.equal(packed.sources.length, 1);
  const restored = unpackDocument(structuredClone(packed));
  assert.equal(restored.doc.definition, doc.definition);
  assert.equal(restored.doc.scrollTop, 80);
  assert.equal(restored.doc.tab, "definition");
  assert.equal(restored.doc.source, restored.original.source);
  const first = restored.log.entries[0]!;
  assert.equal(Reflect.get(first.state, "source"), restored.doc.source);
  assert.equal(first.label, "AI");
  assert.equal(restored.log.entries.length, 31);
  restored.log.record({ ...original, definition: '{"updated":true}' });
  assert.equal(restored.log.entries.at(-1)?.id, 35);
  assert.equal(restored.log.entries[0]?.id, 1);
});

it("keeps a new AI document distinct from the earlier file's handle and history", () => {
  const old = { definition: "{}", source: { format: "md", raw: sample }, original: sample, tests: "[]" };
  const doc = { ...old, source: { format: "md" }, original: null };
  const saved = packDocument({ path: "", doc, original: undefined, entries: [{ id: 1, state: old }] });
  const restored = unpackDocument(structuredClone(saved));
  assert.equal(restored.doc.original, null);
  assert.equal(restored.doc.source.raw, undefined);
  assert.equal(restored.log.entries[0]?.state.original, sample);
});

function mockHandle(name: string, initial: string) {
  return {
    name, kind: "file", text: initial, access: "granted", commits: 0, opens: 0, aborts: 0, concurrent: false,
    async requestPermission() { return this.access; },
    async getFile() { return new File([this.text], name); },
    async createWritable(options: { mode: string }) {
      assert.equal(options.mode, "exclusive");
      this.opens++;
      let staged = "";
      return {
        write: async (text: string) => { staged = text; if (this.concurrent) this.text = "external"; },
        close: async () => { this.commits++; this.text = staged; },
        abort: async () => { this.aborts++; },
      };
    },
  };
}

it("exports a reloadable schema in each format and keeps the Markdown prose, examples and tests", async () => {
  const original = sample + "\nPrivate note\n";
  const parsed = validateOntology(original);
  assert.ok(parsed.ok);
  const definition = JSON.stringify(schemaToJSON(parsed.schema)).replace("5000", "3500");
  const edited = validateOntology(definition, { draft: true });
  assert.ok(edited.ok);
  const cases = extractOntologyTests(original).map(t => JSON.parse(t));
  const state = { definition, schema: edited.schema, original, cases, linked: false, lang: "en" };
  for (const format of ["md", "json", "jsonld"]) {
    const output = serializeFile(format, state);
    const valid = validateOntology(output, { draft: true });
    assert.ok(valid.ok);
    assert.deepEqual(schemaToJSON(valid.schema), schemaToJSON(edited.schema));
    const handle = mockHandle("demo.txt", output);
    assert.equal((await readSource({ handle })).source.format, format);
    if (format === "md") {
      assert.match(output, /Private note/);
      assert.deepEqual(extractOntologyTests(output).map(t => JSON.parse(t)), cases);
    } else {
      assert.doesNotMatch(output, /Private note|individuals/);
      assert.ok(JSON.parse(output)[format === "jsonld" ? "@graph" : "format"]);
    }
  }
  assert.match(serializeFile("ttl", state), /xsd:minInclusive "3500"\^\^xsd:integer/);
  assert.equal(serializeFile("json", { ...state, linked: true }), definition);
  assert.throws(() => serializeFile("md", { ...state, linked: true }), /linked modules/);
});

it("writes only after permission and preserves a UTF-8 BOM and Windows line endings across saves", async () => {
  const initial = "\uFEFFtitle\r\n";
  const handle = mockHandle("rules.md", initial);
  const { text, source } = await readSource({ handle });
  assert.equal(text, "title\r\n");
  assert.equal(source.raw, initial);
  handle.access = "denied";
  await assert.rejects(writeFile(handle, "new", initial, "en"), { name: "NotAllowedError" });
  assert.equal(handle.opens, 0);
  handle.access = "granted";
  const written = await writeFile(handle, "edited\n", initial, "en");
  assert.equal(handle.text, "\uFEFFedited\r\n");
  await writeFile(handle, text, written, "en");
  assert.equal(handle.text, initial);
  assert.equal(handle.commits, 2);
});

it("protects external edits before and during an overwrite", async () => {
  const handle = mockHandle("rules.md", "newer");
  await assert.rejects(writeFile(handle, "edit", "old", "en"), /changed on disk/);
  assert.equal(handle.opens, 0);
  handle.concurrent = true;
  await assert.rejects(writeFile(handle, "edit", "newer", "ja"), /外部/);
  assert.equal(handle.text, "external");
  assert.equal(handle.commits, 0);
  assert.equal(handle.aborts, 1);
});

it("maps same-named files in different directories to distinct handles", async () => {
  const a = mockHandle("rule.md", "one"), b = mockHandle("rule.md", "two");
  const dir = (name: string, ...children: object[]) => ({ kind: "directory", name, values: () => children.values() });
  const files = await directoryFiles(dir("root", dir("a", a), dir("b", b), dir(".git", a), dir("node_modules", b)));
  assert.deepEqual(files, [{ webkitRelativePath: "root/a/rule.md", handle: a }, { webkitRelativePath: "root/b/rule.md", handle: b }]);
});
