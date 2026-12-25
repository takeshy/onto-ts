import { english, InputError, localized } from "./language.ts";
import { AnnotationStore, type Annotation } from "./annotation.ts";
import { ParentAxiom } from "./axioms.ts";
import { Evidence } from "./evidence.ts";
import { assertName } from "./name.ts";
import type {
  Axiom,
  ConceptToken,
  MethodMap,
  ReasoningContext,
  SchemaLike,
} from "./types.ts";

const RESERVED_METHODS = new Set([
  "id",
  "assertedTypes",
  "inferredTypes",
  "allTypes",
  "get",
  "hasType",
  "negativeAssertions",
]);

export class ConceptMeta<
  Name extends string = string,
  Methods extends MethodMap = MethodMap,
> {
  readonly name: Name;
  /** 人が読む補足。ラベル検索や分類には使わない。 */
  comment: string | null = null;
  readonly token: ConceptToken<Name, Methods>;
  readonly parents: string[] = [];
  readonly axioms: Axiom[] = [];
  readonly restrictions: Axiom[] = [];
  readonly properties: string[] = [];
  readonly methods: Record<string, (...args: unknown[]) => unknown> = {};
  readonly propertyReaders = new Set<string>();
  readonly rawKeys: string[][] = [];
  /** この概念に属する個体のすべて（owl:oneOf）。互いに別個体。空なら列挙しない。 */
  readonly members: string[] = [];
  /** 概念そのものの出典 id。 */
  readonly sources: string[] = [];
  /** 親概念名・公理ごとの出典 id。 */
  readonly ruleSources = new Map<string | Axiom, readonly string[]>();

  private readonly annotationStore: AnnotationStore;
  private _keys: readonly (readonly string[])[] = [];
  private _requirements: readonly Axiom[] = [];
  private _conditions: readonly Axiom[] = [];
  private _finalized = false;

  constructor(name: Name) {
    assertName(name);
    this.name = name;
    this.annotationStore = new AnnotationStore(name);
    this.token = Object.freeze({ kind: "concept", name }) as ConceptToken<Name, Methods>;
  }

  get annotations(): readonly Annotation[] {
    return this.annotationStore.annotations;
  }

  get keys(): readonly (readonly string[])[] {
    return this._keys;
  }

  get requirements(): readonly Axiom[] {
    return this._requirements;
  }

  get conditions(): readonly Axiom[] {
    return this._conditions;
  }

  annotate(kind: "pref_label" | "alt_label" | "definition", text: string, lang?: string | null): void {
    this.annotationStore.annotate(kind, text, lang ?? null);
  }

  label(lang?: string | null): string | undefined {
    return this.annotationStore.label(lang ?? null);
  }

  altLabels(lang?: string | null): readonly string[] {
    return this.annotationStore.altLabels(lang ?? null);
  }

  definition(lang?: string | null): string | undefined {
    return this.annotationStore.definition(lang ?? null);
  }

  matchesLabel(text: string, lang?: string | null): boolean {
    return this.annotationStore.matchesLabel(text, lang ?? null);
  }

  /** 概念と、その親・公理すべての出典 id。 */
  allSources(): readonly string[] {
    const out = [...this.sources];
    for (const ids of this.ruleSources.values()) {
      for (const id of ids) if (!out.includes(id)) out.push(id);
    }
    return out;
  }

  addKey(props: readonly string[]): void {
    if (props.length === 0) {
      throw new InputError("hasKey にプロパティを指定してください", "Provide a property for hasKey.");
    }
    this.rawKeys.push(props.map((p) => assertName(p)));
  }

  setMembers(names: readonly string[]): void {
    if (this.members.length) throw new InputError(`:${this.name} の oneOf は一度だけ指定してください`, `Specify oneOf only once for :${this.name}.`);
    if (!names.length) throw new InputError("oneOf に個体を指定してください", "Provide at least one individual for oneOf.");
    const valid = names.map((n) => assertName(n));
    if (new Set(valid).size !== valid.length) throw new InputError("oneOf の個体が重複しています", "The individuals in oneOf must be unique.");
    this.members.push(...valid);
  }

  registerMethods(methods: MethodMap): void {
    for (const [key, fn] of Object.entries(methods)) {
      if (RESERVED_METHODS.has(key)) {
        throw new InputError(`概念 :${this.name} の ${key} は個体の予約名です`, `${key} in :${this.name} is a reserved individual name.`);
      }
      if (typeof fn !== "function") {
        throw new InputError(`概念 :${this.name} の ${key} は関数で指定してください`, `${key} in :${this.name} must be a function.`);
      }
      this.methods[key] = fn;
    }
  }

  registerPropertyReader(propName: string): void {
    this.properties.push(propName);
    this.propertyReaders.add(propName);
  }

  isPropertyReader(name: string): boolean {
    return this.propertyReaders.has(name) && !(name in this.methods);
  }

  finalize(schema: SchemaLike): void {
    if (this._finalized) return;

    const normalizedKeys: (readonly string[])[] = [];
    const seenKeySigs = new Set<string>();
    for (const key of this.rawKeys) {
      const unique = [...new Set(key)];
      unique.sort((a, b) => {
        const specA = schema.property(a);
        const specB = schema.property(b);
        const rankA = specA.isObject() || specA.vocabulary ? 0 : 1;
        const rankB = specB.isObject() || specB.vocabulary ? 0 : 1;
        if (rankA !== rankB) return rankA - rankB;
        return a < b ? -1 : a > b ? 1 : 0;
      });
      const sig = JSON.stringify(unique);
      if (!seenKeySigs.has(sig)) {
        seenKeySigs.add(sig);
        normalizedKeys.push(Object.freeze(unique));
      }
    }
    normalizedKeys.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    this._keys = Object.freeze(normalizedKeys);

    if (this.members.length && this.axioms.length) {
      throw new InputError(`:${this.name} に oneOf と equivalentTo は併用できません`, `:${this.name} cannot use both oneOf and equivalentTo.`);
    }
    this._requirements = Object.freeze([...this.axioms, ...this.restrictions]);
    for (const rule of this._requirements) {
      rule.validate(schema);
    }
    this._conditions = Object.freeze([
      ...this.parents.map((p) => new ParentAxiom(p)),
      ...this.axioms,
    ]);
    this.annotationStore.finalize();
    Object.freeze(this.parents);
    Object.freeze(this.axioms);
    Object.freeze(this.restrictions);
    Object.freeze(this.properties);
    Object.freeze(this.methods);
    Object.freeze(this.members);
    this._finalized = true;
    Object.freeze(this);
  }

  satisfied(ctx: ReasoningContext, id: string): boolean {
    return this.axioms.length > 0 && this._conditions.every((c) => c.satisfied(ctx, id));
  }

  deniedConditionFacts(ctx: ReasoningContext, id: string, rule: Axiom): readonly Evidence[] | null {
    if (!this.axioms.includes(rule) || !ctx.disjointFrom(id, this.name)) return null;
    const others = this._conditions.filter((c) => c !== rule);
    if (!others.every((c) => c.satisfied(ctx, id))) return null;
    const excl = ctx.exclusionEvidence(id, this.name);
    if (!excl) return null;
    return [excl, ...others.map((c) => c.evidence(ctx, id))];
  }

  refutation(ctx: ReasoningContext, id: string): Evidence | null {
    if (this.members.length && !this.members.includes(id)) {
      const proofs: Evidence[] = [];
      for (const member of this.members) {
        const diff = ctx.differenceEvidence(id, member);
        if (!diff) break;
        proofs.push(diff);
      }
      if (proofs.length === this.members.length) {
        return new Evidence("reason", id, "not_a", localized(`:${id} は :${this.name} のどの個体とも別個体です。`, `:${id} differs from every individual of :${this.name}.`), proofs);
      }
    }
    for (const rule of this._requirements) {
      const proof = rule.refutation(ctx, id);
      if (proof) {
        return new Evidence("requirement_excluded", id, "not_a", this.name, [proof]);
      }
    }
    return null;
  }

  explainFailure(ctx: ReasoningContext, id: string, lang: string | null = null): readonly string[] {
    const reasons = this._conditions.flatMap((c) => c.explainFailure(ctx, id, lang));
    if (this.members.length > 0) {
      const names = this.members.map((m) => `:${m}`).join(", ");
      reasons.push(english(lang) ? `It is not known whether :${id} is one of ${names}.` : `:${id} が ${names} のどれかだとは分かっていません。`);
    } else if (this.axioms.length === 0) {
      reasons.push(english(lang) ? `:${this.name} has no equivalentTo definition.` : `:${this.name} には equivalentTo による定義がありません。`);
    }
    return reasons;
  }

  toTurtle(schema?: SchemaLike): readonly string[] {
    const lines: string[] = [`:${this.name} a owl:Class .`];
    for (const key of this._keys) {
      const props = key.map((p) => `:${p}`).join(" ");
      lines.push(`:${this.name} owl:hasKey ( ${props} ) .`);
    }
    for (const p of this.parents) {
      lines.push(`:${this.name} rdfs:subClassOf :${p} .`);
    }
    for (const ax of this.restrictions) {
      if (ax.toTurtleExpr) {
        lines.push(`:${this.name} rdfs:subClassOf ${ax.toTurtleExpr(schema)} .`);
      }
    }
    if (this.members.length > 0) {
      const names = this.members.map((m) => `:${m}`).join(" ");
      lines.push(`:${this.name} owl:equivalentClass [ a owl:Class ; owl:oneOf ( ${names} ) ] .`);
      for (const m of this.members) lines.push(`:${m} a owl:NamedIndividual .`);
      if (this.members.length > 1) lines.push(`[ a owl:AllDifferent ; owl:distinctMembers ( ${names} ) ] .`);
    }
    if (this.axioms.length > 0) {
      const parts = this._conditions
        .map((c) => (c.toTurtleExpr ? c.toTurtleExpr(schema) : null))
        .filter((s): s is string => s !== null);
      if (parts.length === this._conditions.length) {
        const expr =
          parts.length === 1
            ? parts[0]!
            : `[ a owl:Class ; owl:intersectionOf ( ${parts.join(" ")} ) ]`;
        lines.push(`:${this.name} owl:equivalentClass ${expr} .`);
      }
    }
    return lines;
  }
}
