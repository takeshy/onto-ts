import {
  describeRule, diagramModel, editDiagram, groupLabels, readRule, removeRule, sectionLabels, typeLabels,
} from "./editor-model.js";

import { el, button, icon, iconButton, select, field, input } from "./editor-controls.js";

function checkbox(parent, label, key, checked) {
  const box = input("checkbox", "yes", false);
  box.checked = Boolean(checked);
  const row = el("label", "check wide");
  box.name = key;
  row.append(box, label);
  parent.append(row);
}

function rangeFields(parent, type, range) {
  const length = type === "string";
  const choices = length ? [{ minLength: "文字数 ≥", length: "文字数 =" }, { maxLength: "文字数 ≤" }]
    : [{ gte: "≥ 以上", gt: "> より大きい" }, { lte: "≤ 以下", lt: "< 未満" }];
  const rows = ["lower", "upper"].map((key, i) => {
    const label = i ? "上限" : "下限";
    const ops = choices[i];
    const current = Object.keys(ops).find(k => range?.[k] !== undefined);
    const initial = current ?? (!range && !i ? Object.keys(ops)[0] : "");
    const comparison = field(parent, label, key, select({ "": label + "なし", ...ops }, initial));
    const value = field(parent, label + "の値", key + "Value", input(type === "date" ? "date" : "number", range?.[current]));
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

function optionsFor(spec, nested) {
  const kind = spec.vocabulary ? "term" : spec.type || "object";
  const ops = {};
  if (kind === "object") {
    Object.assign(ops, { some: "いずれかが該当", all: "すべてが該当" });
    if (!nested) Object.assign(ops, { allNot: "すべてが非該当", hasValue: "指定の個体を含む" });
    Object.assign(ops, { min: "最小件数", max: "最大件数", exact: "件数が一致" });
  } else {
    if (["integer", "string", "date"].includes(kind)) {
      Object.assign(ops, { dataSome: "範囲に入る値がある", dataAll: "すべての値が範囲内" });
    }
    Object.assign(ops, { hasValue: "値が一致", dataMin: "最小件数", dataMax: "最大件数", dataExact: "件数が一致" });
  }
  return ops;
}

function ruleFields(parent, model, names, section, old) {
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
  if (section === "disjointWith") choices = { disjoint: "排他関係" };
  else if (group) {
    choices = old.op === "not" ? { not: groupLabels.not } : { union: groupLabels.union, intersection: groupLabels.intersection };
  } else {
    if (Object.keys(propChoices).length) choices.field = "プロパティの条件";
    if (!nested && !old?.sources) choices[kind] = isParent ? "親概念" : "概念への所属";
    if (old?.parent) choices.parent = "親概念";
    if (!old) Object.assign(choices, groupLabels);
  }
  const initial = group ? old.op : old?.property ? "field" : old ? kind : undefined;
  const mode = field(parent, "条件の種類", "mode", select(choices, initial), true);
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
      field(body, pair ? "概念 1" : "参照する概念", "target", select(names, target), !pair);
      if (pair) field(body, "概念 2", "second", select(names, Object.keys(names)[1]));
      return;
    }
    const prop = field(body, "プロパティ", "property", select(propChoices, old?.property));
    const comparison = el("div", "comparison");
    const params = el("div", "form-grid wide");
    body.append(comparison, params);
    function drawProperty() {
      const spec = model.properties[prop.value];
      const original = prop.value === old?.property ? old : null;
      const options = optionsFor(spec, nested);
      const current = original?.notA ? "allNot" : original?.op;
      comparison.replaceChildren();
      const op = field(comparison, "判定方法", "op", select(options, current));
      function drawValues() {
        params.replaceChildren();
        const operation = op.value;
        if (operation === "dataSome" || operation === "dataAll") rangeFields(params, spec.type, original?.range);
        if (operation === "hasValue") {
          let control;
          if (spec.vocabulary) {
            const terms = model.vocabularies[spec.vocabulary].terms;
            control = select(Object.fromEntries(Object.entries(terms).map(([k, t]) => [k, t.label || k])), original?.value);
          } else if (spec.type === "boolean") control = select({ true: "true", false: "false" }, original?.value);
          else control = input(({ integer: "number", date: "date" })[spec.type] || "text", original?.value, spec.type !== "string");
          field(params, "比較する値", "value", control, true);
          if (spec.vocabulary) checkbox(params, "下位語を含む", "includeNarrower", original?.includeNarrower);
        }
        const count = /min|max|exact/i.test(operation);
        if (count) field(params, "件数", "count", input("number", original?.count ?? 1)).min = "0";
        if (!spec.vocabulary && (!spec.type || spec.type === "object") && operation !== "hasValue") {
          if (nested) params.append(el("p", "wide", "参照先の条件は下の枝で編集できます。"));
          else field(params, "参照する概念", "target", select(count ? { "": "指定なし", ...names } : names,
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

function propertyFields(parent, model, names, owner, existing) {
  const unlinked = Object.entries(model.properties ?? {}).filter(([k]) => !model.concepts[owner].properties?.includes(k));
  let name;
  if (!existing) {
    name = field(parent, "プロパティ", "existing", select({
      "": "新しく定義", ...Object.fromEntries(unlinked.map(([k, p]) => [k, p.label || k])),
    }), true);
  }
  const details = el("div", "form-grid wide");
  parent.append(details);
  function draw() {
    details.replaceChildren();
    if (name?.value) return;
    const prop = existing ? model.properties[existing] : undefined;
    if (!existing) field(details, "プロパティ ID", "id", input("text"));
    field(details, "表示名", "label", input("text", prop?.label, false));
    const type = field(details, "型", "type", select(prop?.vocabulary ? { term: prop.vocabulary } : typeLabels,
      prop?.vocabulary ? "term" : prop?.type || (existing ? "object" : "integer")));
    type.disabled = Boolean(existing);
    const target = field(details, "参照先", "range", select({ "": "指定なし", ...names }, prop?.range));
    type.onchange = () => { target.disabled = type.value !== "object"; };
    type.onchange();
    checkbox(details, "単一の値に制限する（functional）", "functional", !existing || prop?.functional);
    if (existing) details.append(el("p", "wide", "このプロパティを使う全概念に反映されます。"));
  }
  if (name) name.onchange = draw;
  draw();
}

function metadataFields(parent, concept) {
  if (!concept) field(parent, "概念 ID", "id", input("text"));
  field(parent, "表示名", "label", input("text", concept?.label, false), Boolean(concept));
  for (const [key, title] of [["comment", "コメント"], ["definition", "説明"]]) {
    const note = el("textarea", "");
    note.rows = 2;
    note.value = concept?.[key] ?? "";
    field(parent, title, key, note, true);
  }
}

/** Render the schema as a tree. Only validated edits escape this view. */
export function createDiagram(root, onChange, showJSON) {
  let model, names, active = "", current, form, trigger, expanded, dirty = false;
  const past = [], future = [];
  const undo = document.getElementById("undo");
  const redo = document.getElementById("redo");

  function ready() {
    if (!dirty) return true;
    const card = form.closest("details");
    if (card) card.open = true;
    const error = form.querySelector(".form-error");
    error.textContent = "編集中の内容を適用するか、キャンセルしてください。";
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
    past.length = future.length = 0;
    root.scrollTop = 0;
  }
  function remember(text, stack) {
    stack.push(text);
    if (stack.length > 50) stack.shift();
  }
  function change(text) {
    close();
    current = text;
    show(text);
    onChange(text);
  }
  function commit(changes) {
    const next = editDiagram(model, changes);
    if (next === current) return close();
    remember(current, past);
    future.length = 0;
    change(next);
  }
  function restore(from, to) {
    if (!from.length || !ready()) return;
    remember(current, to);
    change(from.pop());
  }
  undo.onclick = () => restore(past, future);
  redo.onclick = () => restore(future, past);

  function edit(anchor, title, setup, submit, remove) {
    if (!ready()) return;
    close();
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
    if (remove) actions.append(button("削除", "remove", () => run(remove)));
    const apply = el("button", "primary", "適用");
    apply.type = "submit";
    actions.append(button("キャンセル", "quiet", close), apply);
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
    const concept = name ? model.concepts[name] : undefined;
    edit(anchor, name ? name + " を編集" : "概念を追加", grid => metadataFields(grid, concept), data => {
      const id = name || data.id.trim();
      if (!name && Object.hasOwn(model.concepts, id)) throw new Error("同じ ID の概念があります。");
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
    const changes = [];
    const id = existing || data.existing || data.id.trim();
    if (!data.existing) {
      if (!existing && Object.hasOwn(model.properties ?? {}, id)) throw new Error("同じ ID のプロパティがあります。");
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
    const [, owner, key] = path;
    const existing = old !== undefined;
    const title = (path.length > 4 ? "条件" : sectionLabels[key]) + (existing ? "を編集" : "を追加");
    const remove = existing && typeof path.at(-1) === "number"
      ? () => commit([removeRule(model, path)]) : undefined;
    if (key === "properties") {
      edit(anchor, title, grid => propertyFields(grid, model, names, owner, old),
        data => newProperty(data, owner, path, old), remove);
      return;
    }
    const section = path.length > 4 ? "equivalentTo" : key;
    const allowed = (key === "disjointWith" || section === "subClassOf")
      ? Object.fromEntries(Object.entries(names).filter(([name]) => name !== owner)) : names;
    edit(anchor, title, grid => ruleFields(grid, model, allowed, section, old), data => {
      let value = readRule(model, data, old);
      if (append) {
        const list = path.reduce((obj, k) => obj?.[k], model);
        value = [...(list ?? []), value];
      }
      commit([{ path, value }]);
    }, remove);
  }

  function add(anchor, owner) {
    edit(anchor, names[owner] + " に追加", grid => {
      const kind = field(grid, "追加先", "section", select(sectionLabels), true);
      const body = el("div", "form-grid wide");
      grid.append(body);
      kind.onchange = () => {
        body.replaceChildren();
        if (kind.value === "properties") propertyFields(body, model, names, owner);
        else {
          const targets = kind.value === "equivalentTo" ? names :
            Object.fromEntries(Object.entries(names).filter(([name]) => name !== owner));
          ruleFields(body, model, targets, kind.value);
        }
      };
      kind.onchange();
    }, data => {
      const path = ["concepts", owner, data.section];
      if (data.section === "properties") return newProperty(data, owner, path);
      const list = model.concepts[owner][data.section] ?? [];
      commit([{ path, value: [...list, readRule(model, data)] }]);
    });
  }

  function focus(name) {
    if (!ready()) return;
    active = name;
    draw();
    root.scrollTop = 0;
  }

  function branch(rule, path) {
    const item = el("li", "");
    const row = el("div", "branch");
    const property = path[2] === "properties";
    const spec = property ? model.properties[rule] : null;
    const node = spec ? {
      name: rule, label: spec.label || rule, children: [], reference: spec.range,
      value: spec.vocabulary || typeLabels[spec.type || "object"], qualifier: spec.functional ? "単一値" : "",
    } : describeRule(model, rule);
    const text = [node.label, node.qualifier, node.value, names[node.reference]].filter(Boolean).join(" ");
    const editRule = () => modify(row, path, rule);
    const description = node.reference && !node.label ? sectionLabels[path[2]] + " " + text : text;
    const tile = button("", "rule-tile", editRule, description + " を編集");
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
      const visit = iconButton("arrow", (names[node.reference] || node.reference) + " を表示", () => focus(node.reference));
      visit.classList.add("visit");
      row.append(visit);
    }
    if (rule.op === "union" || rule.op === "intersection") {
      row.append(button("＋", "icon-action", () => modify(row, [...path, "of"], undefined, true), "グループに条件を追加"));
    }
    item.append(row);
    if (node.children.length) {
      const children = el("ul", "tree");
      for (const child of node.children) children.append(branch(child.rule, [...path, ...child.path]));
      item.append(children);
    }
    return item;
  }

  function conceptCard(name, open) {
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
    actions.append(iconButton("edit", names[name] + " を編集", () => {
      card.open = true;
      metadata(heading, name);
    }), button("＋ 追加", "add-rule", () => {
      card.open = true;
      add(heading, name);
    }, names[name] + " に条件やプロパティを追加"));
    heading.append(actions);
    card.append(heading);
    if (concept.comment) card.append(el("p", "diagram-note", concept.comment));
    if (concept.definition) card.append(el("p", "diagram-note", concept.definition));
    let count = 0;
    for (const [key, label] of Object.entries(sectionLabels)) {
      const list = concept[key];
      if (!list?.length) continue;
      count += list.length;
      const section = el("div", "tree-section");
      const head = el("div", "tree-label", key === "equivalentTo" && list.length > 1 ? groupLabels.intersection : label);
      const tree = el("ul", "tree");
      list.forEach((r, i) => tree.append(branch(r, ["concepts", name, key, i])));
      section.append(head, tree);
      card.append(section);
    }
    if (!count) card.append(el("p", "diagram-note", "条件やプロパティを追加できます。"));
    return card;
  }

  function draw() {
    close();
    const previous = new Map([...root.querySelectorAll("details")].map(d => [d.dataset.name, d.open]));
    const scroll = root.scrollTop;
    const list = Object.keys(names);
    if (!list.includes(active)) active = "";
    const tools = el("div", "diagram-tools");
    const filter = select({ "": "すべての概念 (" + list.length + ")", ...names }, active);
    filter.setAttribute("aria-label", "概念を絞り込む");
    filter.onchange = () => {
      focus(filter.value);
      filter.value = active;
    };
    tools.append(filter);
    let refresh;
    if (!active && list.length > 1) {
      const toggle = iconButton("expand", "すべて展開", () => {
        if (!ready()) return;
        const cards = [...root.querySelectorAll("details")];
        expanded = cards.some(c => !c.open);
        for (const c of cards) c.open = expanded;
        refresh();
      });
      refresh = () => {
        const allOpen = [...root.querySelectorAll("details")].every(c => c.open);
        toggle.title = allOpen ? "すべて折りたたむ" : "すべて展開";
        toggle.setAttribute("aria-label", toggle.title);
        toggle.replaceChildren(icon(allOpen ? "collapse" : "expand"));
      };
      tools.append(toggle);
    }
    tools.append(button("＋ 概念", "new-concept", () => metadata(tools), "概念を追加"));
    root.replaceChildren(tools);
    if (model.comment) root.append(el("p", "diagram-note", model.comment));
    // Show definitions before structural classes so the first screen includes an editable rule.
    list.sort((a, b) => Number(Boolean(model.concepts[b].equivalentTo?.length)) - Number(Boolean(model.concepts[a].equivalentTo?.length)));
    for (const name of list) {
      if (active && name !== active) continue;
      const card = conceptCard(name, active === name || (previous.get(name) ?? expanded ?? list.length <= 5));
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
    try {
      model = diagramModel(text);
      names = Object.fromEntries(Object.entries(model.concepts).map(([id, c]) => [id, c.label || id]));
      draw();
    } catch (error) {
      root.replaceChildren(el("p", "error", error.message), button("ルール定義で修正", "accent", showJSON));
    }
  }
  return { show, reset, ready };
}
