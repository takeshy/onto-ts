import { displayLabel, english, type LanguageOptions } from "./language.ts";
import { schemaToJSON, type FillerJSON } from "./schema-json.ts";
import type { Schema } from "./schema.ts";
import type { Snapshot, ClassificationStatus } from "./snapshot.ts";

export interface MermaidOptions extends LanguageOptions {
  /** Limit the diagram to a concept and the definitions it references. */
  readonly concept?: string;
  /** Override display names without changing the schema. */
  readonly labels?: Readonly<Record<string, string>>;
}

const styles = {
  entailed: "fill:#dcfce7,stroke:#15803d,color:#14532d",
  refuted: "fill:#ffe4e6,stroke:#be123c,color:#881337",
  unknown: "fill:#fef3c7,stroke:#b45309,color:#78350f",
};

// Keep identifiers synthetic. User text must stay inside a single quoted label.
function escapeLabel(value: string): string {
  return value.replace(/[\r\n\u2028\u2029]/g, " ").replace(/["#&<>%|`\\]/g, ch => "#" + ch.charCodeAt(0) + ";");
}

/** Show class definitions, restrictions and their dependencies as a Mermaid flowchart. */
export function schemaToMermaid(schema: Schema, options: MermaidOptions = {}): string {
  return diagram(schema, options);
}

/** Only the reasoner assigns status. Conditions on a related individual are not tested against the subject. */
export function snapshotToMermaid(snapshot: Snapshot, id: string, options: MermaidOptions = {}): string {
  snapshot.get(id);
  return diagram(snapshot.schema, options, { snapshot, id });
}

function diagram(schema: Schema, options: MermaidOptions, context?: { snapshot: Snapshot; id: string }): string {
  const graph = ruleGraph(schema, options, context);
  const nodes = graph.nodes.map(({ id, caption, status }) =>
    '  ' + id + '["' + escapeLabel(caption) + '"]' + (status ? ":::" + status : ""));
  const edges = graph.edges.map(({ from, to, label }) =>
    "  " + from + " -->" + (label ? '|"' + label + '"|' : "") + " " + to);
  const classes = context ? Object.entries(styles).map(([key, css]) => "  classDef " + key + " " + css) : [];
  return ["graph LR", ...nodes, ...edges, ...classes].join("\n");
}

/** Raw labels and links shared by the text export and the offline HTML tree. */
export function ruleGraph(schema: Schema, options: MermaidOptions, context?: { snapshot: Snapshot; id: string }) {
  const model = schemaToJSON(schema);
  const en = english(options.lang);
  const labels = options.labels ?? {};
  const custom = (name: string) => Object.hasOwn(labels, name) ? labels[name] : undefined;
  const concept = (name: string) => custom(name) ?? displayLabel(schema.conceptMeta(name), options.lang) ?? name;
  const property = (name: string) => custom(name) ?? model.properties?.[name]?.label ?? name;
  const statusNames = en ? { entailed: "Met", refuted: "Not met", unknown: "Unknown" }
    : { entailed: "成立", refuted: "不成立", unknown: "未確定" };
  const nodes: { id: string; caption: string; status: ClassificationStatus | undefined }[] = [];
  const edges: { from: string; to: string; label: string; symmetric: boolean }[] = [];
  const ids = new Map<string, string>();
  // schemaToJSON records a disjoint pair once. Follow it from either end,
  // leaving the edge itself to the concept that owns the serialized entry.
  const disjointSources = new Map<string, string[]>();
  for (const [source, def] of Object.entries(model.concepts)) {
    for (const other of def.disjointWith ?? []) {
      const target = typeof other === "string" ? other : other.concept;
      const sources = disjointSources.get(target) ?? [];
      sources.push(source);
      disjointSources.set(target, sources);
    }
  }
  const node = (label: string, status?: ClassificationStatus) => {
    const id = "n" + (nodes.length + 1);
    const caption = status ? label + " · " + statusNames[status] : label;
    nodes.push({ id, caption, status });
    return id;
  };
  const link = (from: string, to: string, label = "", symmetric = false) => {
    edges.push({ from, to, label, symmetric });
  };
  const literal = (value: string | number | boolean) =>
    typeof value === "boolean" ? (en ? String(value) : value ? "はい" : "いいえ") : String(value);
  function condition(item: FillerJSON, subject: boolean): string {
    if (typeof item === "string") return visit(item, subject);
    if (item.op === "intersection" || item.op === "union" || item.op === "not") {
      const group = node(item.op === "union" ? (en ? "Any" : "いずれか") :
        item.op === "not" ? (en ? "Not" : "否定") : (en ? "All" : "すべて"));
      for (const child of item.op === "not" ? [item.of] : item.of) link(condition(child, subject), group);
      return group;
    }
    const prop = property(item.property);
    if (item.op === "hasValue") {
      const status = context && subject && !item.includeNarrower
        ? context.snapshot.classifyValue(context.id, item.property, item.value) : undefined;
      return node(prop + (item.includeNarrower ? (en ? " includes " : " 以下を含む ") : " = ") + literal(item.value), status);
    }
    if ("range" in item) {
      const ops = en ? { length: "length =", minLength: "length ≥", maxLength: "length ≤" }
        : { length: "文字数 =", minLength: "文字数 ≥", maxLength: "文字数 ≤" };
      const signs: Record<string, string> = { ...ops, gt: ">", gte: "≥", lt: "<", lte: "≤" };
      const range = Object.entries(item.range).map(([k, v]) => signs[k] + " " + v).join(" ∧ ");
      return node(prop + (item.op === "dataAll" ? (en ? " (all) " : "（すべて）") : (en ? " (some) " : "（いずれか）")) + range);
    }
    const suffix = "count" in item ? " " + ({ min: "≥", max: "≤", exact: "=", dataMin: "≥", dataMax: "≤", dataExact: "=" }[item.op]) + " " + item.count
      : item.op === "some" ? (en ? " (some)" : "（いずれか）") : (en ? " (all)" : "（すべて）");
    const restriction = node(prop + suffix);
    if ("isA" in item && item.isA) link(condition(item.isA, false), restriction, en ? "type" : "対象");
    if ("notA" in item) link(visit(item.notA, false), restriction, en ? "except" : "除外");
    return restriction;
  }
  function visit(name: string, subject: boolean): string {
    const key = (context && !subject ? "related:" : "self:") + name;
    const previous = ids.get(key);
    if (previous) return previous;
    const title = concept(name);
    const id = node(title, context && subject ? context.snapshot.status(context.id, name) : undefined);
    ids.set(key, id);
    const def = model.concepts[name]!;
    for (const item of def.equivalentTo ?? []) link(condition(item, subject), id, en ? "definition (all)" : "定義（すべて）");
    for (const item of def.subClassOf ?? []) {
      const parent = typeof item !== "string" && "parent" in item ? item.parent : item;
      link(condition(parent, subject), id, en ? "required" : "必要条件");
    }
    for (const other of def.disjointWith ?? []) {
      link(visit(typeof other === "string" ? other : other.concept, subject), id, en ? "disjoint" : "排他", true);
    }
    for (const source of disjointSources.get(name) ?? []) visit(source, subject);
    if (def.oneOf) link(node(def.oneOf.join(", ")), id, en ? "members" : "列挙");
    return id;
  }
  if (options.concept !== undefined) visit(options.concept, true);
  else for (const name of Object.keys(model.concepts)) visit(name, true);
  return { nodes, edges };
}
