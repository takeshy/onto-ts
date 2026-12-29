import { checkerForm, checkFormSubject } from "./checker.ts";
import { policyFor, type DecisionStatus, type DecisionTable } from "./decision-table.ts";
import { chooseConcept, chooseSubject } from "./generate-module.ts";
import { displayLabel, english, type LanguageOptions } from "./language.ts";
import { css, license, runtime, scriptHash, startHTML } from "./page-assets.js";
import { mountShadow } from "./page-element.ts";
import { dateToDay } from "./property.ts";
import { sha256Hex } from "./sha256.ts";
import { schemaToJSON } from "./schema-json.ts";
import type { Schema } from "./schema.ts";
import { casesOf, evaluateOntologySuite } from "./test-suite.ts";

export interface GenerateHTMLOptions extends LanguageOptions {
  /** Defaults to the embedded decision table unless a concept is specified. */
  readonly table?: DecisionTable;
  readonly concept?: string;
  /** Independent judgements sharing one input, in display order. */
  readonly concepts?: readonly string[];
  /** Display metadata for the distributed rules. Defaults to the schema version. */
  readonly ruleVersion?: string;
  /** YYYY-MM-DD. When omitted, show the export date with a distinct label. */
  readonly revisionDate?: string;
  readonly subject?: string;
  readonly title?: string;
  readonly description?: string;
  /** Six-digit CSS hex color, including the leading #. */
  readonly theme?: string;
  readonly explanation?: boolean;
  readonly citations?: boolean;
  readonly diagram?: boolean;
  readonly print?: boolean;
  /** Checked before export. Neither test inputs nor expectations are embedded. */
  readonly tests?: unknown;
}

function target(schema: Schema, options: GenerateHTMLOptions, lang: string) {
  if (options.concepts !== undefined) {
    if (options.concept !== undefined) throw new TypeError("Choose concept or concepts.");
    if (!Array.isArray(options.concepts) || !options.concepts.length || new Set(options.concepts).size !== options.concepts.length) {
      throw new TypeError("Choose one or more distinct concepts.");
    }
  }
  const explicit = options.concepts ?? (options.concept !== undefined ? [options.concept] : undefined);
  if (options.table !== undefined && explicit) throw new TypeError("Choose a table or a concept.");
  const policy = !explicit ? policyFor(schema, options.table) : undefined;
  if (policy) {
    const table: DecisionTable = JSON.parse(policy.json);
    if (options.subject !== undefined && options.subject !== table.subject) {
      throw new TypeError("The decision table requires subject " + table.subject + ".");
    }
    checkFormSubject(policy.schema, table.subject);
    return { rules: policy.schema, table, subject: table.subject, label: lang === "ja" ? "判定結果" : "Decision" };
  }
  const concepts = explicit?.map(name => schema.conceptMeta(name).name) ?? [chooseConcept(schema)];
  const concept = concepts[0]!;
  const subjects = new Set(concepts.map(name => chooseSubject(schema, name, options.subject)));
  if (subjects.size > 1) throw new TypeError(lang === "ja" ? "共通の入力対象を指定してください。" : "Choose a shared input subject.");
  const [subject] = subjects;
  const settings = { concept, concepts, ...(subject ? { subject } : {}) };
  checkerForm(schema, { concept, ...(subject ? { subject } : {}), lang }, concepts);
  const label = concepts.length > 1 ? (lang === "ja" ? "判定結果" : "Decisions")
    : displayLabel(schema.conceptMeta(concept), lang) || concept.replace(/([a-z])([A-Z])/g, "$1 $2");
  return { rules: schema, ...settings, label };
}

