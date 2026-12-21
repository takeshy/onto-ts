import { english, Localized, type LanguageOptions } from "./language.ts";

export interface SchemaJSONIssue {
  /** JSON 内の場所。例: "concepts.Asset.subClassOf[1].property" */
  readonly path: string;
  readonly message: string;
}

export interface IssueInput {
  readonly path: string;
  readonly message: string | Localized<string>;
}

export class SchemaJSONError extends Error {
  readonly #ja: readonly SchemaJSONIssue[];
  readonly issues: readonly SchemaJSONIssue[];

  constructor(issues: readonly IssueInput[]) {
    const render = (lang: "en" | "ja") => Object.freeze(issues.map(({ path, message }) => ({
      path, message: message instanceof Localized ? message[lang] : message,
    })));
    const en = render("en");
    super(en.map((i) => `${i.path}: ${i.message}`).join("\n"));
    this.name = "SchemaJSONError";
    this.issues = en;
    this.#ja = render("ja");
  }

  issuesFor(options: LanguageOptions = {}): readonly SchemaJSONIssue[] {
    return english(options.lang) ? this.issues : this.#ja;
  }
}
