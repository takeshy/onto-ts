import { validateOntology } from "./okf.ts";
import { schemaToJSON, type ConceptJSON, type FillerJSON, type SchemaJSON } from "./schema-json.ts";

type Rule = FillerJSON | { readonly parent: string; readonly sources?: readonly string[] }
  | { readonly concept: string; readonly sources?: readonly string[] };
type Path = readonly (string | number)[];
type Fields = Record<string, string | undefined>;
type Change = { readonly path: Path; readonly value?: unknown };

function validate(input: string | object) {
  const result = validateOntology(input, { draft: true, lang: "ja" });
  if (!result.ok) throw new Error(result.issues.map(i => i.path + "　" + i.message).join("\n"));
  return result.schema;
}

/** Keep annotations, source IDs and the original ordering of a draft while editing. */
export function diagramModel(text: string): SchemaJSON {
  const schema = validate(text);
  const data = JSON.parse(text);
  return data.format === "onto-schema/1" ? data : schemaToJSON(schema);
}

/** Apply one user action atomically, including compound actions such as defining and attaching a property. */
export function editDiagram(model: SchemaJSON, changes: readonly Change[]): string {
  const draft = structuredClone(model);
  for (const { path, value } of changes) {
    let owner: unknown = draft;
    const key = path.at(-1);
    if (key === undefined) throw new Error("編集対象がありません。");
    for (const step of path.slice(0, -1)) {
      if (!owner || typeof owner !== "object" || !Object.hasOwn(owner, step)) throw new Error("編集対象がありません。");
      owner = Reflect.get(owner, step);
    }
    if (!owner || typeof owner !== "object") throw new Error("編集対象がありません。");
    if (value !== undefined) {
      Object.defineProperty(owner, key, { value, enumerable: true, writable: true, configurable: true });
    } else if (Array.isArray(owner) && typeof key === "number") {
      owner.splice(key, 1);
    } else {
      Reflect.deleteProperty(owner, key);
    }
  }
  validate(draft);
  return JSON.stringify(draft, null, 2);
}

const symbols: Record<string, string> = {
  gt: ">", gte: "≥", lt: "<", lte: "≤", minLength: "文字数 ≥", maxLength: "文字数 ≤", length: "文字数 =",
};
export const groupLabels = { union: "いずれかの条件を満たす", intersection: "すべての条件を満たす", not: "この条件を満たさない" };
export const sectionLabels = { equivalentTo: "条件", subClassOf: "必要条件", disjointWith: "排他関係", properties: "プロパティ" };
export const typeLabels = { integer: "整数", date: "日付", boolean: "真偽値", string: "文字列", object: "個体" };

/** Only descend through anonymous expressions. Named references are navigation targets, including cycles. */
export function describeRule(model: SchemaJSON, rule: Rule) {
  const node: { label: string; name?: string; qualifier?: string; value?: string; reference?: string;
    children: { path: Path; rule: FillerJSON }[] } = { label: "", children: [] };
  if (typeof rule === "string" || "parent" in rule || "concept" in rule) {
    node.reference = typeof rule === "string" ? rule : "parent" in rule ? rule.parent : rule.concept;
  } else if ("of" in rule) {
    node.label = groupLabels[rule.op];
    node.children = rule.op === "not" ? [{ path: ["of"], rule: rule.of }]
      : rule.of.map((r, i) => ({ path: ["of", i], rule: r }));
  } else {
    const prop = model.properties?.[rule.property];
    node.name = rule.property;
    node.label = prop?.label || rule.property;
    if (rule.op === "all" || rule.op === "dataAll") node.qualifier = "すべての値";
    else if ((rule.op === "some" || rule.op === "dataSome") && !prop?.functional) node.qualifier = "いずれかの値";
    if ("range" in rule) {
      node.value = Object.entries(rule.range).map(([name, n]) => symbols[name] + " " + n).join("　");
    } else if ("count" in rule) {
      node.value = "件数 " + (/min/i.test(rule.op) ? "≥ " : /max/i.test(rule.op) ? "≤ " : "= ") + rule.count;
    } else if ("value" in rule) {
      node.value = "= " + JSON.stringify(rule.value) + (rule.includeNarrower ? "（下位語を含む）" : "");
    }
    if ("notA" in rule) {
      node.value = "該当しない";
      node.reference = rule.notA;
    } else if ("isA" in rule && rule.isA) {
      if (typeof rule.isA === "string") node.reference = rule.isA;
      else node.children.push({ path: ["isA"], rule: rule.isA });
    }
  }
  return node;
}

function integer(value: string | undefined): number {
  if (!value?.trim() || !Number.isSafeInteger(Number(value))) throw new Error("整数を入力してください。");
  return Number(value);
}

/** Build a single edited branch. Keep any untouched anonymous target and the branch's citations. */
export function readRule(model: SchemaJSON, fields: Fields, previous?: Rule): Rule {
  const { op, property = "", target = "" } = fields;
  const old = typeof previous === "object" ? previous : undefined;
  const source = old?.sources ? { sources: old.sources } : {};
  if (op === "reference") return target;
  if (op === "parent") return old?.sources ? { parent: target, ...source } : target;
  if (op === "disjoint") return old?.sources ? { concept: target, ...source } : target;
  if (op === "union" || op === "intersection") {
    const of = old && "of" in old && Array.isArray(old.of) ? old.of : [target, fields.second ?? ""];
    return { op, of, ...source };
  }
  if (op === "not") {
    const of = old && "op" in old && old.op === "not" && typeof old.of !== "string" ? old.of : target;
    return { op, of, ...source };
  }
  const spec = model.properties?.[property];
  if (!spec) throw new Error("プロパティを選択してください。");
  const base = { property, ...source };
  if (op === "dataSome" || op === "dataAll") {
    const range: Record<string, number | string> = {};
    for (const side of ["lower", "upper"]) {
      const key = fields[side];
      const bound = fields[side + "Value"];
      if (!key || !bound) continue;
      range[key] = spec.type === "date" ? bound : integer(bound);
    }
    if (!Object.keys(range).length) throw new Error("範囲を入力してください。");
    return { op, ...base, range };
  }
  if (op === "hasValue") {
    const raw = fields.value ?? "";
    const value = spec.type === "integer" ? integer(raw) : spec.type === "boolean" ? raw === "true" : raw;
    return { op, ...base, value, ...(fields.includeNarrower ? { includeNarrower: true } : {}) };
  }
  const nested = old && "isA" in old && typeof old.isA === "object" ? old.isA : undefined;
  const isA = nested ?? target;
  if (op === "allNot") return { op: "all", ...base, notA: target };
  if (op === "some") return { op, ...base, isA };
  if (op === "all") return { op, ...base, isA };
  if (op === "min" || op === "max" || op === "exact") {
    return { op, ...base, count: integer(fields.count), ...(isA ? { isA } : {}) };
  }
  if (op === "dataMin" || op === "dataMax" || op === "dataExact") {
    return { op, ...base, count: integer(fields.count) };
  }
  throw new Error("条件の種類を選択してください。");
}

/** Avoid leaving empty condition lists when deleting the final branch. */
export function removeRule(model: SchemaJSON, path: Path): Change {
  const [, name, section, index] = path;
  if (path.length === 4 && typeof index === "number") {
    const concept = model.concepts[String(name)]!;
    const list = concept[section as keyof ConceptJSON];
    if (Array.isArray(list) && list.length === 1) return { path: path.slice(0, -1) };
  }
  return { path };
}
