import { statusNamesFor, type EditorLang } from "./editor-i18n.ts";
import { checkOntologyCase, displayLabel, factFields } from "onto-ts-core/integration";
import { worldFromFacts } from "onto-ts-core";
import type {
  ClassificationStatus, IndividualFactsJSON, OntologyTestJSON, PropertyScalar, PropertyValue, Schema,
} from "onto-ts-core";

export const statusNames = { entailed: "成立", refuted: "不成立", unknown: "未確定" } as const;
export { statusNamesFor };

export function conceptLabel(schema: Schema, name: string, lang: EditorLang = "ja"): string {
  return displayLabel(schema.conceptMeta(name), lang) || name;
}

export function valueLabel(
  schema: Schema,
  property: string,
  value?: PropertyValue | null,
  lang: EditorLang = "ja",
): string {
  const spec = schema.property(property);
  const ja = lang === "ja";
  function single(v: PropertyScalar): string {
    if (typeof v === "number") return v.toLocaleString(ja ? "ja-JP" : "en-US");
    if (typeof v === "boolean") return ja ? (v ? "はい" : "いいえ") : (v ? "Yes" : "No");
    if (spec.vocabulary) return displayLabel(schema.vocabulary(spec.vocabulary).get(v), lang) || v;
    if (spec.type === "object") return "→ " + v;
    return v === "" ? (ja ? "空文字" : "(empty string)") : v;
  }
  if (value == null) return ja ? "未入力" : "Missing";
  if (typeof value !== "object") return single(value);
  return value.length ? value.map(single).join(ja ? "、" : ", ") : (ja ? "空のリスト" : "Empty list");
}

/** Show known values first, then missing fields specific to this record's types and checks. */
export function individualFields(schema: Schema, row: IndividualFactsJSON, goals: Iterable<string>): string[] {
  const props = new Set(Object.keys(row.values ?? {}));
  for (const concept of new Set([...(row.types ?? []), ...goals])) {
    for (const name of factFields(schema, { concept })) props.add(name);
  }
  return [...props];
}

export function parseValue(schema: Schema, name: string, raw: string, lang: EditorLang = "ja"): PropertyScalar {
  const spec = schema.property(name);
  const ja = lang === "ja";
  if (spec.type === "integer") {
    if (!raw.trim() || !Number.isSafeInteger(Number(raw))) {
      throw new Error(ja ? "整数を入力してください。" : "Enter an integer.");
    }
    return Number(raw);
  }
  if (spec.type === "boolean") {
    if (raw !== "true" && raw !== "false") {
      throw new Error(ja ? "はい、いいえのいずれかを選んでください。" : "Choose Yes or No.");
    }
    return raw === "true";
  }
  return spec.normalizeOne(raw);
}

/** Preserve the original JSON shape if a field is untouched, including a single-item or empty array. */
export function readValues(schema: Schema, name: string, original: PropertyValue | undefined,
  entries: readonly { text: string; initial?: PropertyScalar }[], lang: EditorLang = "ja"): PropertyValue | undefined {
  const values = entries.flatMap(({ text, initial }) => {
    if (initial !== undefined && text === String(initial)) return [initial];
    return text === "" ? [] : [parseValue(schema, name, text, lang)];
  });
  if (!values.length) return Array.isArray(original) && original.length === 0 ? original : undefined;
  return Array.isArray(original) || values.length > 1 ? values : values[0];
}

type Edit = {
  readonly types: readonly string[];
  readonly values: Readonly<Record<string, PropertyValue>>;
  readonly expected: Readonly<Record<string, ClassificationStatus>>;
};

function validate(schema: Schema, test: OntologyTestJSON, lang: EditorLang = "ja"): OntologyTestJSON {
  const result = checkOntologyCase(schema, test, { lang });
  const sep = lang === "ja" ? "　" : ": ";
  if (result.status === "invalid_facts") throw new Error(result.issues.map(i => i.path + sep + i.message).join("\n"));
  if (result.status === "inconsistent") throw new Error(result.conflicts.map(c => c.explanation).join("\n"));
  return test;
}

/** Keep evidence on unchanged facts. A replacement value cannot inherit the original value's source. */
export function editIndividual(
  schema: Schema,
  test: OntologyTestJSON,
  id: string,
  edit: Edit,
  adding = false,
  lang: EditorLang = "ja",
): OntologyTestJSON {
  const ja = lang === "ja";
  const exists = Object.hasOwn(test.individuals, id);
  if (adding && exists) throw new Error(ja ? "同じ ID の個体があります。" : "An individual with this ID already exists.");
  if (!adding && !exists) throw new Error(ja ? "編集する個体がありません。" : "No individual found to edit.");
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
  }, lang);
}

