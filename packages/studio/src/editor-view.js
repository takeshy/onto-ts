import {
  describeRule, diagramModel, editDiagram, groupLabelsFor, readRule, removeMember, removeRule, renameMember, sectionLabelsFor,
  typeLabelsFor, valueChoices,
} from "./editor-model.js";

import { el, button, icon, iconButton, select, field, input } from "./editor-controls.js";

function strings(lang) {
  return lang === "ja"
    ? {
        minLen: "文字数 ≥",
        exactLen: "文字数 =",
        maxLen: "文字数 ≤",
        gte: "≥ 以上",
        gt: "> より大きい",
        lte: "≤ 以下",
        lt: "< 未満",
        lower: "下限",
        upper: "上限",
        noBound: (l) => l + "なし",
        boundValue: (l) => l + "の値",
        ops: {
          some: "いずれかが該当",
          all: "すべてが該当",
          allNot: "すべてが非該当",
          hasValueObj: "指定の個体を含む",
          min: "最小件数",
          max: "最大件数",
          exact: "件数が一致",
          dataSome: "範囲に入る値がある",
          dataAll: "すべての値が範囲内",
          hasValueData: "値が一致",
        },
        disjoint: "排他関係",
        propCondition: "プロパティの条件",
        parentConcept: "親概念",
        conceptMembership: "概念への所属",
        conditionKind: "条件の種類",
        concept1: "概念 1",
        concept2: "概念 2",
        targetConcept: "参照する概念",
        property: "プロパティ",
        operator: "判定方法",
        compareValue: "比較する値",
        includeNarrower: "下位語を含む",
        count: "件数",
        nestedHint: "参照先の条件は下の枝で編集できます。",
        unspecified: "指定なし",
        defineNew: "新しく定義",
        propId: "プロパティ ID",
        displayLabel: "表示名",
        type: "型",
        range: "参照先",
        functional: "単一の値に制限する（functional）",
        sharedPropNote: "このプロパティを使う全概念に反映されます。",
        conceptId: "概念 ID",
        comment: "コメント",
        definition: "説明",
        dirtyError: "編集中の内容を適用するか、キャンセルしてください。",
        deleteBtn: "削除",
        applyBtn: "適用",
        cancelBtn: "キャンセル",
        editName: (n) => n + " を編集",
        addConceptTitle: "概念を追加",
        dupConcept: "同じ ID の概念があります。",
        dupProp: "同じ ID のプロパティがあります。",
        conditionLabel: "条件",
        editTitle: (l) => l + "を編集",
        addTitle: (l) => l + "を追加",
        addTo: (n) => n + " に追加",
        addSection: "追加先",
        singleValue: "単一値",
        showTarget: (n) => n + " を表示",
        addToGroup: "グループに条件を追加",
        addRuleBtn: "＋ 追加",
        addRuleTitle: (n) => n + " に条件やプロパティを追加",
        emptyConcept: "条件やプロパティを追加できます。",
        oneOf: "次のどれか（列挙）",
        memberId: "個体 ID",
        addMember: (n) => n + " の列挙に追加",
        renameNote: "ID を変えると、条件とテストデータの同じ個体も変わります。",
        dupMember: "同じ ID が列挙にあります。",
        allConcepts: (n) => "すべての概念 (" + n + ")",
        filterLabel: "概念を絞り込む",
        expandAll: "すべて展開",
        collapseAll: "すべて折りたたむ",
        newConceptBtn: "＋ 概念",
        overview: "全体図",
        overviewTitle: "すべての規則のつながりを図で見る",
        back: "← 戻る",
        backTo: (n) => (n || "すべての概念") + " に戻る",
        fixInJson: "ルール定義で修正",
      }
    : {
        minLen: "length ≥",
        exactLen: "length =",
        maxLen: "length ≤",
        gte: "≥ at least",
        gt: "> greater than",
        lte: "≤ at most",
        lt: "< less than",
        lower: "Lower bound",
        upper: "Upper bound",
        noBound: (l) => "No " + l.toLowerCase(),
        boundValue: (l) => l + " value",
        ops: {
          some: "Some value matches",
          all: "All values match",
          allNot: "No value matches",
          hasValueObj: "Includes individual",
          min: "Min count",
          max: "Max count",
          exact: "Exact count",
          dataSome: "Some value in range",
          dataAll: "All values in range",
          hasValueData: "Equals value",
        },
        disjoint: "Disjoint with",
        propCondition: "Property condition",
        parentConcept: "Parent concept",
        conceptMembership: "Concept membership",
        conditionKind: "Condition type",
        concept1: "Concept 1",
        concept2: "Concept 2",
        targetConcept: "Target concept",
        property: "Property",
        operator: "Operator",
        compareValue: "Value",
        includeNarrower: "Include narrower terms",
        count: "Count",
        nestedHint: "Edit nested filler conditions in the child branch below.",
        unspecified: "Not set",
        defineNew: "Define new",
        propId: "Property ID",
        displayLabel: "Label",
        type: "Type",
        range: "Range",
        functional: "Single value only (functional)",
        sharedPropNote: "Changes apply to every concept that uses this property.",
        conceptId: "Concept ID",
        comment: "Comment",
        definition: "Definition",
        dirtyError: "Apply or cancel your current edits first.",
        deleteBtn: "Delete",
        applyBtn: "Apply",
        cancelBtn: "Cancel",
        editName: (n) => "Edit " + n,
        addConceptTitle: "Add concept",
        dupConcept: "A concept with this ID already exists.",
        dupProp: "A property with this ID already exists.",
        conditionLabel: "Condition",
        editTitle: (l) => "Edit " + l,
        addTitle: (l) => "Add " + l,
        addTo: (n) => "Add to " + n,
        addSection: "Section",
        singleValue: "Single",
        showTarget: (n) => "Focus " + n,
        addToGroup: "Add condition to group",
        addRuleBtn: "+ Add",
        addRuleTitle: (n) => "Add condition or property to " + n,
        emptyConcept: "You can add conditions or properties here.",
        oneOf: "One of",
        memberId: "Individual ID",
        addMember: (n) => "Add to the list of " + n,
        renameNote: "A new ID also applies to conditions and test data that name this individual.",
        dupMember: "This ID is already in the list.",
        allConcepts: (n) => "All concepts (" + n + ")",
        filterLabel: "Filter concepts",
        expandAll: "Expand all",
        collapseAll: "Collapse all",
        newConceptBtn: "+ Concept",
        overview: "Overview",
        overviewTitle: "See how all the rules connect",
        back: "← Back",
        backTo: (n) => "Back to " + (n || "all concepts"),
        fixInJson: "Fix in Rules JSON",
      };
}

