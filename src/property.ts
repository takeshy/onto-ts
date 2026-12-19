import { InputError } from "./language.ts";
import { assertName } from "./name.ts";
import { assertAnnotationText as assertLabelText } from "./annotation.ts";

/** 出典 id の並びを検査し、重複を除いて返す。 */
export function normalizeSourceIds(value: readonly string[] | null | undefined): readonly string[] {
  if (value == null) return Object.freeze([]);
  if (!Array.isArray(value)) throw new InputError("sources は出典 id の配列で指定してください", "Provide an array of source IDs for sources.");
  const out: string[] = [];
  for (const id of value) {
    if (typeof id !== "string" || id.trim() === "") throw new InputError("出典 id は空でない文字列で指定してください", "Source IDs must be nonempty strings.");
    if (!out.includes(id)) out.push(id);
  }
  return Object.freeze(out);
}
import { Term, type VocabularyLookup } from "./vocabulary.ts";

export type PropertyType = "object" | "integer" | "string" | "boolean" | "date" | "term";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" を 1970-01-01 からの日数にする。不正な日付は null。 */
export function dateToDay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = ISO_DATE.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const time = Date.UTC(y, mo - 1, d);
  const back = new Date(time);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.round(time / 86_400_000);
}
export type PropertyScalar = string | number | boolean;
export type PropertyValue = PropertyScalar | readonly PropertyScalar[];

export interface PropertyOptions {
  readonly type?: Exclude<PropertyType, "term">;
  readonly multiple?: boolean | null;
  readonly inverseOf?: string | null;
  readonly transitive?: boolean;
  readonly symmetric?: boolean;
  readonly functional?: boolean;
  readonly inverseFunctional?: boolean;
  readonly reflexive?: boolean;
  readonly irreflexive?: boolean;
  readonly asymmetric?: boolean;
  readonly domain?: string | null;
  readonly range?: string | null;
  readonly vocabulary?: string | null;
  readonly subPropertyOf?: string | readonly string[] | null;
  readonly disjointWith?: string | readonly string[] | null;
  /** 表示名（例: "取得価額"）。足りない事実を尋ねるときに使う。推論には影響しない。 */
  readonly label?: string | null;
  /** 根拠の出典 id（schema の source で登録したもの）。推論には影響しない。 */
  readonly sources?: readonly string[] | null;
}

const VALID_INPUT_TYPES = new Set<string>(["object", "integer", "string", "boolean", "date"]);

const RESERVED_PROP_NAMES = new Set([
  "id",
  "assertedTypes",
  "inferredTypes",
  "allTypes",
  "get",
  "hasType",
  "negativeAssertions",
]);

export class Property {
  readonly name: string;
  readonly type: PropertyType;
  readonly multiple: boolean | null;
  readonly inverseOf: string | null;
  readonly transitive: boolean;
  readonly symmetric: boolean;
  readonly functional: boolean;
  readonly inverseFunctional: boolean;
  readonly reflexive: boolean;
  readonly irreflexive: boolean;
  readonly asymmetric: boolean;
  readonly domain: string | null;
  readonly range: string | null;
  readonly vocabulary: string | null;
  readonly superProperties: readonly string[];
  readonly disjointProperties: readonly string[];
  readonly label: string | null;
  readonly sources: readonly string[];

  private readonly vocabLookup: VocabularyLookup | null;

