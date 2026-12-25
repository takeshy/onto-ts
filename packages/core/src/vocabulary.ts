import { InputError } from "./language.ts";
import {
  AnnotationStore,
  assertAnnotationText,
  normalizeLanguage,
  type Annotation,
} from "./annotation.ts";
import { assertName } from "./name.ts";

export type TermLinkKind = "broader" | "narrower" | "related" | "exact_match" | "close_match";
export type TermLink = readonly [TermLinkKind, string, string];

export interface TermOptions {
  readonly code?: string | null;
  readonly deprecated?: boolean;
  readonly replacedBy?: string | null;
}

export interface TermBuilder {
  prefLabel(text: string, options?: { readonly lang?: string | null }): void;
  altLabel(text: string, options?: { readonly lang?: string | null }): void;
  definition(text: string, options?: { readonly lang?: string | null }): void;
  broader(name: string): void;
  narrower(name: string): void;
  related(name: string): void;
  exactMatch(scheme: string, name: string): void;
  closeMatch(scheme: string, name: string): void;
}

export interface VocabularyLookup {
  vocabulary(name: string): Vocabulary;
}

export class Term {
  readonly name: string;
  readonly vocabulary: Vocabulary;
  readonly code: string | null;
  readonly deprecated: boolean;

  private readonly successorName: string | null;
  private readonly store: AnnotationStore;
  readonly links: TermLink[] = [];
  readonly broader: Term[] = [];
  readonly narrower: Term[] = [];
  readonly related: Term[] = [];
  exactMatches: Term[] = [];
  readonly closeMatches: Term[] = [];

  constructor(vocabulary: Vocabulary, name: string, options: TermOptions = {}) {
    this.vocabulary = vocabulary;
    this.name = assertName(name);
    this.code = options.code != null ? assertAnnotationText(options.code) : null;
    const deprecated = options.deprecated ?? false;
    if (typeof deprecated !== "boolean") {
      throw new InputError("deprecated は真偽値が必要です", "deprecated must be a boolean.");
    }
    this.deprecated = deprecated;
    if (options.replacedBy != null) {
      if (!deprecated) {
        throw new InputError("replacedBy は非推奨語に指定してください", "Use replacedBy only for deprecated terms.");
      }
      this.successorName = assertName(options.replacedBy);
    } else {
      this.successorName = null;
    }
    this.store = new AnnotationStore(this.name);
  }

  get annotations(): readonly Annotation[] {
    return this.store.annotations;
  }

  annotate(kind: "pref_label" | "alt_label" | "definition", text: string, lang?: string | null): void {
    this.store.annotate(kind, text, lang ?? null);
  }

  label(lang?: string | null): string | undefined {
    return this.store.label(lang ?? null);
  }

  altLabels(lang?: string | null): readonly string[] {
    return this.store.altLabels(lang ?? null);
  }

  definition(lang?: string | null): string | undefined {
    return this.store.definition(lang ?? null);
  }

  matchesLabel(text: string, lang?: string | null): boolean {
    return this.store.matchesLabel(text, lang ?? null);
  }

  get replacedBy(): Term | undefined {
    return this.successorName ? this.vocabulary.get(this.successorName) : undefined;
  }

  get replacement(): Term | undefined {
    return this.vocabulary.replacements.get(this.name);
  }

  get iri(): string {
    return `${this.vocabulary.iri}/${this.name}`;
  }

  ancestors(): readonly Term[] {
    return this.reachable("broader");
  }

  descendants(visit?: (term: Term, parent: Term) => void): readonly Term[] {
    return this.reachable("narrower", visit);
  }

