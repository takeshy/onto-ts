import { formQuestions, type DecisionForm, type FormAnswers } from "./decision-form.ts";
import type { EvidenceJSON } from "./evidence.ts";
import { worldFromFacts } from "./facts-json.ts";
import { displayLabel, english } from "./language.ts";
import type { ConceptReport } from "./report.ts";

/** Classify all requested options in the same world. Keep open questions local to each one. */
export function pageDecisions(form: DecisionForm, answers: FormAnswers) {
  const facts = form.facts(answers);
  const snapshot = worldFromFacts(form.schema, facts).reason();
  const reports = snapshot.report(form.individual, { lang: form.lang, concepts: form.judgements, missing: false }).concepts;
  const results = reports.map(({ concept, label, status }) => ({
    concept, label: label || concept.replace(/([a-z])([A-Z])/g, "$1 $2"), status,
    missing: status === "unknown" ? formQuestions(form, answers, facts, snapshot, [concept]).missing : [],
  }));
  const missing = [...new Set(results.flatMap(r => r.missing))];
  return { snapshot, reports, results, missing };
}

/** Describe only the inputs in the proof. Never infer a result by re-evaluating the rules here. */
export function pageReasons(form: DecisionForm, answers: FormAnswers) {
  const en = english(form.lang);
  const { groups, byKey } = form.layout(answers);
  const owners = new Map(groups.map(g => [g.individual, g.key]));
  owners.set(form.individual, "");
  const paths = new Map<string, string>();
  for (const g of groups) {
    const parent = paths.get(g.parent);
    const index = Number(/\[(\d+)\]$/.exec(g.key)?.[1] ?? 0) + 1;
    paths.set(g.key, (parent ? parent + " / " : "") + g.label + (g.multiple ? " " + index : ""));
  }
  function label(key: string) {
    const f = byKey.get(key);
    const prefix = f?.group && paths.get(f.group);
    return (prefix ? prefix + " / " : "") + (f?.label ?? key);
  }
  function unanswered(keys: readonly string[]) {
    const blank = keys.filter(key => !Object.hasOwn(answers, key)).map(label);
    const check = keys.filter(key => Object.hasOwn(answers, key)).map(label);
    const lines = [];
    if (blank.length) lines.push(en
      ? blank.join(", ") + (blank.length === 1 ? " is unanswered." : " are unanswered.")
      : "「" + blank.join("」「") + "」が未回答です。");
    if (check.length) lines.push(en ? "Check " + check.join(", ") + "." : "「" + check.join("」「") + "」を確認してください。");
    return lines.join(en ? " " : "");
  }
  function explain(report: ConceptReport, missing: readonly string[]) {
    if (report.status === "unknown") return unanswered(missing) ||
      (en ? "The current answers do not settle this decision." : "現在の回答だけでは判定できません。");
    const lines = new Set<string>();
    function visit(node: EvidenceJSON) {
      // Evidence inside a negation may prove a different, excluded option.
      if (node.kind === "complement_of" && typeof node.object === "string") {
        const meta = form.schema.concepts.get(node.object);
        if (meta) {
          const name = displayLabel(meta, form.lang) || meta.name;
          lines.add(en ? `“${name}” does not apply.` : `「${name}」には該当しません。`);
          return;
        }
      }
      const owner = owners.get(node.subject);
      const key = owner ? owner + "/" + node.predicate : node.predicate;
      const field = byKey.get(key);
      if (owner !== undefined && field && Object.hasOwn(answers, key)) {
        const name = label(key);
        const format = (v: unknown) => typeof v === "boolean" ? (v ? (en ? "Yes" : "はい") : (en ? "No" : "いいえ"))
          : typeof v === "number" ? v.toLocaleString(en ? "en" : "ja")
          : field.choices?.find(c => c.value === v)?.label ?? String(v);
        const actual = node.premises.find(p => p.kind === "value" && p.subject === node.subject && p.predicate === node.predicate);
        if (actual && (node.kind === "outside_range" || node.kind === "data_some_values_from")) {
          const met = node.kind !== "outside_range";
          const value = format(actual.object);
          const range = field.type === "integer"
            ? String(node.object).replace(/\d{4,}/g, digits => format(Number(digits))) : String(node.object);
          lines.add(en ? `${name} (${value}) ${met ? "meets" : "does not meet"} the condition “${range}”.`
            : `「${name}」は${value}で、「${range}」の条件を${met ? "満たします" : "満たしません"}。`);
          return;
        }
        if (actual && node.kind === "functional" && typeof node.object === "boolean") {
          const expected = format(node.object), value = format(actual.object);
          lines.add(en ? `${name} requires “${expected}” but the answer is “${value}”.`
            : `「${name}」の条件は「${expected}」ですが、回答は「${value}」です。`);
          return;
        }
        if (node.kind === "value" && !form.schema.property(node.predicate).isObject()) {
          const value = format(node.object);
          lines.add(en ? `${name} is ${value}.` : `「${name}」は「${value}」です。`);
        }
      }
      node.premises.forEach(visit);
    }
    if (report.evidence) visit(report.evidence);
    if (lines.size) return [...lines].join("\n");
    return report.status === "entailed" ? (en ? "The rule is satisfied." : "条件を満たしています。")
      : (en ? "The rule is not satisfied." : "条件を満たしていません。");
  }
  return { explain, unanswered, groups };
}
