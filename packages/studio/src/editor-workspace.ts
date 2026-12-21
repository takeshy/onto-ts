import {
  composeOntologies, extractOntologyJSON, extractOntologyTests, updateOntologyDocument, validateOntology,
  evaluateOntologySuite, SCHEMA_JSON_FORMAT, schemaToJSON, type OntologyModule, type OntologyTestJSON,
} from "onto-ts-core";
import type { EditorLang } from "./editor-i18n.ts";

export interface WorkspaceDocument {
  definition: string;
  tests: string;
  original: string | null;
}
export interface Workspace {
  documents: Map<string, WorkspaceDocument>;
  manifests: Map<string, string>;
  issues: Map<string, string>;
  skipped: number;
}
export interface WorkspaceSource {
  path: string;
  definition: string;
  tests?: string;
  dependencies?: string[];
}

const pretty = (data: unknown) => JSON.stringify(data, null, 2);
const reason = (e: unknown) => e instanceof Error ? e.message : String(e);

export function safeRelativePath(path: string): boolean {
  return typeof path === "string" && !/[\\:\x00-\x1f]/.test(path) &&
    path.split("/").every(part => !!part && part !== "." && part !== "..");
}

export function workspaceCandidate(path: string) {
  return safeRelativePath(path) && /\.(md|jsonld|json|txt)$/i.test(path) &&
    !path.split("/").some(part => part.startsWith(".") || part === "node_modules");
}