  finalize(): void {
    const above = this.ancestors();
    if (above.includes(this)) {
      throw new InputError(`:${this.name} の上下関係が循環しています`, `Cyclic hierarchy in :${this.name}.`);
    }
    const forbidden = new Set<Term>([...above, ...this.descendants(), this]);
    if (this.related.some((r) => forbidden.has(r))) {
      throw new InputError(`:${this.name} の関連語は自身や上下の語と重複できません`, `A related term of :${this.name} cannot be itself, a broader term or a narrower term.`);
    }

    const reachableExact = this.reachable("exactMatches").filter((t) => t !== this);
    this.exactMatches = reachableExact;
    for (const ex of reachableExact) {
      if (!this.closeMatches.includes(ex)) this.closeMatches.push(ex);
    }

    const dedupeFreeze = <T>(arr: T[]): void => {
      const seen = new Set<T>();
      let write = 0;
      for (const item of arr) {
        if (!seen.has(item)) {
          seen.add(item);
          arr[write++] = item;
        }
      }
      arr.length = write;
      Object.freeze(arr);
    };

    this.store.finalize();
    dedupeFreeze(this.links);
    dedupeFreeze(this.broader);
    dedupeFreeze(this.narrower);
    dedupeFreeze(this.related);
    dedupeFreeze(this.exactMatches);
    dedupeFreeze(this.closeMatches);
    Object.freeze(this);
  }

  private reachable(
    direction: "broader" | "narrower" | "exactMatches",
    visit?: (term: Term, parent: Term) => void,
  ): readonly Term[] {
    const queue: Term[] = [this];
    const seen = new Set<Term>();
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i]!;
      for (const other of cur[direction]) {
        if (seen.has(other)) continue;
        seen.add(other);
        if (visit) visit(other, cur);
        queue.push(other);
      }
    }
    return Object.freeze([...seen]);
  }
}

export class Vocabulary {
  readonly name: string;
  readonly iri: string;
  private _title: string | null = null;
  private _distinct = false;
  private readonly termMap = new Map<string, Term>();
  private readonly codeMap = new Map<string, Term>();
  private _replacements: ReadonlyMap<string, Term> = new Map();

  constructor(prefix: string, name: string) {
    this.name = assertName(name);
    this.iri = `${prefix}vocab/${this.name}`;
  }

  get terms(): ReadonlyMap<string, Term> {
    return this.termMap;
  }

  get replacements(): ReadonlyMap<string, Term> {
    return this._replacements;
  }

  title(): string | null;
  title(value: string): string;
  title(value?: string): string | null {
    if (value === undefined) return this._title;
    this._title = assertAnnotationText(value);
    return this._title;
  }

  /** 非推奨でない語が互いに別のものだという宣言の有無。SKOS だけでは、語の名前が違っても別物とは限らない。 */
  get distinct(): boolean {
    return this._distinct;
  }

  declareDistinct(): void {
    this._distinct = true;
  }

  /** 二つの語が別物だと言えるか。非推奨の語は後継語として比べ、後継語がなければ判断しない。 */
  differ(a: string, b: string): boolean {
    if (!this._distinct) return false;
    const current = (name: string): string | undefined => {
      const term = this.termMap.get(name);
      return term?.deprecated ? this._replacements.get(name)?.name : term?.name;
    };
    const left = current(a), right = current(b);
    return left !== undefined && right !== undefined && left !== right;
  }

