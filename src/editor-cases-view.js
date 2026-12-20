import { button, el, icon, iconButton, input, select } from "./editor-controls.js";
import {
  conceptLabel, editIndividual, individualFields, readValues, removeIndividual, statusNames, valueLabel,
} from "./editor-cases.js";
import { displayLabel } from "./language.js";

function chooser(label, choices, onSelect) {
  const control = select({ "": label, ...choices }, "");
  control.setAttribute("aria-label", label);
  control.className = "add-choice";
  control.onchange = () => {
    const key = control.value;
    control.value = "";
    if (key) onSelect(key);
  };
  return control;
}

function valueInput(schema, name, value, ids) {
  const spec = schema.property(name);
  let control;
  if (spec.vocabulary || spec.type === "boolean") {
    const options = spec.vocabulary ? Object.fromEntries(
      [...schema.vocabulary(spec.vocabulary).terms].map(([id, term]) => [id, displayLabel(term, "ja") || id])
    ) : { true: "はい", false: "いいえ" };
    control = select({ "": "未入力", ...options }, value ?? "");
  } else {
    control = input(({ integer: "number", date: "date" })[spec.type] || "text", value, false);
    control.placeholder = spec.type === "object" ? "参照先の個体 ID" : "未入力";
    if (spec.type === "object") control.setAttribute("list", ids.id);
  }
  control.setAttribute("aria-label", spec.label || name);
  return control;
}