function checkbox(parent, label, key, checked) {
  const box = input("checkbox", "yes", false);
  box.checked = Boolean(checked);
  const row = el("label", "check wide");
  box.name = key;
  row.append(box, label);
  parent.append(row);
}

function rangeFields(parent, type, range, t) {
  const length = type === "string";
  const choices = length ? [{ minLength: t.minLen, length: t.exactLen }, { maxLength: t.maxLen }]
    : [{ gte: t.gte, gt: t.gt }, { lte: t.lte, lt: t.lt }];
  const rows = ["lower", "upper"].map((key, i) => {
    const label = i ? t.upper : t.lower;
    const ops = choices[i];
    const current = Object.keys(ops).find(k => range?.[k] !== undefined);
    const initial = current ?? (!range && !i ? Object.keys(ops)[0] : "");
    const comparison = field(parent, label, key, select({ "": t.noBound(label), ...ops }, initial));
    const value = field(parent, t.boundValue(label), key + "Value", input(type === "date" ? "date" : "number", range?.[current]));
    if (length) value.min = "0";
    return { comparison, value };
  });
  function update() {
    rows[1].comparison.disabled = rows[0].comparison.value === "length";
    for (const { comparison, value } of rows) value.disabled = comparison.disabled || !comparison.value;
  }
  for (const { comparison } of rows) comparison.onchange = update;
  update();
}

