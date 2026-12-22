import { bindPaths, DecisionForm, formSubjects, readPath, type FieldMapping, type FormField } from "./decision-form.ts";
import { policyFor, type DecisionStatus, type DecisionTable } from "./decision-table.ts";
import { InconsistencyError } from "./conflict.ts";
import type { FactsJSON } from "./facts-json.ts";
import { english, errorText, InputError, type LanguageOptions } from "./language.ts";
import { conflictReports, type EvaluationResult } from "./okf.ts";
import type { PropertyValue } from "./property.ts";
import type { ConceptReport } from "./report.ts";
import type { SchemaJSONIssue } from "./json-error.ts";
import type { Schema } from "./schema.ts";
import type { ClassificationStatus } from "./snapshot.ts";

export type BatchFormat = "csv" | "tsv" | "json" | "jsonl";

export interface BatchOptions extends LanguageOptions {
  /** The kind of thing each row describes. Omit when the ontology has a single form subject. */
  readonly concept?: string;
  /** Form field key to input path. Omit when the input already uses the form field keys. */
  readonly map?: FieldMapping;
  /** Path to a value that identifies the row in the results. It never affects reasoning. */
  readonly id?: string;
  /** Concepts to decide. Defaults to the subject, or to its defined descendants. */
  readonly judgements?: readonly string[];
  /** Defaults to the table embedded in the Markdown document. */
  readonly table?: DecisionTable;
  /** Convert text cells to the property type. Empty cells are unanswered. */
  readonly text?: boolean;
  /** Include the facts and the explanations of each evaluated row. */
  readonly details?: boolean;
}

export interface BatchDecision {
  readonly status: DecisionStatus;
  readonly outcome: string | null;
  readonly selected: readonly string[];
}

/** Rows are numbered from 1, excluding a CSV header and blank lines. */
export type BatchRow = { readonly row: number; readonly id?: string } & (
  | {
      readonly status: "ok";
      readonly concepts: Readonly<Record<string, ClassificationStatus>>;
      readonly decision?: BatchDecision;
      /** Results of the calculations in the rules. null means that inputs are missing. */
      readonly calculated?: Readonly<Record<string, number | null>>;
      /** Form field keys that would help settle the undecided results. */
      readonly missing: readonly string[];
      readonly facts?: FactsJSON;
      readonly reports?: readonly ConceptReport[];
    }
  | Exclude<EvaluationResult, { status: "ok" }>
);

export interface BatchSummary {
  readonly rows: number;
  readonly ok: number;
  readonly invalid: number;
  readonly inconsistent: number;
  readonly concepts: Readonly<Record<string, Readonly<Record<ClassificationStatus, number>>>>;
  readonly decisions?: Readonly<Record<DecisionStatus, number>>;
  readonly outcomes?: Readonly<Record<string, number>>;
  /** The most frequently missing field first. */
  readonly missing: readonly { readonly key: string; readonly label: string; readonly rows: number }[];
  /** Top-level input keys that were not read. Check this list for misspelled columns. */
  readonly ignored: readonly string[];
}

export interface BatchResult {
  readonly summary: BatchSummary;
  readonly rows: readonly BatchRow[];
}

class RowError extends Error {
  readonly issues: readonly SchemaJSONIssue[];
  constructor(issues: readonly SchemaJSONIssue[]) {
    super(issues.map(i => i.path + ": " + i.message).join("\n"));
    this.issues = issues;
  }
}

function fromText(field: FormField, value: unknown): unknown {
  if (typeof value !== "string") return value;
  if (!value.trim()) return null;
  const text = value.trim();
  if (field.type === "integer") {
    if (/^[+-]?\d+$/.test(text) && Number.isSafeInteger(Number(text))) return Number(text) + 0;
    throw new InputError(`整数として読めません: ${JSON.stringify(value)}`, `Cannot read ${JSON.stringify(value)} as an integer.`);
  }
  if (field.type === "boolean") {
    if (/^(?:true|false)$/i.test(text)) return text.toLowerCase() === "true";
    throw new InputError(`true または false が必要です: ${JSON.stringify(value)}`, `Expected true or false instead of ${JSON.stringify(value)}.`);
  }
  return field.type === "string" ? value : text;
}

function resolveSubject(schema: Schema, options: BatchOptions, table?: DecisionTable): string {
  if (options.concept !== undefined) return options.concept;
  if (table) return table.subject;
  const subjects = formSubjects(schema);
  if (subjects.length === 1) return subjects[0]!;
  throw new TypeError(subjects.length ? "Choose a concept for the rows: " + subjects.join(", ") : "The ontology has no concept to decide.");
}

