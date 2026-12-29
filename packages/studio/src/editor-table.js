import { el, button, input, select, iconButton } from "./editor-controls.js";
import { renderDecisionReport, ontologyDocument, validateOntology } from "onto-ts-core";
import { policyFor } from "onto-ts-core/integration";

// One draft for each open document. Its schema is rebuilt on every edit and language switch.
const drafts = new WeakMap();

// Studio edits a JSON projection of the schema. The priorities live in the Markdown.
function embeddedTable(schema, original) {
  const checked = original && validateOntology(original);
  const policy = policyFor(schema) ?? (checked?.ok && policyFor(checked.schema));
  return policy ? JSON.parse(policy.json) : undefined;
}

/** The edited or embedded table, and how to compile a table for this document. */
export function tableFor(schema, { original, source }) {
  let previous = embeddedTable(schema, original);
  const table = drafts.get(source) ?? previous;
  // Rows edited in the diagram no longer belong to the table, so leave them alone.
  try { if (previous) policyFor(schema, previous); } catch { previous = undefined; }
  return {
    table,
    compile: next => policyFor(schema, next, previous),
    keep: next => drafts.set(source, next),
    // An exported page checks the table against the row concepts in its schema.
    rules(next) {
      if (!previous) return schema;
      try { return policyFor(schema, next, previous).schema; } catch { return schema; }
    },
  };
}
const ops = { ">=": "gte", ">": "gt", "<": "lt", "<=": "lte" };
function display(value) {
  if (typeof value !== "object") return JSON.stringify(value);
  return Object.entries(value).map(([k,v]) => Object.keys(ops).find(op => ops[op] === k) + v).join(" ");
}
function parse(spec, text) {
  if (!spec.type) throw new TypeError(spec.name + " · " + text);
  if (spec.type === "boolean") return text === "true";
  if (spec.type === "string") return text.startsWith('"') ? JSON.parse(text) : text;
  function scalar(s) {
    if (spec.type === "date") return spec.normalizeOne(s);
    if (!/^-?\d+$/.test(s)) throw new TypeError(spec.name + " · " + s);
    return Number(s);
  }
  if (!/^[<>]/.test(text)) return scalar(text);
  const bounds = {};
  for (const part of text.replace(/([<>]=?)\s+/g, "$1").split(/\s+/)) {
    const match = /^(>=?|<=?)([^<>]+)$/.exec(part);
    if (!match || Object.hasOwn(bounds, ops[match[1]])) throw new TypeError(spec.name + " · " + text);
    bounds[ops[match[1]]] = scalar(match[2]);
  }
  return bounds;
}