/** Only parse local ontology sources. Never treat arbitrary JSON or Markdown as a shareable document. */
export function readWorkspace(entries: Iterable<{ path: string; text: string }>, lang: EditorLang): Workspace {
  const project: Workspace = { documents: new Map(), manifests: new Map(), issues: new Map(), skipped: 0 };
  const seen = new Set<string>();
  for (const { path, text } of entries) {
    if (!workspaceCandidate(path)) { project.skipped++; continue; }
    if (seen.has(path)) throw new TypeError("Duplicate path " + path);
    seen.add(path);
    try {
      const json = /^\s*[\[{]/.test(text);
      const manifest = /(^|\/)manifest\.json$/i.test(path);
      if (json && (manifest || /"modules"\s*:/.test(text))) {
        const data = JSON.parse(text);
        if ((data?.modules && typeof data.entry === "string") || (manifest && (data?.modules || data?.entry))) {
          project.manifests.set(path, text);
          continue;
        }
      }
      if (!(json ? /"format"\s*:\s*"onto-schema\/1"|"@(?:graph|context|type)"\s*:/.test(text) || /\.jsonld$/i.test(path)
        : /^type:\s*["']?Ontology\b/im.test(text) || extractOntologyJSON(text) !== null)) {
        project.skipped++;
        continue;
      }
      const valid = validateOntology(text, { lang, draft: true });
      if (!valid.ok) {
        // A compact module can reference concepts that exist only after composition.
        if (json && JSON.parse(text)?.format === SCHEMA_JSON_FORMAT) {
          project.documents.set(path, { definition: text, tests: "[]", original: null });
          continue;
        }
        throw new Error(valid.issues.map(i => i.path + " " + i.message).join("\n"));
      }
      const tests = extractOntologyTests(text).map(t => JSON.parse(t));
      project.documents.set(path, { definition: pretty(schemaToJSON(valid.schema)),
        tests: pretty(tests.length === 1 ? tests[0] : tests), original: json ? null : text });
    } catch (e) { project.issues.set(path, reason(e)); }
  }
  return project;
}

function resolvePath(manifest: string, relative: string) {
  if (typeof relative !== "string" || !relative || /^[/\\]|[:\\]/.test(relative)) throw new Error("Invalid module path");
  const parts = manifest.split("/").slice(0, -1);
  for (const part of relative.split("/")) {
    if (part === "..") {
      if (!parts.pop()) throw new Error("Path outside workspace: " + relative);
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

export function linkWorkspace(project: Workspace, path: string) {
  const { entry, modules } = JSON.parse(project.manifests.get(path)!);
  if (typeof entry !== "string" || !modules || Array.isArray(modules) || typeof modules !== "object") {
    throw new Error("Expected entry and modules");
  }
  const paths = new Map<string, string>();
  const definitions = Object.fromEntries(Object.entries(modules).map(([id, value]) => {
    const item = value as { path: string; requires?: OntologyModule["requires"] };
    const target = resolvePath(path, item.path);
    const source = project.documents.get(target);
    if (!source) throw new Error("Missing module file: " + target);
    paths.set(id, target);
    return [id, { definition: source.definition, ...(item.requires !== undefined && { requires: item.requires }) }];
  }));
  const result = composeOntologies(entry, definitions);
  return { schema: result.schema, paths: result.modules.map(m => paths.get(m.id)!) };
}

export interface WorkspaceRow {
  path: string;
  errors: string[];
  warnings: string[];
  links: string[];
  passed: number;
  total: number;
  module: boolean;
}

/** Validate each independent document and only merge explicitly linked modules. */
export function checkWorkspace(project: Workspace, lang: EditorLang) {
  const rows: WorkspaceRow[] = [];
  const linked = new Set<string>();
  const terms = new Map<string, string>();
  const row = (path: string): WorkspaceRow => {
    const item: WorkspaceRow = { path, errors: [], warnings: [], links: [], passed: 0, total: 0, module: false };
    rows.push(item);
    return item;
  };
  for (const [path, error] of project.issues) row(path).errors.push(error);
  for (const path of project.manifests.keys()) {
    const result = row(path);
    try {
      result.links = linkWorkspace(project, path).paths;
      for (const file of result.links) linked.add(file);
    } catch (e) { result.errors.push(reason(e)); }
  }
  for (const [path, doc] of project.documents) {
    const result = row(path);
    try {
      let valid = validateOntology(doc.definition, { draft: true, lang });
      const data = JSON.parse(doc.tests);
      const cases: OntologyTestJSON[] = Array.isArray(data) ? data : [data];
      if (!valid.ok && linked.has(path) && !cases.length && !doc.original) {
        result.module = true;
        continue;
      }
      if (valid.ok && doc.original) valid = validateOntology(updateOntologyDocument(doc.original, valid.schema, cases), { lang });
      if (!valid.ok) { result.errors.push(...valid.issues.map(i => i.path + " " + i.message)); continue; }
      result.warnings.push(...valid.lint.map(i => i.path + " " + i.message));
      const schema = schemaToJSON(valid.schema);
      for (const kind of ["properties", "concepts"] as const) {
        for (const name of Object.keys(schema[kind] ?? {})) {
          const term = JSON.stringify([schema.prefix, kind, name]);
          const first = terms.get(term);
          if (first) result.warnings.push(kind + "." + name + (lang === "ja" ? " が重複 · " : " also in ") + first);
          else terms.set(term, path);
        }
      }
      if (!cases.length) continue;
      const suite = evaluateOntologySuite(valid.schema, cases, { lang });
      result.total = suite.checks.length;
      result.passed = suite.passed;
      for (const issue of suite.errors) {
        (issue.code === "no_expectations" ? result.warnings : result.errors).push(issue.message);
      }
      for (const c of suite.checks) if (c.actual !== c.expected) {
        result.errors.push("#" + c.caseNumber + " " + c.individual + "." + c.concept + " " + c.expected + " → " + c.actual);
      }
    } catch (e) { result.errors.push(reason(e)); }
  }
  return rows;
}

/** Re-serialize rules so Markdown prose and test fences never ride along with the schema. */
export function workspaceSources(project: Workspace, includeTests: boolean): WorkspaceSource[] {
  const files: WorkspaceSource[] = [];
  for (const [path, doc] of project.documents) {
    const valid = validateOntology(doc.definition, { draft: true });
    if (valid.ok) files.push({ path, definition: JSON.stringify(schemaToJSON(valid.schema)), ...(includeTests && { tests: doc.tests }) });
  }
  for (const path of project.manifests.keys()) {
    try {
      const { schema, paths } = linkWorkspace(project, path);
      files.push({ path, definition: JSON.stringify(schemaToJSON(schema)), dependencies: paths });
    }
    catch { /* Broken compositions are reported by checkWorkspace. */ }
  }
  return files;
}
