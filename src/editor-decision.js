import { renderDecisionReport } from "./decision-report.js";
import { el, button, input, select, iconButton } from "./editor-controls.js";
import { statusNamesFor } from "./editor-i18n.js";
import { parseValue } from "./editor-cases.js";

const strings = {
  en: {
    title: "Try a decision", subject: "Subject", close: "Close", apply: "Evaluate", undo: "Undo", redo: "Redo",
    empty: "Unanswered", yes: "Yes", no: "No", save: "Save answers", load: "Resume", add: "Add as test",
    emptyForm: "No defined concepts in these rules.", show: "Show all fields", label: "Decision",
    help: "Unanswered fields stay unknown. Check the result before saving it as a test.",
    noMatch: "This session belongs to a different form.", list: "Enter multiple values as a JSON array.",
  },
  ja: {
    title: "判定フォーム", subject: "判定する対象", close: "閉じる", apply: "判定する", undo: "元に戻す", redo: "やり直す",
    empty: "未回答", yes: "はい", no: "いいえ", save: "回答を保存", load: "再開", add: "テストに追加",
    emptyForm: "判定する概念がありません。", show: "すべての項目を表示", label: "判定結果",
    help: "未回答の項目は未確定として扱います。テストに追加する前に判定結果を確認してください。",
    noMatch: "このフォームの回答ではありません。", list: "複数の値は JSON 配列で入力できます。",
  },
};

export function openDecision(schema, lang, download, onAdd) {
  const t = strings[lang], statuses = statusNamesFor(lang);
  const dialog = el("dialog", "try-form");
  dialog.setAttribute("aria-label", t.title);
  const head = el("div", "try-bar");
  head.append(el("h2", "", t.title), button("×", "icon-action", () => dialog.close(), t.close));
  dialog.append(head);
  const subjects = [...new Set([...schema.formSubjects(), ...[...schema.concepts.values()]
    .filter(meta => meta.axioms.length).map(meta => meta.name)])];
  const sessions = new Map();
  function sessionFor(subject) {
    if (!sessions.has(subject)) sessions.set(subject, schema.form(subject, { lang }).session());
    return sessions.get(subject);
  }
  const picker = select(Object.fromEntries(subjects.map(s => [s, schema.form(s, { lang }).label])), subjects[0]);
  picker.setAttribute("aria-label", t.subject);
  const body = el("form", "try-body");
  const error = el("p", "form-error");
  error.setAttribute("role", "alert");
  const showAll = input("checkbox", "", false);
  const label = el("label", "try-all", t.show);
  label.prepend(showAll);
  const history = el("div", "try-bar");
  const back = iconButton("undo", t.undo, () => { extraRows.clear(); session.undo(); draw(); });
  const forward = iconButton("redo", t.redo, () => { extraRows.clear(); session.redo(); draw(); });
  history.append(picker, back, forward);
  const file = input("file", "", false);
  file.hidden = true;
  file.accept = ".json";
  const actions = el("div", "try-bar");
  const save = button(t.save, "quiet", () => download("session.json", JSON.stringify(session, null, 2)));
  const resume = button(t.load, "quiet", () => file.click());
  const add = button(t.add, "accent", () => {
    const { facts, concepts, individual } = session.result;
    const expected = { [individual]: Object.fromEntries(concepts.map(c => [c.concept, c.status])) };
    dialog.close();
    onAdd({ ...facts, expected });
  });
  actions.append(file, save, resume, add);
  const extraRows = new Set();
  let session;
  function draw() {
    session = sessionFor(picker.value);
    const result = session.result;
    const { form, answers } = session;
    body.replaceChildren();
    error.textContent = "";
    save.disabled = add.disabled = resume.disabled = picker.disabled = showAll.disabled = false;
    back.disabled = !session.canUndo;
    forward.disabled = !session.canRedo;
    const controls = new Map();
    let dirty = false;
    const layout = form.layout(answers, [...extraRows]);
    const visible = new Map(result.visible.map(f => [f.key, f]));
    const ja = lang === "ja";
    for (const field of layout.fields) {
      const f = visible.get(field.key) ?? field;
      const added = [...extraRows].some(key => f.key.startsWith(key + "/"));
      if (!showAll.checked && !visible.has(f.key) && (!added || f.property.startsWith("@"))) continue;
      if (f.property.startsWith("@type/") && !visible.has(f.key)) continue;
      const name = f.group ? f.group + " / " + f.label : f.label;
      const row = el("label", "try-field", name);
      const previous = Object.hasOwn(answers, f.key) ? answers[f.key] : undefined;
      let control;
      if (!f.multiple && (f.type === "boolean" || f.choices)) {
        const choices = f.choices ? Object.fromEntries(f.choices.map(c => [c.value, c.label])) : { true: t.yes, false: t.no };
        control = select({ "": t.empty, ...choices }, previous ?? "");
      } else {
        const type = f.multiple ? "text" : f.type === "integer" ? "number" : f.type === "date" ? "date" : "text";
        control = input(type, Array.isArray(previous) ? JSON.stringify(previous) : previous, false);
        control.placeholder = f.multiple ? t.list : t.empty;
      }
      control.setAttribute("aria-label", name);
      controls.set(f, control);
      row.append(control);
      body.append(row);
    }
    const repeats = new Map();
    for (const group of layout.groups) if (group.multiple) {
      const base = group.key.replace(/\[\d+\]$/, "");
      repeats.set(base, group);
      if (group.key !== base || Object.hasOwn(result.facts.individuals, group.individual)) body.append(button((ja ? "削除 " : "Remove ") + group.key, "quiet", () => submit(group.key)));
    }
    for (const [base, group] of repeats) {
      body.append(button("＋ " + base, "quiet", () => {
        const index = Number(/\[(\d+)\]$/.exec(group.key)?.[1] ?? 0) + 1;
        submit(null, base + "[" + index + "]");
      }));
    }
    const evaluate = el("button", "primary", t.apply);
    evaluate.type = "submit";
    body.append(evaluate, error);
    body.oninput = () => {
      dirty = true;
      save.disabled = add.disabled = resume.disabled = picker.disabled = showAll.disabled = true;
      back.disabled = forward.disabled = true;
      outcome.hidden = true;
    };
    body.onsubmit = event => { event.preventDefault(); submit(); };
    function submit(remove, extra) {
      try {
        const next = { ...answers };
        for (const [field, control] of controls) {
          if (remove && field.key.startsWith(remove + "/")) continue;
          const raw = control.value;
          if (raw === "" && answers[field.key] === "") continue;
          if (raw === "") delete next[field.key];
          else if (field.property.startsWith("@")) next[field.key] = raw === "true";
          else next[field.key] = field.multiple && raw.trim().startsWith("[")
            ? JSON.parse(raw) : parseValue(schema, field.property, raw, lang);
        }
        if (remove) {
          for (const key of Object.keys(next)) if (key.startsWith(remove + "/")) delete next[key];
          for (const key of extraRows) if (key === remove || key.startsWith(remove + "/")) extraRows.delete(key);
        }
        if (dirty || remove) session.replace(next);
        if (extra) extraRows.add(extra);
        if (!remove && !extra) extraRows.clear();
        draw();
      } catch (e) { error.textContent = e.message; }
    };
    const outcome = el("div", "try-outcome");
    outcome.append(el("h3", "", t.label));
    for (const c of result.concepts) {
      const detail = el("details", "");
      const title = el("summary", "", c.label || c.concept);
      title.append(el("span", "badge " + c.status, statuses[c.status]));
      detail.append(title, el("p", "", c.explanation));
      for (const cite of c.citations) detail.append(el("p", "source-ref", cite.title || cite.id));
      outcome.append(detail);
    }
    for (const format of ["markdown", "html"]) outcome.append(button(
      (ja ? "レポート " : "Report ") + (format === "html" ? "HTML" : "MD"), "quiet", () =>
        download("decision." + (format === "html" ? "html" : "md"), renderDecisionReport(result, { format, lang }))));
    body.append(outcome);
    label.hidden = layout.fields.every(f => visible.has(f.key) || f.property.startsWith("@type/"));
  }
  picker.onchange = () => { extraRows.clear(); draw(); };
  showAll.onchange = draw;
  file.onchange = async () => {
    const chosen = file.files[0];
    file.value = "";
    if (!chosen) return;
    try {
      const data = JSON.parse(await chosen.text());
      if (!subjects.includes(data.concept)) throw new Error(t.noMatch);
      const restored = schema.form(data.concept, { lang }).resume(data);
      extraRows.clear();
      sessions.set(data.concept, restored);
      picker.value = data.concept;
      draw();
    } catch (e) { error.textContent = e.message; }
  };
  if (subjects.length) {
    dialog.append(history, label, body, el("p", "form-note", t.help), actions);
    draw();
  } else dialog.append(el("p", "form-note", t.emptyForm));
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
}

