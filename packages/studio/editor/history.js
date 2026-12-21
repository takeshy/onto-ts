import { compareRevisions, revisionLog } from "/dist/editor-history.js";
import { statusNamesFor } from "/dist/editor-i18n.js";
import { icon } from "/dist/editor-controls.js";

function element(tag, text = "", cls = "") {
  const item = document.createElement(tag);
  item.textContent = text;
  item.className = cls;
  return item;
}

function textComparison(parent, data, lang) {
  const ja = lang === "ja";
  const statuses = statusNamesFor(lang);
  const group = (title, rows) => {
    parent.append(element("h3", title + " · " + rows.length));
    if (!rows.length) return;
    const table = element("table");
    const row = (tag, values) => {
      const tr = element("tr");
      tr.append(...values.map(v => element(tag, v)));
      table.append(tr);
    };
    row("th", ja ? ["対象", "変更前", "変更後"] : ["Item", "Before", "After"]);
    for (const columns of rows) row("td", columns);
    parent.append(table);
  };
  const json = value => value === undefined ? "—" : JSON.stringify(value, null, 2);
  group(ja ? "ルール・テストの差分" : "Rule and test changes", data.changes.map(c => [c.path, json(c.before), json(c.after)]));
  group(ja ? "判定・根拠の変化" : "Changed decisions and evidence",
    data.comparisons.filter(c => c.changed || c.basisChanged || !c.comparable).map(c => [
      "#" + c.caseNumber + " · " + c.individual + " / " + c.concept,
      statuses[c.before] ?? "—", (statuses[c.after] ?? "—") + (c.basisChanged ? (ja ? "（根拠変更）" : " (evidence changed)") : ""),
    ]));
}

const tags = {
  ja: { added: "＋ 追加", removed: "− 削除", changed: "変更" },
  en: { added: "+ Added", removed: "− Removed", changed: "Edited" },
};

function tree(nodes, marks, changesOnly) {
  const list = element("ul", "", "tree");
  for (const node of nodes) {
    if (changesOnly && node.mark === "same") continue;
    const item = element("li");
    const tile = element("div", "", "revision-node");
    if (marks[node.mark]) {
      tile.classList.add(node.mark);
      tile.append(element("span", marks[node.mark], "revision-mark"));
    }
    if (node.label) tile.append(element("span", node.label));
    if (node.value) tile.append(element("b", node.value));
    if (!tile.childElementCount) tile.append(element("span", "…"));
    item.append(tile);
    if (node.children.length) item.append(tree(node.children, marks, changesOnly));
    list.append(item);
  }
  return list;
}

function diagramCard({ name, group, before, after }, lang, expanded, changesOnly) {
  const ja = lang === "ja";
  const labels = ja ? { concept: "概念", property: "プロパティ", document: "定義", test: "テスト" }
    : { concept: "Concept", property: "Property", document: "Definition", test: "Test" };
  const card = element("details", "", "revision-graph");
  const title = element("summary");
  const state = !before ? "added" : !after ? "removed" : "changed";
  title.append(icon("fold"), icon("concept"), element("span", labels[group]), element("strong", name),
    element("span", tags[lang][state], "revision-tag " + state));
  card.append(title);
  function draw() {
    const pair = element("div", "", "revision-pair");
    for (const [side, root, label] of [["before", before, ja ? "変更前" : "Before"], ["after", after, ja ? "変更後" : "After"]]) {
      if (side === "after") pair.append(icon("arrow"));
      const column = element("div", "", "revision-side " + side);
      column.append(element("strong", label));
      if (!root) column.append(element("p", ja ? "この版にはありません" : "Absent in this revision", "revision-absent"));
      else {
        const branches = tree(root.children.length ? root.children : [root], tags[lang], changesOnly);
        column.append(branches.children.length ? branches : element("p", ja ? "変更箇所なし" : "No changed branches", "revision-absent"));
      }
      pair.append(column);
    }
    card.append(pair);
  }
  card.open = expanded;
  if (expanded) draw();
  else card.ontoggle = () => { if (card.open && !card.querySelector(".revision-pair")) draw(); };
  return card;
}

function graphicComparison(parent, data, lang, changesOnly) {
  const ja = lang === "ja", statuses = statusNamesFor(lang);
  const diagrams = data.diagrams;
  if (!diagrams.length) parent.append(element("p", ja ? "ルール・テストに変更はありません。" : "No changes to rules or tests.", "revision-empty"));
  diagrams.forEach((entry, i) => parent.append(diagramCard(entry, lang, i < 3, changesOnly)));
  const decisions = data.comparisons.filter(c => c.changed || c.basisChanged || !c.comparable);
  if (!decisions.length) return;
  parent.append(element("h3", (ja ? "判定・根拠の変化" : "Changed decisions and evidence") + " · " + decisions.length));
  const badge = value => element("span", statuses[value] ?? "—", value ? "badge " + value : "badge");
  for (const c of decisions) {
    const row = element("div", "", "revision-decision");
    const note = !c.comparable ? (ja ? "比較不可" : "Not comparable") : c.basisChanged
      ? (ja ? "根拠変更" : "Evidence changed") : "";
    row.append(element("span", "#" + c.caseNumber + " · " + c.individual + " / " + c.concept),
      badge(c.before), icon("arrow"), badge(c.after), element("span", note));
    parent.append(row);
  }
}

