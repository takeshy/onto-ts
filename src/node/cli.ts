#!/usr/bin/env node
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  evaluateFacts, evaluateOntologyTest, extractOntologyFacts, factsJSONSchema,
  validateOntology, worldFromFacts, type FactsJSON,
} from "../index.ts";
import { verifyUnknown } from "./hermit.ts";

const usage = `onto-ts <command> [files] [--lang en|ja] [--recursive]
  validate <ontology>                    Check a Markdown, JSON-LD or draft JSON definition
  lint <ontology>                        List lint issues
  test <ontology> [facts]                Compare classifications with expected results
  reason <ontology> [facts]              Return reports (optional --id and --concept)
  diff <before> <after> [facts]          Compare schemas and optionally preview facts
  facts-schema <ontology> [--concept C]  Generate an input JSON Schema
  counterfactuals <ontology> [facts] --id ID --concept C [--target entailed|refuted]
  verify <ontology> [facts] --id ID --concept C   Verify unknown with HermiT (JDK 17 + Maven)
Use - for stdin. Omit facts to use the Markdown test block. Output is JSON.`;

function output(value: unknown, status = 0): void {
  console.log(JSON.stringify(value, null, 2));
  process.exitCode = status;
}

function read(path: string): string {
  return readFileSync(path === "-" ? 0 : path, "utf8").replace(/^\uFEFF/, "");
}

function main(): void {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      lang: { type: "string", default: "en" },
      recursive: { type: "boolean" },
      id: { type: "string" },
      concept: { type: "string" },
      target: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, path, second, third] = positionals;
  if (values.help || !command) { console.log(usage); return; }
  const commands = ["validate", "lint", "test", "reason", "diff", "facts-schema", "counterfactuals", "verify"];
  if (!commands.includes(command) || !path || (command === "diff" && !second) ||
    positionals.length > (command === "diff" ? 4 : ["validate", "lint", "facts-schema"].includes(command) ? 2 : 3)) {
    throw new Error(usage);
  }
  const source = read(path);
  const opts = { lang: values.lang, recursive: values.recursive ?? false };
  const validated = validateOntology(source, { ...opts, draft: true });
  if (!validated.ok) return output(validated, 1);
  const { schema, lint, summary } = validated;
  if (command === "validate") return output({ ok: true, summary, lint });
  if (command === "lint") return output(lint, lint.some(i => i.level === "error") ? 1 : 0);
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

  if (command === "diff") {
    const after = validateOntology(read(second!), { ...opts, draft: true });
    if (!after.ok) return output(after, 1);
    const diff = schema.diff(after.schema);
    const { directlyLoadable, storageCompatible, addedConcepts, removedConcepts,
      addedProperties, removedProperties, changedProperties } = diff;
    const result = { directlyLoadable, storageCompatible, addedConcepts, removedConcepts, addedProperties,
      removedProperties, changedProperties, semantic: diff.semanticDiff() };
    if (!third && extractOntologyFacts(source) === null) return output(result);
    const before = worldFromFacts(schema, asserted(readFacts(third))).reason();
    const preview = diff.preview(before);
    const changes = preview.diff;
    const impact = changes && {
      added: changes.addedIds, removed: changes.removedIds,
      changed: changes.changedIds.map(id => changes.get(id)),
      explanation: changes.explain(opts),
    };
    return output({ ...result, impact, issues: preview.issues,
      conflicts: preview.conflicts.map(c => c.toText(opts)) }, preview.success ? 0 : 1);
  }

  const data = readFacts(second);
  if (command === "test") {
    const result = evaluateOntologyTest(schema, data, opts);
    if (result.status !== "ok") return output(result, 1);
    const checks = result.checks ?? [];
    if (!checks.length) throw new Error("No expected classifications were provided.");
    const failed = checks.filter(c => c.actual !== c.expected).length;
    return output({ passed: checks.length - failed, failed, checks }, failed ? 1 : 0);
  }
  const facts = asserted(data);
  const { id, concept, target = "entailed" } = values;
  if (command === "reason") {
    const result = evaluateFacts(schema, facts, { ...opts,
      ...(id ? { individuals: [id] } : {}), ...(concept ? { concepts: [concept] } : {}) });
    return output(result, result.status === "ok" ? 0 : 1);
  }
  if (!id || !concept) throw new Error("Specify --id and --concept.");
  const snap = worldFromFacts(schema, facts).reason();
  if (command === "verify") return output({ individual: id, concept, result: verifyUnknown(snap, id, concept) });
  if (target !== "entailed" && target !== "refuted") throw new Error("Use --target entailed or refuted.");
  output(snap.counterfactuals(id, concept, { target }));
}

try {
  main();
} catch (error) {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 2;
}
