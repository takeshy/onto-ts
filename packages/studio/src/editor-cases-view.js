import { button, el, icon, iconButton, input, select } from "./editor-controls.js";
import {
  conceptLabel, editIndividual, individualFields, readValues, removeIndividual, statusNamesFor, valueLabel,
} from "./editor-cases.js";
import { displayLabel } from "onto-ts-core/integration";

function strings(lang) {
  return lang === "ja"
    ? {
        yes: "はい",
        no: "いいえ",
        missing: "未入力",
        refPlaceholder: "参照先の個体 ID",
        otherId: "ほかの ID を入力…",
        addInd: "個体を追加",
        editInd: (id) => id + " を編集",
        cancel: "キャンセル",
        idPlaceholder: "例　order2",
        indId: "個体 ID",
        chooseType: "＋ 種類を選択",
        removeType: (n) => n + " を外す",
        removeVal: (n) => n + " の値を削除",
        addVal: "＋ 値",
        addValTitle: (n) => n + " に値を追加",
        unspecified: "指定なし",
        expectedOf: (n) => n + " の期待値",
        inputs: "入力値",
        chooseField: "＋ 入力項目を選択",
        expectations: "期待値",
        chooseConcept: "＋ 判定する概念を選択",
        sourceNote: "変更・削除した値や外した種類の出典は解除されます。",
        keepNote: "否定や確定済みの一覧は保持されます。変更には JSON を使えます。",
        removeInd: "個体を削除",
        apply: "適用",
        sep: "、",
        sourcePrefix: "出典　",
        matched: "該当",
        excluded: "非該当",
        negSuffix: "（除外）",
        closedList: "一覧を確定",
        noInputs: "入力項目なし",
        undoTitle: "テストデータを元に戻す",
        redoTitle: "テストデータをやり直す",
        dirtyError: "編集中の内容を適用するか、キャンセルしてください。",
        jsonHint: "JSON で入力内容を確認できます。",
        caseOption: (i, len, count, failed) =>
          "ケース " + (i + 1) + " / " + len + "　" + count + " 個体" + (failed ? " ・ 不一致 " + failed : ""),
        testCaseLabel: "テストケース",
        copyCase: "ケースを複製",
        deleteCase: "ケースを削除",
        addCase: "＋ ケース",
        addCaseTitle: "ケースを追加",
        edit: "編集",
        setExpectation: "＋ 期待値を設定",
        setExpectationTitle: (id) => id + " の期待値を設定",
        outcomeTitle: (id, name, exp, act) => id + " の " + name + "　期待値 " + exp + "　判定 " + act + " の根拠を表示",
        expected: "期待値",
        actual: "判定",
        mismatch: "不一致",
        sameAs: "同一個体",
        differentFrom: "別個体",
        pairSep: "　",
        pairJoin: " ・ ",
        emptyCase: "個体を追加して入力値と期待値を設定できます。",
        addIndBtn: "＋ 個体を追加",
      }
    : {
        yes: "Yes",
        no: "No",
        missing: "Missing",
        refPlaceholder: "Referenced individual ID",
        otherId: "Type another ID…",
        addInd: "Add individual",
        editInd: (id) => "Edit " + id,
        cancel: "Cancel",
        idPlaceholder: "e.g. order2",
        indId: "Individual ID",
        chooseType: "+ Add type",
        removeType: (n) => "Remove " + n,
        removeVal: (n) => "Remove value for " + n,
        addVal: "+ Value",
        addValTitle: (n) => "Add value for " + n,
        unspecified: "Not set",
        expectedOf: (n) => "Expected status for " + n,
        inputs: "Input values",
        chooseField: "+ Add input field",
        expectations: "Expectations",
        chooseConcept: "+ Add concept to check",
        sourceNote: "Citations on changed or removed values and types will be detached.",
        keepNote: "Negative assertions and closed lists are preserved. Use JSON to edit them.",
        removeInd: "Delete individual",
        apply: "Apply",
        sep: ", ",
        sourcePrefix: "Source: ",
        matched: "Asserted",
        excluded: "Excluded",
        negSuffix: " (excluded)",
        closedList: "Closed list",
        noInputs: "No input fields",
        undoTitle: "Undo test data",
        redoTitle: "Redo test data",
        dirtyError: "Apply or cancel your current edits first.",
        jsonHint: "Switch to JSON to inspect the raw input.",
        caseOption: (i, len, count, failed) =>
          "Case " + (i + 1) + " / " + len + " · " + count + (count === 1 ? " individual" : " individuals") + (failed ? " · " + failed + " mismatch" : ""),
        testCaseLabel: "Test case",
        copyCase: "Duplicate case",
        deleteCase: "Delete case",
        addCase: "+ Case",
        addCaseTitle: "Add case",
        edit: "Edit",
        setExpectation: "+ Set expectation",
        setExpectationTitle: (id) => "Set expectation for " + id,
        outcomeTitle: (id, name, exp, act) => "Show proof for " + id + " / " + name + " (expected " + exp + ", actual " + act + ")",
        expected: "Expected",
        actual: "Actual",
        mismatch: "Mismatch",
        sameAs: "Same as",
        differentFrom: "Different from",
        pairSep: ": ",
        pairJoin: " · ",
        emptyCase: "Add an individual to configure input values and expectations.",
        addIndBtn: "+ Add individual",
      };
}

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

