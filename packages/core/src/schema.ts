import { DecisionForm, createMapping, formSubjects, type FieldMapping, type FormOptions } from "./decision-form.ts";
import { InputError } from "./language.ts";
import { assertAnnotationText, normalizeLanguage } from "./annotation.ts";
import { ConceptMeta } from "./concept.ts";
import { calculationDefinition, linkCalculations, type CalculationJSON, type CalculationOptions,
  type CalculationTarget } from "./document-calculations.ts";
import { InconsistencyError } from "./conflict.ts";
import { Evidence } from "./evidence.ts";
import { assertName, pairKey, sortedPair } from "./name.ts";
import { normalizeSourceIds, Property, type PropertyOptions } from "./property.ts";
import { sha256Hex } from "./sha256.ts";
import {
  conceptName,
  type Axiom,
  type ConceptRef,
  type ConceptToken,
  type MethodMap,
  type SchemaLike,
} from "./types.ts";
import { Vocabulary, type TermOptions, type TermBuilder } from "./vocabulary.ts";
import { FactDiff } from "./fact-diff.ts";
import { SchemaDiff, SemanticDiff } from "./schema-diff.ts";
import { loadWorld, worldFromJSON } from "./storage.ts";
import { Taxonomy, type RedundantAxiom } from "./taxonomy.ts";
import { Timeline } from "./timeline.ts";
import { schemaToTurtle, taxonomyToMermaid, worldFromTurtle } from "./turtle.ts";
import { World } from "./world.ts";

export interface VocabularyBuilder {
  title(value: string): string;
  term(name: string, options?: TermOptions, setup?: (t: TermBuilder) => void): void;
}

/** 規則の根拠となる出典（条文・通達・文書など）。 */
export interface SourceInfo {
  readonly id: string;
  readonly title?: string;
  /** 文書の場所。OKF なら "/sources/sochiho-28-2.md" など。 */
  readonly resource?: string;
  /** 改正版などの版の識別子。 */
  readonly revision?: string;
  readonly note?: string;
}

export interface RuleOptions {
  /** この規則の根拠となる出典 id。 */
  readonly sources?: readonly string[];
}

export interface ConceptBuilder {
  comment(text: string): void;
  prefLabel(text: string, options?: { readonly lang?: string | null }): void;
  altLabel(text: string, options?: { readonly lang?: string | null }): void;
  definition(text: string, options?: { readonly lang?: string | null }): void;
  subClassOf(parentOrRestriction: ConceptRef | Axiom, options?: RuleOptions): void;
  disjointWith(other: ConceptRef, options?: RuleOptions): void;
  equivalentTo(axiom: Axiom, options?: RuleOptions): void;
  /** 概念そのものの出典 id を加える。 */
  cites(...sourceIds: string[]): void;
  hasKey(...properties: string[]): void;
  property(name: string, options?: PropertyOptions): void;
}

// The order of JSON keys must not affect the fingerprint.
function canonical(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  return Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, canonical(item)]);
}

export class Fragment {
  readonly name: string;
  private readonly setupFn: (schema: SchemaBuilder) => void;

  constructor(name: string, setup: (schema: SchemaBuilder) => void) {
    this.name = assertName(name);
    this.setupFn = setup;
    Object.freeze(this);
  }

  apply(builder: SchemaBuilder): void {
    this.setupFn(builder);
  }
}

export function fragment(name: string, setup: (schema: SchemaBuilder) => void): Fragment {
  return new Fragment(name, setup);
}

export class SchemaBuilder {
  readonly prefix: string;
  readonly conceptMap = new Map<string, ConceptMeta>();
  readonly propertyMap = new Map<string, Property>();
  readonly vocabularyMap = new Map<string, Vocabulary>();
  readonly fragmentMap = new Map<string, Fragment>();
  readonly disjointPairKeys = new Set<string>();
  readonly disjointPairs: [string, string][] = [];
  readonly disjointPropertyPairKeys = new Set<string>();
  readonly disjointPropertyPairs: [string, string][] = [];
  readonly propertyChains: [readonly string[], string][] = [];
  readonly sourceMap = new Map<string, SourceInfo>();
  readonly calculations: CalculationJSON[] = [];
  readonly disjointSources = new Map<string, readonly string[]>();

