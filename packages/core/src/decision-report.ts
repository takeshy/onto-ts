import type { Calculations } from "./calculation.ts";
import { english, type LanguageOptions } from "./language.ts";
import type { IndividualReport } from "./report.ts";
import type { FactsJSON } from "./facts-json.ts";
import type { compileDecisionTable } from "./decision-table.ts";

export interface DecisionReportOptions extends LanguageOptions {
  readonly format?: "markdown" | "html";
  readonly facts?: FactsJSON;
  /** Include every input record only by explicit request. */
  readonly scope?: "individual" | "all";
  readonly calculations?: Calculations;
  readonly applied?: Readonly<Record<string, number>>;
  readonly decision?: Omit<ReturnType<ReturnType<typeof compileDecisionTable>["evaluate"]>, "report">;
}

function escapeHTML(s: string) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function scopedFacts(facts: FactsJSON, individual: string): FactsJSON {
  if (!Object.hasOwn(facts.individuals, individual)) return { individuals: {} };
  const row = facts.individuals[individual]!;
  const used = new Set<string>();
  for (const refs of [row.typeSources, row.notTypeSources, row.valueSources, row.notValueSources, row.closedSources]) {
    if (refs) for (const list of Object.values(refs)) for (const id of list) used.add(id);
  }
  const sources = Object.entries(facts.sources ?? {}).filter(([id]) => used.has(id));
  return { individuals: { [individual]: row }, ...(sources.length ? { sources: Object.fromEntries(sources) } : {}) };
}

/** Render untrusted content only as text, including source titles, URLs and formula inputs. */
export function renderDecisionReport(report: IndividualReport, options: DecisionReportOptions = {}): string {
  const { format = "markdown", calculations, decision } = options;
  if (format !== "html" && format !== "markdown") throw new TypeError("Expected markdown or html.");
  const en = english(options.lang);
  const title = (en ? "Decision report · " : "判定レポート · ") + report.individual;
  const sections: [string, string][] = [];
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const input = options.facts ?? (report as IndividualReport & { facts?: FactsJSON }).facts;
  const facts = input && options.scope !== "all" ? scopedFacts(input, report.individual) : input;
  sections.push([en ? "Inputs" : "入力", json(facts ?? { types: report.types, values: report.values })]);
  if (calculations) {
    const lines = Object.entries(calculations.results).map(([name, result]) => {
      const parts = [name + " = " + JSON.stringify(calculations.formulas[name]) + " → " + (result.value ?? "?")];
      for (const step of result.steps) {
        parts.push(step.operation + "(" + step.inputs.map(v => v ?? "?").join(", ") + ") → " + (step.result ?? "?"));
      }
      if (result.missing.length) parts.push((en ? "Missing " : "不足 ") + JSON.stringify(result.missing));
      if (result.sources.length) parts.push((en ? "Sources " : "出典 ") + result.sources.join(", "));
      return parts.join("\n");
    });
    if (options.applied) lines.push((en ? "Applied " : "推論に使用 ") + JSON.stringify(options.applied));
    sections.push([en ? "Calculations" : "計算過程", lines.join("\n\n")]);
  }
  if (!calculations && report.calculated) {
    sections.push([en ? "Calculations" : "計算過程", report.calculated.map(c => [
      c.property + " = " + c.formula + " → " + (c.value ?? "?"),
      ...Object.entries(c.expressions).map(([name, text]) => name + " = " + text),
      ...c.steps.map(s => s.operation + "(" + s.inputs.map(v => v ?? "?").join(", ") + ") → " + (s.result ?? "?")),
      ...(c.missing.length ? [(en ? "Missing " : "不足 ") + JSON.stringify(c.missing)] : []),
      ...(c.sources.length ? [(en ? "Sources " : "出典 ") + c.sources.join(", ")] : []),
    ].join("\n")).join("\n\n")]);
  }
  if (decision) {
    sections.push([en ? "Decision table" : "決定表", [decision.status + " · " + (decision.outcome ?? "—"),
      ...decision.trace.map(r => (decision.selected.includes(r.id) ? "✓ " : "  ") +
        r.id + " [" + r.priority + "] " + r.status + " → " + (r.outcome ?? "notApplicable"))].join("\n")]);
  }
  const sources = new Set<string>();
  for (const c of report.concepts) {
    sections.push([(c.label || c.concept) + " · " + c.status, c.explanation]);
    for (const s of [...c.citations, ...(c.factSources ?? [])]) sources.add(JSON.stringify(s));
  }
  if (sources.size) sections.push([en ? "Sources" : "出典", [...sources].join("\n")]);
  if (format === "html") {
    return '<!doctype html>\n<html lang="' + (en ? "en" : "ja") + '"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      "<title>" + escapeHTML(title) + "</title><style>body{max-width:52rem;margin:3rem auto;padding:0 1rem;font:16px/1.6 system-ui;color:#173447}h2{border-bottom:1px solid #a7c1c9;font-size:1.1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}section{break-inside:avoid}</style><body>" +
      "<h1>" + escapeHTML(title) + "</h1>" + sections.map(([heading, body]) =>
        "<section><h2>" + escapeHTML(heading) + "</h2><pre>" + escapeHTML(body) + "</pre></section>").join("\n") +
      "</body></html>\n";
  }
  const heading = (s: string) => escapeHTML(s.replace(/[\r\n]/g, " ")).replace(/[\\*_[\]!`~|]/g, "\\$&");
  const block = (s: string) => s.split(/\r\n?|\n/).map(line => "    " + line).join("\n");
  return "# " + heading(title) + "\n\n" + sections.map(([h, b]) => "## " + heading(h) + "\n\n" + block(b)).join("\n\n") + "\n";
}