const OTHER = "\0other";

/** A list to pick from wherever the values are known. A reference can also name an individual that is not listed yet. */
function valueInput(schema, name, value, ids, lang, t, typed = false) {
  const spec = schema.property(name);
  let control;
  if (spec.vocabulary || spec.type === "boolean") {
    const options = spec.vocabulary ? Object.fromEntries(
      [...schema.vocabulary(spec.vocabulary).terms].map(([id, term]) => [id, displayLabel(term, lang) || id])
    ) : { true: t.yes, false: t.no };
    control = select({ "": t.missing, ...options }, value ?? "");
  } else if (spec.type === "object" && !typed && (schema.valueChoices(name) ?? ids).length) {
    const members = schema.valueChoices(name);
    const known = [...new Set([...(value === undefined ? [] : [value]), ...(members ?? ids)])];
    control = select({ "": t.missing, ...Object.fromEntries((members?.includes(value) ? members : known).map(id => [id, id])),
      ...(members ? {} : { [OTHER]: t.otherId }) }, value ?? "");
  } else {
    control = input(({ integer: "number", date: "date" })[spec.type] || "text", value, false);
    control.placeholder = spec.type === "object" ? t.refPlaceholder : t.missing;
  }
  control.setAttribute("aria-label", spec.label || name);
  return control;
}

function editorForm(schema, test, id, apply, remove, cancel, lang) {
  const t = strings(lang);
  const statusNames = statusNamesFor(lang);
  const adding = id === undefined;
  const before = adding ? {} : test.individuals[id];
  const expected = adding ? {} : test.expected?.[id] ?? {};
  const form = el("form", "case-form");
  const title = el("div", "case-form-head");
  title.append(el("h3", "", adding ? t.addInd : t.editInd(id)), button(t.cancel, "quiet", cancel));
  form.append(title);
  const identifier = input("text", id);
  if (adding) {
    identifier.placeholder = t.idPlaceholder;
    identifier.setAttribute("aria-label", t.indId);
    const label = el("label", "case-id", t.indId);
    label.append(identifier);
    form.append(label);
  }
  const names = Object.fromEntries([...schema.concepts.keys()].map(c => [c, conceptLabel(schema, c, lang)]));
  const properties = Object.fromEntries([...schema.properties].map(([name, spec]) => [name, spec.label || name]));
  const ids = Object.keys(test.individuals);
  const types = new Set(before.types ?? []);
  const tags = el("div", "case-tags");
  const typeSelect = chooser(t.chooseType, names, name => {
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
      }, t.removeType(names[name])));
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
      let control = valueInput(schema, name, value, ids, lang, t);
      inputs.set(control, value);
      control.addEventListener("change", () => {
        if (control.value !== OTHER) return;
        const text = valueInput(schema, name, undefined, ids, lang, t, true);
        // Keep the order of the values: the text box takes the place of the list.
        const entries = [...inputs].map(([c, v]) => [c === control ? text : c, v]);
        inputs.clear();
        for (const [c, v] of entries) inputs.set(c, v);
        control.replaceWith(text);
        control = text;
        text.focus();
      });
      pair.append(control, button("×", "icon-action", () => {
        markDirty();
        pair.remove();
        inputs.delete(control);
        if (!inputs.size) {
          row.remove();
          controls.delete(name);
        }
      }, t.removeVal(properties[name])));
      list.append(pair);
    }
    for (const value of Array.isArray(values) && values.length ? values : [Array.isArray(values) ? undefined : values]) add(value);
    if (multiple) title.append(button(t.addVal, "quiet", () => add(), t.addValTitle(properties[name])));
    controls.set(name, () => readValues(schema, name, values,
      [...inputs].map(([control, initial]) => ({ text: control.value, initial })), lang));
    row.append(title, list);
    fields.append(row);
  }
  const goals = new Map();
  const checks = el("div", "case-fields");
  function addGoal(name, status) {
    if (goals.has(name)) return;
    const row = el("div", "case-field");
    const choice = select({ "": t.unspecified, ...statusNames }, status ?? "");
    choice.setAttribute("aria-label", t.expectedOf(names[name]));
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
  form.append(el("h4", "", t.inputs), fields, chooser(t.chooseField, properties, addField),
    el("h4", "", t.expectations), checks, chooser(t.chooseConcept, names, name => {
      addGoal(name);
      suggest();
    }));
  if (before.valueSources || before.typeSources) {
    form.append(el("p", "form-note", t.sourceNote));
  }
  if (before.notTypes || before.notValues || before.closed) {
    form.append(el("p", "form-note", t.keepNote));
  }
  const error = el("p", "form-error");
  error.setAttribute("role", "alert");
  const actions = el("div", "form-actions");
  const run = fn => {
    try { fn(); } catch (e) { error.textContent = e.message; }
  };
  if (!adding) actions.append(button(t.removeInd, "remove", () => run(remove)));
  const submit = el("button", "primary", t.apply);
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
      apply(editIndividual(schema, test, name, { types: [...types], values, expected }, adding, lang), name);
    });
  };
  return form;
}

