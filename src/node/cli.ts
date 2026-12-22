#!/usr/bin/env node
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  renderDecisionReport, checkOntologyRevision,
  compareOntologySuites, composeOntologies, generateCombinationTests,
  evaluateFacts, evaluateOntologySuite, generateBoundaryTests, generateTypes, type AggregateOperation, extractOntologyFacts, extractOntologyTests, factsJSONSchema,
  schemaToJSON, validateOntology, worldFromFacts, type FactsJSON,
  evaluateBatch, parseBatchRows, type BatchResult, type FieldMapping,
} from "../index.ts";
import { policyFor } from "onto-ts-core/integration";
import { verifyUnknown } from "./hermit.ts";

const usage = `onto-ts <command> [files] [--lang en|ja] [--recursive]
  editor [--port 4317]                   Start the local ontology editor
  validate <ontology>                    Check a Markdown, JSON-LD or draft JSON definition
  lint <ontology>                        List lint issues
  test <ontology> [facts] [--coverage]   Run every test block or a JSON array
  ci <before> <after> [tests]            Check compatibility, regression and coverage [--strict-basis]
  ci / compare accept embedded tables or --before-table old.json --after-table new.json
  table <ontology> [facts] [--table file.json] [--id ID | --compile | --limit N]
  derive <ontology> [facts] --id ID --formulas file.json --bind file.json
  report <ontology> [facts] --id ID [--format markdown|html] [--all-facts] [--formulas file.json] [--bind file.json] [--table file.json]
  compare <before> <after> [tests]       Compare the same checks on two revisions
  combinations <ontology> [facts]        Generate combined tests (--concept C --limit N)
  form <ontology> [answers] --concept C  Describe a form or evaluate answers (--map paths.json)
  calculate <ontology> [facts] --id ID [--formulas file.json]   Show the calculations in the rules or in a file
  compose <manifest>                    Combine local modules into one draft JSON
  boundaries <ontology> [facts]          Generate integer/date examples (optional --concept and --id)
  types <ontology> [--concept C]         Write TypeScript declarations to stdout
  question <ontology> [facts] --id ID [--concept C]
  audit <ontology> [facts] [--id ID] [--concept C]
  aggregate <ontology> [facts] --id ID --op sum|average|min|max --property P [--via P] [--range JSON] [--complete]
  batch <ontology> <rows>                Decide each CSV, TSV, JSONL or JSON array row on its own [--concept C]
        [--judge C]... [--map paths.json] [--id-column NAME] [--table file.json] [--details] [--format json|csv]
        [--input csv|tsv|jsonl|json] [--encoding shift_jis]
  reason <ontology> [facts]              Return reports (optional --id and --concept)
  diff <before> <after> [facts]          Compare schemas and optionally preview facts
  facts-schema <ontology> [--concept C]  Generate an input JSON Schema
  counterfactuals <ontology> [facts] --id ID --concept C [--target entailed|refuted]
  verify <ontology> [facts] --id ID --concept C   Verify unknown with HermiT (JDK 17 + Maven)
Use - for stdin. Omit facts to use the Markdown test block. Output is JSON except for types, report and batch --format csv.`;

function output(value: unknown, status = 0): void {
  console.log(JSON.stringify(value, null, 2));
  process.exitCode = status;
}

function read(path: string): string {
  return readFileSync(path === "-" ? 0 : path, "utf8").replace(/^\uFEFF/, "");
}

/** Fail on undecodable bytes instead of deciding on garbled text. */
function readRows(path: string, encoding = "utf-8"): string {
  const decoder = new TextDecoder(encoding, { fatal: true });
  try { return decoder.decode(readFileSync(path === "-" ? 0 : path)); }
  catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new Error("Cannot read the rows as " + encoding + ". Specify --encoding, for example shift_jis.");
  }
}