export function appendCoverage(output, lang, coverage, comparison, checks, onSelect) {
  const ja = lang === "ja";
  const labels = statusNamesFor(lang);
  const { conditions, mcdc } = coverage;
  if (mcdc.total) {
    const more = el("details", "coverage-info");
    more.append(el("summary", "", (ja ? "条件網羅 " : "Condition coverage ") +
      conditions.covered + " / " + conditions.total + "　 ·　MC/DC " + mcdc.covered + " / " + mcdc.total));
    for (const [key, pair] of Object.entries(mcdc.witnesses)) {
      more.append(el("p", "", key + "　" + pair.map(p => "#" + p.caseNumber + " " + p.individual).join(" ↔ ")));
    }
    for (const key of mcdc.untested) more.append(el("p", "", key + (ja ? "　比較ペアなし" : " · No independent pair")));
    output.append(more);
  }
  if (!comparison) return;
  const changes = el("details", "impact-info");
  const errors = comparison.before.errors.filter(e => e.code !== "no_expectations");
  changes.open = comparison.changed + comparison.uncomparable + comparison.basisChanges > 0 || errors.length > 0;
  changes.append(el("summary", "", ja
    ? "読込時のルールと比較　変更 " + comparison.changed + " 件 ・ 新たな不一致 " + comparison.regressions + " 件 ・ 根拠変更 " + comparison.basisChanges + " 件 ・ 比較不能 " + comparison.uncomparable + " 件"
    : "Compared with original rules · " + comparison.changed + " changed · " + comparison.regressions + " new failures · " + comparison.basisChanges + " basis changes · " + comparison.uncomparable + " unavailable"));
  for (const c of comparison.comparisons.filter(c => c.changed || c.basisChanged || !c.comparable)) {
    const row = el("button", "impact-row" + (c.regression ? " fail" : c.fixed ? " pass" : ""));
    row.append(el("span", "", "#" + c.caseNumber + " " + c.individual + " · " + c.concept),
      el("strong", "", (labels[c.before] ?? "—") + " → " + (labels[c.after] ?? "—") + (c.basisChanged ? (ja ? " ・ 根拠変更" : " · Basis changed") : "")));
    const pos = checks.findIndex(check => check.individual === c.individual && check.caseNumber === c.caseNumber && check.concept === c.concept);
    row.disabled = pos < 0;
    row.onclick = () => onSelect(pos);
    changes.append(row);
  }
  for (const err of errors) changes.append(el("p", "warning", "#" + err.caseNumber + " " + err.message));
  output.append(changes);
}