function optionsFor(spec, nested, t) {
  const kind = spec.vocabulary ? "term" : spec.type || "object";
  const ops = {};
  if (kind === "object") {
    Object.assign(ops, { some: t.ops.some, all: t.ops.all });
    if (!nested) Object.assign(ops, { allNot: t.ops.allNot, hasValue: t.ops.hasValueObj });
    Object.assign(ops, { min: t.ops.min, max: t.ops.max, exact: t.ops.exact });
  } else {
    if (["integer", "string", "date"].includes(kind)) {
      Object.assign(ops, { dataSome: t.ops.dataSome, dataAll: t.ops.dataAll });
    }
    Object.assign(ops, { hasValue: t.ops.hasValueData, dataMin: t.ops.min, dataMax: t.ops.max, dataExact: t.ops.exact });
  }
  return ops;
}

function ruleFields(parent, model, names, section, old, lang, t) {
  const groupLabels = groupLabelsFor(lang);
  const propChoices = Object.create(null);
  const nested = typeof old?.isA === "object";
  for (const [name, prop] of Object.entries(model.properties ?? {})) {
    if (nested && (prop.type && prop.type !== "object" || prop.vocabulary)) continue;
    propChoices[name] = prop.label || name;
  }
  const group = old && typeof old === "object" && "of" in old;
  const isParent = section === "subClassOf";
  const kind = section === "disjointWith" ? "disjoint" : isParent ? "parent" : "reference";
  let choices = {};
  if (section === "disjointWith") choices = { disjoint: t.disjoint };
  else if (group) {
    choices = old.op === "not" ? { not: groupLabels.not } : { union: groupLabels.union, intersection: groupLabels.intersection };
  } else {
    if (Object.keys(propChoices).length) choices.field = t.propCondition;
    if (!nested && !old?.sources) choices[kind] = isParent ? t.parentConcept : t.conceptMembership;
    if (old?.parent) choices.parent = t.parentConcept;
    if (!old) Object.assign(choices, groupLabels);
  }
  const initial = group ? old.op : old?.property ? "field" : old ? kind : undefined;
  const mode = field(parent, t.conditionKind, "mode", select(choices, initial), true);
  const body = el("div", "form-grid wide");
  parent.append(body);
  function draw() {
    body.replaceChildren();
    if (mode.value !== "field") {
      const op = input("hidden", mode.value, false);
      op.name = "op";
      body.append(op);
      if (group && (old.op !== "not" || typeof old.of !== "string")) return;
      const pair = ["union", "intersection"].includes(mode.value);
      const target = typeof old === "string" ? old : old?.concept ?? old?.parent ?? old?.of;
      field(body, pair ? t.concept1 : t.targetConcept, "target", select(names, target), !pair);
      if (pair) field(body, t.concept2, "second", select(names, Object.keys(names)[1]));
      return;
    }
    const prop = field(body, t.property, "property", select(propChoices, old?.property));
    const comparison = el("div", "comparison");
    const params = el("div", "form-grid wide");
    body.append(comparison, params);
    function drawProperty() {
      const spec = model.properties[prop.value];
      const original = prop.value === old?.property ? old : null;
      const options = optionsFor(spec, nested, t);
      const current = original?.notA ? "allNot" : original?.op;
      comparison.replaceChildren();
      const op = field(comparison, t.operator, "op", select(options, current));
      function drawValues() {
        params.replaceChildren();
        const operation = op.value;
        if (operation === "dataSome" || operation === "dataAll") rangeFields(params, spec.type, original?.range, t);
        if (operation === "hasValue") {
          let control;
          if (spec.vocabulary) {
            const terms = model.vocabularies[spec.vocabulary].terms;
            control = select(Object.fromEntries(Object.entries(terms).map(([k, term]) => [k, term.label || k])), original?.value);
          } else if (spec.type === "boolean") control = select({ true: "true", false: "false" }, original?.value);
          else if (valueChoices(model, prop.value, lang)) {
            const list = valueChoices(model, prop.value, lang);
            const known = original?.value && !list.includes(original.value) ? [original.value, ...list] : list;
            control = select(Object.fromEntries(known.map(id => [id, id])), original?.value);
          } else control = input(({ integer: "number", date: "date" })[spec.type] || "text", original?.value, spec.type !== "string");
          field(params, t.compareValue, "value", control, true);
          if (spec.vocabulary) checkbox(params, t.includeNarrower, "includeNarrower", original?.includeNarrower);
        }
        const count = /min|max|exact/i.test(operation);
        if (count) field(params, t.count, "count", input("number", original?.count ?? 1)).min = "0";
        if (!spec.vocabulary && (!spec.type || spec.type === "object") && operation !== "hasValue") {
          if (nested) params.append(el("p", "wide", t.nestedHint));
          else field(params, t.targetConcept, "target", select(count ? { "": t.unspecified, ...names } : names,
            original?.isA ?? original?.notA), !count);
        }
      }
      op.onchange = drawValues;
      drawValues();
    }
    prop.onchange = drawProperty;
    drawProperty();
  }
  mode.onchange = draw;
  draw();
}

