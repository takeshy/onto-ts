/// <reference lib="dom" />
import type { DecisionCell, DecisionTable } from "./decision-table.ts";
import type { TableEvaluation } from "./page-table.ts";
import type { Schema } from "./schema.ts";

export function decisionGrid(table: DecisionTable, schema: Schema, t: (en: string, jp: string) => string) {
  const rows = [...table.rows].sort((a, b) => b.priority - a.priority);
  const columns = [...new Set(rows.flatMap(row => Object.keys(row.when)))];
  const section = document.createElement("section");
  section.className = "decision-grid";
  const title = document.createElement("h2");
  title.textContent = t("Decision table", "決定表");
  const help = document.createElement("p");
  help.textContent = t("Higher priorities win. A dash means any value.", "優先度の大きい行を優先します。ダッシュは条件なしを表します。");
  const scroll = document.createElement("div");
  scroll.tabIndex = 0;
  const grid = document.createElement("table");
  grid.setAttribute("aria-label", title.textContent);
  scroll.append(grid);
  section.append(title, help, scroll);
  const header = grid.createTHead().insertRow();
  for (const label of [t("Rule", "規則"), t("Status", "状態"), t("Priority", "優先度"),
    ...columns.map(key => schema.property(key).label || key), t("Outcome", "結果")]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    header.append(cell);
  }
  function display(value: DecisionCell): string {
    if (typeof value === "boolean") return value ? t("Yes", "はい") : t("No", "いいえ");
    if (typeof value === "string") return JSON.stringify(value);
    if (typeof value === "number") return String(value);
    const op: Record<string, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤" };
    return Object.entries(value).map(([key, bound]) => op[key] + " " + bound).join(" ∧ ");
  }
  const body = grid.createTBody();
  const cells = rows.map(row => {
    const tr = body.insertRow();
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = row.id;
    tr.append(name);
    const badge = tr.insertCell();
    tr.insertCell().textContent = String(row.priority);
    for (const key of columns) {
      tr.insertCell().textContent = Object.hasOwn(row.when, key) ? display(row.when[key]!) : "—";
    }
    tr.insertCell().textContent = row.outcome ?? t("Excluded", "対象外");
    return { id: row.id, badge, tr };
  });
  const labels = {
    selected: t("Selected", "採用"), pending: t("Pending", "確認待ち"), conflict: t("Conflict", "競合"),
    entailed: t("Matched", "一致"), refuted: t("Not met", "不一致"), unknown: t("Unknown", "未確定"),
    idle: "—",
  };
  function update(evaluation?: TableEvaluation) {
    const decision = evaluation?.decision;
    const statuses = new Map(decision?.trace.map(r => [r.id, r.status]));
    for (const { id, badge, tr } of cells) {
      const state = decision?.selected.includes(id) ? "selected" : evaluation?.conflict.includes(id) ? "conflict"
        : decision?.status === "unknown" && decision.pending.includes(id) ? "pending" : statuses.get(id) ?? "idle";
      tr.dataset.state = state;
      badge.textContent = labels[state];
    }
  }
  return { section, update };
}
