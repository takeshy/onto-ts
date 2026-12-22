import { calculationInputs } from "./document-calculations.ts";
import { bindDocumentTable, policyFor } from "./decision-table.ts";
import { displayLabel, english, type LanguageOptions } from "./language.ts";
/**
 * OKF（Open Knowledge Format）バンドルや LLM のツールから使うための入口。
 *
 * オントロジーは、バンドル内の Markdown 文書（frontmatter の type: Ontology）に
 * ```jsonld のコードブロックとして置く。事実の JSON と定義を区別する。
 * 例外を投げずに結果を JSON で返すので、ツールの結果としてそのまま渡せる。
 */
import { collectCitations, type Citation } from "./citations.ts";
import { InconsistencyError } from "./conflict.ts";
import { worldFromFacts, type FactsJSON } from "./facts-json.ts";
import { lintSchema, type LintIssue } from "./lint.ts";
import type { IndividualReport, ReportOptions } from "./report.ts";
import type { Schema } from "./schema.ts";
import type { ClassificationStatus, Snapshot } from "./snapshot.ts";
import { checkPrefix, schemaToJSONLD } from "./jsonld.ts";
import { schemaFromJSONLD } from "./jsonld-reader.ts";
import { SCHEMA_JSON_FORMAT, SchemaJSONError, schemaFromJSON, type SchemaJSON, type SchemaJSONIssue } from "./schema-json.ts";

/** オントロジー文書の frontmatter の type。 */
export const ONTOLOGY_DOCUMENT_TYPE = "Ontology";
/** バンドル内の既定の置き場所。 */
export const ONTOLOGY_DOCUMENT_PATH = "ontology.md";

