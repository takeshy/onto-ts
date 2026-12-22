/** Model-neutral tool definitions. Hosts choose the available documents and handle any writes. */
import {
  evaluateFacts, evaluateOntologyTest, extractOntologyTests, ontologyDocument, summarizeOntology, validateOntology,
  type EvaluationResult, type OntologyTestJSON, type Schema,
} from "onto-ts-core";

export interface ToolPropertyDefinition {
  readonly type: string;
  readonly description: string;
  readonly enum?: string[];
  readonly items?: { type: string };
}

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: {
    readonly type: "object";
    readonly properties: Record<string, ToolPropertyDefinition>;
    readonly required: string[];
    readonly additionalProperties: false;
  };
}

export const DESCRIBE_ONTOLOGY_TOOL_NAME = "describe_ontology";
export const CLASSIFY_WITH_ONTOLOGY_TOOL_NAME = "classify_with_ontology";
export const VALIDATE_ONTOLOGY_TOOL_NAME = "validate_ontology";

export const FACTS_FORMAT = 'JSON string like {"individuals":{"item":{"types":["Order"],"values":{"total":5000}}}}. ' +
  'Use only known facts. Preserve false, zero and missing. Use individual IDs for links and YYYY-MM-DD for dates. ' +
  'Only close known complete object-property lists with closed. Never assert the target conclusion as an input type. Omit calculated properties and provide their inputs.';

const target = {
  ontologyId: { type: "string", description: "A selected document ID. Omit when using the current schema." },
  bundleId: { type: "string", description: "An active OKF bundle ID, mutually exclusive with ontologyId." },
};
const names = { type: "array", items: { type: "string" } };

export const ONTOLOGY_TOOLS: readonly ToolDefinition[] = [
  {
    name: DESCRIBE_ONTOLOGY_TOOL_NAME,
    description: "Discover concept IDs and typed properties before constructing facts.",
    parameters: { type: "object", properties: target, required: [], additionalProperties: false },
  },
  {
    name: CLASSIFY_WITH_ONTOLOGY_TOOL_NAME,
    description: "Evaluate facts. Report the returned status, sources and explanation. Ask for missing facts when unknown.",
    parameters: { type: "object", additionalProperties: false, required: ["facts"], properties: {
      ...target, facts: { type: "string", description: FACTS_FORMAT },
      concepts: { ...names, description: "Concept IDs to check. Omit to check all." },
      individuals: { ...names, description: "Target IDs. Keep facts about related individuals in facts." },
    } },
  },
  {
    name: VALIDATE_ONTOLOGY_TOOL_NAME,
    description: "Check a draft, optionally with test facts. Inspect warnings and actual vs expected results. Never saves.",
    parameters: { type: "object", additionalProperties: false, required: ["ontology"], properties: {
      ontology: { type: "string", description: "onto-schema/1 JSON, JSON-LD or a Markdown ontology." },
      facts: { type: "string", description: FACTS_FORMAT + ' Optional expected map like {"item":{"Free":"entailed"}}.' },
      bundleId: target.bundleId,
    } },
  },
];

type DocumentLoader = (id: string) => Promise<{ path: string; content: string } | null>;
export interface OntologyToolContext {
  readonly schema?: Schema;
  readonly lang?: string | null;
  /** The host resolves opaque IDs against an explicit selection. Never interpret them as file paths. */
  readonly loadSelectedFile?: DocumentLoader;
  readonly activeBundleIds?: readonly string[];
  readonly loadOntology?: DocumentLoader;
  readonly ontologyPath?: (id: string) => string | null;
}

export function isOntologyToolName(name: string): boolean {
  return ONTOLOGY_TOOLS.some(tool => tool.name === name);
}

function list(input: unknown, key: string): string[] | undefined {
  if (input === undefined) return;
  if (!Array.isArray(input) || !input.every(v => typeof v === "string")) throw new TypeError("Expected string[] for " + key);
  return input.length ? input : undefined;
}