function propertyFields(parent, model, names, owner, existing, lang, t) {
  const typeLabels = typeLabelsFor(lang);
  const unlinked = Object.entries(model.properties ?? {}).filter(([k]) => !model.concepts[owner].properties?.includes(k));
  let name;
  if (!existing) {
    name = field(parent, t.property, "existing", select({
      "": t.defineNew, ...Object.fromEntries(unlinked.map(([k, p]) => [k, p.label || k])),
    }), true);
  }
  const details = el("div", "form-grid wide");
  parent.append(details);
  function draw() {
    details.replaceChildren();
    if (name?.value) return;
    const prop = existing ? model.properties[existing] : undefined;
    if (!existing) field(details, t.propId, "id", input("text"));
    field(details, t.displayLabel, "label", input("text", prop?.label, false));
    const type = field(details, t.type, "type", select(prop?.vocabulary ? { term: prop.vocabulary } : typeLabels,
      prop?.vocabulary ? "term" : prop?.type || (existing ? "object" : "integer")));
    type.disabled = Boolean(existing);
    const target = field(details, t.range, "range", select({ "": t.unspecified, ...names }, prop?.range));
    type.onchange = () => { target.disabled = type.value !== "object"; };
    type.onchange();
    checkbox(details, t.functional, "functional", !existing || prop?.functional);
    if (existing) details.append(el("p", "wide", t.sharedPropNote));
  }
  if (name) name.onchange = draw;
  draw();
}

function metadataFields(parent, concept, t) {
  if (!concept) field(parent, t.conceptId, "id", input("text"));
  field(parent, t.displayLabel, "label", input("text", concept?.label, false), Boolean(concept));
  for (const [key, title] of [["comment", t.comment], ["definition", t.definition]]) {
    const note = el("textarea", "");
    note.rows = 2;
    note.value = concept?.[key] ?? "";
    field(parent, title, key, note, true);
  }
}