function factDetails(schema, test, id, row, lang, t) {
  const data = el("div", "case-facts");
  const sources = refs => (refs ?? []).map(key => test.sources?.[key]?.name || key).join(t.sep);
  function line(name, value, refs, missing = false) {
    const entry = el("div", "case-line");
    const key = el("span", "", name);
    if (refs?.length) key.append(el("small", "case-sources", t.sourcePrefix + sources(refs)));
    entry.append(key, el("span", missing ? "case-missing" : "case-value", value));
    data.append(entry);
  }
  for (const name of row.types ?? []) {
    if (row.typeSources?.[name]?.length) line(conceptLabel(schema, name, lang), t.matched, row.typeSources[name]);
  }
  for (const name of row.notTypes ?? []) line(conceptLabel(schema, name, lang), t.excluded, row.notTypeSources?.[name]);
  const label = key => schema.property(key).label || key;
  for (const name of individualFields(schema, row, Object.keys(test.expected?.[id] ?? {}))) {
    const value = row.values?.[name];
    line(label(name), valueLabel(schema, name, value, lang), row.valueSources?.[name], value == null);
  }
  for (const [name, value] of Object.entries(row.notValues ?? {})) {
    line(label(name) + t.negSuffix, valueLabel(schema, name, value, lang), row.notValueSources?.[name]);
  }
  for (const name of row.closed ?? []) line(label(name), t.closedList, row.closedSources?.[name]);
  if (!data.childElementCount) data.append(el("span", "case-missing", t.noInputs));
  return data;
}

