import { openTable, tableFor } from "/dist/editor-table.js";
import { compareResults } from "onto-ts-core/integration";
import { openDecision, appendCoverage } from "/dist/editor-decision.js";
import { createCaseView } from "/dist/editor-cases-view.js";
import { newTests, renameIndividual, statusNamesFor } from "/dist/editor-cases.js";
import { normalizeEditorLang } from "/dist/editor-i18n.js";
import { createDiagram } from "/dist/editor-view.js";
import { openOverview } from "/dist/editor-overview.js";
import { createPlugins } from "./plugins.js";
import { createHistory } from "./history.js";
import { createWorkspace } from "./workspace.js";
import { saveControls, workspaceSaveState } from "/dist/editor-files.js";
import { createRecovery } from "/dist/editor-recovery.js";
import { singleFileFolder } from "/dist/editor-projects.js";
import {
  createSuiteRunner, generateCombinationTests, answerQuestion, extractOntologyTests, generateBoundaryTests,
  generateTypes, renderDecisionReport, schemaToJSON, validateOntology, worldFromFacts,
} from "onto-ts-core";

const $ = id => document.getElementById(id);
const pretty = value => JSON.stringify(value, null, 2);
const STORAGE_KEY = "onto-ts-studio-lang";

function initialLang(preferences) {
  const param = new URLSearchParams(location.search).get("lang");
  if (param) return normalizeEditorLang(param);
  try {
    const saved = preferences.getItem(STORAGE_KEY);
    if (saved) return normalizeEditorLang(saved);
  } catch {}
  return "en";
}