  private _title: string | null = null;
  private _comment: string | null = null;
  private _version: string | null = null;
  private readonly importing: string[] = [];

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  get titleValue(): string | null {
    return this._title;
  }

  get commentValue(): string | null {
    return this._comment;
  }

  comment(text: string): void {
    if (this.importing.length) throw new InputError("comment は合成先で指定してください", "Set comment on the composed schema.");
    this._comment = assertAnnotationText(text);
  }

  get versionValue(): string | null {
    return this._version;
  }

  title(value: string): string {
    if (this.importing.length > 0) {
      throw new InputError("title は合成先で指定してください", "Set title on the composed schema.");
    }
    this._title = assertAnnotationText(value);
    return this._title;
  }

  version(value: string): string {
    if (this.importing.length > 0) {
      throw new InputError("version は合成先で指定してください", "Set version on the composed schema.");
    }
    this._version = assertAnnotationText(value);
    return this._version;
  }

  import(...parts: Fragment[]): this {
    for (const part of parts) {
      if (!(part instanceof Fragment)) {
        throw new InputError("fragment() の定義が必要です", "Expected a fragment() definition.");
      }
      const name = part.name;
      if (this.importing.includes(name)) {
        throw new InputError(`循環 import: ${[...this.importing, name].join(" → ")}`, `Cyclic import ${[...this.importing, name].join(" → ")}.`);
      }
      const existing = this.fragmentMap.get(name);
      if (existing === part) continue;
      if (existing) {
        throw new InputError(`異なる fragment が同名です: ${name}`, `Different fragments share the name ${name}.`);
      }
      this.importing.push(name);
      try {
        part.apply(this);
        this.fragmentMap.set(name, part);
      } finally {
        this.importing.pop();
      }
    }
    return this;
  }

  vocabulary(name: string, setup: (v: VocabularyBuilder) => void): Vocabulary {
    const validName = assertName(name);
    if (this.vocabularyMap.has(validName)) {
      throw new InputError(`語彙の重複: ${validName}`, `Duplicate vocabulary ${validName}.`);
    }
    const vocab = new Vocabulary(this.prefix, validName);
    const vBuilder: VocabularyBuilder = {
      title: (val) => vocab.title(val),
      term: (tName, opts, tSetup) => {
        vocab.term(tName, opts, tSetup);
      },
    };
    setup(vBuilder);
    this.vocabularyMap.set(validName, vocab);
    return vocab;
  }

  /** 出典を登録する。規則の sources や概念の cites から id で参照する。 */
  source(id: string, info: Omit<SourceInfo, "id"> = {}): SourceInfo {
    if (typeof id !== "string" || id.trim() === "") throw new InputError("出典 id は空でない文字列で指定してください", "Source IDs must be nonempty strings.");
    if (this.sourceMap.has(id)) throw new InputError(`出典の重複: ${id}`, `Duplicate source ${id}.`);
    const entry: SourceInfo = Object.freeze({ id, ...info });
    for (const [key, value] of Object.entries(info)) {
      if (value !== undefined && typeof value !== "string") throw new InputError(`出典 ${id} の ${key} は文字列で指定してください`, `The ${key} field of source ${id} must be a string.`);
    }
    this.sourceMap.set(id, entry);
    return entry;
  }

  /** 概念に属する個体のプロパティを計算式で求める。結果は推論に使う値になる。 */
  calculation(subject: ConceptRef, options: CalculationOptions): void {
    this.calculations.push(calculationDefinition(subject, options));
  }

  /** 概念に属さないプロパティを宣言する。 */
  property(name: string, options?: PropertyOptions): void {
    this.registerProperty(new Property(name, options, this.vocabLookup));
  }

