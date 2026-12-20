export type EditorLang = "en" | "ja";

export function normalizeEditorLang(value: string | null | undefined): EditorLang {
  return value?.toLowerCase().startsWith("ja") ? "ja" : "en";
}

export function statusNamesFor(lang: EditorLang): Readonly<Record<"entailed" | "refuted" | "unknown", string>> {
  return lang === "ja"
    ? { entailed: "成立", refuted: "不成立", unknown: "未確定" }
    : { entailed: "Entailed", refuted: "Refuted", unknown: "Unknown" };
}

export function groupLabelsFor(lang: EditorLang): Readonly<Record<"union" | "intersection" | "not", string>> {
  return lang === "ja"
    ? { union: "いずれかの条件を満たす", intersection: "すべての条件を満たす", not: "この条件を満たさない" }
    : { union: "Matches any condition", intersection: "Matches all conditions", not: "Does not match" };
}

export function sectionLabelsFor(
  lang: EditorLang,
): Readonly<Record<"equivalentTo" | "subClassOf" | "disjointWith" | "properties", string>> {
  return lang === "ja"
    ? { equivalentTo: "条件", subClassOf: "必要条件", disjointWith: "排他関係", properties: "プロパティ" }
    : { equivalentTo: "Conditions", subClassOf: "Required", disjointWith: "Disjoint with", properties: "Properties" };
}

export function typeLabelsFor(
  lang: EditorLang,
): Readonly<Record<"integer" | "date" | "boolean" | "string" | "object", string>> {
  return lang === "ja"
    ? { integer: "整数", date: "日付", boolean: "真偽値", string: "文字列", object: "個体" }
    : { integer: "Integer", date: "Date", boolean: "Boolean", string: "String", object: "Individual" };
}

export function rangeSymbolsFor(lang: EditorLang): Readonly<Record<string, string>> {
  return lang === "ja"
    ? { gt: ">", gte: "≥", lt: "<", lte: "≤", minLength: "文字数 ≥", maxLength: "文字数 ≤", length: "文字数 =" }
    : { gt: ">", gte: "≥", lt: "<", lte: "≤", minLength: "length ≥", maxLength: "length ≤", length: "length =" };
}
