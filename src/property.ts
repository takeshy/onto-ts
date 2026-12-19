import { assertName } from "./name.ts";
import { Term, type VocabularyLookup } from "./vocabulary.ts";

export type PropertyType = "object" | "integer" | "string" | "boolean" | "term";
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
}

const VALID_INPUT_TYPES = new Set<string>(["object", "integer", "string", "boolean"]);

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

  private readonly vocabLookup: VocabularyLookup | null;

  constructor(
    name: string,
    options: PropertyOptions = {},
    vocabLookup: VocabularyLookup | null = null,
  ) {
    const validName = assertName(name);
    if (RESERVED_PROP_NAMES.has(validName)) {
      throw new TypeError(`プロパティ :${validName} は個体の既存メソッドと重複します`);
    }

    const rawType = options.type ?? "object";
    if (!VALID_INPUT_TYPES.has(rawType)) {
      throw new TypeError(`未対応の型: ${String(rawType)}`);
    }

    const multiple = options.multiple ?? null;
    if (multiple !== null && typeof multiple !== "boolean") {
      throw new TypeError("multiple は真偽値で指定してください");
    }

    let type: PropertyType = rawType;
    let vocabulary: string | null = null;
    if (options.vocabulary != null) {
      if (rawType !== "object") {
        throw new TypeError("語彙とリテラル型は併用できません");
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
        throw new TypeError("プロパティは空でない配列で指定してください");
      }
      return Object.freeze([...new Set(arr.map((item) => assertName(item)))].sort());
    };

    const superProperties = toList(options.subPropertyOf);
    const disjointProperties = toList(options.disjointWith);

    const isObject = type === "object";
    const isLiteral = !isObject && vocabulary === null;
    if (range !== null && !isObject) {
      throw new TypeError("range にはオブジェクトプロパティが必要です");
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
      throw new TypeError(`:${validName} の関係推論にはオブジェクトプロパティが必要です`);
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
        throw new TypeError(`:${this.name} は単一値です`);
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
          throw new TypeError(`:${this.name} の語彙が解決できません`);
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
    }
    throw new TypeError(`:${this.name} の値には :${this.type} が必要です`);
  }

  toTurtle(): string {
    if (this.isObject() || this.vocabulary) {
      return `:${this.name} a owl:ObjectProperty .`;
    }
    return `:${this.name} a owl:DatatypeProperty ; rdfs:range xsd:${this.type} .`;
  }
}