export function openTable(schema, cases, lang, download, current, exportPage) {
  const { table: initial, compile, keep } = current;
  const ja = lang === "ja";
  const tr = (en, jp) => ja ? jp : en;
  const dialog = el("dialog", "try-form table-editor");
  const title = tr("Decision table", "決定表");
  dialog.setAttribute("aria-label", title);
  const head = el("div", "try-bar");
  head.append(el("h2", "", title), button("×", "icon-action", () => dialog.close(), tr("Close", "閉じる")));
  const columns = [...schema.properties.values()].filter(s => s.functional && !s.isObject() && s.type !== "term");
  // Keep conditions on properties that were removed or changed. Dropping them would widen a rule.
  const lost = new Set(initial?.rows.flatMap(row => Object.keys(row.when)));
  for (const { name } of columns) lost.delete(name);
  for (const name of lost) columns.push({ name });
  const names = [...schema.concepts.keys()];
  const subject = select(Object.fromEntries(names.map(n => [n,n])), schema.formSubjects()[0] ?? names[0]);
  subject.setAttribute("aria-label", tr("Subject", "対象"));
  const items = cases.flatMap(({ expected, ...facts }, i) =>
    Object.keys(facts.individuals).map(id => ({ label: "#" + (i + 1) + " · " + id, id, facts })));
  const sample = select(Object.fromEntries(items.map((item, i) => [i, item.label])), 0);
  sample.setAttribute("aria-label", tr("Test data", "テストデータ"));
  const pickers = el("div", "try-bar");
  pickers.append(tr("Subject", "対象"), subject, tr("Test data", "テストデータ"), sample);
  const help = el("p", "form-note", tr(
    "Higher priorities win. Empty cells match any value. Use true, 5000 or >=5000 <8000. Only functional data properties are shown. Save JSON to keep outcomes and priorities.",
    "優先度の大きい行から判定します。空欄は条件なし。単一値が保証されたデータ項目に 5000 や >=5000 <8000 と入力できます。結果と優先度は表のJSONに保存されます。"));
  const sheet = el("div", "sheet"), grid = el("table", ""), headers = grid.createTHead().insertRow();
  const labels = [tr("Rule ID", "規則ID"), tr("Priority", "優先度"), ...columns.map(c => c.name),
    tr("Exclude", "対象外"), tr("Outcome", "結果"), tr("Source IDs", "出典ID"), ""];
  for (const label of labels) headers.append(el("th", "", label));
  const tbody = grid.createTBody();
  sheet.append(grid);
  const controls = new Map();
  const result = el("div", "try-outcome");
  result.setAttribute("aria-live", "polite");
  const error = el("p", "form-error");
  error.setAttribute("role", "alert");
  function add(row) {
    const trEl = tbody.insertRow();
    function cell(control) {
      control.setAttribute("aria-label", labels[trEl.cells.length] + " " + trEl.rowIndex);
      trEl.insertCell().append(control);
      return control;
    }
    const id = cell(input("text", row.id));
    const priority = cell(input("number", row.priority));
    const fields = columns.map(s => {
      const raw = Object.hasOwn(row.when, s.name) ? display(row.when[s.name]) : "";
      return cell(s.type === "boolean" ? select({ "": "—", true: tr("Yes", "はい"), false: tr("No", "いいえ") }, raw)
        : input("text", raw, false));
    });
    const excluded = cell(input("checkbox", "", false));
    excluded.checked = row.outcome === null;
    const outcome = cell(input("text", row.outcome, false));
    outcome.disabled = excluded.checked;
    excluded.onchange = () => { outcome.disabled = excluded.checked; };
    const sources = cell(input("text", JSON.stringify(row.sources ?? []), false));
    trEl.insertCell().append(iconButton("remove", tr("Remove row", "行を削除"), () => {
      controls.delete(trEl);
      trEl.remove();
      refresh();
    }));
    controls.set(trEl, () => {
      const when = Object.fromEntries(columns.flatMap((spec, i) => {
        const raw = fields[i].value.trim();
        return raw ? [[spec.name, parse(spec, raw)]] : [];
      }));
      return { id: id.value, priority: priority.valueAsNumber, when, outcome: excluded.checked ? null : outcome.value,
        sources: JSON.parse(sources.value || "[]") };
    });
  }
  function fill(table, edited = true) {
    subject.value = table.subject;
    controls.clear();
    tbody.replaceChildren();
    for (const row of table.rows) add(row);
    refresh(edited);
  }
  const actions = el("div", "try-bar"), exports = el("div", "try-bar");
  const file = input("file", "", false);
  file.hidden = true;
  file.accept = ".json";
  file.onchange = async () => {
    const chosen = file.files[0];
    file.value = "";
    if (!chosen) return;
    try {
      const next = JSON.parse(await chosen.text());
      compile(next);
      fill(next);
    } catch (e) { error.textContent = e.message; }
  };
  actions.append(button(tr("+ Row", "＋ 行を追加"), "quiet", () => {
    add({ id: "Rule" + (controls.size + 1), priority: 10, when: {}, outcome: "" });
    refresh();
  }), file, button(tr("Open table", "表を開く"), "quiet", () => file.click()));
  const issueNames = ja ? { gap: "条件の抜け", duplicate: "条件の重複", unreachable: "到達不能",
    overlap: "条件の重なり", conflict: "結果の競合", truncated: "上限に到達" } : {};
  const status = ja ? { decided: "確定", unknown: "未確定", noMatch: "一致なし", conflict: "競合", notApplicable: "対象外" } : {};
  function refresh(edited = true) {
    error.textContent = "";
    result.replaceChildren();
    exports.replaceChildren();
    for (const row of controls.keys()) row.classList.remove("chosen");
    try {
      const table = { subject: subject.value, rows: [...controls.values()].map(read => read()) };
      const compiled = compile(table);
      if (edited) keep(table);
      const json = JSON.stringify(table, null, 2);
      exports.append(button(tr("Web page", "Webページ"), "accent", () => exportPage(table)),
        button(tr("Save table JSON", "表をJSONで保存"), "quiet", () => download("table.json", json)),
        button(tr("Export ontology", "オントロジーに変換"), "primary", () => {
          const body = tr("Row predicates. Evaluate priorities using the table below.", "各行の条件を定義します。優先度の判定には次の表を使います。") +
            "\n\n```decision-table\n" + json + "\n```";
          download("rules.md", ontologyDocument(compiled.schema, { facts: cases, body }));
        }));
      const { examined, issues } = compiled.diagnose();
      const details = el("details", "");
      details.open = !!issues.length;
      details.append(el("summary", "", tr("Diagnostics · ", "診断　") + examined + tr(" combinations · ", " 通り ・ ") +
        issues.length + tr(" findings", " 件")));
      for (const issue of issues) details.append(el("p", "", [issueNames[issue.code] ?? issue.code, ...issue.rows,
        issue.example && JSON.stringify(issue.example)].filter(Boolean).join(" · ")));
      result.append(details);
      const item = items[sample.value];
      if (!item) return;
      const decision = compiled.evaluate(item.facts, item.id, { lang });
      const { selected, pending } = decision;
      [...controls.keys()].forEach((row, i) => row.classList.toggle("chosen", selected.includes(table.rows[i].id)));
      result.prepend(el("strong", "", [status[decision.status] ?? decision.status, decision.outcome, selected.join(", ")].filter(Boolean).join(" · ")));
      if (pending.length) result.append(el("p", "", tr("Pending ", "未確定の条件　") + pending.join(", ")));
      for (const format of ["markdown", "html"]) exports.append(button(
        tr("Report ", "レポート ") + (format === "html" ? "HTML" : "MD"), "quiet", () =>
          download("decision." + (format === "html" ? "html" : "md"),
            renderDecisionReport(decision.report, { format, lang, decision, facts: item.facts }))));
    } catch (e) { error.textContent = e.message; }
  }
  grid.oninput = subject.onchange = () => refresh();
  sample.onchange = () => refresh(false);
  dialog.append(head, pickers, help, sheet, actions, error, result, exports);
  const shipping = subject.value === "Order" && columns.some(c => c.name === "total" && c.type === "integer");
  fill(initial ?? { subject: subject.value, rows: shipping ? [
    { id: "Free", priority: 10, when: { total: { gte: 5000 } }, outcome: tr("Free shipping", "送料無料") },
    { id: "Standard", priority: 0, when: { total: { lt: 5000 } }, outcome: tr("Standard", "通常送料") },
  ] : [{ id: "Rule1", priority: 10, when: {}, outcome: tr("Default", "原則") }] }, false);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
