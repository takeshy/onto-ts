import { collectCitations, type Citation } from "./citations.ts";
import { InconsistencyError } from "./conflict.ts";
import type { FormAnswers } from "./decision-form.ts";
import { worldFromFacts } from "./facts-json.ts";
import { SchemaJSONError } from "./json-error.ts";
import { InputError, english, type LanguageOptions } from "./language.ts";
import type { Schema } from "./schema.ts";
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

/** Keep the generated signature and the runtime checker on the same form. */
export function checkerForm(schema: Schema, options: CheckerOptions, judgements: readonly string[] = [options.concept]) {
  const { concept, subject } = options;
  // A form asserts a rule-free root as a fact. It cannot also be the question.
  const ancestors = subject === undefined ? undefined : schema.ancestorsOf(subject);
  for (const name of judgements) {
    if (!schema.conceptMeta(name).axioms.length) throw new TypeError("No rules to decide " + name + ".");
    if (ancestors?.has(name)) {
      throw new TypeError("The subject " + subject + " already implies " + name + ", so there is nothing to decide.");
    }
  }
  if (subject !== undefined) checkFormSubject(schema, subject);
  return schema.form(concept, { ...options, individual: formIndividual(schema), judgements });
}

export function checkFormSubject(schema: Schema, subject: string) {
  if ([...schema.ancestorsOf(subject)].some(name => schema.conceptMeta(name).members.length)) {
    throw new TypeError("An enumerated subject requires a named individual: " + subject);
  }
}

export function formIndividual(schema: Schema) {
  // Related rows use the root ID followed by an underscore and the field path.
  const members = new Set(schema.enumerations().flatMap(meta => meta.members.map(id => id.split("_", 1)[0]!)));
  let individual = "item";
  for (let i = 1; members.has(individual); i++) individual = "item" + i;
  return individual;
}

/** Decide one concept from a flat object. Bad input and contradictions are results, not exceptions.
 * Failures of the engine itself still throw. */
export function createChecker<K extends string = string>(definition: unknown, options: CheckerOptions) {
  const schema = schemaFromJSON(definition);
  const form = checkerForm(schema, options);
  const { lang } = form;
  const prefix = "$.individuals." + form.individual + ".values.";
  const invalid = (issues: readonly SchemaJSONIssue[]): CheckResult<K> => ({
    status: "invalid", explanation: issues.map(i => i.message).join("\n"), missing: [], citations: [], issues,
  });
  return (input: CheckInput): CheckResult<K> => {
    // Only building the facts can blame the input. Reasoning failures must reach the caller.
    try {
      worldFromFacts(schema, form.facts(input));
    } catch (error) {
      if (error instanceof SchemaJSONError) {
        return invalid(error.issuesFor({ lang }).map(i => ({
          ...i, path: i.path.startsWith(prefix) ? "$." + i.path.slice(prefix.length) : i.path,
        })));
      }
      const message = error instanceof InputError && !english(lang) ? error.ja : error instanceof Error ? error.message : String(error);
      return invalid([{ path: "$", message }]);
    }
    try {
      const result = form.evaluate(input);
      const { status, explanation, citations } = result.concepts[0]!;
      return { status, explanation, missing: result.missing as K[], citations };
    } catch (error) {
      if (!(error instanceof InconsistencyError)) throw error;
      const citations = collectCitations(schema, error.conflicts.map(c => c.evidence));
      const explanation = error.conflicts.map(c => c.toText({ lang })).join("\n");
      return { status: "inconsistent", explanation, missing: [], citations };
    }
  };
}