function page(schema: Schema, options: GenerateHTMLOptions) {
  const lang = english(options.lang) ? "en" : "ja";
  const { rules, ...settings } = target(schema, options, lang);
  if (options.tests !== undefined) {
    const cases = casesOf(options.tests);
    if (cases.length && evaluateOntologySuite(rules, cases, options).failed) {
      throw new Error(lang === "ja" ? "テストが失敗したため出力できません。" : "Cannot export a page with failing tests.");
    }
  }
  const theme = options.theme ?? "#11685e";
  if (!/^#[0-9a-f]{6}$/i.test(theme)) throw new TypeError("Expected a theme color like #11685e.");
  if (options.revisionDate !== undefined && dateToDay(options.revisionDate) === null) {
    throw new TypeError(lang === "ja" ? "改定日は YYYY-MM-DD 形式で指定してください。" : "Expected a revision date in YYYY-MM-DD format.");
  }
  const definition = schemaToJSON(schema);
  const ruleVersion = options.ruleVersion?.trim() || schema.version;
  const now = new Date();
  const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  return {
    exportedOn: options.revisionDate ? null : today, revisionDate: options.revisionDate,
    ruleVersion, ruleId: sha256Hex(JSON.stringify([definition, settings.table])).slice(0, 10),
    definition, ...settings, theme, lang,
    title: options.title?.trim() || schema.title || settings.label,
    description: options.description ?? schema.comment ?? "",
    explanation: options.explanation ?? true, citations: options.citations ?? true,
    diagram: options.diagram ?? true, print: options.print ?? true,
  };
}

export type PageData = ReturnType<typeof page>;

/** Generate an offline, interactive document for one or more judgements or a decision table. */
export function generateHTML(schema: Schema, options: GenerateHTMLOptions = {}): string {
  const data = page(schema, options);
  const title = data.title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  return `<!doctype html>
<!-- Generated by onto-ts. Do not edit. -->
<html lang="${data.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title}</title>
<style>${css}</style>
</head>
<body>
<main><noscript>${data.lang === "ja" ? "判定には JavaScript が必要です。" : "Enable JavaScript to evaluate these rules."}</noscript></main>
<script type="application/json" id="rules">${json}</script>
<script>${runtime}${startHTML}</script>
<!--
${license}
-->
</body>
</html>
`;
}

/** Payload of the generated component's decision event. No raw answers are included. */
export interface DecisionDetail {
  readonly results?: readonly {
    readonly concept: string;
    readonly label: string;
    readonly status: "entailed" | "refuted" | "unknown";
    readonly missing: readonly string[];
  }[];
  readonly status: DecisionStatus | "multiple" | "entailed" | "refuted" | "invalid" | "inconsistent";
  readonly outcome: string | null;
  readonly missing: readonly string[];
  readonly selected: readonly string[];
  readonly pending: readonly string[];
  readonly conflict: readonly string[];
}

export interface GenerateWebComponentOptions extends Omit<GenerateHTMLOptions, "print"> {
  /** Custom element name, e.g. onto-shipping. */
  readonly element: string;
}

function checkElement(name: string, lang?: string | null) {
  const reserved = ["annotation-xml", "color-profile", "font-face", "font-face-src", "font-face-uri",
    "font-face-format", "font-face-name", "missing-glyph"];
  if (typeof name !== "string" || !/^[a-z][a-z0-9._-]*-[a-z0-9._-]*$/.test(name) || reserved.includes(name)) {
    throw new TypeError(english(lang) ? "Use a valid lowercase custom element name such as onto-shipping."
      : "タグ名には onto-shipping のように半角英小文字で始まりハイフンを含む有効な名前を指定してください。");
  }
}

/** Generate one classic script with its own engine, rules and isolated styles. */
export function generateWebComponent(schema: Schema, options: GenerateWebComponentOptions): string {
  checkElement(options.element, options.lang);
  const data = page(schema, { ...options, print: false });
  // Parse as data rather than a JS literal (in particular, preserve keys like __proto__).
  const json = JSON.stringify(JSON.stringify(data)).replaceAll("<", "\\u003c");
  return `// Generated by onto-ts. Web Component. Do not edit.
${runtime}.defineElement(${JSON.stringify(options.element)}, JSON.parse(${json}), ${JSON.stringify(css)});
/*${license.replaceAll("*/", "* /")}*/
`;
}

/** Preview without executing generated code or registering names in Studio's global registry. */
export function previewHTML(host: unknown, schema: Schema, options: GenerateHTMLOptions = {}, element?: string) {
  if (!(host instanceof HTMLElement)) throw new TypeError("Expected a preview element.");
  if (element !== undefined) checkElement(element, options.lang);
  mountShadow(host, page(schema, options), css, { preview: true, embedded: element !== undefined });
}