function editorForm(schema, test, id, apply, remove, cancel) {
  const adding = id === undefined;
  const before = adding ? {} : test.individuals[id];
  const expected = adding ? {} : test.expected?.[id] ?? {};
  const form = el("form", "case-form");
  const title = el("div", "case-form-head");
  title.append(el("h3", "", adding ? "個体を追加" : id + " を編集"), button("キャンセル", "quiet", cancel));
  form.append(title);
  const identifier = input("text", id);
  if (adding) {
    identifier.placeholder = "例　order2";
    identifier.setAttribute("aria-label", "個体 ID");
    const label = el("label", "case-id", "個体 ID");
    label.append(identifier);
    form.append(label);
  }
  const names = Object.fromEntries([...schema.concepts.keys()].map(c => [c, conceptLabel(schema, c)]));
  const properties = Object.fromEntries([...schema.properties].map(([name, spec]) => [name, spec.label || name]));
  const ids = el("datalist", "");
  ids.id = "case-individuals";
  for (const key of Object.keys(test.individuals)) ids.append(new Option(key, key));
  form.append(ids);
  const types = new Set(before.types ?? []);
  const tags = el("div", "case-tags");
  const typeSelect = chooser("＋ 種類を選択", names, name => {
    types.add(name);
    drawTypes();
    suggest();
  });
  function drawTypes() {
    tags.replaceChildren();
    for (const name of types) {
      tags.append(button(names[name] + " ×", "case-tag", () => {
        types.delete(name);
        markDirty();
        drawTypes();
      }, names[name] + " を外す"));
    }
    tags.append(typeSelect);
  }
  drawTypes();
  form.append(tags);
  const fields = el("div", "case-fields");
  const controls = new Map();
  const markDirty = () => { form.dataset.dirty = "yes"; };
  function addField(name) {
    if (controls.has(name)) return;
    const spec = schema.property(name);
    const values = before.values?.[name];
    const row = el("div", "case-field");
    const title = el("div", "case-key", properties[name]);
    if (spec.label) title.append(el("small", "", name));
    const list = el("div", "case-inputs");
    const inputs = new Map();
    const multiple = spec.multiple !== false && !spec.functional;
    function add(value) {
      const pair = el("div", "case-pair");
      const control = valueInput(schema, name, value, ids);
      inputs.set(control, value);
      pair.append(control, button("×", "icon-action", () => {
        markDirty();
        pair.remove();
        inputs.delete(control);
        if (!inputs.size) {
          row.remove();
          controls.delete(name);
        }
      }, properties[name] + " の値を削除"));
      list.append(pair);
    }
    for (const value of Array.isArray(values) && values.length ? values : [Array.isArray(values) ? undefined : values]) add(value);
    if (multiple) title.append(button("＋ 値", "quiet", () => add(), properties[name] + " に値を追加"));
    controls.set(name, () => readValues(schema, name, values,
      [...inputs].map(([control, initial]) => ({ text: control.value, initial }))));
    row.append(title, list);
    fields.append(row);
  }
  const goals = new Map();
  const checks = el("div", "case-fields");
  function addGoal(name, status) {
    if (goals.has(name)) return;
    const row = el("div", "case-field");
    const choice = select({ "": "指定なし", ...statusNames }, status ?? "");
    choice.setAttribute("aria-label", names[name] + " の期待値");
    goals.set(name, choice);
    row.append(el("div", "case-key", names[name]), choice);
    checks.append(row);
  }
  for (const [name, status] of Object.entries(expected)) addGoal(name, status);
  function suggest() {
    const record = { ...before, types: [...types] };
    for (const name of individualFields(schema, record, goals.keys())) addField(name);
  }
  suggest();
  if (adding && schema.properties.size === 1) addField(Object.keys(properties)[0]);
  form.append(el("h4", "", "入力値"), fields, chooser("＋ 入力項目を選択", properties, addField),
    el("h4", "", "期待値"), checks, chooser("＋ 判定する概念を選択", names, name => {
      addGoal(name);
      suggest();
    }));
  if (before.valueSources || before.typeSources) {
    form.append(el("p", "form-note", "変更・削除した値や外した種類の出典は解除されます。"));
  }
  if (before.notTypes || before.notValues || before.closed) {
    form.append(el("p", "form-note", "否定や確定済みの一覧は保持されます。変更には JSON を使えます。"));
  }
  const error = el("p", "form-error");
  error.setAttribute("role", "alert");
  const actions = el("div", "form-actions");
  const run = fn => {
    try { fn(); } catch (e) { error.textContent = e.message; }
  };
  if (!adding) actions.append(button("個体を削除", "remove", () => run(remove)));
  const submit = el("button", "primary", "適用");
  submit.type = "submit";
  actions.append(submit);
  form.append(error, actions);
  form.oninput = markDirty;
  form.onkeydown = event => { if (event.key === "Escape") cancel(); };
  form.onsubmit = event => {
    event.preventDefault();
    run(() => {
      const values = Object.fromEntries([...controls].map(([key, read]) => [key, read()]).filter(([, v]) => v !== undefined));
      const expected = Object.fromEntries([...goals].map(([k, c]) => [k, c.value]).filter(([, v]) => v));
      const name = identifier.value.trim();
      apply(editIndividual(schema, test, name, { types: [...types], values, expected }, adding), name);
    });
  };
  return form;
}

function factDetails(schema, test, id, row) {
  const data = el("div", "case-facts");
  const sources = refs => (refs ?? []).map(key => test.sources?.[key]?.name || key).join("、");
  function line(name, value, refs, missing = false) {
    const entry = el("div", "case-line");
    const key = el("span", "", name);
    if (refs?.length) key.append(el("small", "case-sources", "出典　" + sources(refs)));
    entry.append(key, el("span", missing ? "case-missing" : "case-value", value));
    data.append(entry);
  }
  for (const name of row.types ?? []) {
    if (row.typeSources?.[name]?.length) line(conceptLabel(schema, name), "該当", row.typeSources[name]);
  }
  for (const name of row.notTypes ?? []) line(conceptLabel(schema, name), "非該当", row.notTypeSources?.[name]);
  const label = key => schema.property(key).label || key;
  for (const name of individualFields(schema, row, Object.keys(test.expected?.[id] ?? {}))) {
    const value = row.values?.[name];
    line(label(name), valueLabel(schema, name, value), row.valueSources?.[name], value == null);
  }
  for (const [name, value] of Object.entries(row.notValues ?? {})) {
    line(label(name) + "（除外）", valueLabel(schema, name, value), row.notValueSources?.[name]);
  }
  for (const name of row.closed ?? []) line(label(name), "一覧を確定", row.closedSources?.[name]);
  if (!data.childElementCount) data.append(el("span", "case-missing", "入力項目なし"));
  return data;
}

