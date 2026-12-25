import { el, button, select } from "./editor-controls.js";
import { overview, traceOverview } from "./editor-overview-model.js";
import { statusNamesFor } from "./editor-i18n.js";

const SVG = "http://www.w3.org/2000/svg";

function strings(lang) {
  return lang === "ja" ? {
    title: "全体図", close: "閉じる", result: "色を付ける判定", none: "色を付けない",
    hint: "矢印は、使っている概念から使われている概念へ向かいます。箱を押すと編集画面へ移ります。",
    missing: "未入力", empty: "なし", notAsked: "対象の値なし", others: "規則に出てこない概念: ", noRules: "条件のある概念がまだありません。",
    legend: "破線は必要条件", more: (n) => "ほか " + n + " 件",
  } : {
    title: "Overview", close: "Close", result: "Color by result", none: "No colors",
    hint: "An arrow goes from a concept to one it uses. Click a box to edit it.",
    missing: "not given", empty: "none", notAsked: "no value to check", others: "Concepts in no rule: ", noRules: "No concept has a condition yet.",
    legend: "Dashed: required", more: (n) => "+" + n + " more",
  };
}

/** The whole rule set on one screen. `results` are the checks to color by, and `snapshotFor` gives the reasoning behind one. */
export function openOverview({ model, lang, results, selected = -1, snapshotFor, onOpen }) {
  const t = strings(lang), status = statusNamesFor(lang);
  const graph = overview(model, lang);
  const dialog = el("dialog", "studio-dialog overview-dialog");
  const head = el("div", "overview-head");
  const many = new Set(results.map(r => r.caseNumber)).size > 1;
  const picker = select({ "": t.none, ...Object.fromEntries(results.map((r, i) =>
    ["r" + i, (many ? "#" + r.caseNumber + " " : "") + r.individual + " / " + (graph.nodes.get(r.concept)?.label ?? r.concept) + " · " + status[r.actual]])) },
  results[selected] ? "r" + selected : "");
  picker.setAttribute("aria-label", t.result);
  head.append(el("h2", "", t.title), picker, button(t.close, "quiet", () => dialog.close()));
  const canvas = el("div", "overview-canvas"), scroller = el("div", "overview-scroll");
  const lines = document.createElementNS(SVG, "svg");
  lines.setAttribute("aria-hidden", "true");
  canvas.append(lines);
  const boxes = new Map();
  let trace = new Map();

  function box(node) {
    const result = trace.get(node.name);
    const states = result?.individuals ?? [];
    const single = states.length && states.every(s => s.status === states[0].status) ? states[0].status : "";
    const card = button("", "overview-box" + (trace.size && !result ? " idle" : "") + (single ? " is-" + single : ""),
      () => { dialog.close(); onOpen(node.name); }, node.label);
    const title = el("span", "overview-title");
    title.append(el("strong", "", node.label));
    if (single) title.append(el("span", "badge " + single, status[single]));
    card.append(title);
    node.lines.forEach((line, i) => {
      const row = el("span", "overview-line", line.text);
      const values = result?.values[i];
      if (values !== undefined) {
        const value = values === null ? t.missing : values.length ? values.join(", ") : t.empty;
        row.append(el("b", values === null ? "missing" : "", value));
      }
      card.append(row);
    });
    // Name the individuals once the question has moved on to something else, such as each item to bring.
    if (result && !states.length) card.append(el("span", "overview-line", t.notAsked));
    else if (states.some(s => s.id !== current()?.individual)) {
      const chips = el("span", "overview-chips");
      for (const s of states.slice(0, 6)) chips.append(el("span", "badge " + s.status, s.id));
      if (states.length > 6) chips.append(el("small", "", t.more(states.length - 6)));
      card.append(chips);
    }
    card.setAttribute("aria-label", [node.label, single && status[single]].filter(Boolean).join(": "));
    return card;
  }
  const current = () => picker.value ? results[Number(picker.value.slice(1))] : undefined;

  function connect() {
    const area = canvas.getBoundingClientRect();
    lines.setAttribute("width", canvas.scrollWidth);
    lines.setAttribute("height", canvas.scrollHeight);
    lines.replaceChildren();
    for (const [name, node] of graph.nodes) {
      const from = boxes.get(name).getBoundingClientRect();
      const targets = new Map(node.refs.map(ref => [ref.to, ref]));
      for (const [to, ref] of targets) {
        if (!boxes.has(to)) continue;
        const end = boxes.get(to).getBoundingClientRect();
        const x1 = from.right - area.left, y1 = from.top + from.height / 2 - area.top;
        const x2 = end.left - area.left, y2 = end.top + end.height / 2 - area.top;
        const bend = Math.max(18, Math.abs(x2 - x1) / 2);
        const path = document.createElementNS(SVG, "path");
        path.setAttribute("d", `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2 - 5} ${y2}m-5 -4l5 4l-5 4`);
        path.setAttribute("class", (ref.required ? "required" : "") + (trace.size && !(trace.has(name) && trace.has(to)) ? " idle" : ""));
        lines.append(path);
      }
    }
  }
  function draw() {
    const result = current();
    trace = result ? traceOverview(graph, snapshotFor(result.caseNumber), result.individual, result.concept) : new Map();
    boxes.clear();
    const columns = graph.columns.map(names => {
      const column = el("div", "overview-column");
      for (const name of names) {
        const card = box(graph.nodes.get(name));
        boxes.set(name, card);
        column.append(card);
      }
      return column;
    });
    canvas.replaceChildren(lines, ...columns);
    connect();
  }
  picker.onchange = draw;
  scroller.append(canvas);
  dialog.append(head, el("p", "", t.hint + ([...graph.nodes.values()].some(n => n.refs.some(r => r.required)) ? " " + t.legend + (lang === "ja" ? "です。" : ".") : "")),
    graph.nodes.size ? scroller : el("p", "", t.noRules));
  if (graph.others.length) dialog.append(el("p", "", t.others + graph.others.map(name => model.concepts[name].label || name).join(", ")));
  const resize = new ResizeObserver(connect);
  dialog.onclose = () => { resize.disconnect(); dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
  if (!graph.nodes.size) return;
  draw();
  resize.observe(canvas);
}
