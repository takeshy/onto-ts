import { createChecker } from "./checker.ts";
import { policyFor } from "./decision-table.ts";
import type { DecisionForm, FormField } from "./decision-form.ts";
import type { IndividualFactsJSON } from "./facts-json.ts";
import type { LanguageOptions } from "./language.ts";
import type { OntologyTestJSON } from "./okf.ts";
import { schemaToJSON } from "./schema-json.ts";
import type { Schema } from "./schema.ts";
import { casesOf, evaluateOntologySuite, parse, type OntologySuiteResult } from "./test-suite.ts";

export interface GenerateModuleOptions extends LanguageOptions {
  /** The concept to decide. Optional when only one concept has rules. */
  readonly concept?: string;
  /** The type of the input. Defaults to the closest parent without rules. */
  readonly subject?: string;
  /** Defaults to "check" and the concept name, such as checkFreeShipping. */
  readonly functionName?: string;
  /** The file to name in the header. */
  readonly source?: string;
  /** Markdown, a case or an array of cases. Expectations are copied, never derived from the rules. */
  readonly tests?: unknown;
  /** How the test file imports the module. Defaults to "./<functionName>.ts". */
  readonly importPath?: string;
}

export interface SkippedTest {
  readonly caseNumber: number;
  readonly individual: string;
  readonly reason: string;
}

export type GeneratedModule =
  | { readonly ok: false; readonly suite: OntologySuiteResult }
  | {
      readonly ok: true;
      readonly code: string;
      /** A node:test file, or null when no test names the concept. */
      readonly testCode: string | null;
      readonly concept: string;
      readonly subject: string | null;
      readonly functionName: string;
      readonly tests: number;
      /** Tests of this concept that the function cannot reproduce. */
      readonly skipped: readonly SkippedTest[];
      readonly warnings: readonly string[];
    };

const RESERVED = new Set(("arguments await break case catch class const continue debugger default delete do else enum eval export " +
  "extends false finally for function if implements import in instanceof interface let new null package private protected public " +
  "return static super switch this throw true try typeof undefined var void while with yield " +
  "createChecker definition check assert test").split(" "));

const pascal = (name: string) => name.split(/[_-]+/).filter(Boolean).map(s => s[0]!.toUpperCase() + s.slice(1)).join("");
const oneLine = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
const importLine = (names: string, module: string) => "import " + names + " from " + JSON.stringify(module) + ";";
const property = (name: string) => name === "__proto__" ? '["__proto__"]'
  : /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);

function chooseConcept(schema: Schema, name?: string): string {
  if (name !== undefined) return schema.conceptMeta(name).name;
  const defined = [...schema.concepts.values()].filter(meta => meta.axioms.length).map(meta => meta.name);
  if (defined.length === 1) return defined[0]!;
  throw new TypeError(defined.length ? "Choose a concept to decide: " + defined.join(", ") : "No concept has rules to decide.");
}

function chooseSubject(schema: Schema, concept: string, name?: string): string | null {
  if (name !== undefined) {
    const subject = schema.conceptMeta(name).name;
    if (subject === concept || schema.ancestorsOf(subject).has(concept)) {
      throw new TypeError("The subject " + subject + " already implies " + concept + ", so there is nothing to decide.");
    }
    return subject;
  }
  const plain = [...schema.ancestorsOf(concept)].filter(n => n !== concept && !schema.conceptMeta(n).axioms.length);
  const closest = plain.filter(n => !plain.some(other => other !== n && schema.ancestorsOf(other).has(n)));
  if (closest.length > 1) throw new TypeError("Choose the subject of the input: " + closest.join(", "));
  return closest[0] ?? null;
}

/** Nested objects need rows and IDs of their own, which a flat input cannot express. */
function flatFields(schema: Schema, form: DecisionForm): FormField[] {
  const linked = [...form.groups.map(g => g.key),
    ...form.fields.filter(f => schema.property(f.property).isObject() && !f.choices).map(f => f.key)];
  if (linked.length) {
    throw new TypeError("Only flat inputs are supported. " + form.concept + " depends on related objects: " + linked.join(", ") + ". Use schema.form() instead.");
  }
  // Facts can only close references and vocabulary terms, so a list of numbers or strings has no closure input.
  return form.layout().fields.filter(f => {
    if (!f.property.startsWith("@closed/")) return true;
    const target = schema.property(f.property.slice(8));
    return target.isObject() || target.vocabulary;
  });
}

function fieldType(field: FormField): string {
  const scalar = field.choices ? field.choices.map(c => JSON.stringify(c.value)).join(" | ") || "never"
    : field.type === "integer" ? "number" : field.type === "boolean" ? "boolean" : "string";
  return !field.multiple ? scalar : "readonly " + (field.choices ? "(" + scalar + ")" : scalar) + "[]";
}