export function createCaseView(root, history, onChange, onSelect) {
  const past = [], future = [];
  const back = iconButton("undo", "テストデータを元に戻す", () => undo(past, future));
  const forward = iconButton("redo", "テストデータをやり直す", () => undo(future, past));
  history.append(back, forward);
  let state, index = 0, scroll = 0, form;
  const cards = new Map();
  const results = new Map();

  function ready() {
    if (!form?.dataset.dirty) return true;
    const error = form.querySelector(".form-error");
    error.textContent = "編集中の内容を適用するか、キャンセルしてください。";
    error.scrollIntoView({ block: "nearest" });
    return false;
  }
  function reset() {
    past.length = future.length = 0;
    index = scroll = 0;
    form = state = undefined;
    root.scrollTop = 0;
    back.disabled = forward.disabled = true;
  }
  function current() { return { text: state.text, index }; }
  function undo(from, to) {
    if (!from.length || !ready()) return;
    to.push(current());
    const target = from.pop();
    index = target.index;
    onChange(target.text);
  }
  function commit(cases, next = index, id) {
    const text = JSON.stringify(cases.length === 1 && !state.text.trimStart().startsWith("[") ? cases[0] : cases, null, 2);
    if (text !== state.text) {
      past.push(current());
      if (past.length > 50) past.shift();
      future.length = 0;
    }
    index = next;
    onChange(text, id);
    if (id) reveal(cards.get(id));
  }
  function reveal(node) {
    if (!node) return;
    const rect = root.getBoundingClientRect();
    const bounds = node.getBoundingClientRect();
    if (bounds.top < rect.top + 58 || bounds.bottom > rect.bottom) root.scrollTop += bounds.top - rect.top - 60;
  }
  function show(next) {
    if (state && state.text !== next.text && !next.internal) reset();
    state = next;
    if (next.initialIndex !== undefined) index = next.initialIndex;
    index = Math.max(0, Math.min(index, state.cases.length - 1));
    back.disabled = !past.length;
    forward.disabled = !future.length;
    draw();
  }
  function showError(text) {
    reset();
    root.replaceChildren(el("p", "error", text), el("p", "form-note", "JSON で入力内容を確認できます。"));
  }
  function selectCase(next) {
    if (!ready()) return;
    index = next;
    root.scrollTop = 0;
    draw();
    const pos = state.checks.findIndex(check => check.caseNumber === index + 1);
    if (pos !== -1) onSelect(pos);
  }
  function highlight(check, navigate = false) {
    if (!state || !check) return;
    if (navigate && !ready()) return;
    if (navigate && (index !== check.caseNumber - 1 || form)) {
      index = check.caseNumber - 1;
      draw();
    }
    for (const [c, node] of results) node.setAttribute("aria-pressed", String(c === check));
    if (navigate) reveal(cards.get(check.individual));
  }
  function edit(id) {
    const { schema, cases } = state;
    const test = cases[index] ?? { individuals: {} };
    const save = (updated, target) => {
      const all = cases.slice();
      all[index] = updated;
      commit(all, index, target);
    };
    scroll = root.scrollTop;
    form = editorForm(schema, test, id, save, () => save(removeIndividual(schema, test, id)), () => {
      draw();
      root.scrollTop = scroll;
    });
    root.replaceChildren(form);
    root.scrollTop = 0;
    form.querySelector("input,select:not(.add-choice)")?.focus({ preventScroll: true });
  }
  function bar() {
    const { cases } = state;
    const toolbar = el("div", "case-bar");
    if (cases.length) {
      const failures = new Map();
      for (const check of state.checks) {
        if (check.expected && check.actual !== check.expected) {
          failures.set(check.caseNumber, (failures.get(check.caseNumber) ?? 0) + 1);
        }
      }
      const list = select(Object.fromEntries(cases.map((test, i) => {
        const count = Object.keys(test.individuals).length;
        const failed = failures.get(i + 1);
        return [i, "ケース " + (i + 1) + " / " + cases.length + "　" + count + " 個体" + (failed ? " ・ 不一致 " + failed : "")];
      })), index);
      list.setAttribute("aria-label", "テストケース");
      list.onchange = () => selectCase(Number(list.value));
      toolbar.append(list, iconButton("copy", "ケースを複製", () => {
        const copy = cases.slice();
        copy.splice(index + 1, 0, structuredClone(cases[index]));
        commit(copy, index + 1);
      }), iconButton("remove", "ケースを削除", () => {
        const kept = cases.filter((_, i) => i !== index);
        commit(kept, Math.max(0, Math.min(index, kept.length - 1)));
      }));
    }
    toolbar.append(button("＋ ケース", "new-concept", () => commit([...cases, { individuals: {} }], cases.length), "ケースを追加"));
    return toolbar;
  }
  function card(test, id, row, checks) {
    const { schema } = state;
    const box = el("article", "case-card");
    const head = el("div", "case-head");
    const tag = el("div", "case-tags");
    for (const type of row.types ?? []) {
      const pill = el("span", "case-tag", conceptLabel(schema, type));
      pill.title = type;
      tag.append(pill);
    }
    const change = button("編集", "quiet", () => edit(id), id + " を編集");
    change.prepend(icon("edit"));
    head.append(icon("person"), el("strong", "", id), tag, change);
    box.append(head, factDetails(schema, test, id, row));
    if (!checks?.length) {
      box.append(button("＋ 期待値を設定", "no-expected", () => edit(id), id + " の期待値を設定"));
    }
    for (const [check, pos] of checks ?? []) {
      const { concept, expected, actual } = check;
      const name = conceptLabel(schema, concept);
      const match = expected === actual;
      const result = button("", "case-outcome" + (match ? "" : " mismatch"), () => onSelect(pos),
        id + " の " + name + "　期待値 " + statusNames[expected] + "　判定 " + statusNames[actual] + " の根拠を表示");
      const comparison = el("span", "case-comparison");
      comparison.append("期待値", el("span", "case-expect", statusNames[expected]),
        icon("arrow"), "判定", el("span", "badge " + actual, statusNames[actual]),
        el("span", match ? "pass" : "fail", match ? "✓" : "不一致"));
      const label = el("span", "case-concept", name);
      label.title = concept;
      result.append(label, comparison);
      results.set(check, result);
      box.append(result);
    }
    cards.set(id, box);
    return box;
  }
  function draw() {
    form = undefined;
    cards.clear();
    results.clear();
    const test = state.cases[index];
    root.replaceChildren(bar());
    if (test) {
      const byId = new Map();
      state.checks.forEach((check, pos) => {
        if (!check.expected || check.caseNumber !== index + 1) return;
        if (!byId.has(check.individual)) byId.set(check.individual, []);
        byId.get(check.individual).push([check, pos]);
      });
      for (const [id, row] of Object.entries(test.individuals)) root.append(card(test, id, row, byId.get(id)));
      for (const [key, label] of [["same", "同一個体"], ["different", "別個体"]]) {
        for (const pair of test[key] ?? []) root.append(el("p", "form-note", label + "　" + pair.join(" ・ ")));
      }
    }
    if (!test || !Object.keys(test.individuals).length) {
      root.append(el("p", "case-empty", "個体を追加して入力値と期待値を設定できます。"));
    }
    root.append(button("＋ 個体を追加", "add-record", () => edit(), "個体を追加"));
  }
  return { show, showError, ready, reset, highlight, index: () => index };
}