/** Render the schema as a tree. Only validated edits escape this view. */
export function createDiagram(root, onChange, showJSON, getLang = () => "en", { renameFacts = () => {}, openOverview } = {}) {
  let model, names, active = "", current, form, trigger, expanded, dirty = false;
  // Views left behind, latest last, for the Back button.
  const trail = [];
  const past = [], future = [];
  const undo = document.getElementById("undo");
  const redo = document.getElementById("redo");

  function ready() {
    if (!dirty) return true;
    const card = form.closest("details");
    if (card) card.open = true;
    const error = form.querySelector(".form-error");
    error.textContent = strings(getLang()).dirtyError;
    form.scrollIntoView({ block: "nearest" });
    return false;
  }
  function close() {
    dirty = false;
    form?.remove();
    trigger?.classList.remove("editing");
    form = trigger = null;
  }
  function reset() {
    close();
    current = expanded = undefined;
    active = "";
    root.replaceChildren();
    past.length = future.length = trail.length = 0;
    root.scrollTop = 0;
  }
  // `rename` is [from, to] when the step to the other side of this entry also renames an individual in the test data.
  function remember(text, stack, rename) {
    stack.push({ text, rename });
    if (stack.length > 50) stack.shift();
  }
  function change(text) {
    close();
    current = text;
    show(text);
    onChange(text);
  }
  function commit(changes, rename) {
    const next = editDiagram(model, changes, getLang());
    if (next === current) return close();
    if (rename) renameFacts(...rename);
    remember(current, past, rename);
    future.length = 0;
    change(next);
  }
  function restore(from, to) {
    if (!from.length || !ready()) return;
    const { text, rename } = from.pop();
    const back = rename && [rename[1], rename[0]];
    // The test data may have changed since. Then it keeps its names, and the test results show the difference.
    if (back) try { renameFacts(...back); } catch { /* see above */ }
    remember(current, to, back);
    change(text);
  }
  undo.onclick = () => restore(past, future);
  redo.onclick = () => restore(future, past);

  function edit(anchor, title, setup, submit, remove) {
    if (!ready()) return;
    close();
    const t = strings(getLang());
    trigger = anchor;
    anchor.classList.add("editing");
    form = el("form", "branch-form");
    const grid = el("div", "form-grid");
    const error = el("p", "form-error");
    error.setAttribute("role", "alert");
    const actions = el("div", "form-actions");
    const run = fn => {
      try { fn(); } catch (e) { error.textContent = e.message; }
    };
    if (remove) actions.append(button(t.deleteBtn, "remove", () => run(remove)));
    const apply = el("button", "primary", t.applyBtn);
    apply.type = "submit";
    actions.append(button(t.cancelBtn, "quiet", close), apply);
    form.append(el("strong", "", title), grid, error, actions);
    anchor.after(form);
    setup(grid);
    form.oninput = () => {
      dirty = true;
      error.textContent = "";
    };
    form.onsubmit = event => {
      event.preventDefault();
      run(() => submit(Object.fromEntries(new FormData(form))));
    };
    form.onkeydown = event => { if (event.key === "Escape") close(); };
    const first = form.querySelector("input:not([type=hidden]):enabled,textarea") ?? form.querySelector("select");
    first?.focus({ preventScroll: true });
    form.scrollIntoView({ block: "nearest" });
  }

  function metadata(anchor, name) {
    const t = strings(getLang());
    const concept = name ? model.concepts[name] : undefined;
    edit(anchor, name ? t.editName(name) : t.addConceptTitle, grid => metadataFields(grid, concept, t), data => {
      const id = name || data.id.trim();
      if (!name && Object.hasOwn(model.concepts, id)) throw new Error(t.dupConcept);
      const value = { ...concept };
      for (const key of ["label", "comment", "definition"]) {
        if (data[key]) value[key] = data[key];
        else delete value[key];
      }
      commit([{ path: ["concepts", id], value }]);
      if (!name) focus(id);
    });
  }

  function newProperty(data, owner, path, existing) {
    const t = strings(getLang());
    const changes = [];
    const id = existing || data.existing || data.id.trim();
    if (!data.existing) {
      if (!existing && Object.hasOwn(model.properties ?? {}, id)) throw new Error(t.dupProp);
      const prop = existing ? { ...model.properties[id] } : { type: data.type };
      for (const key of ["label", "range", "functional"]) {
        if (data[key]) prop[key] = key === "functional" ? true : data[key];
        else delete prop[key];
      }
      changes.push({ path: ["properties"], value: { ...model.properties, [id]: prop } });
    }
    if (!existing) {
      changes.push({ path, value: [...(model.concepts[owner].properties ?? []), id] });
    }
    commit(changes);
  }

  function modify(anchor, path, old, append = false) {
    const lang = getLang();
    const t = strings(lang);
    const sectionLabels = sectionLabelsFor(lang);
    const [, owner, key] = path;
    const existing = old !== undefined;
    const base = path.length > 4 ? t.conditionLabel : sectionLabels[key];
    const title = existing ? t.editTitle(base) : t.addTitle(base);
    const remove = existing && typeof path.at(-1) === "number"
      ? () => commit([removeRule(model, path)]) : undefined;
    if (key === "properties") {
      edit(anchor, title, grid => propertyFields(grid, model, names, owner, old, lang, t),
        data => newProperty(data, owner, path, old), remove);
      return;
    }
    const section = path.length > 4 ? "equivalentTo" : key;
    const allowed = (key === "disjointWith" || section === "subClassOf")
      ? Object.fromEntries(Object.entries(names).filter(([name]) => name !== owner)) : names;
    edit(anchor, title, grid => ruleFields(grid, model, allowed, section, old, lang, t), data => {
      let value = readRule(model, data, old);
      if (append) {
        const list = path.reduce((obj, k) => obj?.[k], model);
        value = [...(list ?? []), value];
      }
      commit([{ path, value }]);
    }, remove);
  }

  function member(anchor, owner, id) {
    const lang = getLang();
    const t = strings(lang);
    const list = model.concepts[owner].oneOf ?? [];
    edit(anchor, id === undefined ? t.addMember(names[owner]) : t.editName(id), grid => {
      field(grid, t.memberId, "member", input("text", id), true);
      if (id !== undefined) grid.append(el("p", "wide", t.renameNote));
    }, data => {
      const next = data.member.trim();
      if (next === id) return close();
      if (list.includes(next)) throw new Error(t.dupMember);
      if (id === undefined) commit([{ path: ["concepts", owner, "oneOf"], value: [...list, next] }]);
      else commit(renameMember(model, id, next), [id, next]);
    }, id === undefined ? undefined : () => commit([removeMember(model, owner, id, lang)]));
  }

  function memberSection(owner, t) {
    const section = el("div", "tree-section");
    const tree = el("ul", "tree");
    for (const id of model.concepts[owner].oneOf) {
      const item = el("li", ""), row = el("div", "branch");
      const tile = button("", "rule-tile", () => member(row, owner, id), t.editName(id));
      tile.append(el("span", "rule-label", id), icon("edit"));
      row.append(tile);
      item.append(row);
      tree.append(item);
    }
    const head = el("div", "tree-label", t.oneOf);
    head.append(button("＋", "icon-action", () => member(head, owner), t.addMember(names[owner])));
    section.append(head, tree);
    return section;
  }

  function add(anchor, owner) {
    const lang = getLang();
    const t = strings(lang);
    const sectionLabels = sectionLabelsFor(lang);
    // A concept is defined by a list of individuals or by conditions, not by both.
    const { oneOf, equivalentTo } = model.concepts[owner];
    const { equivalentTo: conditions, ...others } = sectionLabels;
    const sections = { ...(oneOf ? {} : { equivalentTo: conditions }), ...others, ...(equivalentTo?.length ? {} : { oneOf: t.oneOf }) };
    edit(anchor, t.addTo(names[owner]), grid => {
      const kind = field(grid, t.addSection, "section", select(sections), true);
      const body = el("div", "form-grid wide");
      grid.append(body);
      kind.onchange = () => {
        body.replaceChildren();
        if (kind.value === "properties") propertyFields(body, model, names, owner, undefined, lang, t);
        else if (kind.value === "oneOf") field(body, t.memberId, "member", input("text"), true);
        else {
          const targets = kind.value === "equivalentTo" ? names :
            Object.fromEntries(Object.entries(names).filter(([name]) => name !== owner));
          ruleFields(body, model, targets, kind.value, undefined, lang, t);
        }
      };
      kind.onchange();
    }, data => {
      const path = ["concepts", owner, data.section];
      if (data.section === "properties") return newProperty(data, owner, path);
      const list = model.concepts[owner][data.section] ?? [];
      if (data.section === "oneOf") {
        const id = data.member.trim();
        if (list.includes(id)) throw new Error(t.dupMember);
        return commit([{ path, value: [...list, id] }]);
      }
      commit([{ path, value: [...list, readRule(model, data)] }]);
    });
  }

  function focus(name) {
    if (!ready()) return;
    if (name !== active) {
      trail.push({ active, scroll: root.scrollTop, open: openCards() });
      if (trail.length > 50) trail.shift();
    }
    active = name;
    draw();
    root.scrollTop = 0;
  }
  function openCards() {
    return new Map([...root.querySelectorAll("details")].map(d => [d.dataset.name, d.open]));
  }
  /** The latest view that still exists. An edit can remove the concept that a view was about. */
  function lastView() {
    while (trail.length && ((trail.at(-1).active && !Object.hasOwn(names, trail.at(-1).active)) || trail.at(-1).active === active)) trail.pop();
    return trail.at(-1);
  }
  function back() {
    if (!ready() || !lastView()) return;
    const view = trail.pop();
    active = view.active;
    draw(view.open);
    root.scrollTop = view.scroll;
  }

  function branch(rule, path, lang, t, sectionLabels, typeLabels) {
    const item = el("li", "");
    const row = el("div", "branch");
    const property = path[2] === "properties";
    const spec = property ? model.properties[rule] : null;
    const node = spec ? {
      name: rule, label: spec.label || rule, children: [], reference: spec.range,
      value: spec.vocabulary || typeLabels[spec.type || "object"], qualifier: spec.functional ? t.singleValue : "",
    } : describeRule(model, rule, lang);
    const text = [node.label, node.qualifier, node.value, names[node.reference]].filter(Boolean).join(" ");
    const editRule = () => modify(row, path, rule);
    const description = node.reference && !node.label ? sectionLabels[path[2]] + " " + text : text;
    const tile = button("", "rule-tile", editRule, t.editName(description));
    if (node.label) {
      const label = el("span", "rule-label", node.label || node.name);
      label.title = node.name ?? node.label;
      tile.append(label);
    }
    if (node.qualifier) tile.append(el("small", "", node.qualifier));
    if (node.value) tile.append(el("b", "", node.value));
    if (node.reference) {
      if (node.label) tile.append(icon("arrow"));
      tile.append(el("strong", "ref-name", names[node.reference] || node.reference));
    }
    tile.append(icon("edit"));
    row.append(tile);
    if (node.reference) {
      const visit = iconButton("arrow", t.showTarget(names[node.reference] || node.reference), () => focus(node.reference));
      visit.classList.add("visit");
      row.append(visit);
    }
    if (rule.op === "union" || rule.op === "intersection") {
      row.append(button("＋", "icon-action", () => modify(row, [...path, "of"], undefined, true), t.addToGroup));
    }
    item.append(row);
    if (node.children.length) {
      const children = el("ul", "tree");
      for (const child of node.children) children.append(branch(child.rule, [...path, ...child.path], lang, t, sectionLabels, typeLabels));
      item.append(children);
    }
    return item;
  }

  function conceptCard(name, open, lang, t, groupLabels, sectionLabels, typeLabels) {
    const concept = model.concepts[name];
    const card = el("details", "concept-card");
    card.dataset.name = name;
    card.open = open;
    const heading = el("summary", "concept-title");
    const fold = icon("fold");
    fold.classList.add("fold");
    const nameLabel = el("span", "concept-label");
    nameLabel.append(el("strong", "", names[name]));
    if (concept.label) nameLabel.append(el("small", "", name));
    heading.append(fold, icon("concept"), nameLabel);
    const actions = el("span", "concept-actions");
    actions.append(iconButton("edit", t.editName(names[name]), () => {
      card.open = true;
      metadata(heading, name);
    }), button(t.addRuleBtn, "add-rule", () => {
      card.open = true;
      add(heading, name);
    }, t.addRuleTitle(names[name])));
    heading.append(actions);
    card.append(heading);
    if (concept.comment) card.append(el("p", "diagram-note", concept.comment));
    if (concept.definition) card.append(el("p", "diagram-note", concept.definition));
    if (concept.oneOf) card.append(memberSection(name, t));
    let count = concept.oneOf?.length ?? 0;
    for (const [key, label] of Object.entries(sectionLabels)) {
      const list = concept[key];
      if (!list?.length) continue;
      count += list.length;
      const section = el("div", "tree-section");
      const head = el("div", "tree-label", key === "equivalentTo" && list.length > 1 ? groupLabels.intersection : label);
      const tree = el("ul", "tree");
      list.forEach((r, i) => tree.append(branch(r, ["concepts", name, key, i], lang, t, sectionLabels, typeLabels)));
      section.append(head, tree);
      card.append(section);
    }
    if (!count) card.append(el("p", "diagram-note", t.emptyConcept));
    return card;
  }

  function draw(open = openCards()) {
    close();
    const lang = getLang();
    const t = strings(lang);
    const groupLabels = groupLabelsFor(lang);
    const sectionLabels = sectionLabelsFor(lang);
    const typeLabels = typeLabelsFor(lang);
    const scroll = root.scrollTop;
    const list = Object.keys(names);
    if (!list.includes(active)) active = "";
    const tools = el("div", "diagram-tools");
    const last = lastView();
    if (last) tools.append(button(t.back, "diagram-back", back, t.backTo(names[last.active])));
    const filter = select({ "": t.allConcepts(list.length), ...names }, active);
    filter.setAttribute("aria-label", t.filterLabel);
    filter.onchange = () => {
      focus(filter.value);
      filter.value = active;
    };
    tools.append(filter);
    let refresh;
    if (!active && list.length > 1) {
      const toggle = iconButton("expand", t.expandAll, () => {
        if (!ready()) return;
        const cards = [...root.querySelectorAll("details")];
        expanded = cards.some(c => !c.open);
        for (const c of cards) c.open = expanded;
        refresh();
      });
      refresh = () => {
        const allOpen = [...root.querySelectorAll("details")].every(c => c.open);
        toggle.title = allOpen ? t.collapseAll : t.expandAll;
        toggle.setAttribute("aria-label", toggle.title);
        toggle.replaceChildren(icon(allOpen ? "collapse" : "expand"));
      };
      tools.append(toggle);
    }
    if (openOverview) tools.append(button(t.overview, "show-overview", () => { if (ready()) openOverview(model, focus); }, t.overviewTitle));
    tools.append(button(t.newConceptBtn, "new-concept", () => metadata(tools), t.addConceptTitle));
    root.replaceChildren(tools);
    if (model.comment) root.append(el("p", "diagram-note", model.comment));
    // Show definitions before structural classes so the first screen includes an editable rule.
    list.sort((a, b) => Number(Boolean(model.concepts[b].equivalentTo?.length)) - Number(Boolean(model.concepts[a].equivalentTo?.length)));
    for (const name of list) {
      if (active && name !== active) continue;
      const card = conceptCard(name, active === name || (open.get(name) ?? expanded ?? list.length <= 5), lang, t, groupLabels, sectionLabels, typeLabels);
      if (refresh) card.ontoggle = refresh;
      root.append(card);
    }
    refresh?.();
    root.scrollTop = scroll;
  }

  function show(text) {
    if (current !== text) reset();
    current = text;
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    const lang = getLang();
    try {
      model = diagramModel(text, lang);
      names = Object.fromEntries(Object.entries(model.concepts).map(([id, c]) => [id, c.label || id]));
      draw();
    } catch (error) {
      root.replaceChildren(el("p", "error", error.message), button(strings(lang).fixInJson, "accent", showJSON));
    }
  }
  return { show, reset, ready,
    selection: () => trigger?.closest(".concept-card")?.dataset.name || active || undefined,
    replace(text) {
      if (!ready() || current === text) return;
      remember(current, past);
      future.length = 0;
      change(text);
    },
  };
}
