import { createCaseView } from "/dist/editor-cases-view.js";
import { statusNames as labels } from "/dist/editor-cases.js";
import { createDiagram } from "/dist/editor-view.js";
import {
  answerQuestion, evaluateOntologySuite, extractOntologyTests, generateBoundaryTests,
  generateTypes, ontologyDocument, schemaToJSON, updateOntologyDocument, validateOntology, worldFromFacts,
} from "/dist/index.js";

const $ = id => document.getElementById(id);
const input = $("input"), output = $("output");
const pretty = value => JSON.stringify(value, null, 2);
const content = { definition: "", tests: "" };
const positions = {};
let tab = "diagram", original, basename, schema, cases, timer, selected = 0;
let rawTests = false, selectResult;
const inList = () => tab === "tests" && !rawTests;
const caseView = createCaseView($("case-view"), $("case-history"), (text, id) => {
  content.tests = text;
  message();
  render({ internal: true, id });
}, index => selectResult?.(index, "list"));
const tabs = ["diagram", "definition", "tests"];
const diagram = createDiagram($("graph"), text => {
  content.definition = text;
  message();
  render();
}, () => showTab("definition"));

function ready() {
  if (inList()) return caseView.ready();
  return tab !== "diagram" || diagram.ready();
}

function element(tag, cls, text) {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function message(text = "") {
  $("notice").hidden = !text;
  $("notice").textContent = text;
}
function safe(action) {
  return async () => {
    try { await action(); } catch (error) { message(error.message); }
  };
}
function download(filename, contents) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([contents], { type: "text/plain;charset=utf-8" }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function sync() {
  $("numbers").scrollTop = $("color").scrollTop = input.scrollTop;
  $("color").scrollLeft = input.scrollLeft;
}
function cursor() {
  const before = input.value.slice(0, input.selectionStart);
  $("position").textContent = "JSON    Ln " + before.split("\n").length + ", Col " + (before.length - before.lastIndexOf("\n"));
}
function paint() {
  const code = input.value;
  const colors = document.createDocumentFragment();
  let i = 0;
  for (const token of code.matchAll(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?|true|false|null/g)) {
    const str = token[0];
    const end = token.index + str.length;
    colors.append(code.slice(i, token.index), element("span", str[0] !== '"' ? "literal"
      : /^\s*:/.test(code.slice(end, end + 16)) ? "key" : "string", str));
    i = end;
  }
  colors.append(code.slice(i) + "\n");
  $("color").replaceChildren(colors);
  $("numbers").textContent = code.split("\n").map((_, j) => j + 1).join("\n") + "\n";
  cursor();
  sync();
}
function showTab(name, raw = false, initialIndex) {
  if (!$("code").hidden) positions[tab] = input.scrollTop;
  tab = name;
  rawTests = name === "tests" && raw;
  const visual = tab === "diagram";
  for (const key of tabs) $(key).setAttribute("aria-pressed", String(key === tab));
  $("code").hidden = $("position").hidden = visual || inList();
  $("format").hidden = tab !== "definition";
  $("test-mode").hidden = tab !== "tests";
  $("test-mode").textContent = rawTests ? "一覧" : "JSON";
  $("test-format").hidden = !rawTests;
  $("case-view").hidden = $("case-history").hidden = !inList();
  for (const id of ["graph", "history", "edit-hint"]) $(id).hidden = !visual;
  if (inList()) {
    render({ initialIndex });
    return;
  }
  if (visual) {
    diagram.show(content.definition);
    return;
  }
  input.setAttribute("aria-label", $(tab).textContent + " JSON");
  input.value = content[tab];
  input.scrollTop = positions[tab] || 0;
  paint();
}

function previewQuestion(panel, snap, check, question) {
  const form = element("form", "question");
  const label = element("label", "", question.question);
  label.htmlFor = "answer";
  const answer = element(question.choices ? "select" : "input", "");
  answer.id = "answer";
  answer.required = true;
  if (question.choices) {
    for (const v of question.choices) answer.add(new Option(String(v), String(v)));
  } else {
    answer.type = { integer: "number", date: "date" }[question.type] || "text";
    answer.placeholder = question.type === "integer" ? "数値を入力" : "値を入力";
  }
  const result = element("p", "preview");
  form.onsubmit = event => {
    event.preventDefault();
    try {
      const value = question.type === "integer" ? Number(answer.value)
        : question.type === "boolean" ? answer.value === "true" : answer.value;
      const next = answerQuestion(snap, question, value);
      result.textContent = "試算結果　" + labels[next.status(check.individual, check.concept)] + "（テストデータは変更されません）";
    } catch (error) { result.textContent = error.message; }
  };
  form.append(label, answer, element("button", "accent", "試算"), result);
  panel.append(form);
}
function showProof(panel, check) {
  const { expected, ...facts } = cases[check.caseNumber - 1];
  const snap = worldFromFacts(schema, facts).reason();
  const { individual, concept } = check;
  const opts = { concepts: [concept], lang: "ja" };
  const report = snap.report(individual, opts).concepts[0];
  panel.replaceChildren(element("h3", "", "判定の根拠"));
  const question = snap.nextQuestion(individual, opts);
  if (question) previewQuestion(panel, snap, check, question);
  for (const line of report.explanation.split("\n")) {
    panel.append(element("p", "reason", line.trim().replace(/(^|\s):(?=\w)/g, "$1")));
  }
  for (const source of report.factSources ?? []) panel.append(element("p", "source-ref", "入力の出典　" + source.name));
  for (const citation of report.citations) panel.append(element("p", "source-ref", "規則の出典　" + (citation.title || citation.id)));
}

function render({ internal = false, id, initialIndex } = {}) {
  clearTimeout(timer);
  selectResult = null;
  output.replaceChildren();
  $("save").disabled = $("boundaries").disabled = $("types").disabled = true;
  try {
    const validated = validateOntology(content.definition, { draft: true, lang: "ja" });
    if (!validated.ok) throw new Error("ルール定義\n" + validated.issues.map(i => i.path + "　" + i.message).join("\n"));
    schema = validated.schema;
    $("types").disabled = false;
    $("title").textContent = schema.title || basename;
    $("summary").textContent = schema.concepts.size + " 概念　 /　 " + schema.properties.size + " プロパティ";
    let parsed;
    try { parsed = JSON.parse(content.tests); } catch (e) { throw new Error("テストデータ\n" + e.message); }
    cases = Array.isArray(parsed) ? parsed : [parsed];
    const suite = evaluateOntologySuite(schema, cases, { lang: "ja", coverage: true });
    const invalid = suite.errors.filter(e => e.code !== "no_expectations");
    if (invalid.length) throw new Error(invalid.map(e => "ケース " + e.caseNumber + "\n" + e.message).join("\n"));
    $("save").disabled = $("boundaries").disabled = false;
    $("validity").className = "ok";
    $("validity").textContent = "検証済み";
    const { passed, coverage } = suite;
    const checks = [...suite.checks];
    const checked = checks.length;
    const summary = element("div", "metrics");
    for (const [title, count, total] of [
      ["テスト成功", passed, checked], ["ルール網羅", coverage.rules.covered, coverage.rules.total],
      ["概念網羅", coverage.concepts.covered, coverage.concepts.total],
    ]) {
      const metric = element("div", "metric");
      const value = element("strong", title === "テスト成功" ? (count === total ? "pass" : "fail") : "", count);
      value.append(element("small", "", " / " + total));
      const progress = element("progress", "");
      progress.max = total || 1;
      progress.value = count;
      metric.append(element("span", "", title), value, progress);
      summary.append(metric);
    }
    output.append(summary);
    for (const issue of validated.lint) output.append(element("p", "warning", issue.path + "　" + issue.message));
    for (const e of suite.errors) {
      if (!e.caseNumber) {
        output.append(element("p", "warning", "テストデータを追加してください。"));
        continue;
      }
      output.append(element("p", "warning", "ケース " + e.caseNumber + "　期待値がないので判定のみ表示します。"));
      const facts = cases[e.caseNumber - 1];
      const snap = worldFromFacts(schema, facts).reason();
      for (const individual of snap.records.keys()) {
        for (const concept of schema.concepts.keys()) {
          checks.push({ individual, concept, caseNumber: e.caseNumber, actual: snap.status(individual, concept) });
        }
      }
    }
    if (inList()) caseView.show({ schema, cases, checks, text: content.tests, internal, initialIndex });
    if (!checks.length) return;
    const rows = element("div", "rows");
    const head = element("div", "row head");
    for (const text of ["個体 / 概念", "期待値", "判定", ""]) head.append(element("span", "", text));
    rows.append(head);
    const panel = element("div", "details");
    const choose = (index, origin) => {
      if (origin === "results" && inList() && !caseView.ready()) return;
      selected = index;
      [...rows.querySelectorAll("button")].forEach((b, i) => b.setAttribute("aria-pressed", String(index === i)));
      showProof(panel, checks[index]);
      if (inList()) caseView.highlight(checks[index], origin === "results");
      if (origin === "list" || origin === "initial") {
        const row = rows.querySelector('[aria-pressed="true"]');
        rows.scrollTop += row.getBoundingClientRect().top - rows.getBoundingClientRect().top - head.offsetHeight;
        if (origin === "list" && output.getBoundingClientRect().top > window.innerHeight - 80) panel.scrollIntoView({ block: "nearest" });
      }
    };
    selectResult = choose;
    checks.forEach((check, index) => {
      const { individual, caseNumber, concept, expected, actual } = check;
      const button = element("button", "row");
      const id = element("span", "record", (cases.length > 1 ? "#" + caseNumber + "  " : "") + individual);
      id.append(element("small", "", concept));
      button.append(id, element("span", "expected", labels[expected] ?? "—"), element("span", "badge " + actual, labels[actual]),
        expected ? element("span", expected === actual ? "pass" : "fail", expected === actual ? "✓" : "×") : element("span", ""));
      button.onclick = () => choose(index, "results");
      rows.append(button);
    });
    output.append(rows, panel);
    if (inList()) {
      const matches = c => c.caseNumber === caseView.index() + 1 && (!id || c.individual === id);
      if (!checks[selected] || !matches(checks[selected])) {
        const first = checks.findIndex(matches);
        if (first >= 0) selected = first;
      }
    }
    choose(Math.min(selected, checks.length - 1), "initial");
  } catch (error) {
    if (inList()) caseView.showError(error.message);
    $("validity").className = "fail";
    $("validity").textContent = "入力を確認";
    output.replaceChildren(element("div", "error", error.message));
  }
}

function load(text, name) {
  const valid = validateOntology(text, { draft: true, lang: "ja" });
  if (!valid.ok) throw new Error(valid.issues.map(i => i.path + " " + i.message).join("\n"));
  const tests = extractOntologyTests(text).map(block => JSON.parse(block));
  original = /^\s*[\[{]/.test(text) ? null : text;
  basename = name.replace(/\.[^.]+$/, "");
  content.definition = pretty(schemaToJSON(valid.schema));
  content.tests = pretty(tests.length === 1 ? tests[0] : tests);
  message();
  selected = 0;
  input.scrollTop = positions.definition = positions.tests = 0;
  diagram.reset();
  caseView.reset();
  showTab("diagram");
  render();
}

for (const key of tabs) $(key).onclick = () => {
  if (key !== tab && ready()) showTab(key);
};
$("test-mode").onclick = () => { if (ready()) showTab("tests", !rawTests); };
input.onscroll = sync;
input.onselect = input.onkeyup = input.onclick = cursor;
input.oninput = () => {
  content[tab] = input.value;
  $("save").disabled = $("boundaries").disabled = $("types").disabled = true;
  message();
  paint();
  clearTimeout(timer);
  timer = setTimeout(render, 220);
};
$("format").onclick = $("test-format").onclick = safe(() => {
  content[tab] = pretty(JSON.parse(content[tab]));
  showTab(tab, rawTests);
  message();
  render();
});
$("run").onclick = () => {
  if (!ready()) return;
  message();
  render();
  output.scrollTop = 0;
};
$("open").onclick = () => ready() && $("file").click();
$("file").onchange = safe(async () => {
  const file = $("file").files[0];
  $("file").value = "";
  if (file) load(await file.text(), file.name);
});
$("save").onclick = safe(() => ready() && download(basename + ".md", original
  ? updateOntologyDocument(original, schema, cases) : ontologyDocument(schema, { facts: cases })));
$("types").onclick = safe(() => ready() && download(basename + ".ts", generateTypes(schema)));
$("boundaries").onclick = safe(() => {
  if (!ready()) return;
  const seen = new Set(cases.map(pretty));
  const tests = generateBoundaryTests(schema).filter(test => !seen.has(pretty(test)));
  if (!tests.length) return message("追加できる境界値テストはありません。");
  content.tests = pretty([...cases, ...tests]);
  selected = 0;
  showTab("tests", false, cases.length);
  message(tests.length + " 件を追加しました。現在のルールで生成した期待値を確認してください。");
});

await safe(async () => {
  const response = await fetch("/examples/shipping.md");
  if (!response.ok) throw new Error("サンプルを開けません。");
  load(await response.text(), "shipping.md");
})();
