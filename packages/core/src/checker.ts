import type { Citation } from "./citations.ts";
import type { FormAnswers } from "./decision-form.ts";
import { InputError, english, type LanguageOptions } from "./language.ts";
import { evaluateFacts } from "./okf.ts";
import { schemaFromJSON, type SchemaJSONIssue } from "./schema-json.ts";

export interface CheckerOptions extends LanguageOptions {
  /** The concept to decide. */
  readonly concept: string;
  /** The type of every input, asserted without asking. */
  readonly subject?: string;
}

/** Values by field key. Null and omitted values are both unanswered. */
export type CheckInput = FormAnswers;

interface CheckDetails<K extends string> {
  readonly explanation: string;
  /** Inputs that could settle an unknown result. Empty when no input can. */
  readonly missing: readonly K[];
  readonly citations: readonly Citation[];
}

/** Only "entailed" and "refuted" are decisions. Handle the other results separately. */
export type CheckResult<K extends string = string> =
  | (CheckDetails<K> & { readonly status: "entailed" | "refuted" | "unknown" | "inconsistent" })
  | (CheckDetails<K> & { readonly status: "invalid"; readonly issues: readonly SchemaJSONIssue[] });

/** Decide one concept from a flat object. Bad input and contradictions are results, not exceptions. */
export function createChecker<K extends string = string>(definition: unknown, options: CheckerOptions) {
  const schema = schemaFromJSON(definition);
  const { concept, subject } = options;
  const lang = options.lang ?? "en";
  const form = schema.form(concept, { judgements: [concept], lang, ...(subject === undefined ? {} : { subject }) });
  const id = form.individual;
  const prefix = "$.individuals." + id + ".values.";
  const invalid = (issues: readonly SchemaJSONIssue[]): CheckResult<K> => ({
    status: "invalid", explanation: issues.map(i => i.message).join("\n"), missing: [], citations: [], issues,
  });
  return (input: CheckInput): CheckResult<K> => {
    let facts;
    try {
      facts = form.facts(input);
    } catch (error) {
      const message = error instanceof InputError && !english(lang) ? error.ja : error instanceof Error ? error.message : String(error);
      return invalid([{ path: "$", message }]);
    }
    const result = evaluateFacts(schema, facts, { lang, individuals: [id], concepts: [concept] });
    if (result.status === "invalid_facts") {
      return invalid(result.issues.map(i => ({ ...i, path: i.path.startsWith(prefix) ? "$." + i.path.slice(prefix.length) : i.path })));
    }
    if (result.status === "inconsistent") {
      const citations = new Map(result.conflicts.flatMap(c => c.citations).map(c => [c.id, c]));
      return { status: "inconsistent", explanation: result.conflicts.map(c => c.explanation).join("\n"), missing: [], citations: [...citations.values()] };
    }
    const { status, explanation, citations } = result.individuals[0]!.concepts[0]!;
    const missing = status === "unknown" ? form.evaluate(input).missing as K[] : [];
    return { status, explanation, missing, citations };
  };
}