/** Evaluate each row in its own world. A bad row never affects the others. */
export function evaluateBatch(schema: Schema, rows: Iterable<unknown>, options: BatchOptions = {}): BatchResult {
  const { id: idPath, lang } = options;
  const policy = policyFor(schema, options.table);
  const table = policy && JSON.parse(policy.json) as DecisionTable;
  const tableRows = new Set(table?.rows.map(r => r.id));
  const concept = resolveSubject(schema, options, table);
  const formOptions = { individual: "item", ...(lang != null ? { lang } : {}) };
  const judgements = (options.judgements ?? new DecisionForm(schema, concept, formOptions).judgements).filter(n => !tableRows.has(n));
  if (!judgements.length && !policy) throw new TypeError("Choose the concepts to judge for " + concept + ".");
  for (const name of judgements) schema.conceptMeta(name);
  // Table columns belong to the form too, even when the subject itself does not declare them.
  const form = new DecisionForm(policy?.schema ?? schema, concept, { ...formOptions, judgements: [...judgements, ...tableRows] });
  const bindings = options.map && bindPaths(form, options.map);
  if (idPath !== undefined && (typeof idPath !== "string" || !idPath)) throw new TypeError("Expected a path for id.");

  const known = new Map<string, FormField | null>();
  function fieldOf(key: string): FormField | null {
    let field = known.get(key);
    if (field === undefined) {
      try { field = form.layout({ [key]: null }).byKey.get(key) ?? null; } catch { field = null; }
      known.set(key, field);
    }
    return field;
  }
  const say = (error: unknown): string => {
    const text = errorText(error);
    return typeof text === "string" ? text : english(lang) ? text.en : text.ja;
  };
  // A column name may itself contain dots, so prefer an exact match over a nested path.
  const get = (data: object, path: string) => Object.hasOwn(data, path) ? readPath(data, [path]) : readPath(data, path.split("."));
  const ignored = new Set<string>();
  let matched = false;

  function read(data: object) {
    const issues: SchemaJSONIssue[] = [];
    const answers = new Map<string, PropertyValue>();
    const used = new Set<string>();
    const paths = new Map<string, string>();
    const use = (path: string) => used.add(Object.hasOwn(data, path) ? path : path.split(".")[0]!);
    if (idPath !== undefined) use(idPath);
    const sources = bindings ?? Object.keys(data).filter(key => fieldOf(key)).map(key => ({ key, path: key, optional: true }));
    for (const { key, path, optional } of sources) {
      use(path);
      matched = true;
      paths.set(key, path);
      try {
        const raw = get(data, path);
        if (raw === undefined && !optional) throw new InputError("入力に項目がありません", "The input has no such field.");
        const value = options.text ? fromText(fieldOf(key)!, raw) : raw;
        if (value != null) answers.set(key, value as PropertyValue);
      } catch (error) {
        issues.push({ path, message: say(error) });
      }
    }
    for (const key of Object.keys(data)) if (!used.has(key)) ignored.add(key);
    if (issues.length) throw new RowError(issues);
    try {
      const values = Object.fromEntries(answers);
      return { answers: values, facts: form.facts(values) };
    } catch (error) {
      // Locate each rejected input only after a failure.
      for (const [key, value] of answers) {
        try { form.facts({ [key]: value }); } catch (e) { issues.push({ path: paths.get(key)!, message: say(e) }); }
      }
      throw new RowError(issues.length ? issues : [{ path: "$", message: say(error) }]);
    }
  }

  function evaluate(data: object) {
    const { answers, facts } = read(data);
    const decision = policy?.evaluate(facts, form.individual, options);
    // Ask only about table rows that can still change the outcome.
    const pending = decision?.status === "unknown" ? decision.pending : [];
    const result = form.evaluateFacts(facts, answers, [...judgements, ...pending]);
    const reports = result.concepts.filter(c => !tableRows.has(c.concept));
    return {
      status: "ok" as const,
      concepts: Object.fromEntries(reports.map(c => [c.concept, c.status])),
      ...(decision ? { decision: { status: decision.status, outcome: decision.outcome, selected: decision.selected } } : {}),
      ...(result.calculated ? { calculated: Object.fromEntries(result.calculated.map(c => [c.property, c.value])) } : {}),
      missing: result.missing,
      ...(options.details ? { facts, reports: [...reports,
        ...(decision?.report.concepts.filter(c => decision.selected.includes(c.concept)) ?? [])] } : {}),
    };
  }

  const results: BatchRow[] = [];
  let count = 0;
  for (const data of rows) {
    const row = ++count;
    let head: { row: number; id?: string } = { row };
    try {
      if (data instanceof Error) throw new RowError([{ path: "$", message: say(data) }]);
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new RowError([{ path: "$", message: english(lang) ? "Expected an object for each row." : "各行にはオブジェクトが必要です" }]);
      }
      if (idPath !== undefined) {
        let value: unknown;
        try { value = get(data, idPath); } catch { /* Report an unreadable path like a missing one. */ }
        if ((typeof value !== "string" && typeof value !== "number") || value === "") {
          throw new RowError([{ path: idPath, message: english(lang) ? "Expected text or a number to identify the row." : "行を識別する文字列か数値が必要です" }]);
        }
        head = { row, id: String(value) };
      }
      results.push({ ...head, ...evaluate(data) });
    } catch (error) {
      if (error instanceof RowError) results.push({ ...head, status: "invalid_facts", issues: error.issues });
      else if (error instanceof InconsistencyError) {
        results.push({ ...head, status: "inconsistent", conflicts: conflictReports(form.schema, error, options) });
      } else throw error;
    }
  }
  if (!bindings && !matched && ignored.size) {
    throw new TypeError("No input column matches a form field. Provide a map or use: " + form.fields.map(f => f.key).join(", "));
  }
  return { summary: summarize(results, judgements, policy !== undefined, key => fieldOf(key)?.label ?? key, [...ignored]), rows: results };
}

