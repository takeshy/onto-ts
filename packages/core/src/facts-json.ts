import { errorText, localized } from "./language.ts";
/**
 * 事実を簡単な JSON で受け取って World を作る。
 * アプリや LLM のツールから、帳簿や入力フォームの内容をそのまま渡す用途を想定している。
 * 誤りは、場所を付けた SchemaJSONError（FactsJSONError）でまとめて返す。
 */
import { closedSlotKey, negativeSlotKey, negTypeSlotKey, typeSlotKey, valueSlotKey } from "./fact-sources.ts";
import type { PropertyScalar } from "./property.ts";
import type { Schema } from "./schema.ts";
import { SchemaJSONError, type IssueInput } from "./json-error.ts";
import type { World } from "./world.ts";

type Scalar = PropertyScalar;

type Citations = Readonly<Record<string, readonly string[]>>;

export interface IndividualFactsJSON {
  readonly typeSources?: Citations;
  readonly notTypeSources?: Citations;
  readonly valueSources?: Citations;
  readonly notValueSources?: Citations;
  readonly closedSources?: Citations;
  /** 明示する概念。 */
  readonly types?: readonly string[];
  /** 属さないと分かっている概念。 */
  readonly notTypes?: readonly string[];
  /** プロパティの値。複数値は配列。 */
  readonly values?: Readonly<Record<string, Scalar | readonly Scalar[]>>;
  /** 持たないと分かっている値。 */
  readonly notValues?: Readonly<Record<string, Scalar | readonly Scalar[]>>;
  /** 値がこれですべてだと分かっているプロパティ。 */
  readonly closed?: readonly string[];
}

export interface FactsJSON {
  readonly sources?: Readonly<Record<string, { readonly name: string; readonly url?: string | null }>>;
  readonly individuals: Readonly<Record<string, IndividualFactsJSON>>;
  /** 同一の個体の組。 */
  readonly same?: readonly (readonly [string, string])[];
  /** 別個体と分かっている組。 */
  readonly different?: readonly (readonly [string, string])[];
}