/** Mount one editor in the current document. Dispose before replacing its DOM. */
export function mountStudio({ request = fetch, connectLive, preferences, language, chatStore, library, pickers = window, recovery = true } = {}) {
  const controller = new AbortController();
  const input = $("input"), output = $("output");
  const content = { definition: "", tests: "" };
  const positions = {};
  if (!preferences) {
    try { preferences = localStorage; } catch {}
  }
  let lang = language ?? initialLang(preferences);
  // The results on screen, which the overview can color by. Empty while the rules or the tests have an error.
  let shown = [];
  let tab = "diagram", original, filename, basename, schema, cases, timer, selected = 0;
  let linkedModule;
  let source = { format: "md" };
  let session;
  const emptyProject = () => !$("empty-project").hidden;
  const changed = full => session?.changed(full);
  let rawTests = false, selectResult, baseline, baselineDefinition, lastValidation, selectedResult;
  const runners = new WeakMap();
  function runTests(rules, blocks) {
    let runner = runners.get(rules);
    if (!runner || runner.lang !== lang) {
      runner = { lang, run: createSuiteRunner(rules, { lang, coverage: true, basis: true }) };
      runners.set(rules, runner);
    }
    return runner.run(blocks);
  }

  function ui() {
    return lang === "ja"
      ? {
          loading: "読み込み中",
          editorAria: "オントロジーエディタ",
          diagram: "図解",
          definition: "ルール定義",
          tests: "テストデータ",
          undo: "元に戻す",
          redo: "やり直す",
          listMode: "一覧",
          format: "整形",
          graphAria: "概念と関係図",
          caseViewAria: "テストデータ一覧",
          editHint: "条件をクリックして編集",
          resultsAria: "判定結果",
          resultsHeading: "テスト結果",
          run: "再実行",
          boundaries: "＋ 境界値テストを追加",
          saveTypes: "型を保存 .ts",
          numPlaceholder: "数値を入力",
          valPlaceholder: "値を入力",
          previewResult: (s) => "試算結果　" + s + "（テストデータは変更されません）",
          tryBtn: "試算",
          proofHeading: "判定の根拠",
          factSource: (s) => "入力の出典　" + s,
          ruleSource: (s) => "規則の出典　" + s,
          defErrTitle: "ルール定義\n",
          testErrTitle: "テストデータ\n",
          caseErrTitle: (n) => "ケース " + n + "\n",
          summary: (c, p) => c + " 概念　 /　 " + p + " プロパティ",
          valid: "検証済み",
          checkInput: "入力を確認",
          metricPass: "テスト成功",
          metricRules: "ルール網羅",
          metricConcepts: "概念網羅",
          addTestsWarning: "テストデータを追加してください。",
          noExpWarning: (n) => "ケース " + n + "　期待値がないので判定のみ表示します。",
          colHeaders: ["個体 / 概念", "期待値", "判定", ""],
          noBoundaries: "追加できる境界値テストはありません。",
          addedBoundaries: (n) => n + " 件を追加しました。現在のルールで生成した期待値を確認してください。",
          sampleErr: "サンプルを開けません。",
          sep: "　",
        }
      : {
          loading: "Loading",
          editorAria: "Ontology editor",
          diagram: "Diagram",
          definition: "Rules JSON",
          tests: "Test data",
          undo: "Undo",
          redo: "Redo",
          listMode: "Cards",
          format: "Format",
          graphAria: "Concepts and relations diagram",
          caseViewAria: "Test data cards",
          editHint: "Click a condition to edit",
          resultsAria: "Test results",
          resultsHeading: "Test results",
          run: "Re-run",
          boundaries: "+ Add boundary tests",
          saveTypes: "Save types .ts",
          numPlaceholder: "Enter a number",
          valPlaceholder: "Enter a value",
          previewResult: (s) => "Preview: " + s + " (test data is unchanged)",
          tryBtn: "Try",
          proofHeading: "Explanation",
          factSource: (s) => "Input source: " + s,
          ruleSource: (s) => "Rule citation: " + s,
          defErrTitle: "Rules JSON\n",
          testErrTitle: "Test data\n",
          caseErrTitle: (n) => "Case " + n + "\n",
          summary: (c, p) => c + (c === 1 ? " concept" : " concepts") + " / " + p + (p === 1 ? " property" : " properties"),
          valid: "Validated",
          checkInput: "Check input",
          metricPass: "Tests passed",
          metricRules: "Rule coverage",
          metricConcepts: "Concept coverage",
          addTestsWarning: "Add test data to run checks.",
          noExpWarning: (n) => "Case " + n + ": no expectations set; showing actual outcomes only.",
          colHeaders: ["Individual / Concept", "Expected", "Actual", ""],
          noBoundaries: "No additional boundary tests to add.",
          addedBoundaries: (n) => "Added " + n + (n === 1 ? " case" : " cases") + ". Review generated expectations against your specification.",
          sampleErr: "Failed to load the sample ontology.",
          sep: ": ",
        };
  }

  function applyStaticLabels() {
    const t = ui();
    document.documentElement.lang = lang;
    $("lang-en").setAttribute("aria-pressed", String(lang === "en"));
    $("lang-ja").setAttribute("aria-pressed", String(lang === "ja"));
    $("empty-heading").textContent = lang === "ja" ? "ファイルを追加して始めましょう" : "Add files to get started";
    $("empty-add-files").textContent = lang === "ja" ? "ファイルを追加" : "Add files";
    $("empty-add-folder").textContent = lang === "ja" ? "フォルダから一括追加" : "Add folder contents";
    $("empty-hint").textContent = lang === "ja" ? "このプロジェクトに追加します。別のプロジェクトで作業するときは、左上の「プロジェクトを切り替え」を使います。"
      : "Files are added to this project. Use Switch project at the top left to work in another one.";
    $("editor-section").setAttribute("aria-label", t.editorAria);
    $("diagram-label").textContent = t.diagram;
    $("definition").textContent = t.definition;
    $("tests").textContent = t.tests;
    $("undo").title = t.undo;
    $("undo").setAttribute("aria-label", t.undo);
    $("redo").title = t.redo;
    $("redo").setAttribute("aria-label", t.redo);
    $("test-mode").textContent = rawTests ? t.listMode : "JSON";
    $("format-label").textContent = t.format;
    $("test-format").textContent = t.format;
    $("graph").setAttribute("aria-label", t.graphAria);
    $("case-view").setAttribute("aria-label", t.caseViewAria);
    $("edit-hint").textContent = t.editHint;
    $("results-section").setAttribute("aria-label", t.resultsAria);
    $("results-heading").textContent = t.resultsHeading;
    $("table").textContent = lang === "ja" ? "決定表" : "Decision table";
    $("try-form").textContent = lang === "ja" ? "判定フォーム" : "Try form";
    $("combinations").textContent = lang === "ja" ? "＋ 組合せ" : "+ Combinations";
    $("run-label").textContent = t.run;
    $("boundaries").textContent = t.boundaries;
    $("types").textContent = t.saveTypes;
    $("web-page").textContent = lang === "ja" ? "Webページ" : "Web page";
  }

  const inList = () => tab === "tests" && !rawTests;
  const getLang = () => lang;
  const caseView = createCaseView($("case-view"), $("case-history"), (text, id) => {
    content.tests = text;
    message();
    render({ internal: true, id });
  }, index => selectResult?.(index, "list"), getLang);
  const tabs = ["diagram", "definition", "tests"];
  const diagram = createDiagram($("graph"), text => {
    content.definition = text;
    message();
    render();
  }, () => showTab("definition"), getLang, { renameFacts(from, to) {
    if (!content.tests?.trim()) return;
    const renamed = renameIndividual(schema, cases, from, to, lang);
    content.tests = JSON.stringify(renamed.length === 1 && !content.tests.trimStart().startsWith("[") ? renamed[0] : renamed, null, 2);
  }, openOverview(model, onOpen) {
    const snapshots = new Map();
    openOverview({ model, lang, onOpen, results: shown, selected,
      snapshotFor(caseNumber) {
        if (!snapshots.has(caseNumber)) {
          const { expected: _expected, ...facts } = cases[caseNumber - 1];
          snapshots.set(caseNumber, worldFromFacts(schema, facts).reason());
        }
        return snapshots.get(caseNumber);
      } });
  } });

  function ready() {
    if (emptyProject()) return true;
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
    if (controller.signal.aborted) return;
    $("notice").hidden = !text;
    $("notice").textContent = text;
  }
  function safe(action) {
    return async () => {
      try { await action(); } catch (error) { message(error.message); }
    };
  }
  function download(filename, contents, mime = "text/plain") {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([contents], { type: mime + ";charset=utf-8" }));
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
    changed();
    if (!$("code").hidden) positions[tab] = input.scrollTop;
    tab = name;
    rawTests = name === "tests" && raw;
    const visual = tab === "diagram";
    for (const key of tabs) $(key).setAttribute("aria-pressed", String(key === tab));
    $("code").hidden = $("position").hidden = visual || inList();
    $("format").hidden = tab !== "definition";
    $("test-mode").hidden = tab !== "tests";
    $("test-mode").textContent = rawTests ? ui().listMode : "JSON";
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
    const t = ui();
    const labels = statusNamesFor(lang);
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
      answer.placeholder = question.type === "integer" ? t.numPlaceholder : t.valPlaceholder;
    }
    const result = element("p", "preview");
    form.onsubmit = event => {
      event.preventDefault();
      try {
        const value = question.type === "integer" ? Number(answer.value)
          : question.type === "boolean" ? answer.value === "true" : answer.value;
        const next = answerQuestion(snap, question, value);
        result.textContent = t.previewResult(labels[next.status(check.individual, check.concept)]);
      } catch (error) { result.textContent = error.message; }
    };
    form.append(label, answer, element("button", "accent", t.tryBtn), result);
    panel.append(form);
  }
  function showProof(panel, check) {
    const t = ui();
    const { expected, ...facts } = cases[check.caseNumber - 1];
    const snap = worldFromFacts(schema, facts).reason();
    const { individual, concept } = check;
    const opts = { concepts: [concept], lang };
    const current = snap.report(individual, opts);
    const report = current.concepts[0];
    panel.replaceChildren(element("h3", "", t.proofHeading));
    const question = snap.nextQuestion(individual, opts);
    if (question) previewQuestion(panel, snap, check, question);
    for (const line of report.explanation.split("\n")) {
      panel.append(element("p", "reason", line.trim().replace(/(^|\s):(?=\w)/g, "$1")));
    }
    for (const source of report.factSources ?? []) panel.append(element("p", "source-ref", t.factSource(source.name)));
    for (const citation of report.citations) panel.append(element("p", "source-ref", t.ruleSource(citation.title || citation.id)));
    if (check.basisChanged) {
      const previous = worldFromFacts(baseline, facts).reason().report(individual, opts).concepts[0];
      const detail = element("details", "coverage-info");
      detail.append(element("summary", "", lang === "ja" ? "変更前の根拠と出典" : "Original evidence and sources"));
      detail.append(element("p", "reason", previous.explanation));
      for (const source of [...previous.citations, ...(previous.factSources ?? [])]) {
        detail.append(element("p", "source-ref", source.title || source.name || source.id));
      }
      panel.append(detail);
    }
    for (const format of ["markdown", "html"]) {
      const ext = format === "html" ? "html" : "md";
      const save = element("button", "quiet", (lang === "ja" ? "レポート " : "Report ") + ext.toUpperCase());
      save.onclick = () => download("decision." + ext, renderDecisionReport(current, { format, lang, facts }));
      panel.append(save);
    }
  }

  function render({ internal = false, id, initialIndex } = {}) {
    if (emptyProject()) return;
    const t = ui();
    const labels = statusNamesFor(lang);
    clearTimeout(timer);
    timer = undefined;
    folder.remember();
    selectResult = null;
    selectedResult = undefined;
    output.replaceChildren();
    linkedModule = undefined;
    shown = [];
    $("diagram").disabled = $("tests").disabled = false;
    $("save").disabled = $("table").disabled = $("try-form").disabled = $("combinations").disabled = $("boundaries").disabled = $("web-page").disabled = $("types").disabled = true;
    try {
      if (lastValidation?.text !== content.definition || lastValidation.lang !== lang) {
        lastValidation = { text: content.definition, lang, result: validateOntology(content.definition, { draft: true, lang }) };
      }
      const validated = lastValidation.result;
      if (!validated.ok && !original && content.tests === "[]") {
        linkedModule = folder.linkedModule();
        if (linkedModule) {
          if (tab !== "definition") showTab("definition");
          $("diagram").disabled = $("tests").disabled = true;
          $("save").disabled = $("compare").disabled = false;
          $("summary").textContent = linkedModule.path;
          $("validity").className = "ok";
          $("validity").textContent = lang === "ja" ? "結合時に有効" : "Linked module";
          output.append(element("p", "linked-info", lang === "ja"
            ? "依存先を含めて検証しました。ここではモジュールの JSON を編集します。結合結果は「フォルダを検証」から保存できます。"
            : "Validated with dependencies. Edit this module as JSON. Download the linked schema from Validate folder."));
          revisions.record({ ...currentRevision(), linkedDefinition: linkedModule.definition }, revisionLabel);
          return;
        }
      }
      if (!validated.ok) throw new Error(t.defErrTitle + validated.issues.map(i => i.path + t.sep + i.message).join("\n"));
      schema = validated.schema;
      $("types").disabled = false;
      $("title").textContent = schema.title || basename;
      $("summary").textContent = t.summary(schema.concepts.size, schema.properties.size);
      let parsed;
      try { parsed = JSON.parse(content.tests); } catch (e) { throw new Error(t.testErrTitle + e.message); }
      cases = Array.isArray(parsed) ? parsed : [parsed];
      const blocks = cases.map(item => JSON.stringify(item));
      const suite = runTests(schema, blocks);
      $("web-page").disabled = !!cases.length && !!suite.failed;
      const comparison = baseline && content.definition !== baselineDefinition && cases.length
        ? compareResults(runTests(baseline, blocks), suite) : null;
      const invalid = suite.errors.filter(e => e.code !== "no_expectations");
      if (invalid.length) {
        const unavailable = comparison?.uncomparable ? (lang === "ja" ? "比較不能 " + comparison.uncomparable + " 件" :
          comparison.uncomparable + " unavailable checks") + "\n" : "";
        throw new Error(unavailable + invalid.map(e => t.caseErrTitle(e.caseNumber) + e.message).join("\n"));
      }
      $("save").disabled = $("table").disabled = $("try-form").disabled = $("combinations").disabled = $("boundaries").disabled = false;
      $("validity").className = "ok";
      $("validity").textContent = t.valid;
      revisions.record(currentRevision(), revisionLabel);
      $("compare").disabled = false;
      const { passed, coverage } = suite;
      const checkKey = c => JSON.stringify([c.caseNumber, c.individual, c.concept]);
      const changedBases = new Set(comparison?.comparisons.filter(c => c.basisChanged).map(checkKey));
      const checks = suite.checks.map(check => ({ ...check, basisChanged: changedBases.has(checkKey(check)) }));
      const checked = checks.length;
      shown = checks;
      const summary = element("div", "metrics");
      for (const [title, count, total] of [
        [t.metricPass, passed, checked], [t.metricRules, coverage.rules.covered, coverage.rules.total],
        [t.metricConcepts, coverage.concepts.covered, coverage.concepts.total],
      ]) {
        const metric = element("div", "metric");
        const value = element("strong", title === t.metricPass ? (count === total ? "pass" : "fail") : "", count);
        value.append(element("small", "", " / " + total));
        const progress = element("progress", "");
        progress.max = total || 1;
        progress.value = count;
        metric.append(element("span", "", title), value, progress);
        summary.append(metric);
      }
      output.append(summary);
      appendCoverage(output, lang, coverage, comparison, checks, pos => selectResult?.(pos, "results"));
      for (const issue of validated.lint) output.append(element("p", "warning", issue.path + t.sep + issue.message));
      for (const e of suite.errors) {
        if (!e.caseNumber) {
          output.append(element("p", "warning", t.addTestsWarning));
          continue;
        }
        output.append(element("p", "warning", t.noExpWarning(e.caseNumber)));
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
      for (const text of t.colHeaders) head.append(element("span", "", text));
      rows.append(head);
      const panel = element("div", "details");
      const choose = (index, origin) => {
        if (origin === "results" && inList() && !caseView.ready()) return;
        selected = index;
        if (origin !== "initial") changed();
        const { caseNumber, individual, concept } = checks[index];
        selectedResult = { caseNumber, individual, concept };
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
      $("validity").textContent = t.checkInput;
      output.replaceChildren(element("div", "error", error.message));
    } finally {
      saves.update(source);
      changed();
    }
  }

  function switchLang(next) {
    if (next === lang || !ready()) return;
    lang = next;
    plugins.translate();
    revisions.translate();
    folder.translate();
    session?.translate();
    try { preferences.setItem(STORAGE_KEY, lang); } catch {}
    applyStaticLabels();
    if (tab === "diagram" && content.definition) diagram.show(content.definition);
    if (content.definition) render({ internal: true });
  }

  function load(text, name) {
    const valid = validateOntology(text, { draft: true, lang });
    if (!valid.ok) throw new Error(valid.issues.map(i => i.path + " " + i.message).join("\n"));
    const tests = extractOntologyTests(text).map(block => JSON.parse(block));
    if (!folder.canReplace()) return;
    const definition = pretty(schemaToJSON(valid.schema));
    const testText = pretty(tests.length === 1 ? tests[0] : tests);
    const doc = { definition, tests: testText, original: /^\s*[\[{]/.test(text) ? null : text, filename: name,
      source: { format: "md", sample: true } };
    restoreWorkspace({ folder: singleFileFolder("default", name), files: [{ path: name, doc, original: doc }] });
  }

  let revisionLabel = "";
  function currentRevision() {
    return { ...content, original, filename, basename, baseline, baselineDefinition, selected, source };
  }
  function capture() {
    return { ...currentRevision(), tab, rawTests, caseIndex: caseView.index(),
      scrollTop: $("code").hidden ? 0 : input.scrollTop };
  }
  function restoreRevision(state) {
    ({ original, filename, basename, baseline, baselineDefinition, selected, source } = state);
    if (!baseline && baselineDefinition) {
      const initial = validateOntology(baselineDefinition, { draft: true, lang });
      if (initial.ok) baseline = initial.schema;
    }
    content.definition = state.definition;
    content.tests = state.tests;
    diagram.reset();
    caseView.reset();
    message();
    showTab("diagram");
    render();
  }
  const revisions = createHistory({
    getLang, ready,
    restore(state) {
      plugins.reset();
      revisionLabel = lang === "ja" ? "復元" : "Restored";
      try { restoreRevision(state); } finally { revisionLabel = ""; }
    },
  });
  const folder = createWorkspace({
    getLang, message, download, pickers, changed,
    begin(name, add) {
      plugins.reset();
      if (add && emptyProject()) return session?.name();
      session?.begin(name);
    },
    recoverable: () => session?.recoverable(),
    save(path, anchor) {
      if (!ready()) return;
      if (timer !== undefined) render();
      folder.remember();
      if (anchor) {
        const canCopy = !path || (!!folder.document(path) && (path !== folder.path() || !$("save").disabled));
        return saves.showMenu(anchor, path ? [path] : folder.paths(), !path, canCopy);
      }
      return path ? saves.saveFile(path) : saves.saveAll(folder.modified());
    },
    removed(path) {
      if (!folder.path()) {
        plugins.reset();
        showEmptyProject();
        return;
      }
      plugins.reset($("ai-folder").checked ? undefined : "ai", { removed: path });
      if (linkedModule) {
        $("summary").textContent = "";
        render();
      }
    },
    ready() {
      if (!ready()) return false;
      if (timer !== undefined) render();
      return true;
    },
    capture, activate,
  });
  function activate(state, name, log) {
    $("empty-project").hidden = true;
    plugins.reset(undefined, "tab");
    revisions.use(log);
    lastValidation = selectedResult = undefined;
    $("compare").disabled = !log.entries.length;
    $("summary").textContent = "";
    $("title").textContent = name;
    input.scrollTop = positions.definition = positions.tests = 0;
    if (!state.basename) {
      const initial = validateOntology(state.definition, { draft: true, lang });
      state = { ...state, selected: 0, basename: name.replace(/\.[^.]+$/, ""),
        baselineDefinition: state.definition, baseline: initial.ok ? initial.schema : undefined,
        tab: initial.ok ? "diagram" : "definition" };
    }
    restoreRevision(state);
    if (!linkedModule && state.tab !== "diagram") showTab(state.tab, state.rawTests, state.caseIndex);
    if (!$("code").hidden) input.scrollTop = state.scrollTop ?? 0;
  }
  const plugins = createPlugins({
    request, connectLive, preferences, chatStore, library,
    chatFile: () => folder.path() && !source.sample && !source.single ? folder.rootName() + "/" + folder.path() : filename ?? "ontology.md",
    getLang, ready, error: error => message(error.message),
    snapshot: (includeFolder = $("ai-folder").checked, includeTests = true) => ({ ...content, lang, original,
      path: folder.path(), linked: linkedModule?.path, workspace: includeFolder ? folder.sources(includeTests) : undefined,
      selection: { concept: tab === "diagram" ? diagram.selection() : undefined, result: selectedResult } }),
    apply(proposal, label = "AI") {
      revisionLabel = label;
      try { return applyProposal(proposal); } finally { revisionLabel = ""; }
    },
  });
  function applyProposal(proposal) {
    if (proposal.impact.mode === "tests") {
      if (!inList()) showTab("tests");
      caseView.append(proposal.addition);
    } else if (proposal.impact.mode === "edit") {
      if (tab !== "diagram") showTab("diagram");
      diagram.replace(proposal.definition);
    } else {
      const previous = currentRevision();
      const valid = validateOntology(proposal.definition, { draft: true, lang });
      if (!valid.ok) throw new Error(valid.issues[0].message);
      plugins.reset("ai");
      restoreRevision({ original: null, source: { format: "md" }, basename: "ontology", selected: 0, baseline: valid.schema,
        definition: proposal.definition, baselineDefinition: proposal.definition, tests: pretty(proposal.addition) });
      return () => { plugins.reset("ai"); restoreRevision(previous); };
    }
  }
  applyStaticLabels();
  $("lang-en").onclick = () => switchLang("en");
  $("lang-ja").onclick = () => switchLang("ja");
  const { addFiles, addFolder } = folder;
  $("upload-files").onclick = $("empty-add-files").onclick = addFiles;
  $("upload-folder").onclick = $("empty-add-folder").onclick = addFolder;

  for (const key of tabs) $(key).onclick = () => {
    if (key !== tab && ready()) showTab(key);
  };
  $("test-mode").onclick = () => { if (ready()) showTab("tests", !rawTests); };
  input.onscroll = sync;
  input.onselect = input.onkeyup = input.onclick = cursor;
  input.oninput = () => {
    content[tab] = input.value;
    folder.remember();
    changed();
    $("save").disabled = $("table").disabled = $("try-form").disabled = $("combinations").disabled = $("boundaries").disabled = $("web-page").disabled = $("types").disabled = true;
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
  const saves = saveControls({
    pickers, getLang, download, message, remove: folder.remove, signal: controller.signal,
    requiresJSON(path) {
      if (path === folder.path()) return !!linkedModule;
      const doc = folder.document(path);
      return !doc.original && doc.tests === "[]" && !validateOntology(doc.definition, { draft: true, lang }).ok && !!folder.linkedModule(path);
    },
    current: state => state.source === (state.path ? folder.document(state.path)?.source : source),
    snapshot(path) {
      if (path && (path !== folder.path() || $("save").disabled)) {
        return workspaceSaveState(folder.document(path), path, lang, runTests, folder.linkedModule);
      }
      if (emptyProject() || !ready()) return;
      if (timer !== undefined) render();
      if ($("save").disabled) return;
      return { ...currentRevision(), path: folder.path(), cases: linkedModule ? [] : cases, schema, linked: !!linkedModule, lang };
    },
    saved(state, format) {
      if (state.path) folder.saved(state, format);
      if (state.source === source) {
        saves.update(source);
        changed();
      }
    },
  });
  $("types").onclick = safe(() => ready() && download(basename + ".ts", generateTypes(schema)));
  function exportPage(table) {
    return safe(async () => {
      const { openPageExport } = await import("/dist/editor-page.js");
      openPageExport(table ? tableFor(schema, { original, source }).rules(table) : schema, lang, basename, cases, download, table);
    })();
  }
  $("web-page").onclick = safe(() => {
    if (emptyProject() || !ready()) return;
    if (timer !== undefined) render();
    if (!$("web-page").disabled) return exportPage(tableFor(schema, { original, source }).table);
  });
  function addTests(generated, combination = false) {
    const tests = newTests(schema, cases, generated);
    if (!tests.length) return message(combination
      ? (lang === "ja" ? "追加できるテストはありません。" : "No new tests to add.") : ui().noBoundaries);
    if (!inList()) showTab("tests");
    caseView.append(tests);
    message(ui().addedBoundaries(tests.length));
  }
  $("boundaries").onclick = safe(() => {
    if (ready()) addTests(generateBoundaryTests(schema));
  });
  $("combinations").onclick = safe(() => {
    if (!ready()) return;
    const result = generateCombinationTests(schema, { limit: 128 });
    addTests(result.tests, true);
    if (result.truncated || result.skipped) {
      message($("notice").textContent + (lang === "ja" ? "　試行数 " : " Attempts ") + result.trials +
        (lang === "ja" ? " ・ 除外 " : " · skipped ") + result.skipped +
        (result.truncated ? (lang === "ja" ? "（上限に到達）" : " (limit reached)") : ""));
    }
  });
  $("table").onclick = safe(() => {
    if (ready()) openTable(schema, cases, lang, download, tableFor(schema, { original, source }), exportPage);
  });
  $("try-form").onclick = safe(() => {
    if (ready()) openDecision(schema, lang, download, test => addTests([test], true));
  });

  function showEmptyProject() {
    revisions.use();
    diagram.reset();
    caseView.reset();
    $("case-view").replaceChildren();
    $("color").replaceChildren();
    output.replaceChildren();
    clearTimeout(timer);
    timer = original = filename = basename = schema = cases = linkedModule = undefined;
    baseline = baselineDefinition = lastValidation = selectedResult = selectResult = undefined;
    source = { format: "md" };
    content.definition = content.tests = input.value = "";
    $("title").textContent = session?.name() ?? folder.rootName() ?? "";
    $("summary").textContent = "";
    $("compare").disabled = true;
    $("empty-project").hidden = false;
    message();
  }
  function restoreWorkspace(saved) {
    plugins.reset();
    if (saved.folder) folder.restore(saved.folder, saved.files);
    else folder.clear();
    if (saved.empty) showEmptyProject();
  }
  if (recovery) session = createRecovery({
    getLang, signal: controller.signal, restore: restoreWorkspace,
    ready() {
      if (!ready()) return false;
      if (timer !== undefined) render();
      return true;
    },
    async reset() {
      const response = await request("/examples/shipping.md", { signal: controller.signal });
      if (!response.ok) throw new Error(ui().sampleErr);
      folder.clear();
      load(await response.text(), "shipping.md");
    },
    actions: { addFiles, addFolder },
    capture(full) {
      if (emptyProject() || folder.path()) return folder.snapshot(full);
    },
  });
  const loaded = safe(async () => {
    const saved = await session?.load();
    if (controller.signal.aborted) return;
    if (content.definition) {
      session?.start(false);
      changed(true);
      return;
    }
    if (saved) {
      try {
        restoreWorkspace(saved);
        session.start(true);
        return;
      } catch (error) {
        session.failed(error);
        folder.clear();
      }
    }
    const response = await request("/examples/shipping.md", { signal: controller.signal });
    if (!response.ok) throw new Error(ui().sampleErr);
    const text = await response.text();
    if (controller.signal.aborted) return;
    const opened = !!content.definition;
    if (!opened) load(text, "shipping.md");
    session?.start(false, !opened);
    if (opened) changed(true);
  })();
  return { loaded: Promise.all([loaded, plugins.loaded]), openFolder: folder.open, dispose() {
    clearTimeout(timer);
    controller.abort();
    folder.dispose();
    plugins.dispose();
    for (const dialog of document.querySelectorAll("dialog.studio-dialog, dialog.try-form")) dialog.remove();
  } };
}