  constructor(
    name: string,
    options: PropertyOptions = {},
    vocabLookup: VocabularyLookup | null = null,
  ) {
    const validName = assertName(name);
    if (RESERVED_PROP_NAMES.has(validName)) {
      throw new InputError(`プロパティ :${validName} は個体の既存メソッドと重複します`, `Property :${validName} conflicts with an existing individual method.`);
    }

    const rawType = options.type ?? "object";
    if (!VALID_INPUT_TYPES.has(rawType)) {
      throw new InputError(`未対応の型: ${String(rawType)}`, `Unsupported type ${String(rawType)}.`);
    }

    const multiple = options.multiple ?? null;
    if (multiple !== null && typeof multiple !== "boolean") {
      throw new InputError("multiple は真偽値で指定してください", "multiple must be a boolean.");
    }

    let type: PropertyType = rawType;
    let vocabulary: string | null = null;
    if (options.vocabulary != null) {
      if (rawType !== "object") {
        throw new InputError("語彙とリテラル型は併用できません", "A vocabulary cannot be combined with a literal type.");
      }
      type = "term";
      vocabulary = assertName(options.vocabulary);
    }

    const transitive = options.transitive ?? false;
    const symmetric = options.symmetric ?? false;
    const functional = options.functional ?? false;
    const inverseFunctional = options.inverseFunctional ?? false;
    const reflexive = options.reflexive ?? false;
    const irreflexive = options.irreflexive ?? false;
    const asymmetric = options.asymmetric ?? false;

    const inverseOf = options.inverseOf != null ? assertName(options.inverseOf) : null;
    const domain = options.domain != null ? assertName(options.domain) : null;
    const range = options.range != null ? assertName(options.range) : null;

    const toList = (v: string | readonly string[] | null | undefined): readonly string[] => {
      if (v == null) return Object.freeze([]);
      const arr = typeof v === "string" ? [v] : [...v];
      if (arr.length === 0) {
        throw new InputError("プロパティは空でない配列で指定してください", "Provide a nonempty array of properties.");
      }
      return Object.freeze([...new Set(arr.map((item) => assertName(item)))].sort());
    };

    const superProperties = toList(options.subPropertyOf);
    const disjointProperties = toList(options.disjointWith);

    const isObject = type === "object";
    const isLiteral = !isObject && vocabulary === null;
    if (range !== null && !isObject) {
      throw new InputError("range にはオブジェクトプロパティが必要です", "range requires an object property.");
    }
    if (
      !isObject &&
      (inverseOf !== null ||
        transitive ||
        symmetric ||
        (functional && !isLiteral) ||
        inverseFunctional ||
        reflexive ||
        irreflexive ||
        asymmetric ||
        superProperties.length > 0)
    ) {
      throw new InputError(`:${validName} の関係推論にはオブジェクトプロパティが必要です`, `Relation inference for :${validName} requires an object property.`);
    }

    this.name = validName;
    this.type = type;
    this.multiple = multiple;
    this.inverseOf = inverseOf;
    this.transitive = transitive;
    this.symmetric = symmetric;
    this.functional = functional;
    this.inverseFunctional = inverseFunctional;
    this.reflexive = reflexive;
    this.irreflexive = irreflexive;
    this.asymmetric = asymmetric;
    this.domain = domain;
    this.range = range;
    this.vocabulary = vocabulary;
    this.superProperties = superProperties;
    this.disjointProperties = disjointProperties;
    this.label = options.label != null ? assertLabelText(options.label) : null;
    this.sources = normalizeSourceIds(options.sources);
    this.vocabLookup = vocabLookup;
    Object.freeze(this);
  }

  isObject(): boolean {
    return this.type === "object";
  }

  isLiteral(): boolean {
    return !this.isObject() && this.vocabulary === null;
  }

  isTerm(): boolean {
    return this.type === "term";
  }

  signature(): string {
    return JSON.stringify([
      this.type,
      this.multiple,
      this.inverseOf,
      this.transitive,
      this.domain,
      this.range,
      this.vocabulary,
      this.symmetric,
      this.superProperties,
      this.functional,
      this.inverseFunctional,
      this.reflexive,
      this.irreflexive,
      this.asymmetric,
      this.disjointProperties,
    ]);
  }

  normalize(raw: unknown): PropertyValue | null {
    if (raw === null || raw === undefined) return null;
    if (Array.isArray(raw)) {
      if (this.multiple === false) {
        throw new InputError(`:${this.name} は単一値です`, `Property :${this.name} allows only one value.`);
      }
      return Object.freeze(raw.map((item) => this.normalizeOne(item)));
    }
    const one = this.normalizeOne(raw);
    return this.multiple ? Object.freeze([one]) : one;
  }

  normalizeOne(raw: unknown): PropertyScalar {
    switch (this.type) {
      case "term": {
        if (!this.vocabLookup || !this.vocabulary) {
          throw new InputError(`:${this.name} の語彙が解決できません`, `Cannot resolve the vocabulary for :${this.name}.`);
        }
        const vocab = this.vocabLookup.vocabulary(this.vocabulary);
        if (raw instanceof Term && raw.vocabulary === vocab && vocab.get(raw.name) === raw) {
          return raw.name;
        }
        return vocab.get(assertName(raw)).name;
      }
      case "object": {
        if (
          typeof raw === "object" &&
          raw !== null &&
          "id" in raw &&
          typeof (raw as { id: unknown }).id === "string"
        ) {
          return assertName((raw as { id: string }).id);
        }
        return assertName(raw);
      }
      case "integer":
        if (typeof raw === "number" && Number.isInteger(raw)) return raw;
        break;
      case "string":
        if (typeof raw === "string") return raw;
        break;
      case "boolean":
        if (typeof raw === "boolean") return raw;
        break;
      case "date":
        if (dateToDay(raw) !== null) return raw as string;
        throw new InputError(`:${this.name} の値には YYYY-MM-DD 形式の日付が必要です`, `Property :${this.name} requires a date in YYYY-MM-DD format.`);
    }
    throw new InputError(`:${this.name} の値には :${this.type} が必要です`, `Property :${this.name} requires a value of type ${this.type}.`);
  }

  toTurtle(): string {
    if (this.isObject() || this.vocabulary) {
      return `:${this.name} a owl:ObjectProperty .`;
    }
    return `:${this.name} a owl:DatatypeProperty ; rdfs:range xsd:${this.type} .`;
  }
}