function guidance(schema: Schema) {
  const { concepts, properties } = summarizeOntology(schema);
  return {
    instruction: "Correct the reported invalid fields. Do not guess missing facts or repeat unchanged input.",
    factsFormat: FACTS_FORMAT, concepts: concepts.map(c => c.name), properties: Object.fromEntries(properties.map(p => [p.name, p.type])),
    ...(properties.some(p => p.calculated) ? { calculatedProperties: properties.filter(p => p.calculated).map(p => p.name) } : {}),
    allowedClosedProperties: properties.filter(p => p.type === "object").map(p => p.name),
  };
}

function withGuidance(schema: Schema, evaluation: EvaluationResult) {
  return evaluation.status === "invalid_facts" ? { ...evaluation, retry: guidance(schema) } : evaluation;
}

/** All tool responses are JSON-serializable. A draft is never committed by this function. */
export async function runOntologyTool(name: string, args: Record<string, unknown>, ctx: OntologyToolContext = {}):
  Promise<Record<string, unknown>> {
  try {
    const lang = ctx.lang ?? null;
    const { ontologyId, bundleId } = args;
    if (!isOntologyToolName(name)) return { error: "Unknown ontology tool." };
    if (bundleId !== undefined && (typeof bundleId !== "string" || !ctx.activeBundleIds?.includes(bundleId))) {
      return { error: "Choose an active bundle." };
    }
    if (ontologyId !== undefined && (typeof ontologyId !== "string" || bundleId !== undefined || name === VALIDATE_ONTOLOGY_TOOL_NAME)) {
      return { error: "Choose one selected document or one active bundle." };
    }
    if (name === VALIDATE_ONTOLOGY_TOOL_NAME) {
      if (typeof args.ontology !== "string") return { error: "Expected an ontology string." };
      const checked = validateOntology(args.ontology, { draft: true, lang });
      if (!checked.ok) return { valid: false, issues: checked.issues };
      const { schema, lint: warnings, summary } = checked;
      const blocks = args.facts === undefined ? extractOntologyTests(args.ontology) : [args.facts];
      const tests = blocks.map(block => withGuidance(schema, evaluateOntologyTest(schema, block, { lang, evidence: false })));
      const result = { valid: true, summary, warnings, ...(tests.length ? { test: tests[0] } : {}),
        ...(tests.length > 1 ? { tests } : {}) };
      if (tests.some(t => t.status !== "ok")) return result;
      const facts = blocks.map(b => typeof b === "string" ? JSON.parse(b) : b) as OntologyTestJSON[];
      const suggestedPath = typeof bundleId === "string" && ctx.ontologyPath?.(bundleId);
      return { ...result, document: ontologyDocument(schema, { facts }), ...(suggestedPath ? { suggestedPath } : {}) };
    }
    let schema = ctx.schema;
    let path: string | undefined;
    if (typeof ontologyId === "string" || typeof bundleId === "string") {
      let file;
      try {
        file = typeof ontologyId === "string" ? await ctx.loadSelectedFile?.(ontologyId) : await ctx.loadOntology?.(String(bundleId));
      } catch { return { error: "Could not load the selected ontology." }; }
      if (!file) return { error: "Ontology unavailable or not selected." };
      const checked = validateOntology(file.content, { draft: true, lang });
      if (!checked.ok) return { error: "Invalid ontology.", issues: checked.issues };
      schema = checked.schema;
      path = file.path;
    }
    if (!schema) return { error: "Select an ontology first." };
    const source = path ? { ontology: path } : {};
    if (name === DESCRIBE_ONTOLOGY_TOOL_NAME) {
      const { factsFormat, allowedClosedProperties } = guidance(schema);
      return { ...source, ...summarizeOntology(schema, lang), factsFormat, allowedClosedProperties };
    }
    const individuals = list(args.individuals, "individuals"), concepts = list(args.concepts, "concepts");
    const evaluation = evaluateFacts(schema, args.facts, {
      lang, evidence: false, ...(individuals && { individuals }), ...(concepts && { concepts }),
    });
    return { ...source, ...withGuidance(schema, evaluation) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