const FENCE = /^(```+|~~~+)[ \t]*(jsonld|json-ld|application\/ld\+json|json)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*\r?$/gim;

const TABLE_FENCE = /^(```+|~~~+)[ \t]*decision-table[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*\r?$/gim;

/** Markdown から定義の JSON-LD コードブロックだけを取り出す。 */
export function extractOntologyJSON(markdown: string): string | null {
  for (const match of markdown.matchAll(FENCE)) {
    const body = match[3]!;
    if (match[2]!.toLowerCase() !== "json" || /"@graph"\s*:/.test(body)) return body;
  }
  return null;
}

/** テスト用の事実を含む最初の json ブロック。壊れた入力もエディタで修正できるようにする。 */
export function extractOntologyFacts(markdown: string): string | null {
  return extractOntologyTests(markdown)[0] ?? null;
}

/** All fact blocks, in document order. Each defines an independent world. */
export function extractOntologyTests(markdown: string): string[] {
  const tests: string[] = [];
  for (const [, , language, body] of markdown.matchAll(FENCE)) {
    if (language!.toLowerCase() !== "json") continue;
    try {
      const data = JSON.parse(body!);
      if (data && Object.hasOwn(data, "individuals") && !Object.hasOwn(data, "@graph")) tests.push(body!);
    } catch {
      if (/"individuals"\s*:/.test(body!) && !/"@graph"\s*:/.test(body!)) tests.push(body!);
    }
  }
  return tests;
}

function diagnostic(error: unknown, options: LanguageOptions): string {
  const detail = error instanceof Error ? error.message : String(error);
  if (error instanceof SyntaxError && !english(options.lang)) return `JSON として読めません。 ${detail}`;
  return detail;
}

export interface OntologyTestJSON extends FactsJSON {
  /** 個体 ID → 概念名 → 期待する判定。判定の入力には含めない。 */
  readonly expected?: Readonly<Record<string, Readonly<Record<string, ClassificationStatus>>>>;
}

/** 定義と任意のテスト用事実を別々のコードブロックに保存する。 */
export function ontologyDocument(
  schema: Schema | SchemaJSON,
  options: { readonly title?: string; readonly description?: string; readonly body?: string; readonly facts?: OntologyTestJSON | readonly OntologyTestJSON[] } = {},
): string {
  const title = options.title ?? schema.title ?? "Ontology";
  const lines = ["---", `type: ${ONTOLOGY_DOCUMENT_TYPE}`, `title: ${JSON.stringify(title)}`];
  if (options.description) lines.push(`description: ${JSON.stringify(options.description)}`);
  lines.push("---", "");
  if (options.body) lines.push(options.body.trim(), "");
  const policy = "format" in schema ? undefined : policyFor(schema);
  if (policy && !options.body?.match(TABLE_FENCE)) lines.push("```decision-table", policy.json, "```", "");
  const ld = schemaToJSONLD("format" in schema ? schemaFromJSON(schema) : schema);
  lines.push("```jsonld", JSON.stringify(ld, null, 2), "```", "");
  for (const test of Array.isArray(options.facts) ? options.facts : options.facts ? [options.facts] : []) {
    lines.push("```json", JSON.stringify(test, null, 2), "```", "");
  }
  return lines.join("\n");
}

/** Update the editable fences, preserving the surrounding Markdown and unrelated examples. */
export function updateOntologyDocument(markdown: string, schema: Schema, tests: readonly OntologyTestJSON[]): string {
  const definition = extractOntologyJSON(markdown);
  if (definition === null) throw new TypeError("Missing ontology definition.");
  const original = extractOntologyTests(markdown);
  const newline = markdown.includes("\r\n") ? "\r\n" : "\n";
  const stringify = (value: unknown) => JSON.stringify(value, null, 2).replaceAll("\n", newline);
  let replaced = false, index = 0;
  let result = markdown.replace(FENCE, (block, _fence, language: string, body: string) => {
    if (!replaced && body === definition) {
      replaced = true;
      return block.replace(body, () => stringify(schemaToJSONLD(schema)));
    }
    if (language.toLowerCase() !== "json" || body !== original[index]) return block;
    const test = tests[index++];
    return test ? block.replace(body, () => stringify(test)) : block.endsWith("\r") ? "\r" : "";
  });
  const policy = policyFor(schema);
  if (policy) {
    const table = policy.json.replaceAll("\n", newline);
    const blocks = [...result.matchAll(TABLE_FENCE)];
    if (blocks.length > 1) throw new TypeError("Expected only one decision-table block.");
    if (blocks.length) {
      result = result.replace(TABLE_FENCE, (block, _fence, body: string) => block.replace(body, () => table));
    } else {
      result += [newline, "```decision-table", table, "```", ""].join(newline);
    }
  }
  for (const test of tests.slice(index)) {
    result += [newline, "```json", stringify(test), "```", ""].join(newline);
  }
  return result;
}

export interface OntologySummary {
  readonly title: string | null;
  readonly concepts: readonly { readonly name: string; readonly label?: string; readonly defined: boolean }[];
  readonly properties: readonly { readonly name: string; readonly type: string; readonly label?: string; readonly calculated?: true }[];
  readonly sources: number;
}

export type OntologyValidation =
  | { readonly ok: true; readonly schema: Schema; readonly lint: readonly LintIssue[]; readonly summary: OntologySummary }
  | { readonly ok: false; readonly issues: readonly SchemaJSONIssue[] };

/** スキーマの概要。LLM に事実の書き方を示すのに使う。 */
export function summarizeOntology(schema: Schema, lang: string | null = null): OntologySummary {
  return {
    title: schema.title,
    concepts: [...schema.concepts].map(([name, meta]) => {
      const label = displayLabel(meta, lang);
      return { name, ...(label ? { label } : {}), defined: meta.axioms.length > 0 };
    }),
    properties: [...schema.properties].map(([name, spec]) => ({
      name,
      type: spec.vocabulary ? `term:${spec.vocabulary}` : spec.type,
      ...(spec.label ? { label: spec.label } : {}),
      ...(calculationInputs(schema, name) ? { calculated: true as const } : {}),
    })),
    sources: schema.sources.size,
  };
}

/**
 * スキーマの JSON（文字列・オブジェクト、またはそれを含む Markdown）を検査する。
 * 誤りがあれば場所つきで返し、なければ lint の指摘と概要を返す。
 */
export function validateOntology(input: string | object, options: LanguageOptions & { draft?: boolean } = {}): OntologyValidation {
  try {
    const markdown = typeof input === "string" && !/^\s*[\[{]/.test(input);
    const raw = markdown ? extractOntologyJSON(input) : input;
    if (raw === null) return { ok: false, issues: [{ path: "$", message: english(options.lang) ? "No JSON-LD definition was found." : "JSON-LD の定義が見つかりません" }] };
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    // The compact schema is a draft input for tools only. Notes always contain JSON-LD.
    const schema = options.draft && !markdown && data?.format === SCHEMA_JSON_FORMAT
      ? schemaFromJSON(data) : schemaFromJSONLD(data);
    checkPrefix(schema.prefix);
    if (markdown) {
      const tables = [...input.matchAll(TABLE_FENCE)];
      const count = input.match(/^(?:```+|~~~+)[ \t]*decision-table[ \t]*\r?$/gim)?.length ?? 0;
      if (count > 1 || tables.length !== count) throw new TypeError("Expected one complete decision-table block.");
      if (tables.length) bindDocumentTable(schema, JSON.parse(tables[0]![2]!));
    }
    return { ok: true, schema, lint: lintSchema(schema, options), summary: summarizeOntology(schema, options.lang) };
  } catch (error) {
    if (error instanceof SchemaJSONError) return { ok: false, issues: error.issuesFor(options) };
    return { ok: false, issues: [{ path: "$", message: diagnostic(error, options) }] };
  }
}

export interface EvaluateOptions extends Omit<ReportOptions, "concepts"> {
  /** 報告する個体。省略時は事実に現れたすべての個体。 */
  readonly individuals?: readonly string[];
  /** 報告する概念。省略時は全概念。 */
  readonly concepts?: readonly string[];
}

export type EvaluationResult =
  | { readonly status: "ok"; readonly individuals: readonly IndividualReport[] }
  | {
      readonly status: "inconsistent";
      readonly conflicts: readonly { readonly message: string; readonly explanation: string; readonly citations: readonly Citation[] }[];
    }
  | { readonly status: "invalid_facts"; readonly issues: readonly SchemaJSONIssue[] };

/** 事実の JSON を読み込んで推論し、個体ごとの判定を返す。例外は投げない。 */
export function evaluateFacts(schema: Schema, facts: unknown, options: EvaluateOptions = {}): EvaluationResult {
  const run = reasonFacts(schema, facts, options);
  return run.status === "ok" ? reportFacts(run.snapshot, options) : run;
}

type EvaluationError = Exclude<EvaluationResult, { status: "ok" }>;

export function conflictReports(schema: Schema, error: InconsistencyError, options: LanguageOptions) {
  return error.conflicts.map((c) => ({
    message: c.evidence.label(options),
    explanation: c.toText(options),
    citations: collectCitations(schema, c.evidence),
  }));
}

function reasonFacts(schema: Schema, facts: unknown, options: LanguageOptions):
  EvaluationError | { status: "ok"; snapshot: Snapshot } {
  let world;
  try {
    world = worldFromFacts(schema, facts);
  } catch (error) {
    if (error instanceof SchemaJSONError) return { status: "invalid_facts", issues: error.issuesFor(options) };
    return { status: "invalid_facts", issues: [{ path: "$", message: diagnostic(error, options) }] };
  }
  let snapshot;
  try {
    snapshot = world.reason();
  } catch (error) {
    if (!(error instanceof InconsistencyError)) throw error;
    return {
      status: "inconsistent",
      conflicts: conflictReports(schema, error, options),
    };
  }
  return { status: "ok", snapshot };
}

function reportFacts(snapshot: Snapshot, options: EvaluateOptions): EvaluationResult {
  const schema = snapshot.schema;
  const ids = options.individuals ?? [...snapshot.records.keys()];
  const missing = ids.filter((id) => !snapshot.hasRecord(id));
  if (missing.length > 0) {
    return { status: "invalid_facts", issues: missing.map((id) => ({ path: "individuals", message: english(options.lang) ? `No facts were provided for individual ${id}.` : `事実にない個体です: ${id}` })) };
  }
  const unknownConcepts = (options.concepts ?? []).filter((c) => !schema.concepts.has(c));
  if (unknownConcepts.length > 0) {
    return { status: "invalid_facts", issues: unknownConcepts.map((c) => ({ path: "concepts", message: english(options.lang) ? `The schema does not define the concept ${c}.` : `スキーマにない概念です: ${c}` })) };
  }
  const reportOptions: ReportOptions = {
    ...(options.concepts ? { concepts: options.concepts } : {}),
    ...(options.evidence !== undefined ? { evidence: options.evidence } : {}),
    ...(options.recursive !== undefined ? { recursive: options.recursive } : {}),
    ...(options.maxDepth !== undefined ? { maxDepth: options.maxDepth } : {}),
    ...(options.missing !== undefined ? { missing: options.missing } : {}),
    ...(options.lang !== undefined ? { lang: options.lang } : {}),
  };
  return { status: "ok", individuals: ids.map((id) => snapshot.report(id, reportOptions)) };
}

export interface OntologyCheck {
  readonly individual: string;
  readonly concept: string;
  readonly label: string;
  readonly expected: ClassificationStatus;
  readonly actual: ClassificationStatus;
}

/** 期待値を分離してから推論し、指定された個体と概念の組だけを照合する。 */
export function evaluateOntologyTest(
  schema: Schema, input: unknown, options: ReportOptions = {},
): EvaluationResult & { readonly checks?: readonly OntologyCheck[] } {
  const run = checkOntologyCase(schema, input, options);
  if (run.status !== "ok") return run;
  return { ...reportFacts(run.snapshot, options), ...(run.checks ? { checks: run.checks } : {}) };
}

/** A suite can use the same snapshot for assertions and coverage without rendering every report. */
export function checkOntologyCase(schema: Schema, input: unknown, options: ReportOptions):
  EvaluationError | { status: "ok"; snapshot: Snapshot; checks?: readonly OntologyCheck[] } {
  if (typeof input === "string") {
    try { input = JSON.parse(input); }
    catch (error) { return { status: "invalid_facts", issues: [{ path: "$", message: diagnostic(error, options) }] }; }
  }
  if (!input || typeof input !== "object" || !Object.hasOwn(input, "expected")) return reasonFacts(schema, input, options);
  const { expected, ...facts } = input as Record<string, unknown>;
  const result = reasonFacts(schema, facts, options);
  if (result.status !== "ok") return result;
  const invalid = (path: string, message: string) => ({ status: "invalid_facts" as const, issues: [{ path, message }] });
  if (!expected || typeof expected !== "object" || Array.isArray(expected) || !Object.keys(expected).length) {
    return invalid("$.expected", english(options.lang) ? "Provide expected results for each individual ID." : "個体 ID ごとに期待する判定を指定してください");
  }
  const { snapshot } = result;
  const checks: OntologyCheck[] = [];
  for (const [individual, entries] of Object.entries(expected)) {
    const path = "$.expected." + individual;
    if (!snapshot.hasRecord(individual)) return invalid(path, english(options.lang) ? "The individual is missing from the facts." : "事実にない個体です");
    if (!entries || typeof entries !== "object" || Array.isArray(entries) || !Object.keys(entries).length) {
      return invalid(path, english(options.lang) ? "Provide an expected result for each concept." : "概念名ごとに期待する判定を指定してください");
    }
    for (const [concept, status] of Object.entries(entries)) {
      const meta = schema.concepts.get(concept);
      if (!meta || (options.concepts && !options.concepts.includes(concept))) {
        return invalid(path + "." + concept, english(options.lang) ? "The concept is not included in the evaluation." : "判定対象にない概念です");
      }
      if (status !== "entailed" && status !== "refuted" && status !== "unknown") {
        return invalid(path + "." + concept, english(options.lang) ? "Expected entailed, refuted or unknown." : "entailed / refuted / unknown のいずれかを指定してください");
      }
      checks.push({ individual, concept, label: displayLabel(meta, options.lang ?? null) ?? concept,
        expected: status, actual: snapshot.status(individual, concept) });
    }
  }
  return { ...result, checks };
}
