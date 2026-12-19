/**
 * OKF（Open Knowledge Format）バンドルや LLM のツールから使うための入口。
 *
 * オントロジーは、バンドル内の Markdown 文書（frontmatter の type: Ontology）に
 * ```json のコードブロックとして置く。OKF の他の文書と同じく、読める形のまま持ち歩ける。
 * 例外を投げずに結果を JSON で返すので、ツールの結果としてそのまま渡せる。
 */
import { collectCitations, type Citation } from "./citations.ts";
import { InconsistencyError } from "./conflict.ts";
import { worldFromFacts } from "./facts-json.ts";
import { lintSchema, type LintIssue } from "./lint.ts";
import type { IndividualReport, ReportOptions } from "./report.ts";
import type { Schema } from "./schema.ts";
import { SCHEMA_JSON_FORMAT, SchemaJSONError, schemaFromJSON, type SchemaJSON, type SchemaJSONIssue } from "./schema-json.ts";

/** オントロジー文書の frontmatter の type。 */
export const ONTOLOGY_DOCUMENT_TYPE = "Ontology";
/** バンドル内の既定の置き場所。 */
export const ONTOLOGY_DOCUMENT_PATH = "ontology.md";

const FENCE = /^(```+|~~~+)[ \t]*(json|onto|onto-schema)?[^\n]*\n([\s\S]*?)\n\1[ \t]*$/gm;

/** Markdown から onto-schema/1 の JSON コードブロックを取り出す。なければ null。 */
export function extractOntologyJSON(markdown: string): string | null {
  for (const match of markdown.matchAll(FENCE)) {
    const body = match[3]!;
    if (body.includes(`"${SCHEMA_JSON_FORMAT}"`)) return body;
  }
  return null;
}

/** スキーマの JSON を、OKF のオントロジー文書（Markdown）にする。 */
export function ontologyDocument(
  schema: SchemaJSON,
  options: { readonly title?: string; readonly description?: string; readonly body?: string } = {},
): string {
  const title = options.title ?? schema.title ?? "Ontology";
  const lines = ["---", `type: ${ONTOLOGY_DOCUMENT_TYPE}`, `title: ${JSON.stringify(title)}`];
  if (options.description) lines.push(`description: ${JSON.stringify(options.description)}`);
  lines.push("---", "", `# ${title}`, "");
  if (options.body) lines.push(options.body.trim(), "");
  lines.push("```json", JSON.stringify(schema, null, 2), "```", "");
  return lines.join("\n");
}

export interface OntologySummary {
  readonly title: string | null;
  readonly concepts: readonly { readonly name: string; readonly label?: string; readonly defined: boolean }[];
  readonly properties: readonly { readonly name: string; readonly type: string; readonly label?: string }[];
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
      const label = meta.label(lang) ?? meta.label(null);
      return { name, ...(label ? { label } : {}), defined: meta.axioms.length > 0 };
    }),
    properties: [...schema.properties].map(([name, spec]) => ({
      name,
      type: spec.vocabulary ? `term:${spec.vocabulary}` : spec.type,
      ...(spec.label ? { label: spec.label } : {}),
    })),
    sources: schema.sources.size,
  };
}

/**
 * スキーマの JSON（文字列・オブジェクト、またはそれを含む Markdown）を検査する。
 * 誤りがあれば場所つきで返し、なければ lint の指摘と概要を返す。
 */
export function validateOntology(input: string | object): OntologyValidation {
  let source: string | object = input;
  if (typeof input === "string" && !input.trimStart().startsWith("{")) {
    const extracted = extractOntologyJSON(input);
    if (extracted === null) {
      return { ok: false, issues: [{ path: "$", message: `${SCHEMA_JSON_FORMAT} の JSON コードブロックが見つかりません` }] };
    }
    source = extracted;
  }
  try {
    const schema = schemaFromJSON(source);
    return { ok: true, schema, lint: lintSchema(schema), summary: summarizeOntology(schema) };
  } catch (error) {
    if (error instanceof SchemaJSONError) return { ok: false, issues: error.issues };
    return { ok: false, issues: [{ path: "$", message: error instanceof Error ? error.message : String(error) }] };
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
  let world;
  try {
    world = worldFromFacts(schema, facts);
  } catch (error) {
    if (error instanceof SchemaJSONError) return { status: "invalid_facts", issues: error.issues };
    return { status: "invalid_facts", issues: [{ path: "$", message: error instanceof Error ? error.message : String(error) }] };
  }
  let snapshot;
  try {
    snapshot = world.reason();
  } catch (error) {
    if (!(error instanceof InconsistencyError)) throw error;
    return {
      status: "inconsistent",
      conflicts: error.conflicts.map((c) => ({
        message: c.message,
        explanation: c.toText(),
        citations: collectCitations(schema, c.evidence),
      })),
    };
  }
  const ids = options.individuals ?? Object.keys((facts as { individuals: object }).individuals);
  const missing = ids.filter((id) => !world.has(id));
  if (missing.length > 0) {
    return { status: "invalid_facts", issues: missing.map((id) => ({ path: "individuals", message: `事実にない個体です: ${id}` })) };
  }
  const unknownConcepts = (options.concepts ?? []).filter((c) => !schema.concepts.has(c));
  if (unknownConcepts.length > 0) {
    return { status: "invalid_facts", issues: unknownConcepts.map((c) => ({ path: "concepts", message: `スキーマにない概念です: ${c}` })) };
  }
  const reportOptions: ReportOptions = {
    ...(options.concepts ? { concepts: options.concepts } : {}),
    ...(options.evidence !== undefined ? { evidence: options.evidence } : {}),
    ...(options.missing !== undefined ? { missing: options.missing } : {}),
    ...(options.lang !== undefined ? { lang: options.lang } : {}),
  };
  return { status: "ok", individuals: ids.map((id) => snapshot.report(id, reportOptions)) };
}
