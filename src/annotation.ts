import { InputError } from "./language.ts";
export type AnnotationKind = "pref_label" | "alt_label" | "definition";

const LANG_PATTERN = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

export function assertAnnotationText(value: unknown): string {
  if (typeof value !== "string" || !/\S/.test(value)) {
    throw new InputError("メタデータには空でない文字列が必要です", "Metadata must be a nonempty string.");
  }
  return value;
}

export function normalizeLanguage(lang: string | null | undefined): string | null {
  if (lang === null || lang === undefined) return null;
  if (typeof lang !== "string" || !LANG_PATTERN.test(lang)) {
    throw new InputError(`不正な言語タグです: ${String(lang)}`, `Invalid language tag ${String(lang)}.`);
  }
  return lang.toLowerCase();
}

export class Annotation {
  readonly kind: AnnotationKind;
  readonly text: string;
  readonly lang: string | null;

  constructor(kind: AnnotationKind, text: string, lang: string | null = null) {
    this.kind = kind;
    this.text = assertAnnotationText(text);
    this.lang = normalizeLanguage(lang);
    Object.freeze(this);
  }

  equals(other: Annotation): boolean {
    return this.kind === other.kind && this.text === other.text && this.lang === other.lang;
  }
}

export class AnnotationStore {
  private readonly ownerName: string;
  private readonly list: Annotation[] = [];

  constructor(ownerName: string) {
    this.ownerName = ownerName;
  }

  get annotations(): readonly Annotation[] {
    return this.list;
  }

  annotate(kind: AnnotationKind, text: string, lang: string | null = null): void {
    const entry = new Annotation(kind, text, lang);
    if (this.list.some((existing) => existing.equals(entry))) return;

    for (const other of this.list) {
      if (other.lang !== entry.lang) continue;
      if (kind === other.kind && kind !== "alt_label") {
        throw new InputError(`:${this.ownerName} の ${kind} は言語ごとに一つ指定してください`, `Provide only one ${kind} per language for :${this.ownerName}.`);
      }
      if (other.text === entry.text && kind !== "definition" && other.kind !== "definition") {
        throw new InputError(`:${this.ownerName} の優先名と別名が重複しています`, `The preferred and alternative labels overlap for :${this.ownerName}.`);
      }
    }
    this.list.push(entry);
  }

  label(lang: string | null = null): string | undefined {
    return this.localized("pref_label", lang)[0];
  }

  altLabels(lang: string | null = null): readonly string[] {
    return this.localized("alt_label", lang);
  }

  definition(lang: string | null = null): string | undefined {
    return this.localized("definition", lang)[0];
  }

  matchesLabel(text: string, lang: string | null = null): boolean {
    const tag = normalizeLanguage(lang);
    return this.list.some(
      (entry) =>
        entry.kind !== "definition" &&
        entry.text === text &&
        (tag === null || entry.lang === tag),
    );
  }

  finalize(): void {
    Object.freeze(this.list);
    Object.freeze(this);
  }

  private localized(kind: AnnotationKind, lang: string | null): readonly string[] {
    const tag = normalizeLanguage(lang);
    return Object.freeze(
      this.list
        .filter((entry) => entry.kind === kind && entry.lang === tag)
        .map((entry) => entry.text),
    );
  }
}