  readonly vocabLookup = {
    vocabulary: (vName: string): Vocabulary => {
      const v = this.vocabularyMap.get(vName);
      if (!v) throw new InputError(`未定義の語彙 :${vName}`, `Undefined vocabulary :${vName}.`);
      return v;
    },
  };

  registerProperty(spec: Property): void {
    const existing = this.propertyMap.get(spec.name);
    if (existing && existing.signature() !== spec.signature()) {
      throw new InputError(`プロパティ :${spec.name} の宣言が一致しません`, `Conflicting declarations for property :${spec.name}.`);
    }
    // 表示名・出典は推論に影響しないので、後から付けた宣言を優先する。
    if (!existing || spec.label !== null || spec.sources.length > 0) this.propertyMap.set(spec.name, spec);
    for (const other of spec.disjointProperties) {
      this.disjointProperties(spec.name, other);
    }
  }

  propertyChain(path: readonly string[], options: { readonly implies: string }): void {
    if (!Array.isArray(path) || path.length < 2) {
      throw new InputError("propertyChain には 2 個以上のプロパティを配列で指定してください", "Provide an array of at least two properties for propertyChain.");
    }
    this.propertyChains.push([
      Object.freeze(path.map((p) => assertName(p))),
      assertName(options.implies),
    ]);
  }

  concept<Name extends string, Methods extends MethodMap = Record<never, never>>(
    name: Name,
    setup?: (c: ConceptBuilder) => Methods | void,
  ): ConceptToken<Name, Methods> {
    assertName(name);
    if (this.conceptMap.has(name)) {
      throw new InputError(`概念の重複: ${name}`, `Duplicate concept ${name}.`);
    }
    const meta = new ConceptMeta<Name, Methods>(name);
    this.conceptMap.set(name, meta as unknown as ConceptMeta);

    const vocabLookup = this.vocabLookup;
    const cite = (key: string | Axiom, options?: RuleOptions): void => {
      const ids = normalizeSourceIds(options?.sources);
      if (ids.length === 0) return;
      const merged = [...(meta.ruleSources.get(key) ?? [])];
      for (const id of ids) if (!merged.includes(id)) merged.push(id);
      meta.ruleSources.set(key, Object.freeze(merged));
    };

    const builder: ConceptBuilder = {
      comment: text => { meta.comment = assertAnnotationText(text); },
      prefLabel: (text, opts) => meta.annotate("pref_label", text, opts?.lang ?? null),
      altLabel: (text, opts) => meta.annotate("alt_label", text, opts?.lang ?? null),
      definition: (text, opts) => meta.annotate("definition", text, opts?.lang ?? null),
      subClassOf: (parentOrRestriction, options) => {
        if (
          typeof parentOrRestriction === "string" ||
          ("kind" in parentOrRestriction && parentOrRestriction.kind === "concept")
        ) {
          const parent = assertName(conceptName(parentOrRestriction as ConceptRef));
          meta.parents.push(parent);
          cite(parent, options);
        } else {
          meta.restrictions.push(parentOrRestriction as Axiom);
          cite(parentOrRestriction as Axiom, options);
        }
      },
      disjointWith: (other, options) => {
        const otherName = assertName(conceptName(other));
        const key = pairKey(name, otherName);
        if (!this.disjointPairKeys.has(key)) {
          this.disjointPairKeys.add(key);
          const [a, b] = sortedPair(name, otherName);
          this.disjointPairs.push([a, b]);
        }
        const ids = normalizeSourceIds(options?.sources);
        if (ids.length > 0) {
          const merged = [...(this.disjointSources.get(key) ?? [])];
          for (const id of ids) if (!merged.includes(id)) merged.push(id);
          this.disjointSources.set(key, Object.freeze(merged));
        }
      },
      equivalentTo: (axiom, options) => {
        meta.axioms.push(axiom);
        cite(axiom, options);
      },
      cites: (...sourceIds) => {
        for (const id of normalizeSourceIds(sourceIds)) if (!meta.sources.includes(id)) meta.sources.push(id);
      },
      hasKey: (...properties) => {
        meta.addKey(properties);
      },
      property: (propName, options) => {
        const spec = new Property(propName, options, vocabLookup);
        this.registerProperty(spec);
        meta.registerPropertyReader(spec.name);
      },
    };

    if (setup) {
      const methods = setup(builder);
      if (methods && typeof methods === "object") {
        meta.registerMethods(methods);
      }
    }

    return meta.token;
  }