export function createCaseView(root, history, onChange, onSelect, getLang = () => "en") {
  const past = [], future = [];
  const t0 = strings(getLang());
  const back = iconButton("undo", t0.undoTitle, () => undo(past, future));
  const forward = iconButton("redo", t0.redoTitle, () => undo(future, past));
  history.append(back, forward);
  let state, index = 0, scroll = 0, form;
  const cards = new Map();
  const results = new Map();

  function syncHistoryLabels() {
    const t = strings(getLang());
    back.title = t.undoTitle;
    back.setAttribute("aria-label", t.undoTitle);
    forward.title = t.redoTitle;
    forward.setAttribute("aria-label", t.redoTitle);
  }

  function ready() {
    if (!form?.dataset.dirty) return true;
    const error = form.querySelector(".form-error");
    error.textContent = strings(getLang()).dirtyError;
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
    syncHistoryLabels();
    draw();
  }
  function showError(text) {
    reset();
    root.replaceChildren(el("p", "error", text), el("p", "form-note", strings(getLang()).jsonHint));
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
    const lang = getLang();
    const { schema, cases } = state;
    const test = cases[index] ?? { individuals: {} };
    const save = (updated, target) => {
      const all = cases.slice();
      all[index] = updated;
      commit(all, index, target);
    };
    scroll = root.scrollTop;
    form = editorForm(schema, test, id, save, () => save(removeIndividual(schema, test, id, lang)), () => {
      draw();
      root.scrollTop = scroll;
    }, lang);
    root.replaceChildren(form);
    root.scrollTop = 0;
    form.querySelector("input,select:not(.add-choice)")?.focus({ preventScroll: true });
  }
  function bar(t) {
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
        return [i, t.caseOption(i, cases.length, count, failed)];
      })), index);
      list.setAttribute("aria-label", t.testCaseLabel);
      list.onchange = () => selectCase(Number(list.value));
      toolbar.append(list, iconButton("copy", t.copyCase, () => {
        const copy = cases.slice();
        copy.splice(index + 1, 0, structuredClone(cases[index]));
        commit(copy, index + 1);
      }), iconButton("remove", t.deleteCase, () => {
        const kept = cases.filter((_, i) => i !== index);
        commit(kept, Math.max(0, Math.min(index, kept.length - 1)));
      }));
    }
    toolbar.append(button(t.addCase, "new-concept", () => commit([...cases, { individuals: {} }], cases.length), t.addCaseTitle));
    return toolbar;
  }
  function card(test, id, row, checks, lang, t, statusNames) {
    const { schema } = state;
    const box = el("article", "case-card");
    const head = el("div", "case-head");
    const tag = el("div", "case-tags");
    for (const type of row.types ?? []) {
      const pill = el("span", "case-tag", conceptLabel(schema, type, lang));
      pill.title = type;
      tag.append(pill);
    }
    const change = button(t.edit, "quiet", () => edit(id), t.editInd(id));
    change.prepend(icon("edit"));
    head.append(icon("person"), el("strong", "", id), tag, change);
    box.append(head, factDetails(schema, test, id, row, lang, t));
    if (!checks?.length) {
      box.append(button(t.setExpectation, "no-expected", () => edit(id), t.setExpectationTitle(id)));
    }
    for (const [check, pos] of checks ?? []) {
      const { concept, expected, actual } = check;
      const name = conceptLabel(schema, concept, lang);
      const match = expected === actual;
      const result = button("", "case-outcome" + (match ? "" : " mismatch"), () => onSelect(pos),
        t.outcomeTitle(id, name, statusNames[expected], statusNames[actual]));
      const comparison = el("span", "case-comparison");
      comparison.append(t.expected, el("span", "case-expect", statusNames[expected]),
        icon("arrow"), t.actual, el("span", "badge " + actual, statusNames[actual]),
        el("span", match ? "pass" : "fail", match ? "✓" : t.mismatch));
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
    const lang = getLang();
    const t = strings(lang);
    const statusNames = statusNamesFor(lang);
    form = undefined;
    cards.clear();
    results.clear();
    const test = state.cases[index];
    root.replaceChildren(bar(t));
    if (test) {
      const byId = new Map();
      state.checks.forEach((check, pos) => {
        if (!check.expected || check.caseNumber !== index + 1) return;
        if (!byId.has(check.individual)) byId.set(check.individual, []);
        byId.get(check.individual).push([check, pos]);
      });
      for (const [id, row] of Object.entries(test.individuals)) root.append(card(test, id, row, byId.get(id), lang, t, statusNames));
      for (const [key, label] of [["same", t.sameAs], ["different", t.differentFrom]]) {
        for (const pair of test[key] ?? []) root.append(el("p", "form-note", label + t.pairSep + pair.join(t.pairJoin)));
      }
    }
    if (!test || !Object.keys(test.individuals).length) {
      root.append(el("p", "case-empty", t.emptyCase));
    }
    root.append(button(t.addIndBtn, "add-record", () => edit(), t.addInd));
  }
  return { show, showError, ready, reset, highlight, index: () => index,
    append: tests => commit([...state.cases, ...tests], state.cases.length) };
}