  term(name: string, options: TermOptions = {}, setup?: (t: TermBuilder) => void): Term {
    const validName = assertName(name);
    if (this.termMap.has(validName)) {
      throw new InputError(`語の重複: ${validName}`, `Duplicate term ${validName}.`);
    }
    const entry = new Term(this, validName, options);
    if (entry.code !== null) {
      if (this.codeMap.has(entry.code)) {
        throw new InputError(`語彙コードの重複: ${entry.code}`, `Duplicate vocabulary code ${entry.code}.`);
      }
      this.codeMap.set(entry.code, entry);
    }
    if (setup) {
      const builder: TermBuilder = {
        prefLabel: (text, opts) => entry.annotate("pref_label", text, opts?.lang ?? null),
        altLabel: (text, opts) => entry.annotate("alt_label", text, opts?.lang ?? null),
        definition: (text, opts) => entry.annotate("definition", text, opts?.lang ?? null),
        broader: (target) => {
          entry.links.push(Object.freeze(["broader", this.name, assertName(target)] as const));
        },
        narrower: (target) => {
          entry.links.push(Object.freeze(["narrower", this.name, assertName(target)] as const));
        },
        related: (target) => {
          entry.links.push(Object.freeze(["related", this.name, assertName(target)] as const));
        },
        exactMatch: (scheme, target) => {
          entry.links.push(Object.freeze(["exact_match", assertName(scheme), assertName(target)] as const));
        },
        closeMatch: (scheme, target) => {
          entry.links.push(Object.freeze(["close_match", assertName(scheme), assertName(target)] as const));
        },
      };
      setup(builder);
    }
    this.termMap.set(validName, entry);
    return entry;
  }

  get(name: string): Term {
    const entry = this.termMap.get(name);
    if (!entry) throw new InputError(`:${this.name} に未定義の語 :${name}`, `Undefined term :${name} in :${this.name}.`);
    return entry;
  }

  has(name: string): boolean {
    return this.termMap.has(name);
  }

  byCode(code: string): Term | undefined {
    return this.codeMap.get(code);
  }

  lookup(text: string, options: { readonly lang?: string | null } = {}): readonly Term[] {
    const tag = normalizeLanguage(options.lang ?? null);
    return Object.freeze(
      [...this.termMap.values()].filter((entry) => entry.matchesLabel(text, tag)),
    );
  }

  link(schema: VocabularyLookup): void {
    for (const entry of this.termMap.values()) {
      for (const [kind, scheme, targetName] of entry.links) {
        const other = schema.vocabulary(scheme).get(targetName);
        switch (kind) {
          case "broader":
            entry.broader.push(other);
            other.narrower.push(entry);
            break;
          case "narrower":
            other.broader.push(entry);
            entry.narrower.push(other);
            break;
          case "related":
            entry.related.push(other);
            other.related.push(entry);
            break;
          case "exact_match":
          case "close_match":
            if (scheme === this.name) {
              throw new InputError("対応先には別の語彙を指定してください", "Choose a different vocabulary for the mapping target.");
            }
            if (kind === "exact_match") {
              entry.exactMatches.push(other);
              other.exactMatches.push(entry);
            }
            entry.closeMatches.push(other);
            other.closeMatches.push(entry);
            break;
        }
      }
    }
  }

  finalize(): void {
    this._replacements = this.resolveReplacements();
    for (const term of this.termMap.values()) {
      term.finalize();
    }
    if (this._distinct) {
      for (const term of this.termMap.values()) {
        const same = term.exactMatches.find((t) => t.vocabulary === this && this.differ(term.name, t.name));
        if (same) {
          throw new InputError(`distinct の語彙 :${this.name} の :${term.name} と :${same.name} が exactMatch で同じ語になっています`, `Terms :${term.name} and :${same.name} of the distinct vocabulary :${this.name} are linked as exact matches.`);
        }
      }
    }
    Object.freeze(this);
  }

  private resolveReplacements(): ReadonlyMap<string, Term> {
    const resolved = new Map<string, Term>();
    for (const term of this.termMap.values()) {
      if (!term.deprecated) continue;
      const path = new Set<string>();
      let current: Term | undefined = term;
      while (current && current.deprecated && !resolved.has(current.name)) {
        if (path.has(current.name)) {
          throw new InputError(`後継語が循環しています: :${current.name}`, `Cyclic replacement at :${current.name}.`);
        }
        path.add(current.name);
        current = current.replacedBy;
      }
      const target = current && current.deprecated ? resolved.get(current.name) : current;
      if (target) {
        for (const name of path) {
          resolved.set(name, target);
        }
      }
    }
    return resolved;
  }
}
