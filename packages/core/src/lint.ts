import { english, type LanguageOptions } from "./language.ts";
/**
 * スキーマの検査。読み込みは通るが、意図どおりに推論できない可能性が高い箇所を挙げる。
 * LLM が出力したオントロジーを、使う前に見直させる用途を想定している。
 */
import { DataValuesFrom } from "./axioms.ts";
import type { Filler } from "./filler.ts";
import type { Schema } from "./schema.ts";
import type { Axiom } from "./types.ts";

export type LintCode =
  | "unsatisfiable_concept"
  | "unused_property"
  | "uncited_rule"
  | "unused_source"
  | "data_all_needs_functional";

export interface LintIssue {
  readonly level: "error" | "warning";
  readonly code: LintCode;
  /** JSON 形式のスキーマでの場所。 */
  readonly path: string;
  readonly message: string;
}

/** 制約の中で参照されるプロパティ名と概念名を集める。 */
function walk(rule: Filler, props: Set<string>, concepts: Set<string>): void {
  if (typeof rule === "string") {
    concepts.add(rule);
    return;
  }
  const r = rule as Axiom & {
    prop?: string;
    name?: string;
    target?: Filler;
    qualifier?: Filler | null;
    members?: readonly Filler[];
    parts?: readonly Filler[];
  };
  if (r.prop) props.add(r.prop);
  if (r.kind === "parent" && r.name) concepts.add(r.name);
  if (r.target !== undefined) walk(r.target, props, concepts);
  if (r.qualifier) walk(r.qualifier, props, concepts);
  r.members?.forEach((m) => walk(m, props, concepts));
  r.parts?.forEach((p) => walk(p, props, concepts));
}

export function lintSchema(schema: Schema, options: LanguageOptions = {}): readonly LintIssue[] {
  const issues: LintIssue[] = [];
  const usedProps = new Set<string>();
  const usedConcepts = new Set<string>();
  const usedSources = new Set<string>();

  for (const name of schema.unsatisfiableConcepts()) {
    issues.push({
      level: "error",
      code: "unsatisfiable_concept",
      path: `$.concepts.${name}`,
      message: english(options.lang) ? `The conditions for :${name} contradict each other. No individual can belong to this class.` : `:${name} の条件は互いに矛盾していて、属する個体が存在し得ません。`,
    });
  }

  for (const [name, meta] of schema.concepts) {
    const rules = [...meta.restrictions, ...meta.axioms];
    for (const rule of rules) walk(rule, usedProps, usedConcepts);
    for (const id of meta.allSources()) usedSources.add(id);
    const cited = meta.sources.length > 0;
    if (schema.sources.size > 0 && !cited) {
      rules.forEach((rule, i) => {
        if ((meta.ruleSources.get(rule) ?? []).length > 0 || rule.kind === "parent") return;
        const isDefinition = i >= meta.restrictions.length;
        const index = isDefinition ? i - meta.restrictions.length : meta.parents.length + i;
        issues.push({
          level: "warning",
          code: "uncited_rule",
          path: `$.concepts.${name}.${isDefinition ? "equivalentTo" : "subClassOf"}[${index}]`,
          message: english(options.lang) ? `The rule for :${name} has no citations. Add its references to sources.` : `:${name} の規則に出典がありません。根拠の条文などを sources で示してください。`,
        });
      });
    }
    rules.forEach((rule) => {
      if (rule instanceof DataValuesFrom && rule.mode === "all") {
        const spec = schema.properties.get(rule.prop);
        if (spec && !spec.functional && spec.multiple !== false) {
          issues.push({
            level: "warning",
            code: "data_all_needs_functional",
            path: `$.properties.${rule.prop}`,
            message: english(options.lang) ? `The dataAll restriction requires a single value for :${rule.prop}. Set functional to true or use dataSome.` : `:${rule.prop} は値が一つと決まっていないので、dataAll の条件は成り立ちません。functional: true を付けるか dataSome を使ってください。`,
          });
        }
      }
    });
    for (const key of meta.keys) key.forEach((p) => usedProps.add(p));
  }

  for (const [name, spec] of schema.properties) {
    spec.sources.forEach((id) => usedSources.add(id));
    for (const sup of spec.superProperties) usedProps.add(sup);
    if (spec.inverseOf) usedProps.add(spec.inverseOf);
    void name;
  }
  for (const ids of schema.disjointSources.values()) ids.forEach((id) => usedSources.add(id));
  for (const [path, implies] of schema.propertyChains) {
    path.forEach((p) => usedProps.add(p));
    usedProps.add(implies);
  }

  for (const target of schema.calculationTargets) {
    for (const name of [target.property, ...target.fields, ...target.related.flatMap((r) => [r.via, r.property])]) usedProps.add(name);
    target.sources.forEach((id) => usedSources.add(id));
  }
  if (schema.sources.size > 0) schema.calculations.forEach(({ subject, sources = [] }, i) => {
    if (sources.length > 0) return;
    issues.push({
      level: "warning",
      code: "uncited_rule",
      path: `$.calculations[${i}]`,
      message: english(options.lang) ? `The calculation for :${subject} has no citations. Add its references to sources.` : `:${subject} の計算に出典がありません。根拠の条文などを sources で示してください。`,
    });
  });

  for (const [name, spec] of schema.properties) {
    // 下位プロパティがあるもの、domain / range を持つものは、それ自体が推論に使われる。
    const hasSub = [...schema.properties.values()].some((other) => other.superProperties.includes(name));
    if (!usedProps.has(name) && !hasSub && !spec.domain && !spec.range && !spec.inverseOf) {
      issues.push({
        level: "warning",
        code: "unused_property",
        path: `$.properties.${name}`,
        message: english(options.lang) ? `No rule refers to :${name}.` : `:${name} はどの規則からも参照されていません。`,
      });
    }
  }

  for (const id of schema.sources.keys()) {
    if (!usedSources.has(id)) {
      issues.push({
        level: "warning",
        code: "unused_source",
        path: `$.sources.${id}`,
        message: english(options.lang) ? `No rule cites source ${id}.` : `出典 ${id} はどの規則からも参照されていません。`,
      });
    }
  }
  return Object.freeze(issues);
}