function summarize(rows: readonly BatchRow[], judgements: readonly string[], hasTable: boolean,
  label: (key: string) => string, ignored: readonly string[]): BatchSummary {
  const concepts = new Map(judgements.map(name => [name, { entailed: 0, refuted: 0, unknown: 0 }]));
  const decisions = { decided: 0, unknown: 0, notApplicable: 0, conflict: 0, noMatch: 0 };
  const outcomes = new Map<string, number>(), missing = new Map<string, number>();
  const add = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
  const total = { ok: 0, invalid_facts: 0, inconsistent: 0 };
  for (const row of rows) {
    total[row.status]++;
    if (row.status !== "ok") continue;
    for (const [name, status] of Object.entries(row.concepts)) concepts.get(name)![status]++;
    row.missing.forEach(key => add(missing, key));
    if (!row.decision) continue;
    decisions[row.decision.status]++;
    if (row.decision.outcome !== null) add(outcomes, row.decision.outcome);
  }
  return {
    rows: rows.length, ok: total.ok, invalid: total.invalid_facts, inconsistent: total.inconsistent,
    concepts: Object.fromEntries(concepts),
    ...(hasTable ? { decisions, outcomes: Object.fromEntries(outcomes) } : {}),
    missing: [...missing].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, label: label(key), rows: n })),
    ignored,
  };
}

/** Read records without converting cells. An unreadable record becomes an Error in its place,
 * which evaluateBatch reports against that row. Problems that affect the whole input throw. */
export function parseBatchRows(text: string, format: BatchFormat): { readonly columns: readonly string[] | null; readonly rows: readonly unknown[] } {
  text = text.replace(/^\uFEFF/, "");
  if (format === "json") {
    const rows: unknown = JSON.parse(text);
    if (!Array.isArray(rows)) throw new TypeError("Expected a JSON array of rows.");
    return { columns: null, rows };
  }
  if (format === "jsonl") {
    return { columns: null, rows: text.split(/\r?\n/).filter(line => line.trim()).map(line => {
      try { return JSON.parse(line); } catch (error) {
        const detail = (error as Error).message;
        return new InputError("JSON として読めません: " + detail, "Cannot parse JSON. " + detail);
      }
    }) };
  }
  if (format !== "csv" && format !== "tsv") throw new TypeError("Expected csv, tsv, json or jsonl.");
  const [header, ...records] = parseCells(text, format === "csv" ? "," : "\t");
  if (!header) throw new TypeError("Expected a header row.");
  const columns = header.map(name => name.trim());
  const named = columns.filter(name => name);
  const repeated = named.find((name, i) => named.indexOf(name) !== i);
  if (repeated !== undefined) throw new TypeError("Duplicate column: " + repeated);
  return { columns: named, rows: records.map(cells => {
    if (cells.length !== columns.length) {
      return new InputError(`列数が見出しと違います（${columns.length} 列のところ ${cells.length} 列）`,
        `Expected ${columns.length} columns but found ${cells.length}.`);
    }
    return Object.fromEntries(columns.map((name, i) => [name, cells[i]!] as const).filter(([name]) => name));
  }) };
}

/** RFC 4180 records with LF or CRLF. Skip blank lines. */
function parseCells(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [], position = 0;
  while (position < text.length) {
    let cell = "", quoted = false;
    if (text[position] === '"') {
      quoted = true;
      for (position++; ;) {
        const end = text.indexOf('"', position);
        if (end < 0) throw new TypeError("Unclosed quote in record " + (records.length + 1) + ".");
        cell += text.slice(position, end);
        position = end + 1;
        if (text[position] !== '"') break;
        cell += '"';
        position++;
      }
    } else {
      const start = position;
      while (position < text.length && text[position] !== delimiter && text[position] !== "\n" && text[position] !== "\r") position++;
      cell = text.slice(start, position);
    }
    record.push(cell);
    if (text[position] === delimiter) {
      position++;
      // A trailing delimiter at the end of the input still opens one last, empty cell.
      if (position < text.length) continue;
      record.push("");
    } else if (position < text.length) {
      if (text[position] === "\r") position++;
      if (text[position] === "\n") position++;
      else if (text[position - 1] !== "\r") throw new TypeError("Unexpected text after a quote in record " + (records.length + 1) + ".");
    }
    if (record.length > 1 || record[0] || quoted) records.push(record);
    record = [];
  }
  return records;
}