function batchCSV(result: BatchResult): string {
  const { concepts, decisions } = result.summary;
  const names = Object.keys(concepts);
  const quote = (v: string | number) => /[",\r\n]/.test(String(v)) ? '"' + String(v).replaceAll('"', '""') + '"' : String(v);
  const calculated = [...new Set(result.rows.flatMap(row => row.status === "ok" ? Object.keys(row.calculated ?? {}) : []))];
  const lines: (string | number)[][] = [["row", "id", "status", ...calculated, ...names, ...(decisions ? ["decision", "outcome"] : []), "missing", "message"]];
  for (const row of result.rows) {
    const ok = row.status === "ok" ? row : null;
    const message = row.status === "invalid_facts" ? row.issues.map(i => i.path + ": " + i.message).join("\n")
      : row.status === "inconsistent" ? row.conflicts.map(c => c.message).join("\n") : "";
    lines.push([row.row, row.id ?? "", row.status, ...calculated.map(name => ok?.calculated?.[name] ?? ""), ...names.map(name => ok?.concepts[name] ?? ""),
      ...(decisions ? [ok?.decision?.status ?? "", ok?.decision?.outcome ?? ""] : []), ok?.missing.join(" ") ?? "", message]);
  }
  return lines.map(line => line.map(quote).join(",") + "\n").join("");
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: "string" },
      map: { type: "string" },
      "strict-basis": { type: "boolean" },
      compile: { type: "boolean" },
      table: { type: "string" },
      "before-table": { type: "string" },
      "after-table": { type: "string" },
      format: { type: "string" },
      "all-facts": { type: "boolean" },
      bind: { type: "string" },
      formulas: { type: "string" },
      limit: { type: "string" },
      lang: { type: "string", default: "en" },
      recursive: { type: "boolean" },
      coverage: { type: "boolean" },
      id: { type: "string" },
      concept: { type: "string" },
      op: { type: "string" },
      property: { type: "string" },
      via: { type: "string" },
      range: { type: "string" },
      complete: { type: "boolean" },
      target: { type: "string" },
      "id-column": { type: "string" },
      judge: { type: "string", multiple: true },
      input: { type: "string" },
      encoding: { type: "string" },
      details: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, path, second, third] = positionals;
  if (values.help || !command) { console.log(usage); return; }
  if ((values["before-table"] !== undefined || values["after-table"] !== undefined) && !["ci", "compare"].includes(command)) {
    throw new Error("Use --before-table and --after-table with ci or compare.");
  }
  if (values["all-facts"] && command !== "report") throw new Error("Use --all-facts with report.");
  if (command === "editor") {
    if (positionals.length > 1) throw new Error(usage);
    const { serveEditor } = await import("onto-ts-studio");
    return serveEditor(values.port === undefined ? undefined : Number(values.port));
  }
  if (command === "compose") {
    if (!path || second) throw new Error(usage);
    const manifest = JSON.parse(read(path));
    const modules = Object.fromEntries(Object.entries(manifest.modules).map(([name, item]) => {
      const { path: file, requires } = item as { path: string; requires?: Record<string, string> };
      return [name, { definition: read(resolve(path === "-" ? "." : dirname(path), file)), ...(requires ? { requires } : {}) }];
    }));
    const { schema } = composeOntologies(manifest.entry, modules);
    return output(schemaToJSON(schema));
  }
  const compare = command === "diff" || command === "compare" || command === "ci";
  const commands = ["batch", "ci", "table", "derive", "report", "compare", "combinations", "form", "calculate", "validate", "lint", "test", "boundaries", "types", "question", "audit", "aggregate", "reason", "diff", "facts-schema", "counterfactuals", "verify"];
  if (!commands.includes(command) || !path || (compare && !second) ||
    positionals.length > (compare ? 4 : ["validate", "lint", "facts-schema", "types"].includes(command) ? 2 : 3)) {
    throw new Error(usage);
  }
  const source = read(path);
  const opts = { lang: values.lang, recursive: values.recursive ?? false };
  const validated = validateOntology(source, { ...opts, draft: true });
  if (!validated.ok) return output(validated, 1);
  const { schema, lint, summary } = validated;
  if (command === "validate") return output({ ok: true, summary, lint });
  if (command === "lint") return output(lint, lint.some(i => i.level === "error") ? 1 : 0);
  if (command === "types") {
    process.stdout.write(generateTypes(schema, values.concept ? { concept: values.concept } : {}));
    return;
  }
  if (command === "facts-schema") return output(factsJSONSchema(schema, values.concept ? { concept: values.concept } : {}));

  const readFacts = (file?: string): unknown => {
    const raw = file ? read(file) : extractOntologyFacts(source);
    if (raw == null) throw new Error("Provide facts in a file or an embedded JSON block.");
    return JSON.parse(raw);
  };
  const asserted = (data: unknown): unknown => {
    if (!data || typeof data !== "object" || !Object.hasOwn(data, "expected")) return data;
    const { expected, ...facts } = data as FactsJSON & { expected: unknown };
    return facts;
  };

  if (command === "form") {
    if (!values.concept || (values.map && !second)) throw new Error("Provide --concept and input data when using --map.");
    const options = { ...opts, ...(values.id ? { individual: values.id } : {}) };
    const form = schema.form(values.concept, options);
    if (!second) return output(form);
    const data = JSON.parse(read(second));
    return output(values.map ? schema.mapping(values.concept, JSON.parse(read(values.map)), options).evaluate(data) : form.evaluate(data));
  }

  if (command === "batch") {
    if (!second) throw new Error("Provide a file of rows.");
    const format = values.format ?? "json";
    if (format !== "json" && format !== "csv") throw new Error("Use --format json or csv.");
    const input = values.input ?? (second === "-" ? undefined : extname(second).slice(1).toLowerCase());
    if (input !== "csv" && input !== "tsv" && input !== "json" && input !== "jsonl") throw new Error("Specify --input csv, tsv, jsonl or json.");
    const { columns, rows } = parseBatchRows(readRows(second, values.encoding), input);
    const map: FieldMapping | undefined = values.map ? JSON.parse(read(values.map)) : undefined;
    const idColumn = values["id-column"];
    if (columns) {
      // A missing column is one mistake, not one per row.
      const required = [...(idColumn !== undefined ? [idColumn] : []),
        ...Object.values(map ?? {}).flatMap(spec => typeof spec === "string" ? [spec] : spec?.optional ? [] : [spec?.path])];
      const absent = required.filter(name => !columns.includes(name));
      if (absent.length) throw new Error("Missing columns: " + absent.join(", ") + ". Found: " + columns.join(", "));
    }
    const result = evaluateBatch(schema, rows, { lang: values.lang, text: columns !== null, details: values.details ?? false,
      ...(values.concept ? { concept: values.concept } : {}), ...(values.judge ? { judgements: values.judge } : {}), ...(map ? { map } : {}),
      ...(idColumn !== undefined ? { id: idColumn } : {}), ...(values.table ? { table: JSON.parse(read(values.table)) } : {}) });
    const code = result.summary.ok === result.summary.rows ? 0 : 1;
    if (format === "json") return output(result, code);
    process.stdout.write(batchCSV(result));
    console.error(JSON.stringify(result.summary));
    process.exitCode = code;
    return;
  }

  const policy = () => policyFor(schema, values.table ? JSON.parse(read(values.table)) : undefined);
  if (command === "table") {
    const table = policy();
    if (!table) throw new Error("Specify --table or embed a decision-table block.");
    if (values.compile) return output(schemaToJSON(table.schema));
    if (values.id) return output(table.evaluate(asserted(readFacts(second)) as FactsJSON, values.id, opts));
    const report = table.diagnose(values.limit === undefined ? undefined : Number(values.limit));
    return output(report, report.issues.some(i => i.code !== "overlap") ? 1 : 0);
  }

  if (compare) {
    const candidate = read(second!);
    const after = validateOntology(candidate, { ...opts, draft: true });
    if (!after.ok) return output(after, 1);
    const oldFile = values["before-table"], newFile = values["after-table"];
    if (values.table && (oldFile || newFile)) throw new Error("Use --table or --before-table and --after-table.");
    const shared = values.table ? JSON.parse(read(values.table)) : undefined;
    const tables = {
      beforeTable: oldFile !== undefined ? JSON.parse(read(oldFile)) : shared,
      afterTable: newFile !== undefined ? JSON.parse(read(newFile)) : shared,
    };
    if (command === "ci") {
      const tests = third ? read(third) : extractOntologyTests(source);
      const report = checkOntologyRevision(schema, after.schema, tests, {
        ...opts, ...tables, ...(!third ? { candidateTests: extractOntologyTests(candidate) } : {}),
        failOnBasisChange: values["strict-basis"] ?? false,
      });
      return output(report, report.ok ? 0 : 1);
    }
    if (command === "compare") {
      const tests = third ? read(third) : extractOntologyTests(source);
      const report = compareOntologySuites(schema, after.schema, tests, { ...opts, ...tables, coverage: values.coverage ?? false });
      return output(report, report.regressions || report.decisions?.changed || report.decisions?.errors.length ||
        report.after.errors.length || report.before.errors.length || (values["strict-basis"] &&
        (report.basisChanges || report.decisions?.basisChanges)) ? 1 : 0);
    }
    const diff = schema.diff(after.schema);
    const { directlyLoadable, storageCompatible, addedConcepts, removedConcepts,
      addedProperties, removedProperties, changedProperties, changedCalculations } = diff;
    const result = { directlyLoadable, storageCompatible, addedConcepts, removedConcepts, addedProperties,
      removedProperties, changedProperties, changedCalculations, removedVocabularies: diff.removedVocabularies,
      removedTerms: diff.removedTerms, semantic: diff.semanticDiff() };
    if (!third && extractOntologyFacts(source) === null) return output(result);
    const before = worldFromFacts(schema, asserted(readFacts(third))).reason();
    const preview = diff.preview(before);
    const changes = preview.diff;
    const impact = changes && {
      added: changes.addedIds, removed: changes.removedIds, changedDecisionIds: changes.changedDecisionIds,
      changed: changes.changedIds.map(id => changes.get(id)),
      explanation: changes.explain(opts),
    };
    return output({ ...result, impact, issues: preview.issues,
      conflicts: preview.conflicts.map(c => c.toText(opts)) }, preview.success ? 0 : 1);
  }

  if (command === "test") {
    // Without a facts file, use only the Markdown test blocks, never the definition itself.
    const embedded = second ? [] : extractOntologyTests(source);
    if (!second && !embedded.length) throw new Error("Provide facts in a file or an embedded JSON block.");
    const result = evaluateOntologySuite(schema, second ? read(second) : embedded, { ...opts, coverage: values.coverage ?? false });
    if (!result.checks.length && result.errors.length === 1 && result.errors[0]!.code === "no_expectations") {
      throw new Error(result.errors[0]!.message);
    }
    return output(result, result.failed ? 1 : 0);
  }
  if (command === "boundaries" || command === "combinations") {
    const options = {
      ...(values.concept ? { concept: values.concept } : {}),
      ...(values.id ? { individual: values.id } : {}),
      ...(second ? { facts: asserted(readFacts(second)) as FactsJSON } : {}),
    };
    if (command === "boundaries") return output(generateBoundaryTests(schema, options));
    const result = generateCombinationTests(schema, { ...options, ...(values.limit ? { limit: Number(values.limit) } : {}) });
    if (result.truncated || result.skipped) console.error(JSON.stringify({ trials: result.trials, skipped: result.skipped, truncated: result.truncated }));
    return output(result.tests);
  }
  const facts = asserted(readFacts(second));
  const { id, concept, target = "entailed" } = values;
  if (command === "reason") {
    const result = evaluateFacts(schema, facts, { ...opts,
      ...(id ? { individuals: [id] } : {}), ...(concept ? { concepts: [concept] } : {}) });
    return output(result, result.status === "ok" ? 0 : 1);
  }
  const snap = worldFromFacts(schema, facts).reason();
  const selection = { lang: values.lang, ...(concept ? { concepts: [concept] } : {}) };
  if (command === "audit") return output(snap.audit({ ...selection, ...(id ? { individuals: [id] } : {}) }));
  if (!id) throw new Error("Specify --id.");
  if (command === "derive" || command === "report") {
    if ((values.bind || command === "derive") && !(values.formulas && values.bind)) throw new Error("Specify --formulas and --bind.");
    const formulas = values.formulas ? JSON.parse(read(values.formulas)) : undefined;
    const derived = values.bind ? snap.derive(id, formulas, JSON.parse(read(values.bind))) : undefined;
    const report = (derived?.snapshot ?? snap).report(id, selection);
    if (derived && command === "derive") {
      const { calculations, applied, skipped } = derived;
      return output({ calculations, applied, skipped, report });
    }
    const format = values.format ?? "markdown";
    if (format !== "markdown" && format !== "html") throw new Error("Use --format markdown or html.");
    const calculations = derived?.calculations ?? (values.formulas ? snap.calculate(id, formulas) : undefined);
    const input = facts as FactsJSON;
    const row = input.individuals[id]!;
    const nextFacts = derived ? { ...input, individuals: { ...input.individuals, [id]: {
      ...row, values: { ...row.values, ...derived.applied },
      valueSources: { ...row.valueSources, ...Object.fromEntries(Object.keys(derived.applied).map(key =>
        [key, derived.snapshot.valueEvidence(id, key, derived.applied[key]!).sources])) },
    } } } : input;
    const decision = policy()?.evaluate(nextFacts, id, opts);
    process.stdout.write(renderDecisionReport(decision?.report ?? report, { format, facts: input, scope: values["all-facts"] ? "all" : "individual", ...opts,
      ...(calculations ? { calculations } : {}), ...(derived ? { applied: derived.applied } : {}), ...(decision ? { decision } : {}) }));
    return;
  }
  if (command === "question") return output(snap.nextQuestion(id, selection));
  if (command === "calculate") {
    if (!values.formulas) {
      if (!schema.calculations.length) throw new Error("Specify --formulas or add calculations to the ontology.");
      return output(snap.calculations(id));
    }
    return output(snap.calculate(id, JSON.parse(read(values.formulas))));
  }
  if (command === "aggregate") {
    if (!values.op || !values.property) throw new Error("Specify --op and --property.");
    return output(snap.aggregate(id, {
      op: values.op as AggregateOperation, property: values.property,
      ...(values.via ? { via: values.via } : {}), ...(values.range ? { range: JSON.parse(values.range) } : {}),
      complete: values.complete ?? false,
    }));
  }
  if (!concept) throw new Error("Specify --concept.");
  if (command === "verify") return output({ individual: id, concept, result: verifyUnknown(snap, id, concept) });
  if (target !== "entailed" && target !== "refuted") throw new Error("Use --target entailed or refuted.");
  output(snap.counterfactuals(id, concept, { target }));
}

try {
  await main();
} catch (error) {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 2;
}