/** Follow a renamed individual through the test data. Properties of other types may hold the same text and stay. */
export function renameIndividual(schema: Schema, cases: readonly OntologyTestJSON[], from: string, to: string,
  lang: EditorLang = "ja"): OntologyTestJSON[] {
  const id = (value: string) => value === from ? to : value;
  const keys = <T>(record: Readonly<Record<string, T>>) =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [id(key), value]));
  const fields = (values: Readonly<Record<string, PropertyValue>>) => Object.fromEntries(Object.entries(values).map(([name, value]) =>
    [name, !schema.property(name).isObject() ? value : Array.isArray(value) ? value.map(v => id(String(v))) : id(String(value))]));
  const pairs = (list: readonly (readonly [string, string])[]) => list.map(([a, b]) => [id(a), id(b)] as const);
  return cases.map(test => {
    if (Object.hasOwn(test.individuals, from) && Object.hasOwn(test.individuals, to)) {
      throw new Error(lang === "ja" ? `テストデータに ${to} という個体が既にあります。` : `The test data already has an individual named ${to}.`);
    }
    return {
      ...test,
      individuals: keys(Object.fromEntries(Object.entries(test.individuals).map(([key, facts]) => [key, {
        ...facts,
        ...(facts.values ? { values: fields(facts.values) } : {}),
        ...(facts.notValues ? { notValues: fields(facts.notValues) } : {}),
      }]))),
      ...(test.same ? { same: pairs(test.same) } : {}),
      ...(test.different ? { different: pairs(test.different) } : {}),
      ...(test.expected ? { expected: keys(test.expected) } : {}),
    };
  });
}

/** Whether other facts in the test mention this individual. */
function isReferenced(schema: Schema, test: OntologyTestJSON, id: string): boolean {
  return [...test.same ?? [], ...test.different ?? []].some(pair => pair.includes(id)) ||
    Object.entries(test.individuals).some(([owner, facts]) => owner !== id &&
      [facts.values, facts.notValues].some(fields => Object.entries(fields ?? {}).some(([name, value]) =>
        schema.property(name).isObject() && (Array.isArray(value) ? value.includes(id) : value === id))));
}

/** One key per checked individual and concept, ignoring its ID, key order, citations and expected status.
 * Linked individuals depend on their IDs and neighbors, so those tests only match as a whole. */
function checkKeys(schema: Schema, test: OntologyTestJSON): string[] {
  const sorted = (items: readonly PropertyScalar[] = []) => [...new Set(items)].sort((a, b) =>
    String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  const fields = (values: IndividualFactsJSON["values"] = {}) => Object.keys(values).sort().map(name => {
    const value = values[name]!;
    return [name, sorted(typeof value === "object" ? value : [value])];
  });
  const { expected, ...facts } = test;
  const keys: string[] = [];
  let whole: ReturnType<ReturnType<typeof worldFromFacts>["reason"]> | undefined;
  for (const [id, goals] of Object.entries(expected ?? {})) {
    const row = test.individuals[id];
    const linked = !row || isReferenced(schema, test, id) ||
      [row.values, row.notValues].some(v => Object.keys(v ?? {}).some(name => schema.property(name).isObject()));
    if (linked) return [JSON.stringify(test)];
    const content = [sorted(row.types), sorted(row.notTypes), fields(row.values), fields(row.notValues), sorted(row.closed)];
    const concepts = Object.keys(goals);
    if (Object.keys(test.individuals).length > 1) {
      // Keys and named values can connect individuals without an explicit reference.
      whole ??= worldFromFacts(schema, facts).reason();
      const alone = worldFromFacts(schema, { ...(test.sources ? { sources: test.sources } : {}), individuals: { [id]: row } }).reason();
      if (concepts.some(c => whole!.status(id, c) !== alone.status(id, c))) return [JSON.stringify(test)];
    }
    for (const concept of concepts) keys.push(JSON.stringify([concept, content]));
  }
  return keys.length ? keys : [JSON.stringify(test)];
}

/** Drop generated tests whose inputs and concepts are already checked, even under other IDs. */
export function newTests(schema: Schema, existing: readonly OntologyTestJSON[],
  generated: readonly OntologyTestJSON[]): OntologyTestJSON[] {
  const seen = new Set(existing.flatMap(test => checkKeys(schema, test)));
  return generated.filter(test => {
    const keys = checkKeys(schema, test);
    if (keys.every(key => seen.has(key))) return false;
    keys.forEach(key => seen.add(key));
    return true;
  });
}

export function removeIndividual(
  schema: Schema,
  test: OntologyTestJSON,
  id: string,
  lang: EditorLang = "ja",
): OntologyTestJSON {
  const ja = lang === "ja";
  if (isReferenced(schema, test, id)) {
    throw new Error(
      ja
        ? "この個体はほかの事実から参照されています。先に参照を外してください。"
        : "This individual is referenced by other facts. Remove those references first.",
    );
  }
  const { expected, ...facts } = test;
  const individuals = { ...test.individuals }, goals = { ...expected };
  delete individuals[id];
  delete goals[id];
  return validate(schema, { ...facts, individuals, ...(Object.keys(goals).length ? { expected: goals } : {}) }, lang);
}