export function createHistory({ getLang, restore, ready }) {
  let log = revisionLog();
  const toggle = document.getElementById("compare");
  const translate = () => { toggle.textContent = getLang() === "ja" ? "変更履歴" : "History"; };
  translate();
  toggle.onclick = () => {
    if (!ready()) return;
    const lang = getLang(), ja = lang === "ja";
    const dialog = element("dialog", "", "studio-dialog revision-dialog");
    dialog.onclose = () => dialog.remove();
    const close = element("button", ja ? "閉じる" : "Close");
    close.onclick = () => dialog.close();
    const header = element("div", "", "studio-line");
    header.append(element("h2", toggle.textContent), close);
    const inputs = element("div", "", "history-pair");
    const output = element("div", "", "revision-body");
    const switcher = element("div", "", "revision-switch");
    const visual = element("button", ja ? "図解" : "Diagram");
    const text = element("button", ja ? "テキスト" : "Text");
    const modes = element("div", "", "revision-modes");
    modes.append(visual, text);
    const filter = element("label");
    const changesOnly = element("input");
    changesOnly.type = "checkbox";
    filter.append(changesOnly, ja ? "変更箇所のみ" : "Changes only");
    switcher.append(modes, filter);
    dialog.append(header, element("p", ja ? "ファイルごとに読込時と直近30版を比較できます。自動復元がオンのときはプロジェクトごとに履歴もこのブラウザに残ります。"
      : "Compare the original and the last 30 revisions per file. Browser recovery keeps these revisions for each project."), inputs, switcher, output);
    if (document.getElementById("save").disabled) header.after(element("p",
      ja ? "未検証の入力は履歴に含まれません。復元すると現在の入力を置き換えます。"
        : "Unvalidated changes are absent from history. Restoring replaces your current input.", "fail"));
    const add = (label, index) => {
      const section = element("div"), select = element("select");
      select.setAttribute("aria-label", label);
      for (const entry of log.entries) {
        const suffix = entry.id === 1 ? (ja ? "読込時" : "Original") : entry.label;
        select.add(new Option("#" + entry.id + " · " + new Date(entry.time).toLocaleTimeString() + " " + suffix));
      }
      select.selectedIndex = index;
      const entry = () => log.entries[select.selectedIndex].state;
      const use = element("button", ja ? "この版に戻す" : "Restore this revision", "quiet");
      use.onclick = () => { dialog.close(); restore(entry()); };
      const head = element("div", "", "studio-line");
      head.append(element("strong", label), use);
      const score = element("div", "", "revision-score");
      section.append(head, select, score);
      select.onchange = () => draw();
      inputs.append(section);
      return { entry, score, label };
    };
    const before = add(ja ? "変更前" : "Before", Math.max(0, log.entries.length - 2));
    const after = add(ja ? "変更後" : "After", log.entries.length - 1);
    let data, graphical = true;
    function render() {
      output.replaceChildren();
      visual.setAttribute("aria-pressed", String(graphical));
      text.setAttribute("aria-pressed", String(!graphical));
      filter.hidden = !graphical || !data.diagrams.length;
      if (graphical) graphicComparison(output, data, lang, changesOnly.checked);
      else textComparison(output, data, lang);
    }
    visual.onclick = () => { graphical = true; render(); };
    text.onclick = () => { graphical = false; render(); };
    changesOnly.onchange = render;
    function draw() {
      output.replaceChildren();
      before.score.replaceChildren();
      after.score.replaceChildren();
      switcher.hidden = true;
      try {
        data = compareRevisions(before.entry(), after.entry(), lang);
        for (const [{ score, label }, suite] of [[before, data.before], [after, data.after]]) {
          const total = suite.checks.length;
          const title = (ja ? "テスト合格 " : "Passed ") + suite.passed + " / " + total;
          const bar = element("progress");
          bar.max = total || 1;
          bar.value = suite.passed;
          bar.setAttribute("aria-label", label + " " + title);
          score.append(element("span", title), bar);
          for (const issue of suite.errors) score.append(element("p", issue.message, "fail"));
        }
        switcher.hidden = false;
        render();
      }
      catch (error) { output.append(element("p", error.message, "fail")); }
    }
    draw();
    document.body.append(dialog);
    dialog.showModal();
  };
  return { translate, entries: () => log.entries, record: (...args) => log.record(...args), use(next = revisionLog()) { log = next; } };
}