function fieldComment(field: FormField): string {
  const notes = field.type === "integer" ? ["integer"] : field.type === "date" ? ["YYYY-MM-DD"] : [];
  if (field.property.startsWith("@type/")) notes.push("true when the input is known to be " + field.property.slice(6) + ", false when it is known not to be");
  if (field.property.startsWith("@closed/")) notes.push("true when " + field.property.slice(8) + " lists every value");
  const name = field.property.replace(/^@\w+\//, "");
  const label = field.label === name || field.property.startsWith("@closed/") ? "" : oneLine(field.label).replaceAll("*/", "*\\/");
  const text = [label, ...notes].filter(Boolean).join(", ");
  return text ? "  /** " + text + " */\n" : "";
}

/** Rewrite one tested individual as function input. Facts without a field are listed, not dropped silently. */
function convert(schema: Schema, fields: ReadonlyMap<string, FormField>, subject: string | null, row: IndividualFactsJSON) {
  const input: Record<string, unknown> = Object.create(null);
  const omitted: string[] = [];
  const known = subject ? new Set([subject, ...schema.ancestorsOf(subject)]) : new Set<string>();
  const types = row.types ?? [];
  for (const type of types) if (!known.has(type)) {
    if (fields.has("@type/" + type)) input["@type/" + type] = true;
    else omitted.push("type " + type);
  }
  for (const type of row.notTypes ?? []) {
    if (fields.has("@type/" + type)) input["@type/" + type] = false;
    else omitted.push("not type " + type);
  }
  for (const [name, value] of Object.entries(row.values ?? {})) {
    const field = fields.get(name);
    const single = Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (!field || (!field.multiple && Array.isArray(single))) omitted.push(name);
    else input[name] = field.multiple && !Array.isArray(value) ? [value] : field.multiple ? value : single;
  }
  for (const name of Object.keys(row.notValues ?? {})) omitted.push("not " + name);
  for (const name of row.closed ?? []) {
    if (fields.has("@closed/" + name)) input["@closed/" + name] = true;
    else omitted.push("closed " + name);
  }
  const asserted = !subject || types.some(t => t === subject || schema.ancestorsOf(t).has(subject));
  return { input, omitted, asserted };
}

/** Write a standalone TypeScript function for one concept, with its definition, and a matching node:test file.
 * Every supplied test runs first. Nothing is generated from rules that fail their own expectations. */
export function generateModule(schema: Schema, options: GenerateModuleOptions = {}): GeneratedModule {
  const concept = chooseConcept(schema, options.concept);
  const subject = chooseSubject(schema, concept, options.subject);
  const functionName = options.functionName ?? "check" + pascal(concept);
  if (!/^[A-Za-z_$][\w$]*$/.test(functionName) || RESERVED.has(functionName)) {
    throw new TypeError("Invalid function name: " + functionName);
  }
  const settings = { concept, ...(subject ? { subject } : {}), ...(options.lang ? { lang: options.lang } : {}) };
  const form = schema.form(concept, { ...settings, judgements: [concept] });
  const fields = flatFields(schema, form);

  const cases = options.tests === undefined ? [] : casesOf(options.tests);
  if (cases.length) {
    const suite = evaluateOntologySuite(schema, cases, options);
    if (suite.failed) return { ok: false, suite };
  }

  const type = functionName[0]!.toUpperCase() + functionName.slice(1);
  const header = ["// Generated by onto-ts. Do not edit. Change the source and generate again.",
    ...(options.source ? ["// Source: " + oneLine(options.source)] : []),
    ...(subject ? ["// Subject: " + subject] : []), "// Judgement: " + concept].join("\n");
  const definition = schemaToJSON(schema);
  const body = JSON.stringify(definition, null, 2).replace(/^(\s*)"__proto__":/gm, '$1["__proto__"]:');
  const code = `${header}
import { createChecker, type CheckResult } from "onto-ts-core";

export type ${type}Input = {
${fields.map(f => fieldComment(f) + "  readonly " + property(f.key) + "?: " + fieldType(f) + " | null;").join("\n")}
};
export type ${type}Result = CheckResult<keyof ${type}Input>;

const definition = ${body};

const check = createChecker<keyof ${type}Input>(definition, ${JSON.stringify(settings)});

export function ${functionName}(input: ${type}Input): ${type}Result {
  return check(input);
}
`;

  const checker = createChecker(definition, settings);
  const byKey = new Map(fields.map(f => [f.key, f]));
  const skipped: SkippedTest[] = [], blocks: string[] = [];
  let tests = 0;
  cases.forEach((block, index) => {
    const caseNumber = index + 1;
    const { individuals, expected = {} } = parse(block) as OntologyTestJSON;
    for (const [individual, verdicts] of Object.entries(expected)) {
      if (!Object.hasOwn(verdicts, concept)) continue;
      const status = verdicts[concept]!;
      const { input, omitted, asserted } = convert(schema, byKey, subject, individuals[individual]!);
      // The whole case already passed. A different answer here means that the input alone does not carry the facts it needs.
      const reason = !asserted ? "The test does not give " + individual + " the type " + subject + "."
        : checker(input as Parameters<typeof checker>[0]).status === status ? null
        : "The result depends on facts that are not inputs" + (omitted.length ? ": " + omitted.join(", ") : " of " + functionName) + ".";
      const title = JSON.stringify(individual + " is " + status + (cases.length > 1 ? " (case " + caseNumber + ")" : ""));
      if (reason) {
        skipped.push({ caseNumber, individual, reason });
        blocks.push(`test(${title}, { skip: ${JSON.stringify(reason)} }, () => {});`);
        continue;
      }
      tests++;
      const entries = Object.entries(input).map(([key, value]) => property(key) + ": " + JSON.stringify(value));
      blocks.push(`test(${title}, () => {
${omitted.length ? "  // Not inputs of this function: " + omitted.join(", ") + "\n" : ""}  const result = ${functionName}(${entries.length ? "{ " + entries.join(", ") + " }" : "{}"});
  assert.equal(result.status, ${JSON.stringify(status)}, result.explanation);
});`);
    }
  });
  const testCode = blocks.length ? [header,
    ...(tests ? [importLine("assert", "node:assert/strict")] : []),
    importLine("{ test }", "node:test"),
    ...(tests ? [importLine("{ " + functionName + " }", options.importPath ?? "./" + functionName + ".ts")] : []),
    "", blocks.join("\n\n"), ""].join("\n") : null;
  const warnings = [
    ...(tests ? [] : ["No test checks " + functionName + "."]),
    ...(policyFor(schema) ? ["The decision table is not included. The function decides only " + concept + "."] : []),
  ];
  return { ok: true, code, testCode, concept, subject, functionName, tests, skipped, warnings };
}