  disjointProperties(...names: string[]): void {
    if (names.length < 2) {
      throw new InputError("排他なプロパティを二つ以上指定してください", "Provide at least two disjoint properties.");
    }
    const valid = names.map((n) => assertName(n));
    for (let i = 0; i < valid.length; i++) {
      for (let j = i + 1; j < valid.length; j++) {
        const [a, b] = sortedPair(valid[i]!, valid[j]!);
        const key = pairKey(a, b);
        if (!this.disjointPropertyPairKeys.has(key)) {
          this.disjointPropertyPairKeys.add(key);
          this.disjointPropertyPairs.push([a, b]);
        }
      }
    }
  }
}

export class Schema<
  Tokens extends Record<string, ConceptToken<string, MethodMap>> = Record<
    string,
    ConceptToken<string, MethodMap>
  >,
> implements SchemaLike
{
  readonly prefix: string;
  readonly title: string | null;
  readonly comment: string | null;
  readonly version: string | null;
  readonly tokens: Readonly<Tokens>;
  readonly concepts: ReadonlyMap<string, ConceptMeta>;
  readonly properties: ReadonlyMap<string, Property>;
  readonly vocabularies: ReadonlyMap<string, Vocabulary>;
  readonly fragments: ReadonlyMap<string, Fragment>;
  readonly disjointPairs: readonly (readonly [string, string])[];
  readonly disjointPropertyPairs: readonly (readonly [string, string])[];
  readonly propertyChains: readonly (readonly [readonly string[], string])[];
  readonly inverses: ReadonlyMap<string, string>;
  /** 登録された出典。 */
  readonly sources: ReadonlyMap<string, SourceInfo>;
  /** 排他宣言（pairKey）ごとの出典 id。 */
  readonly disjointSources: ReadonlyMap<string, readonly string[]>;
  /** 規則と一緒に登録された計算。 */
  readonly calculations: readonly CalculationJSON[];
  /** @internal Bound properties in declaration order. */
  readonly calculationTargets: readonly CalculationTarget[];

  private readonly emptyProperties = new Map<string, Evidence>();
  private readonly ancestorsCache = new Map<string, ReadonlySet<string>>();
  private readonly descendantsCache = new Map<string, readonly string[]>();
  private readonly superPropertiesCache = new Map<string, ReadonlySet<string>>();
  private readonly emptyConcepts = new Map<string, Evidence | null>();
  private readonly emptyInProgress = new Set<string>();
  private readonly _fingerprint: string;

  constructor(builder: SchemaBuilder, tokens: Tokens) {
    this.prefix = builder.prefix;
    this.title = builder.titleValue;
    this.comment = builder.commentValue;
    this.version = builder.versionValue;
    this.tokens = Object.freeze({ ...tokens });
    this.concepts = new Map(builder.conceptMap);
    this.properties = new Map(builder.propertyMap);
    this.sources = new Map(builder.sourceMap);
    this.disjointSources = new Map(builder.disjointSources);
    this.vocabularies = new Map(builder.vocabularyMap);
    this.fragments = new Map(builder.fragmentMap);
    this.disjointPairs = Object.freeze(
      builder.disjointPairs.map(([a, b]) => Object.freeze([a, b] as const)),
    );
    this.disjointPropertyPairs = Object.freeze(
      builder.disjointPropertyPairs.map(([a, b]) => Object.freeze([a, b] as const)),
    );

    // Link & finalize vocabularies
    for (const vocab of this.vocabularies.values()) {
      vocab.link(this);
    }
    for (const vocab of this.vocabularies.values()) {
      vocab.finalize();
    }

    // Wire inverses
    const inverses = new Map<string, string>();
    for (const spec of this.properties.values()) {
      if (!spec.inverseOf) continue;
      const other = this.objectProperty(spec.inverseOf);
      const register = (from: string, to: string): void => {
        const existing = inverses.get(from);
        if (existing && existing !== to) {
          throw new InputError(`:${from} に複数の逆プロパティが指定されています`, `Multiple inverse properties were specified for :${from}.`);
        }
        inverses.set(from, to);
      };
      register(spec.name, other.name);
      register(other.name, spec.name);
    }
    this.inverses = inverses;

    // Dedupe & validate property chains
    const seenChains = new Set<string>();
    const chains: (readonly [readonly string[], string])[] = [];
    for (const [path, result] of builder.propertyChains) {
      for (const p of path) this.objectProperty(p);
      this.objectProperty(result);
      const sig = JSON.stringify([path, result]);
      if (!seenChains.has(sig)) {
        seenChains.add(sig);
        chains.push(Object.freeze([path, result] as const));
      }
    }
    chains.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    this.propertyChains = Object.freeze(chains);

    // Wire concept inheritance (cycle check + ancestor closure)
    for (const name of this.concepts.keys()) {
      this.wireInheritance(name, new Set());
    }

    // Validate property references
    for (const spec of this.properties.values()) {
      for (const sup of spec.superProperties) {
        this.objectProperty(sup);
      }
      if (spec.vocabulary) this.vocabulary(spec.vocabulary);
      if (spec.domain) this.ancestorsOf(spec.domain);
      if (spec.range) this.ancestorsOf(spec.range);
    }

    // Wire property hierarchy
    for (const spec of this.properties.values()) {
      if (!spec.isObject()) continue;
      const seen = new Set<string>([spec.name]);
      const queue = [spec.name];
      for (let i = 0; i < queue.length; i++) {
        const cur = queue[i]!;
        for (const parent of this.property(cur).superProperties) {
          if (!seen.has(parent)) {
            seen.add(parent);
            queue.push(parent);
          }
        }
      }
      this.superPropertiesCache.set(spec.name, seen);
    }

    // Validate disjoint property pairs & detect empty properties
    for (const [left, right] of this.disjointPropertyPairs) {
      const a = this.property(left);
      const b = this.property(right);
      if (a.type !== b.type || a.vocabulary !== b.vocabulary) {
        throw new InputError(`排他なプロパティ :${left} と :${right} の値の型が一致しません`, `Disjoint properties :${left} and :${right} have different value types.`);
      }
    }
    for (const [prop, supers] of this.superPropertiesCache) {
      for (const pair of this.disjointPropertyPairs) {
        if (supers.has(pair[0]) && supers.has(pair[1])) {
          this.emptyProperties.set(prop, new Evidence("empty_property", prop, "disjoint_with", pair));
          break;
        }
      }
    }

    // Validate disjoint pairs
    for (const [a, b] of this.disjointPairs) {
      this.ancestorsOf(a);
      this.ancestorsOf(b);
    }

    // Validate source references
    const checkSources = (ids: Iterable<string>, owner: string, ownerEn: string): void => {
      for (const id of ids) {
        if (!this.sources.has(id)) throw new InputError(`${owner} の出典 ${id} が登録されていません`, `Source ${id} for ${ownerEn} is not registered.`);
      }
    };
    for (const meta of this.concepts.values()) checkSources(meta.allSources(), `概念 :${meta.name}`, `concept :${meta.name}`);
    for (const spec of this.properties.values()) checkSources(spec.sources, `プロパティ :${spec.name}`, `property :${spec.name}`);
    for (const ids of this.disjointSources.values()) checkSources(ids, "排他宣言", "a disjointness axiom");

    // Finalize concepts (validates axioms & keys)
    for (const meta of this.concepts.values()) {
      meta.finalize(this);
    }

    this.calculations = Object.freeze([...builder.calculations]);
    for (const item of this.calculations) checkSources(item.sources ?? [], `:${item.subject} の計算`, `a calculation for :${item.subject}`);
    this.calculationTargets = linkCalculations(this, this.calculations);

    // Build descendants cache
    const desc = new Map<string, string[]>();
    for (const [child, ancestors] of this.ancestorsCache) {
      for (const parent of ancestors) {
        if (child === parent) continue;
        let list = desc.get(parent);
        if (!list) {
          list = [];
          desc.set(parent, list);
        }
        list.push(child);
      }
    }
    for (const [parent, list] of desc) {
      list.sort();
      this.descendantsCache.set(parent, Object.freeze(list));
    }

    this._fingerprint = this.computeFingerprint();
    Object.freeze(this);
  }

  private wireInheritance(name: string, visiting: Set<string>): void {
    if (this.ancestorsCache.has(name)) return;
    if (visiting.has(name)) {
      throw new InputError(`循環継承: :${name}`, `Cyclic inheritance at :${name}.`);
    }
    const meta = this.concepts.get(name);
    if (!meta) {
      throw new InputError(`未定義の親概念 :${name}`, `Undefined parent concept :${name}.`);
    }
    visiting.add(name);
    const ancestors = new Set<string>([name]);
    for (const parent of meta.parents) {
      this.wireInheritance(parent, visiting);
      for (const anc of this.ancestorsOf(parent)) {
        ancestors.add(anc);
      }
    }
    this.ancestorsCache.set(name, ancestors);
    visiting.delete(name);
  }

  private computeFingerprint(): string {
    const concepts = [...this.concepts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, meta]) => [
        name,
        [...new Set(meta.parents)].sort(),
        meta.axioms
          .map((r) => (r.schemaKey ? r.schemaKey() : r.kind))
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
        meta.restrictions
          .map((r) => (r.schemaKey ? r.schemaKey() : r.kind))
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
        meta.keys,
      ]);
    const properties = [...this.properties.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, prop]) => [
        name,
        prop.type,
        prop.multiple,
        prop.vocabulary,
        this.inverses.get(name) ?? null,
        prop.superProperties,
        prop.domain,
        prop.range,
        prop.functional,
        prop.inverseFunctional,
        prop.symmetric,
        prop.transitive,
        prop.asymmetric,
        prop.reflexive,
        prop.irreflexive,
      ]);
    const vocabularies = [...this.vocabularies.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, vocab]) => [
        name,
        [...vocab.terms.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, term]) => [
            key,
            term.broader
              .map((other) => [other.vocabulary.name, other.name])
              .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
          ]),
      ]);
    const payload = [
      this.prefix,
      this.version,
      concepts,
      properties,
      vocabularies,
      [...this.disjointPairs].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      [...this.disjointPropertyPairs].sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
      ),
      this.propertyChains,
      // Schemas without calculations keep the fingerprints of earlier versions.
      ...(this.calculations.length ? [this.calculationTargets.map(({ subject, property, formula, formulas }) =>
        [subject, property, formula, canonical(formulas)]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))] : []),
    ];
    return sha256Hex(JSON.stringify(payload));
  }

  get fingerprint(): string {
    return this._fingerprint;
  }

  vocabulary(name: string): Vocabulary {
    const vocab = this.vocabularies.get(name);
    if (!vocab) throw new InputError(`未定義の語彙 :${name}`, `Undefined vocabulary :${name}.`);
    return vocab;
  }

  lookup(text: string, options: { readonly lang?: string | null } = {}): readonly ConceptMeta[] {
    const tag = normalizeLanguage(options.lang ?? null);
    return Object.freeze(
      [...this.concepts.values()].filter((meta) => meta.matchesLabel(text, tag)),
    );
  }

  conceptMeta(ref: ConceptRef): ConceptMeta {
    const name = conceptName(ref);
    const meta = this.concepts.get(name);
    if (!meta) throw new InputError(`未定義の概念 :${name}`, `Undefined concept :${name}.`);
    return meta;
  }

  property(name: string): Property {
    const spec = this.properties.get(name);
    if (!spec) throw new InputError(`未定義のプロパティ :${name}`, `Undefined property :${name}.`);
    return spec;
  }

  objectProperty(name: string): Property {
    const spec = this.property(name);
    if (!spec.isObject()) {
      throw new InputError(`:${name} はオブジェクトプロパティではありません`, `Expected :${name} to be an object property.`);
    }
    return spec;
  }

  superPropertiesOf(name: string): ReadonlySet<string> {
    this.objectProperty(name);
    return this.superPropertiesCache.get(name)!;
  }

  emptyPropertyProof(name: string): Evidence | undefined {
    return this.emptyProperties.get(name);
  }

  ancestorsOf(ref: ConceptRef): ReadonlySet<string> {
    const name = conceptName(ref);
    const set = this.ancestorsCache.get(name);
    if (!set) throw new InputError(`未定義の概念 :${name}`, `Undefined concept :${name}.`);
    return set;
  }

  childrenOf(ref: ConceptRef): readonly string[] {
    const name = conceptName(ref);
    this.ancestorsOf(name);
    return Object.freeze(
      [...this.concepts.values()]
        .filter((meta) => meta.parents.includes(name))
        .map((meta) => meta.name)
        .sort(),
    );
  }

  descendantsOf(ref: ConceptRef): readonly string[] {
    const name = conceptName(ref);
    this.ancestorsOf(name);
    return this.descendantsCache.get(name) ?? Object.freeze([]);
  }

  conceptsDisjoint(a: ConceptRef, b: ConceptRef): boolean {
    const left = this.ancestorsOf(a);
    const right = this.ancestorsOf(b);
    for (const [x, y] of this.disjointPairs) {
      if ((left.has(x) && right.has(y)) || (left.has(y) && right.has(x))) {
        return true;
      }
    }
    return false;
  }

  /**
   * 概念 name に属する個体が存在し得ないことの証拠。合成した個体で推論して確かめ、結果を保持する。
   * 循環して問い合わせた場合は、存在し得ると仮定する（推論が不完全になるだけで誤りにはならない）。
   */
  emptyConceptProof(ref: ConceptRef): Evidence | null {
    const name = conceptName(ref);
    const cached = this.emptyConcepts.get(name);
    if (cached !== undefined) return cached;
    if (this.emptyInProgress.has(name)) return null;
    if (this.triviallySatisfiable(name)) {
      this.emptyConcepts.set(name, null);
      return null;
    }
    this.emptyInProgress.add(name);
    let proof: Evidence | null = null;
    try {
      const world = this.newWorld();
      world.individual("__witness__", { type: name });
      world.reason();
    } catch (error) {
      if (!(error instanceof InconsistencyError)) throw error;
      const reason = error.conflicts.map((c) => c.toText()).join("\n");
      proof = new Evidence("empty_class", name, "empty", reason);
    } finally {
      this.emptyInProgress.delete(name);
    }
    this.emptyConcepts.set(name, proof);
    return proof;
  }

  // 祖先を含めて必要条件も排他も持たない概念は、推論するまでもなく所属し得る。
  private triviallySatisfiable(name: string): boolean {
    const ancestors = this.ancestorsOf(name);
    for (const anc of ancestors) {
      if (this.conceptMeta(anc).requirements.length > 0) return false;
    }
    for (const [x, y] of this.disjointPairs) {
      if (ancestors.has(x) && ancestors.has(y)) return false;
    }
    return true;
  }

  formSubjects() { return formSubjects(this); }

  form(concept: string, options: FormOptions = {}) { return new DecisionForm(this, concept, options); }

  mapping(concept: string, paths: FieldMapping, options: FormOptions = {}) {
    return createMapping(this.form(concept, options), paths);
  }

  newWorld(): World {
    return new World(this);
  }

  taxonomy(): Taxonomy {
    return new Taxonomy(this);
  }

  unsatisfiableConcepts(): readonly string[] {
    return this.taxonomy().unsatisfiableConcepts();
  }

  explainUnsatisfiable(ref: ConceptRef): string | null {
    return this.taxonomy().explainUnsatisfiable(ref);
  }

  subsumption(child: ConceptRef, parent: ConceptRef): "entailed" | "unknown" {
    return this.taxonomy().subsumption(child, parent);
  }

  explainSubsumption(child: ConceptRef, parent: ConceptRef): string | null {
    return this.taxonomy().explainSubsumption(child, parent);
  }

  inferredParentsOf(child: ConceptRef): readonly string[] {
    return this.taxonomy().inferredParentsOf(child);
  }

  equivalentConcepts(ref: ConceptRef): readonly string[] {
    return this.taxonomy().equivalentConcepts(ref);
  }

  explainEquivalence(a: ConceptRef, b: ConceptRef): string | null {
    return this.taxonomy().explainEquivalence(a, b);
  }

  disjointness(a: ConceptRef, b: ConceptRef): "entailed" | "unknown" {
    return this.taxonomy().disjointness(a, b);
  }

  inferredDisjointWith(ref: ConceptRef): readonly string[] {
    return this.taxonomy().inferredDisjointWith(ref);
  }

  explainDisjointness(a: ConceptRef, b: ConceptRef): string | null {
    return this.taxonomy().explainDisjointness(a, b);
  }

  redundantAxioms(): readonly RedundantAxiom[] {
    return this.taxonomy().redundantAxioms();
  }

  inferredAxiomsToTurtle(): string {
    return this.taxonomy().toTurtle();
  }

  taxonomyToMermaid(options?: { readonly inferred?: boolean }): string {
    return taxonomyToMermaid(this, options);
  }

  diff(other: Schema): SchemaDiff {
    return new SchemaDiff(this, other);
  }

  semanticDiff(other: Schema): SemanticDiff {
    return new SemanticDiff(this, other);
  }

  toTurtle(): string {
    return schemaToTurtle(this);
  }

  worldFromTurtle(text: string): World {
    return worldFromTurtle(this, text);
  }

  loadWorld(path: string, options?: { readonly ignoreFingerprint?: boolean }): World {
    return loadWorld(this, path, options);
  }

  worldFromJSON(
    raw: Record<string, unknown>,
    options?: { readonly ignoreFingerprint?: boolean },
  ): World {
    return worldFromJSON(this, raw, options);
  }

  loadFactDiff(path: string, options?: { readonly base?: World | null }): FactDiff {
    return FactDiff.load(this, path, options);
  }

  loadTimeline(path: string): Timeline {
    return Timeline.load(this, path);
  }
}

export interface DefineOptions {
  readonly prefix: string;
  readonly fragments?: readonly Fragment[];
}

export function define<
  Tokens extends Record<string, ConceptToken<string, MethodMap>> = Record<
    string,
    ConceptToken<string, MethodMap>
  >,
>(
  options: DefineOptions,
  setup?: (schema: SchemaBuilder) => Tokens | void,
): Schema<Tokens> {
  const builder = new SchemaBuilder(options.prefix);
  if (options.fragments) {
    builder.import(...options.fragments);
  }
  const returned = setup ? setup(builder) : undefined;
  const tokens = (returned ??
    Object.fromEntries(
      [...builder.conceptMap.entries()].map(([k, v]) => [k, v.token]),
    )) as Tokens;
  return new Schema<Tokens>(builder, tokens);
}
