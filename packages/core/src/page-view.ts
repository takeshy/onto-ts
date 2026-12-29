/// <reference lib="dom" />
/// <reference lib="dom.asynciterable" />
import type { Citation } from "./citations.ts";
import { tableForm } from "./page-table.ts";
import { decisionGrid } from "./page-table-view.ts";
import { checkerForm } from "./checker.ts";
import { InconsistencyError } from "./conflict.ts";
import type { FormAnswers, FormField } from "./decision-form.ts";
import { pageDecisions, pageReasons } from "./page-decisions.ts";
import type { DecisionDetail, PageData } from "./generate-html.ts";
import { InputError, english } from "./language.ts";
import { ruleGraph } from "./mermaid.ts";
import type { PropertyValue } from "./property.ts";
import { schemaFromJSON } from "./schema-json.ts";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}

function button(text: string, action: () => void, cls = "") {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = action;
  return b;
}

function disclosure(label: string) {
  const box = el("details");
  box.append(el("summary", "", label));
  return box;
}

function icon(path: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(svg.namespaceURI, "path");
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}

/** Reuse the diagram's raw labels. A shared or cyclic reference is expanded just once. */
function tree(graph: ReturnType<typeof ruleGraph>) {
  const nodes = new Map(graph.nodes.map(n => [n.id, n.caption]));
  type Edge = (typeof graph.edges)[number];
  const inputs = new Map<string, { from: string; edge: Edge }[]>();
  function attach(to: string, from: string, edge: Edge) {
    const list = inputs.get(to) ?? [];
    list.push({ from, edge });
    inputs.set(to, list);
  }
  for (const edge of graph.edges) {
    attach(edge.to, edge.from, edge);
    // Either concept may own a disjoint pair, so follow it from both ends.
    if (edge.symmetric) attach(edge.from, edge.to, edge);
  }
  const seen = new Set<string>();
  function branch(id: string, via?: Edge) {
    const part = el("li");
    if (via?.label) part.append(el("small", "", via.label));
    part.append(el("span", "", nodes.get(id)));
    const next = inputs.get(id)?.filter(({ edge }) => edge !== via);
    if (!seen.has(id) && next?.length) {
      seen.add(id);
      const list = el("ul");
      for (const { from, edge } of next) list.append(branch(from, edge));
      part.append(list);
    }
    return part;
  }
  const list = el("ul", "tree");
  list.append(branch(graph.nodes[0]!.id));
  return list;
}

export interface PageOptions {
  preview?: boolean;
  embedded?: boolean;
  onDecision?: () => void;
}

