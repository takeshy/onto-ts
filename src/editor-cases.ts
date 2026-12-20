import { factFields } from "./facts-json-schema.ts";
import { displayLabel } from "./language.ts";
import { checkOntologyCase, type OntologyTestJSON } from "./okf.ts";
import type { IndividualFactsJSON } from "./facts-json.ts";
import type { PropertyScalar, PropertyValue } from "./property.ts";
import type { Schema } from "./schema.ts";
import type { ClassificationStatus } from "./snapshot.ts";

export const statusNames = { entailed: "成立", refuted: "不成立", unknown: "未確定" } as const;

export function conceptLabel(schema: Schema, name: string): string {
  return displayLabel(schema.conceptMeta(name), "ja") || name;
}

export function valueLabel(schema: Schema, property: string, value?: PropertyValue | null): string {
  const spec = schema.property(property);
  function single(v: PropertyScalar): string {
    if (typeof v === "number") return v.toLocaleString("ja-JP");
    if (typeof v === "boolean") return v ? "はい" : "いいえ";
    if (spec.vocabulary) return displayLabel(schema.vocabulary(spec.vocabulary).get(v), "ja") || v;
    if (spec.type === "object") return "→ " + v;
    return v === "" ? "空文字" : v;
  }
  if (value == null) return "未入力";
  if (typeof value !== "object") return single(value);
  return value.length ? value.map(single).join("、") : "空のリスト";
}

/** Show known values first, then missing fields specific to this record's types and checks. */
export function individualFields(schema: Schema, row: IndividualFactsJSON, goals: Iterable<string>): string[] {
  const props = new Set(Object.keys(row.values ?? {}));
  for (const concept of new Set([...(row.types ?? []), ...goals])) {
    for (const name of factFields(schema, { concept })) props.add(name);
  }
  return [...props];
}

export function parseValue(schema: Schema, name: string, raw: string): PropertyScalar {
  const spec = schema.property(name);
  if (spec.type === "integer") {
    if (!raw.trim() || !Number.isSafeInteger(Number(raw))) throw new Error("整数を入力してください。");
    return Number(raw);
  }
  if (spec.type === "boolean") {
    if (raw !== "true" && raw !== "false") throw new Error("はい、いいえのいずれかを選んでください。");
    return raw === "true";
  }
  return spec.normalizeOne(raw);
}

/** Preserve the original JSON shape if a field is untouched, including a single-item or empty array. */
export function readValues(schema: Schema, name: string, original: PropertyValue | undefined,
  entries: readonly { text: string; initial?: PropertyScalar }[]): PropertyValue | undefined {
  const values = entries.flatMap(({ text, initial }) => {
    if (initial !== undefined && text === String(initial)) return [initial];
    return text === "" ? [] : [parseValue(schema, name, text)];
  });
  if (!values.length) return Array.isArray(original) && original.length === 0 ? original : undefined;
  return Array.isArray(original) || values.length > 1 ? values : values[0];
}

type Edit = {
  readonly types: readonly string[];
  readonly values: Readonly<Record<string, PropertyValue>>;
  readonly expected: Readonly<Record<string, ClassificationStatus>>;
};

function validate(schema: Schema, test: OntologyTestJSON): OntologyTestJSON {
  const result = checkOntologyCase(schema, test, { lang: "ja" });
  if (result.status === "invalid_facts") throw new Error(result.issues.map(i => i.path + "　" + i.message).join("\n"));
  if (result.status === "inconsistent") throw new Error(result.conflicts.map(c => c.explanation).join("\n"));
  return test;
}

/** Keep evidence on unchanged facts. A replacement value cannot inherit the original value's source. */
export function editIndividual(schema: Schema, test: OntologyTestJSON, id: string, edit: Edit, adding = false): OntologyTestJSON {
  const exists = Object.hasOwn(test.individuals, id);
  if (adding && exists) throw new Error("同じ ID の個体があります。");
  if (!adding && !exists) throw new Error("編集する個体がありません。");
  const before: IndividualFactsJSON = exists ? test.individuals[id]! : {};
  const { types: _types, values, valueSources, typeSources, ...other } = before;
  const refs = Object.entries(valueSources ?? {}).filter(([name]) =>
    Object.hasOwn(edit.values, name) && JSON.stringify(values?.[name]) === JSON.stringify(edit.values[name]));
  const memberships = Object.entries(typeSources ?? {}).filter(([name]) => edit.types.includes(name));
  const row = {
    ...other,
    ...(edit.types.length ? { types: [...new Set(edit.types)] } : {}),
    ...(Object.keys(edit.values).length ? { values: edit.values } : {}),
    ...(refs.length ? { valueSources: Object.fromEntries(refs) } : {}),
    ...(memberships.length ? { typeSources: Object.fromEntries(memberships) } : {}),
  };
  const { expected, ...facts } = test;
  const goals = { ...expected };
  if (Object.keys(edit.expected).length) Object.defineProperty(goals, id, { value: edit.expected, enumerable: true });
  else delete goals[id];
  return validate(schema, {
    ...facts, individuals: { ...facts.individuals, [id]: row },
    ...(Object.keys(goals).length ? { expected: goals } : {}),
  });
}

export function removeIndividual(schema: Schema, test: OntologyTestJSON, id: string): OntologyTestJSON {
  const linked = [...test.same ?? [], ...test.different ?? []].some(pair => pair.includes(id)) ||
    Object.entries(test.individuals).some(([owner, facts]) => owner !== id &&
      [facts.values, facts.notValues].some(fields => Object.entries(fields ?? {}).some(([name, value]) =>
        schema.property(name).isObject() && (Array.isArray(value) ? value.includes(id) : value === id))));
  if (linked) throw new Error("この個体はほかの事実から参照されています。先に参照を外してください。");
  const { expected, ...facts } = test;
  const individuals = { ...test.individuals }, goals = { ...expected };
  delete individuals[id];
  delete goals[id];
  return validate(schema, { ...facts, individuals, ...(Object.keys(goals).length ? { expected: goals } : {}) });
}
