#!/usr/bin/env node
/// <reference types="node" />
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  renderDecisionReport, checkOntologyRevision, generateHTML, generateWebComponent,
  compareOntologySuites, composeOntologies, generateCombinationTests,
  evaluateFacts, evaluateOntologySuite, generateBoundaryTests, generateModule, generateTypes, type AggregateOperation, extractOntologyFacts, extractOntologyTests, factsJSONSchema,
  schemaToJSON, validateOntology, worldFromFacts, type FactsJSON,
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
  calculate <ontology> [facts] --id ID --formulas file.json
  compose <manifest>                    Combine local modules into one draft JSON
  boundaries <ontology> [facts]          Generate integer/date examples (optional --concept and --id)
  types <ontology> [--concept C]         Write TypeScript declarations to stdout
  generate <ontology> [tests] [-o file.ts]  Write a typed function and its node:test file
    [--concept C] [--subject S] [--function name] [--no-tests] [--check]
  generate <ontology> [tests] -o file.html  Write an interactive offline page
  generate <ontology> [tests] -o file.js --element onto-shipping  Write a standalone Web Component
    [--concept C ... | --table file.json] [--subject S] [--rule-version text] [--revision-date YYYY-MM-DD]
    [--title text] [--description text] [--theme "#11685e"] [--check]
    [--no-explanation] [--no-citations] [--no-diagram] [--no-print]
  question <ontology> [facts] --id ID [--concept C]
  audit <ontology> [facts] [--id ID] [--concept C]
  aggregate <ontology> [facts] --id ID --op sum|average|min|max --property P [--via P] [--range JSON] [--complete]
  reason <ontology> [facts]              Return reports (optional --id and --concept)
  diff <before> <after> [facts]          Compare schemas and optionally preview facts
  facts-schema <ontology> [--concept C]  Generate an input JSON Schema
  counterfactuals <ontology> [facts] --id ID --concept C [--target entailed|refuted]
  verify <ontology> [facts] --id ID --concept C   Verify unknown with HermiT (JDK 17 + Maven)
