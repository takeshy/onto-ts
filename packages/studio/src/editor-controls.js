export function el(tag, cls, text) {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(label, cls, action, title = label) {
  const node = el("button", cls, label);
  node.type = "button";
  node.title = title;
  node.setAttribute("aria-label", title);
  node.onclick = action;
  return node;
}

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", {
    copy: "M9 9h12v12H9zm6-4V3H3v12h2",
    remove: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
    save: "M5 3h11l5 5v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2ZM8 3v6h8V3M7 21v-8h10v8",
    person: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0",
    undo: "m9 5-6 6 6 6M4 11h10a6 6 0 0 1 6 6v2",
    redo: "m15 5 6 6-6 6m5-6H10a6 6 0 0 0-6 6v2",
    edit: "M14 6l4 4M4 20l5-1L21 7l-4-4L5 15Z",
    concept: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10",
    arrow: "M4 12h16m-6-6 6 6-6 6",
    chevron: "m9 6 6 6-6 6",
    folder: "M3 19V5h6l2 3h10v11z",
    fold: "m6 9 6 6 6-6",
    expand: "m6 8 6-5 6 5M6 16l6 5 6-5",
    collapse: "m6 3 6 5 6-5M6 21l6-5 6 5",
  }[name]);
  svg.append(path);
  return svg;
}

export function iconButton(name, title, handler) {
  const node = button("", "icon-action", handler, title);
  node.append(icon(name));
  return node;
}

export function select(choices, value) {
  const node = el("select", "");
  for (const [id, label] of Object.entries(choices)) node.add(new Option(label, id));
  if (value !== undefined) node.value = String(value);
  return node;
}

export function field(parent, text, key, control, wide = false) {
  const label = el("label", wide ? "wide" : "");
  label.append(el("span", "", text), control);
  control.name = key;
  parent.append(label);
  return control;
}

export function input(type, value, required = true) {
  const node = el("input", "");
  node.type = type;
  node.required = required;
  node.value = value ?? "";
  return node;
}
