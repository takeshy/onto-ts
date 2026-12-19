/**
 * 事実を簡単な JSON で受け取って World を作る。
 * アプリや LLM のツールから、帳簿や入力フォームの内容をそのまま渡す用途を想定している。
 * 誤りは、場所を付けた SchemaJSONError（FactsJSONError）でまとめて返す。
 */
import type { PropertyScalar } from "./property.ts";
import type { Schema } from "./schema.ts";
import { SchemaJSONError, type SchemaJSONIssue } from "./schema-json.ts";
import type { World } from "./world.ts";

type Scalar = PropertyScalar;

export interface IndividualFactsJSON {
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
  readonly individuals: Readonly<Record<string, IndividualFactsJSON>>;
  /** 同一の個体の組。 */
  readonly same?: readonly (readonly [string, string])[];
  /** 別個体と分かっている組。 */
  readonly different?: readonly (readonly [string, string])[];
}

export class FactsJSONError extends SchemaJSONError {
  constructor(issues: readonly SchemaJSONIssue[]) {
    super(issues);
    this.name = "FactsJSONError";
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 事実の JSON を World に加える。world を省略すると新しく作る。 */
export function worldFromFacts(schema: Schema, input: string | FactsJSON | unknown, world: World = schema.newWorld()): World {
  let json: unknown = input;
  if (typeof input === "string") {
    try {
      json = JSON.parse(input);
    } catch (error) {
      throw new FactsJSONError([{ path: "$", message: `JSON として読めません: ${(error as Error).message}` }]);
    }
  }
  const issues: SchemaJSONIssue[] = [];
  const attempt = (path: string, fn: () => void): void => {
    try {
      fn();
    } catch (error) {
      issues.push({ path, message: error instanceof Error ? error.message : String(error) });
    }
  };
  if (!isObj(json) || !isObj(json.individuals)) {
    throw new FactsJSONError([{ path: "$.individuals", message: "オブジェクト（個体 id → 事実）が必要です" }]);
  }
  for (const key of Object.keys(json)) {
    if (!["individuals", "same", "different"].includes(key)) issues.push({ path: `$.${key}`, message: "未知のキーです（使えるキー: individuals, same, different）" });
  }
  const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [value]);
  const allowed = ["types", "notTypes", "values", "notValues", "closed"];
  for (const [id, facts] of Object.entries(json.individuals)) {
    const base = `$.individuals.${id}`;
    if (!isObj(facts)) {
      issues.push({ path: base, message: "{ types, notTypes, values, notValues, closed } が必要です" });
      continue;
    }
    for (const key of Object.keys(facts)) {
      if (!allowed.includes(key)) issues.push({ path: `${base}.${key}`, message: `未知のキーです（使えるキー: ${allowed.join(", ")}）` });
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
        issues.push({ path, message: "文字列の配列が必要です" });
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
        issues.push({ path: `${base}.${field}`, message: "オブジェクト（プロパティ名 → 値）が必要です" });
        continue;
      }
      for (const [prop, v] of Object.entries(map)) attempt(`${base}.${field}.${prop}`, () => apply(prop, v));
    }
    strings(facts.closed, `${base}.closed`).forEach((p, i) => attempt(`${base}.closed[${i}]`, () => rec.closeProperty(p)));
  }
  for (const field of ["same", "different"] as const) {
    const pairs = json[field];
    if (pairs === undefined) continue;
    if (!Array.isArray(pairs)) {
      issues.push({ path: `$.${field}`, message: "[個体 id, 個体 id] の配列が必要です" });
      continue;
    }
    pairs.forEach((pair, i) => {
      const path = `$.${field}[${i}]`;
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some((v) => typeof v !== "string")) {
        issues.push({ path, message: "[個体 id, 個体 id] が必要です" });
        return;
      }
      const [a, b] = pair as [string, string];
      attempt(path, () => (field === "same" ? world.assertSame(a, b) : world.assertDifferent(a, b)));
    });
  }
  if (issues.length > 0) throw new FactsJSONError(issues);
  return world;
}
