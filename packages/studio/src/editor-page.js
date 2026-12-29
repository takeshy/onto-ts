import { generateHTML, generateWebComponent } from "onto-ts-core";
import { displayLabel, previewHTML } from "onto-ts-core/integration";
import { el, input, button, select, field } from "./editor-controls.js";

export function openPageExport(schema, lang, basename, tests, download, table) {
  const t = (en, ja) => lang === "ja" ? ja : en;
  const dialog = el("dialog", "try-form web-export");
  const heading = t("Export a web page", "Webページを書き出す");
  dialog.setAttribute("aria-label", heading);
  const head = el("div", "try-bar");
  head.append(el("h2", "", heading), button("×", "icon-action", () => dialog.close(), t("Close", "閉じる")));
  const layout = el("div", "export-body"), settings = el("div", "export-settings");
  const preview = el("div", "page-preview");
  preview.setAttribute("aria-label", t("Interactive preview", "操作プレビュー"));
  const concepts = [...schema.concepts.values()];
  const choices = list => Object.fromEntries(list.map(c => [c.name, displayLabel(c, lang) || c.name]));
  const defined = concepts.filter(c => c.axioms.length);
  if (!defined.length && !table) throw new Error(t("No concept has rules to decide.", "判定規則がある概念が必要です。"));
  const format = field(settings, t("Export format", "出力形式"), "format", select({
    html: t("Standalone HTML", "単一 HTML"), js: "Web Component (.js)",
  }));
  const slug = basename.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "decision";
  const element = field(settings, t("Custom element name", "タグ名"), "element", input("text", "onto-" + slug));
  element.spellcheck = false;
  const filename = slug + ".js";
  const targets = choices(defined);
  if (defined.length > 1) targets["@multiple"] = t("Multiple decisions", "複数の判定");
  if (table) targets["@table"] = t("Decision table", "決定表");
  const concept = field(settings, t("Decision", "判定対象"), "concept", select(targets, table ? "@table" : undefined));
  const list = el("fieldset", "export-concepts");
  list.append(el("legend", "", t("Choose two or more decisions", "判定を2つ以上選択")));
  const checks = defined.map(c => {
    const row = el("label", "try-all");
    const check = input("checkbox", c.name, false);
    check.name = "concepts";
    row.append(check, el("span", "", displayLabel(c, lang) || c.name));
    list.append(row);
    return check;
  });
  settings.append(list);
  const subject = field(settings, t("Input type", "入力対象"), "subject",
    select({ "": t("Automatic", "自動選択"), ...choices(concepts) }, ""));
  const title = field(settings, t("Page title", "ページタイトル"), "title", input("text", schema.title, false));
  const version = field(settings, t("Rule version", "規程の版"), "ruleVersion", input("text", schema.version, false));
  version.placeholder = t("Blank shows the rule ID", "空欄ならルールIDを表示");
  const date = field(settings, t("Revision date", "改定日"), "revisionDate", input("date", "", false));
  settings.append(el("p", "form-note", t("If omitted, the page shows the export date.", "改定日を省略すると出力日が表示されます。")));
  const description = field(settings, t("Description", "説明文"), "description", el("textarea"));
  description.value = schema.comment ?? "";
  const theme = field(settings, t("Accent color", "テーマカラー"), "theme", input("color", "#11685e"));
  const flags = {}, captions = {};
  for (const [key, label] of Object.entries({
    explanation: t("Reasoning and suggestions", "判定理由・成立する入力例"),
    citations: t("Sources", "出典"), diagram: t("Rule diagram", "判定条件の図解"), print: t("Print / PDF", "印刷・PDF保存"),
  })) {
    const row = el("label", "try-all");
    captions[key] = el("span", "", label);
    const control = input("checkbox", "", false);
    control.checked = true;
    flags[key] = control;
    row.append(control, captions[key]);
    settings.append(row);
  }
  function options() {
    const multiple = concept.value === "@multiple";
    const selected = checks.filter(c => c.checked).map(c => c.value);
    if (multiple && selected.length < 2) throw new Error(t("Choose at least two decisions.", "判定を2つ以上選択してください。"));
    if (!date.validity.valid) throw new Error(t("Check the revision date.", "改定日を確認してください。"));
    const target = concept.value === "@table" ? { table } : {
      ...(multiple ? { concepts: selected } : { concept: concept.value }),
      ...(subject.value ? { subject: subject.value } : {}),
    };
    return {
      lang, ...target, ruleVersion: version.value, ...(date.value ? { revisionDate: date.value } : {}),
      title: title.value, description: description.value, theme: theme.value,
      ...Object.fromEntries(Object.entries(flags).map(([key, c]) => [key, c.checked])),
    };
  }
  const error = el("div", "fail");
  error.setAttribute("role", "alert");
  const save = button(t("Download HTML", "HTMLを保存"), "primary", () => {
    try {
      if (format.value === "js") {
        const script = generateWebComponent(schema, { ...options(), element: element.value, tests });
        download(filename, script, "text/javascript");
      } else {
        download(basename + ".html", generateHTML(schema, { ...options(), tests }), "text/html");
      }
    } catch (e) { error.textContent = e.message; }
  });
  settings.append(el("p", "form-note", t("The file includes all rules and sources. Test data and preview answers stay out of it.",
    "全ルールと出典を含むファイルです。テストデータとプレビューの回答は含みません。")));
  const snippet = field(settings, t("Embed code", "埋め込みコード"), "snippet", el("textarea"));
  snippet.readOnly = true;
  snippet.spellcheck = false;
  snippet.rows = 4;
  snippet.onfocus = () => snippet.select();
  settings.append(error, save);
  function update() {
    const component = format.value === "js";
    element.parentElement.hidden = snippet.parentElement.hidden = !component;
    flags.print.parentElement.hidden = component;
    save.textContent = save.title = component ? t("Download JS", "JSを保存") : t("Download HTML", "HTMLを保存");
    save.setAttribute("aria-label", save.textContent);
    const useTable = concept.value === "@table";
    list.hidden = concept.value !== "@multiple";
    subject.parentElement.hidden = useTable;
    captions.diagram.textContent = useTable ? t("Show decision table", "決定表を表示") : t("Rule diagram", "判定条件の図解");
    captions.explanation.textContent = useTable ? t("Row reasoning", "各行の判定理由")
      : !list.hidden ? t("Reasoning for each decision", "判定ごとの理由") : t("Reasoning and suggestions", "判定理由・成立する入力例");
    try {
      previewHTML(preview, schema, options(), component ? element.value : undefined);
      snippet.value = component ? `<script src="./${filename}"></script>\n<${element.value}></${element.value}>` : "";
      error.textContent = "";
      save.disabled = false;
    } catch (e) {
      snippet.value = "";
      preview.shadowRoot?.replaceChildren();
      error.textContent = e.message;
      save.disabled = true;
    }
  }
  settings.oninput = update;
  layout.append(settings, preview);
  dialog.append(head, layout);
  document.body.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  update();
}
