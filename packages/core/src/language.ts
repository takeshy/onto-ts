/** Locale is scoped to a single call. Japanese is opt-in. All other locales use English. */
export interface LanguageOptions {
  readonly lang?: string | null;
}

export function english(lang?: string | null): boolean {
  return !/^ja(?:-|$)/i.test(lang ?? "");
}

/** Keep both renderings of generated text outside the public data model.
 * User-supplied values, identifiers and annotations always pass through verbatim. */
export class Localized<T> {
  readonly ja: T;
  readonly en: T;

  constructor(ja: T, en: T) {
    this.ja = ja;
    this.en = en;
    Object.freeze(this);
  }
}

export function localized<T>(ja: T, en: T): Localized<T> {
  return new Localized(ja, en);
}

export class InputError extends TypeError {
  readonly ja: string;

  constructor(ja: string, en: string) {
    super(en);
    this.ja = ja;
  }
}

export function errorText(error: unknown): string | Localized<string> {
  if (error instanceof InputError) return localized(error.ja, error.message);
  return error instanceof Error ? error.message : String(error);
}

/** Prefer the exact label, then the base language, then the untagged label. */
export function displayLabel(meta: { label(lang: string | null): string | undefined }, lang?: string | null): string | undefined {
  const tag = lang || "en";
  return meta.label(tag) ?? (tag.includes("-") ? meta.label(tag.split("-")[0]!) : undefined) ?? meta.label(null);
}