Use - for stdin. Omit facts to use the Markdown test block. Output is JSON except for types, report and generate without -o.`;

function output(value: unknown, status = 0): void {
  console.log(JSON.stringify(value, null, 2));
  process.exitCode = status;
}

function read(path: string): string {
  return readFileSync(path === "-" ? 0 : path, "utf8").replace(/^\uFEFF/, "");
}

async function main(): Promise<void> {
  const { positionals, values: flags } = parseArgs({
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
      concept: { type: "string", multiple: true },
      "rule-version": { type: "string" },
      "revision-date": { type: "string" },
      op: { type: "string" },
      property: { type: "string" },
      via: { type: "string" },
      range: { type: "string" },
      complete: { type: "boolean" },
      target: { type: "string" },
      output: { type: "string", short: "o" },
      subject: { type: "string" },
      function: { type: "string" },
      element: { type: "string" },
      check: { type: "boolean" },
      "no-tests": { type: "boolean" },
      title: { type: "string" },
      description: { type: "string" },
      theme: { type: "string" },
      "no-explanation": { type: "boolean" },
      "no-citations": { type: "boolean" },
      "no-diagram": { type: "boolean" },
      "no-print": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const values = { ...flags, concept: flags.concept?.[0] };
  const [command, path, second, third] = positionals;
  if (values.help || !command) { console.log(usage); return; }
  const multiple = (flags.concept?.length ?? 0) > 1;
  if ((multiple || values["rule-version"] !== undefined || values["revision-date"] !== undefined) &&
      (command !== "generate" || !/\.(html|js)$/i.test(values.output ?? ""))) {
    throw new Error("Multiple concepts, --rule-version and --revision-date require HTML or Web Component output.");
  }
  if (values.element !== undefined && command !== "generate") throw new Error("Use --element with generate.");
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
  const commands = ["ci", "table", "derive", "report", "compare", "combinations", "form", "calculate", "validate", "lint", "test", "boundaries", "types", "generate", "question", "audit", "aggregate", "reason", "diff", "facts-schema", "counterfactuals", "verify"];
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
  if (command === "generate") {
    const target = values.output;
    if (values.check && !target) throw new Error("Use --check with -o.");
    const html = !!target && /\.html$/i.test(target);
    const component = !!target && /\.js$/i.test(target);
    if (component && !values.element) throw new Error("Specify --element for .js output, e.g. --element onto-shipping.");
    if (!component && values.element !== undefined) throw new Error("Use --element with a .js output file.");
    if (values.table !== undefined && !html && !component) throw new Error("Use --table with HTML or Web Component output.");
    if (target && !html && !component && !/\.m?ts$/.test(target)) throw new Error("Specify an ES module (.ts or .mts), HTML page (.html) or Web Component (.js) with -o.");
    const tests = second ? read(second) : extractOntologyTests(source);
    const settings = {
      lang: values.lang,
      ...(!multiple && values.concept ? { concept: values.concept } : {}),
      ...(values.subject ? { subject: values.subject } : {}),
    };
    const current = (file: string) => existsSync(file) ? read(file).replaceAll("\r\n", "\n") : null;
    if ((html || component) && target) {
      if (values.function || values["no-tests"]) throw new Error("--function and --no-tests apply only to TypeScript output.");
      if (values.table !== undefined && values.concept) throw new Error("Choose --table or --concept.");
      const table = values.table === undefined ? undefined : JSON.parse(read(values.table));
      if (second || tests.length) {
        const rules = values.concept ? schema : policyFor(schema, table)?.schema ?? schema;
        const suite = evaluateOntologySuite(rules, tests, settings);
        if (suite.failed) return output({ ok: false, suite }, 1);
      }
      const options = {
        ...settings, table, ...(multiple ? { concepts: flags.concept! } : {}),
        ...(values["rule-version"] !== undefined ? { ruleVersion: values["rule-version"] } : {}),
        ...(values["revision-date"] !== undefined ? { revisionDate: values["revision-date"] } : {}),
        ...(values.title !== undefined ? { title: values.title } : {}),
        ...(values.description !== undefined ? { description: values.description } : {}),
        ...(values.theme !== undefined ? { theme: values.theme } : {}),
        explanation: !values["no-explanation"], citations: !values["no-citations"],
        diagram: !values["no-diagram"],
      };
      const page = component ? generateWebComponent(schema, { ...options, element: values.element! })
        : generateHTML(schema, { ...options, print: !values["no-print"] });
      const warnings = values.concept && policyFor(schema) ? ["Only the selected concepts are evaluated. The decision table is not included."] : [];
      const previous = current(target);
      if (values.check) {
        // Only the automatic export date may change between otherwise identical builds.
        const stable = (text: string) => text.replace(component
          ? /(\.defineElement\("[^"]+", JSON\.parse\("\{\\"exportedOn\\":\\")\d{4}-\d{2}-\d{2}/
          : /(<script type="application\/json" id="rules">\{"exportedOn":")\d{4}-\d{2}-\d{2}/, "$1");
        const ok = previous !== null && stable(previous) === stable(page);
        return output({ ok, outdated: ok ? [] : [target], warnings }, ok ? 0 : 1);
      }
      const marker = component ? "// Generated by onto-ts. Web Component. Do not edit.\n"
        : "<!doctype html>\n<!-- Generated by onto-ts. Do not edit. -->\n";
      if (previous !== null && !previous.startsWith(marker)) {
        throw new Error("Not a generated file, so it was left as it is: " + target);
      }
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, page);
      return output({ ok: true, files: [target], warnings });
    }
    const slashes = (file: string) => file.replaceAll("\\", "/");
    const result = generateModule(schema, {
      ...settings, tests,
      source: path === "-" ? "stdin" : slashes(target ? relative(dirname(resolve(target)), resolve(path)) : path),
      ...(values.function ? { functionName: values.function } : {}),
      ...(target ? { importPath: "./" + basename(target) } : {}),
    });
    if (!result.ok) return output(result, 1);
    const { code, testCode, ok, warnings, ...summary } = result;
    if (!target) {
      for (const warning of warnings) console.error(warning);
      process.stdout.write(code);
      return;
    }
    const files = new Map([[target, code]]);
    const testFile = target.replace(/(\.m?ts)$/, ".test$1");
    let obsolete = false;
    if (!values["no-tests"]) {
      if (testCode) files.set(testFile, testCode);
      else {
        // Only retire a previously generated test, never a handwritten sibling or another module.
        const previous = current(testFile);
        obsolete = !!previous?.startsWith("// Generated by onto-ts. Do not edit. Change the source and generate again.\n")
          && previous.includes('\nimport { test } from "node:test";\n');
      }
    }
    if (values.check) {
      const outdated = [...files].filter(([file, text]) => current(file) !== text).map(([file]) => file);
      if (obsolete) outdated.push(testFile);
      return output({ ok: !outdated.length, outdated, ...summary, warnings }, outdated.length ? 1 : 0);
    }
    for (const file of files.keys()) {
      if (current(file)?.startsWith("// Generated by onto-ts") === false) throw new Error("Not a generated file, so it was left as it is: " + file);
    }
    mkdirSync(dirname(target), { recursive: true });
    for (const [file, text] of files) writeFileSync(file, text);
    if (obsolete) unlinkSync(testFile);
    return output({ ok, files: [...files.keys()], ...(obsolete ? { removed: [testFile] } : {}), ...summary, warnings });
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
      addedProperties, removedProperties, changedProperties } = diff;
    const result = { directlyLoadable, storageCompatible, addedConcepts, removedConcepts, addedProperties,
      removedProperties, changedProperties, removedVocabularies: diff.removedVocabularies,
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
    if (!values.formulas) throw new Error("Specify --formulas.");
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