export class FactsJSONError extends SchemaJSONError {
  constructor(issues: readonly IssueInput[]) {
    super(issues);
    this.name = "FactsJSONError";
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 事実の JSON を World に加える。world を省略すると新しく作る。 */
export function worldFromFacts(schema: Schema, input: string | FactsJSON | unknown, target?: World): World {
  if (target && target.schema !== schema) throw new TypeError("Expected a world of this schema.");
  let json: unknown = input;
  if (typeof input === "string") {
    try {
      json = JSON.parse(input);
    } catch (error) {
      throw new FactsJSONError([{ path: "$", message: localized(`JSON として読めません: ${(error as Error).message}`, `Cannot parse JSON. ${(error as Error).message}`) }]);
    }
  }
  // Validate additions against a copy first so an invalid citation cannot leave a partial import.
  // Replay on the original world to preserve references to previously registered records.
  if (target) applyFacts(json, target.clone());
  return applyFacts(json, target ?? schema.newWorld());
}

/**
 * 列挙された概念は、並べた個体のほかを含まない。推論だけなら知らない名前も「どれかの別名」とみなすので、
 * 入力の誤りとしてここで知らせる。別名を使うときは World の API で assertSame を使う。
 */
function checkEnumerations(individuals: Record<string, unknown>, world: World, issues: IssueInput[]): void {
  const { schema } = world;
  if (!schema.enumerations().length) return;
  const outside = (path: string, id: string, names: readonly string[]) =>
    issues.push({ path, message: localized(`:${id} は使えません（使える個体: ${names.join(", ")}）`, `:${id} is not one of ${names.join(", ")}.`) });
  for (const [id, facts] of Object.entries(individuals)) {
    if (!isObj(facts)) continue;
    const base = `$.individuals.${id}`;
    for (const [i, type] of (Array.isArray(facts.types) ? facts.types : []).entries()) {
      if (typeof type !== "string" || !schema.concepts.has(type)) continue;
      for (const concept of schema.ancestorsOf(type)) {
        const { members } = schema.conceptMeta(concept);
        if (members.length && !members.includes(id)) outside(`${base}.types[${i}]`, id, members);
      }
    }
    for (const field of ["values", "notValues"] as const) {
      const map = facts[field];
      if (!isObj(map)) continue;
      for (const [prop, raw] of Object.entries(map)) {
        const spec = schema.properties.get(prop);
        if (!spec?.isObject()) continue;
        const names = schema.valueChoices(prop);
        if (!names) continue;
        for (const v of Array.isArray(raw) ? raw : [raw]) {
          if (typeof v === "string" && !names.includes(v)) outside(`${base}.${field}.${prop}`, v, names);
        }
      }
    }
  }
}

function applyFacts(json: unknown, world: World): World {
  const issues: IssueInput[] = [];
  const attempt = (path: string, fn: () => void): void => {
    try {
      fn();
    } catch (error) {
      issues.push({ path, message: errorText(error) });
    }
  };
  if (!isObj(json) || !isObj(json.individuals)) {
    throw new FactsJSONError([{ path: "$.individuals", message: localized("オブジェクト（個体 id → 事実）が必要です", "Expected an object mapping individual IDs to facts.") }]);
  }
  if (json.sources !== undefined) {
    if (!isObj(json.sources)) issues.push({ path: "$.sources", message: localized("出典の一覧が必要です", "Expected a source map.") });
    else for (const [source, info] of Object.entries(json.sources)) {
      const path = "$.sources." + source;
      if (!isObj(info) || typeof info.name !== "string" || !info.name.trim() ||
          (info.url != null && typeof info.url !== "string") || Object.keys(info).some(k => k !== "name" && k !== "url")) {
        issues.push({ path, message: localized("出典名と任意の URL を指定してください", "Supply a source name and optional URL.") });
        continue;
      }
      const name = info.name, url = info.url ?? null;
      attempt(path, () => world.source(source, { name, url }));
    }
  }
  for (const key of Object.keys(json)) {
    if (!["individuals", "same", "different", "sources"].includes(key)) issues.push({ path: `$.${key}`, message: localized("未知のキーです（使えるキー: individuals, same, different, sources）", "Unknown key. Use individuals, same, different or sources.") });
  }
  const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [value]);
  const citationFields = ["typeSources", "notTypeSources", "valueSources", "notValueSources", "closedSources"];
  const allowed = ["types", "notTypes", "values", "notValues", "closed", ...citationFields];
  for (const [id, facts] of Object.entries(json.individuals)) {
    const base = `$.individuals.${id}`;
    if (!isObj(facts)) {
      issues.push({ path: base, message: localized("{ types, notTypes, values, notValues, closed } が必要です", "Expected an object with types, notTypes, values, notValues or closed.") });
      continue;
    }
    for (const key of Object.keys(facts)) {
      if (!allowed.includes(key)) issues.push({ path: `${base}.${key}`, message: localized(`未知のキーです（使えるキー: ${allowed.join(", ")}）`, `Unknown key. Allowed keys are ${allowed.join(", ")}.`) });
    }
    let ok = true;
    attempt(base, () => {
      if (!world.has(id)) world.individual(id);
    });
    if (!world.has(id)) ok = false;
    if (!ok) continue;
    const rec = world.get(id);
    const strings = (value: unknown, path: string): string[] => {
      if (value === undefined) return [];
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
        issues.push({ path, message: localized("文字列の配列が必要です", "Expected an array of strings.") });
        return [];
      }
      return value as string[];
    };
    strings(facts.types, `${base}.types`).forEach((t, i) => attempt(`${base}.types[${i}]`, () => rec.assertType(t)));
    strings(facts.notTypes, `${base}.notTypes`).forEach((t, i) => attempt(`${base}.notTypes[${i}]`, () => rec.assertNotType(t)));
    for (const [field, apply] of [
      ["values", (prop: string, v: unknown) => rec.set(prop, v)],
      ["notValues", (prop: string, v: unknown) => list(v).forEach((one) => rec.assertNot(prop, one))],
    ] as const) {
      const map = facts[field];
      if (map === undefined) continue;
      if (!isObj(map)) {
        issues.push({ path: `${base}.${field}`, message: localized("オブジェクト（プロパティ名 → 値）が必要です", "Expected an object mapping property names to values.") });
        continue;
      }
      for (const [prop, v] of Object.entries(map)) attempt(`${base}.${field}.${prop}`, () => apply(prop, v));
    }
    strings(facts.closed, `${base}.closed`).forEach((p, i) => attempt(`${base}.closed[${i}]`, () => rec.closeProperty(p)));
    for (const field of citationFields) {
      const map = facts[field];
      if (map === undefined) continue;
      if (!isObj(map)) {
        issues.push({ path: base + "." + field, message: localized("出典 ID の対応表が必要です", "Expected a map of source IDs.") });
        continue;
      }
      for (const [key, ids] of Object.entries(map)) {
        const path = base + "." + field + "." + key;
        const slots: string[] = [];
        if (field === "typeSources" && rec.assertedTypes.has(key)) slots.push(typeSlotKey(key));
        if (field === "notTypeSources" && rec.negativeTypes.has(key)) slots.push(negTypeSlotKey(key));
        if (field === "closedSources" && rec.closedProperties.has(key)) slots.push(closedSlotKey(key));
        if (field === "notValueSources") {
          for (const value of rec.negativeAssertions.get(key) ?? []) slots.push(negativeSlotKey(key, value));
        }
        if (field === "valueSources") {
          const raw = rec.props.get(key);
          if (raw != null) for (const v of Array.isArray(raw) ? raw : [raw]) slots.push(valueSlotKey(key, v));
        }
        if (!slots.length) issues.push({ path, message: localized("対応する事実がありません", "No matching fact.") });
        strings(ids, path).forEach((source, i) => {
          if (!world.sources.has(source)) {
            issues.push({ path: path + "[" + i + "]", message: localized("未登録の出典 " + source, "Unregistered source " + source) });
          } else for (const slot of slots) rec.factSources.add(slot, source);
        });
      }
    }
  }
  for (const field of ["same", "different"] as const) {
    const pairs = json[field];
    if (pairs === undefined) continue;
    if (!Array.isArray(pairs)) {
      issues.push({ path: `$.${field}`, message: localized("[個体 id, 個体 id] の配列が必要です", "Expected an array of individual ID pairs.") });
      continue;
    }
    pairs.forEach((pair, i) => {
      const path = `$.${field}[${i}]`;
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some((v) => typeof v !== "string")) {
        issues.push({ path, message: localized("[個体 id, 個体 id] が必要です", "Expected a pair of individual IDs.") });
        return;
      }
      const [a, b] = pair as [string, string];
      attempt(path, () => (field === "same" ? world.assertSame(a, b) : world.assertDifferent(a, b)));
    });
  }
  checkEnumerations(json.individuals, world, issues);
  if (issues.length > 0) throw new FactsJSONError(issues);
  return world;
}