export function mountPage(root: HTMLElement, data: PageData, options: PageOptions = {}) {
  const { embedded, preview } = options;
  const schema = schemaFromJSON(data.definition);
  const { lang, table } = data;
  const concepts = "concepts" in data ? data.concepts : [];
  const policy = table ? tableForm(schema, table, lang) : undefined;
  const form = "concept" in data ? checkerForm(schema, data, concepts) : policy!.form;
  const ja = !english(lang);
  const t = (en: string, jp: string) => ja ? jp : en;
  const statusText = {
    entailed: t("Met", "成立"), refuted: t("Not met", "不成立"), unknown: t("Undetermined", "未確定"),
    decided: t("Decided", "確定"), conflict: t("Conflict", "競合"),
    notApplicable: t("Not applicable", "対象外"), noMatch: t("No match", "一致なし"),
    inconsistent: t("Conflicting answers", "入力に矛盾があります"), invalid: t("Check your input", "入力を確認してください"),
  };
  root.lang = lang;
  root.style.setProperty("--accent", data.theme);
  if (!embedded) {
    const bar = el("header");
    const brand = el("strong", "brand", "onto-ts");
    brand.prepend(icon("M6 16L12 6l6 10ZM6 14a2 2 0 1 0 0 4 2 2 0 1 0 0-4M12 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4M18 14a2 2 0 1 0 0 4 2 2 0 1 0 0-4"));
    bar.append(brand);
    if (data.print) {
      const print = button(t("Print / PDF", "印刷・PDF保存"), () => window.print(), "print");
      print.prepend(icon("M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 12h1"));
      print.disabled = !!preview;
      bar.append(print);
    }
    root.append(bar);
  }
  const heading = el("div", "intro");
  heading.append(el(embedded ? "h2" : "h1", "", data.title));
  const metadata = el("div", "metadata");
  const version = data.ruleVersion ? t("Version ", "規程の版　") + data.ruleVersion : t("Rule ID ", "ルールID　") + data.ruleId;
  const date = data.revisionDate ? t("Revised ", "改定日　") + data.revisionDate : t("Exported ", "出力日　") + data.exportedOn;
  metadata.append(el("span", "", version), el("span", "", date));
  heading.append(metadata);
  if (data.description) heading.append(el("p", "", data.description));
  const panel = el("section", "panel");
  const entry = el("section", "entry");
  const head = el("div", "row");
  const fields = el("div", "fields");
  const result = el("section", "result");
  result.setAttribute("aria-live", "polite");
  const more = el("section", "more");
  function resetAnswers() {
    rows.clear();
    draw(true);
  }
  const reset = button(t("Reset", "リセット"), resetAnswers);
  reset.prepend(icon("M4 10a8 8 0 1 1 1 7M4 4v6h6"));
  head.append(el("h2", "", t("Your details", "入力項目")), reset);
  entry.append(head, fields);
  panel.append(entry, result);
  root.append(heading, panel);
  const grid = data.diagram && table ? decisionGrid(table, schema, t) : undefined;
  if (grid) root.append(grid.section);
  root.append(more);
  if (data.diagram && !table) {
    const details = disclosure(t("How this rule works", "判定条件の図解"));
    for (const concept of concepts) details.append(tree(ruleGraph(schema, { concept, lang })));
    root.append(details);
  }
  if (!embedded) {
    const footer = el("footer", "", t("Answers stay in this browser.", "入力内容はブラウザ内で処理されます。"));
    footer.prepend(icon("M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3"));
    root.append(footer);
  }

  const rows = new Set<string>();
  type Control = HTMLInputElement | HTMLSelectElement;
  const controls = new Map<string, { field: FormField; control: Control; row: HTMLElement }>();
  const show = el("input");
  show.type = "checkbox";
  const toggle = el("label", "toggle", t("Show all fields", "すべての項目を表示"));
  toggle.prepend(show);
  show.onchange = () => render();
  entry.append(toggle);

  function controlFor(field: FormField): Control {
    if (field.choices || (field.type === "boolean" && !field.multiple)) {
      const select = el("select");
      select.multiple = field.multiple;
      if (!select.multiple) select.add(new Option(t("Unanswered", "未回答"), ""));
      const choices = field.choices ?? [{ value: "true", label: t("Yes", "はい") }, { value: "false", label: t("No", "いいえ") }];
      for (const { value, label } of choices) select.add(new Option(label, value));
      return select;
    }
    const input = el("input");
    input.type = field.multiple ? "text" : field.type === "integer" ? "number" : field.type === "date" ? "date" : "text";
    input.placeholder = field.multiple ? t("JSON array", "JSON 配列") :
      field.type === "integer" ? t("Enter an integer", "整数を入力") : t("Enter a value", "値を入力");
    return input;
  }

  function read(control: Control, field: FormField): PropertyValue | undefined {
    const raw = control.value;
    if (!control.validity.valid) throw new Error(field.label + t(" has an invalid value.", " の値が正しくありません。"));
    if (control instanceof HTMLSelectElement && field.multiple) {
      return control.selectedOptions.length ? Array.from(control.selectedOptions, o => o.value) : undefined;
    }
    if (!raw) return undefined;
    if (field.multiple) {
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) throw new Error(t("Enter a JSON array.", "JSON 配列を入力してください。"));
      return list;
    }
    if (field.type === "integer") return Number(raw);
    if (field.type === "boolean") return raw === "true";
    return raw;
  }

  function displayed(field: FormField, groups: typeof form.groups) {
    if (field.property.startsWith("@closed/") && schema.property(field.property.slice(8)).isLiteral()) return false;
    return !field.property.startsWith("@type/") ||
      !groups.some(g => g.key === field.group && g.concept === field.property.slice(6));
  }

  // Validate all inputs in detached controls before replacing the current answers.
  function replace(answers: FormAnswers) {
    form.facts(answers);
    const { groups, byKey } = form.layout(answers);
    const next = new Map<string, Control>();
    for (const [key, value] of Object.entries(answers)) {
      if (value == null) continue;
      const field = byKey.get(key)!;
      if (!displayed(field, groups)) throw new TypeError("Not an editable field: " + key);
      const control = controlFor(field);
      if (field.multiple) {
        const list = Array.isArray(value) ? value : [value];
        if (control instanceof HTMLSelectElement) {
          const selected = new Set(list);
          for (const option of Array.from(control.options)) option.selected = selected.has(option.value);
          if (control.selectedOptions.length !== selected.size) throw new TypeError("Invalid choice for " + key);
        } else control.value = JSON.stringify(list);
      } else {
        control.value = String(value);
        if (read(control, field) !== value) throw new TypeError("Invalid value for " + key);
      }
      next.set(key, control);
    }
    rows.clear();
    for (const group of groups) if (/\[\d+\]$/.test(group.key)) rows.add(group.key);
    draw(true, next);
  }

  // Keep controls alive while typing. Only structural changes rebuild the layout.
  function draw(clear = false, next?: Map<string, Control>) {
    const old = new Map(controls);
    controls.clear();
    fields.replaceChildren();
    if (clear) show.checked = false;
    const layout = form.layout({}, [...rows]);
    const matched = (key: string) => key.replace(/\[\d+\]$/, "");
    function group(parent: HTMLElement, path: string) {
      const repeats = new Map<string, string>();
      for (const g of layout.groups.filter(g => g.parent === path)) {
        const block = el("fieldset");
        const legend = el("legend", "", g.label);
        const base = matched(g.key);
        if (g.multiple) {
          const number = Number(/\[(\d+)\]$/.exec(g.key)?.[1] ?? 0) + 1;
          legend.append(" " + number);
          repeats.set(base, base + "[" + number + "]");
          if (g.key !== base) legend.append(button(t("Remove", "削除"), () => {
            for (const key of rows) if (key === g.key || key.startsWith(g.key + "/")) rows.delete(key);
            draw();
          }));
        }
        block.append(legend);
        group(block, g.key);
        parent.append(block);
      }
      for (const [base, next] of repeats) parent.append(button(t("+ Add row", "＋ 行を追加") + " · " + base.split("/").at(-1),
        () => { rows.add(next); draw(); }, "add"));
      for (const f of layout.fields.filter(f => (f.group ?? "") === path)) {
        if (!displayed(f, layout.groups)) continue;
        const row = el("label", "field", f.label);
        const control = (clear ? next?.get(f.key) : old.get(f.key)?.control) ?? controlFor(f);
        control.name = f.key;
        control.oninput = update;
        controls.set(f.key, { field: f, control, row });
        row.append(control);
        parent.append(row);
      }
    }
    group(fields, "");
    update();
  }

  /** Collect the valid answers and mark every other control. */
  function readAnswers() {
    const answers: Record<string, PropertyValue> = Object.create(null);
    const errors: unknown[] = [];
    for (const [key, { control, field }] of controls) {
      control.removeAttribute("aria-invalid");
      try {
        const value = read(control, field);
        if (value === undefined) continue;
        form.facts({ [key]: value });
        answers[key] = value;
      } catch (error) {
        control.setAttribute("aria-invalid", "true");
        errors.push(error);
      }
    }
    return { answers, errors };
  }

  let decision: DecisionDetail;
  function update() {
    decision = render();
    options.onDecision?.();
  }

  function render(): DecisionDetail {
    const empty = { outcome: null, selected: [], pending: [], conflict: [] };
    const open = new Set(Array.from(root.querySelectorAll("details[open]"), d => d.className));
    more.replaceChildren();
    function add(label: string, name: string) {
      const details = disclosure(label);
      details.className = name;
      details.open = open.has(name);
      more.append(details);
      return details;
    }
    function verdict(status: keyof typeof statusText, message: string, outcome?: string | null) {
      result.dataset.status = status;
      const badge = el("strong", "badge", outcome ?? statusText[status]);
      badge.prepend(icon(status === "entailed" || status === "decided" ? "M4 12l5 5L20 6" : status === "unknown"
        ? "M5 3h14M5 21h14M7 3v5l5 4-5 4v5M17 3v5l-5 4 5 4v5" : "M6 6l12 12M6 18 18 6"));
      result.replaceChildren(el("h2", "", data.label), badge, el("p", "", message));
    }
    function showSources(citations: readonly Citation[]) {
      if (data.citations && citations.length) {
        const sources = add(t("Sources", "出典") + " (" + citations.length + ")", "sources");
        for (const cite of citations) {
          const line = el("p", "", cite.title || cite.id);
          if (cite.resource && /^https?:\/\//i.test(cite.resource)) {
            const link = el("a", "", cite.resource);
            link.href = cite.resource;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            line.append(" ", link);
          } else if (cite.resource) line.append(" ", cite.resource);
          if (cite.revision) line.append(" · " + cite.revision);
          sources.append(line);
        }
      }
    }
    function showMissing(missing: readonly string[], answers: FormAnswers, status: string) {
      const needed = new Set(missing);
      // Without a known question, every open field may still settle the decision.
      const all = status === "unknown" && !missing.some(key => controls.has(key));
      let optional = false;
      for (const [key, { row, control }] of controls) {
        // Clearing a value to retype it must not take the field away.
        const focused = (control.getRootNode() as Document | ShadowRoot).activeElement === control;
        const hide = !form.groups.length && !all && !focused && !needed.has(key) && !Object.hasOwn(answers, key);
        optional ||= hide;
        row.hidden = !show.checked && hide;
      }
      toggle.hidden = !optional;
    }
    try {
      const { answers, errors } = readAnswers();
      if (errors.length) throw errors[0];
      const reasons = pageReasons(form, answers);
      if (policy) {
        const evaluation = policy.evaluate(answers);
        const { decision, conflict, missing } = evaluation;
        const { status, selected, pending, outcome, report } = decision;
        showMissing(missing, answers, status);
        const join = (list: string[]) => list.join(t(", ", "、"));
        const message = status === "unknown"
          ? missing.length ? reasons.unanswered(missing)
            : t("Waiting for a decision on: ", "確認待ちの規則　") + join(pending)
          : status === "conflict" ? t("Different outcomes at the same priority: ", "同じ優先度で結果が異なる規則　") + join(conflict)
          : status === "noMatch" ? t("No row matched the input.", "条件に一致する行がありません。")
          : selected.length ? t("Selected: ", "採用した規則　") + join(selected)
          : t("Outside the scope of this table.", "この決定表の対象に該当しません。");
        verdict(status, message, outcome);
        grid?.update(evaluation);
        if (data.explanation) {
          const details = add(t("Row reasoning", "各行の判定理由"), "reason");
          for (const c of report.concepts) {
            const keys = c.status === "unknown" ? evaluation.missingFor(c.concept) : [];
            details.append(el("strong", "", (c.label ?? c.concept) + " · " + statusText[c.status]),
              el("pre", "", reasons.explain(c, keys)));
          }
        }
        const citations = new Map(report.concepts.flatMap(c => c.citations).map(c => [c.id, c]));
        showSources([...citations.values()]);
        return { status, outcome, missing, selected, pending, conflict };
      }
      const evaluated = pageDecisions(form, answers);
      const { reports, results, missing } = evaluated;
      const unknown = results.some(r => r.status === "unknown");
      showMissing(missing, answers, unknown ? "unknown" : "complete");
      if (results.length > 1) {
        result.dataset.status = "multiple";
        result.replaceChildren(el("h2", "", data.label));
        for (const [i, item] of results.entries()) {
          const card = el("article", "judgement");
          card.dataset.status = item.status;
          card.dataset.concept = item.concept;
          card.append(el("strong", "state", statusText[item.status]), el("h3", "", item.label));
          if (item.status === "unknown") {
            card.append(el("p", "", reasons.explain(reports[i]!, item.missing)));
          } else if (data.explanation) {
            const details = disclosure(t("Reasoning", "判定理由"));
            details.className = "reason-" + item.concept;
            details.open = open.has(details.className);
            details.append(el("p", "", reasons.explain(reports[i]!, item.missing)));
            card.append(details);
          }
          result.append(card);
        }
        const citations = new Map(reports.flatMap(c => c.citations).map(c => [c.id, c]));
        showSources([...citations.values()]);
        return { ...empty, status: "multiple", results, missing };
      }
      const report = reports[0]!;
      const message = report.status === "unknown"
        ? missing.length ? reasons.unanswered(missing)
          : [...controls.keys()].some(key => !Object.hasOwn(answers, key))
            ? t("Fill in the remaining fields.", "残りの項目を入力してください。")
            : t("These answers do not settle the decision.", "現在の情報では判定できません。")
        : report.status === "entailed" ? t("The rule is satisfied.", "条件を満たしています。")
          : t("The rule is not satisfied.", "条件を満たしていません。");
      verdict(report.status, message);
      if (data.explanation) {
        const details = add(t("Reasoning", "判定理由"), "reason");
        details.append(el("pre", "", reasons.explain(report, missing)));
        if (report.status === "refuted") {
          const suggest = button(t("See possible changes", "成立する入力例を見る"), () => {
            const changes = evaluated.snapshot.counterfactuals(form.individual, report.concept, { maxChanges: 1, limit: 3, maxTrials: 200 });
            const list = el("ul");
            for (const { changes: [change] } of changes.candidates) {
              if (!change) continue;
              const group = reasons.groups.find(g => g.individual === change.individual);
              if (!group && change.individual !== form.individual) continue;
              const prefix = group ? group.key + "/" : "";
              const field = controls.get(prefix + change.property)?.field;
              if (!field) continue;
              const diff = change.difference;
              const value = typeof change.suggested === "boolean" ? change.suggested ? t("Yes", "はい") : t("No", "いいえ")
                : field.choices?.find(c => c.value === change.suggested)?.label ?? change.suggested;
              list.append(el("li", "", prefix + field.label + " → " + value +
                (diff === undefined ? "" : " (" + (diff > 0 ? "+" : "") + diff + ")")));
            }
            suggest.replaceWith(list.children.length ? list : el("p", "", changes.truncated
              ? t("No change found within the search limit.", "調べた範囲では変更例が見つかりませんでした。")
              : t("No single change found.", "単一項目の変更例はありません。")));
          });
          result.append(suggest);
        }
      }
      showSources(report.citations);
      return { ...empty, status: report.status, missing: evaluated.missing };
    } catch (error) {
      grid?.update();
      const conflict = error instanceof InconsistencyError;
      const message = conflict ? error.conflicts.map(c => c.toText({ lang })).join("\n")
        : ja && error instanceof InputError ? error.ja : error instanceof Error ? error.message : String(error);
      const status = conflict ? "inconsistent" : "invalid";
      verdict(status, message);
      return { ...empty, status, missing: [] };
    }
  }
  draw(true);
  return {
    get decision() { return decision; },
    get value(): FormAnswers { return { ...readAnswers().answers }; },
    set value(answers: FormAnswers) { replace(answers); },
    reset: resetAnswers,
  };
}
