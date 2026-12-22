import { ontologyDocument, schemaToJSON, schemaToJSONLD, schemaToTurtle, updateOntologyDocument, validateOntology } from "onto-ts-core";
import { safeRelativePath } from "./editor-workspace.js";
import { icon } from "./editor-controls.js";

const readable = {
  md: { description: "Markdown", accept: { "text/markdown": [".md"] } },
  json: { description: "JSON", accept: { "application/json": [".json"] } },
  jsonld: { description: "JSON-LD", accept: { "application/ld+json": [".jsonld"] } },
};

// Turtle is export only.
const formats = { ...readable, ttl: { description: "Turtle", accept: { "text/turtle": [".ttl"] } } };

export const openOptions = { multiple: true, types: [...Object.values(readable),
  { description: "Text", accept: { "text/plain": [".txt"] } }] };

async function contents(handle) {
  const file = await handle.getFile();
  // Preserve the BOM for in-place saves and fail closed on invalid UTF-8.
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
}

export async function readSource(file) {
  const raw = file.handle ? await contents(file.handle) : await file.text();
  const text = raw.replace(/^\uFEFF/, "");
  let format = "md";
  if (/^\s*[\[{]/.test(text)) {
    // The workspace reader reports invalid files individually.
    try { format = JSON.parse(text)?.format === "onto-schema/1" ? "json" : "jsonld"; }
    catch { format = "json"; }
  }
  return { text, source: { format, handle: file.handle, raw: file.handle ? raw : undefined } };
}

export async function directoryFiles(directory, root = directory.name, files = []) {
  for await (const entry of directory.values()) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const path = root + "/" + entry.name;
    if (entry.kind === "directory") await directoryFiles(entry, path, files);
    else files.push({ webkitRelativePath: path, handle: entry });
  }
  return files;
}

export function serializeFile(format, { definition, schema, cases, original, linked, lang }) {
  if (linked) {
    if (format !== "json") throw new Error(lang === "ja" ? "結合用モジュールは JSON で保存してください。" : "Save linked modules as JSON.");
    return definition;
  }
  if (format === "json") return JSON.stringify(schemaToJSON(schema), null, 2) + "\n";
  if (format === "ttl") return schemaToTurtle(schema) + "\n";
  if (format === "jsonld") return JSON.stringify(schemaToJSONLD(schema), null, 2) + "\n";
  const markdown = original ? updateOntologyDocument(original, schema, cases) : ontologyDocument(schema, { facts: cases });
  const valid = validateOntology(markdown, { lang });
  if (!valid.ok) throw new Error(valid.issues.map(i => i.message).join("\n"));
  return markdown;
}

export async function writeFile(handle, text, expected, lang) {
  const ja = lang === "ja";
  if (handle.requestPermission && await handle.requestPermission({ mode: "readwrite" }) !== "granted") {
    throw new DOMException("Write access denied", "NotAllowedError");
  }
  async function checkOriginal() {
    if (expected !== undefined && await contents(handle) !== expected) {
      throw new Error(ja ? "元ファイルが外部で変更されたため上書きしませんでした。別名で保存してから、新しいプロジェクトに元ファイルを追加し直してください。"
        : "The file changed on disk. Save a separate copy, then add the original to a new project.");
    }
  }
  await checkOriginal();
  const stream = await handle.createWritable({ mode: "exclusive" });
  try {
    if (expected !== undefined) {
      const bom = expected.startsWith("\uFEFF") ? "\uFEFF" : "";
      if (expected.includes("\r\n")) text = text.replace(/\r?\n/g, "\r\n");
      text = bom + text;
    }
    await stream.write(text);
    // Check against the last read or successful write just before committing the staged contents.
    await checkOriginal();
    await stream.close();
    return text;
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
}

// Save an inactive document without switching tabs or reusing the current editor's validation.
export function workspaceSaveState(doc, path, lang, runTests, linkedModule) {
  const state = { ...doc, path, lang, basename: doc.basename ?? path.split("/").at(-1).replace(/\.[^.]+$/, "") };
  const valid = validateOntology(doc.definition, { draft: true, lang });
  if (!valid.ok) {
    if (!doc.original && doc.tests === "[]" && linkedModule(path)) return { ...state, linked: true, cases: [] };
    throw new Error(valid.issues.map(i => i.message).join("\n"));
  }
  const parsed = JSON.parse(doc.tests);
  const cases = Array.isArray(parsed) ? parsed : [parsed];
  const suite = runTests(valid.schema, cases.map(item => JSON.stringify(item)));
  const errors = suite.errors.filter(e => e.code !== "no_expectations");
  if (errors.length) throw new Error(errors.map(e => e.message).join("\n"));
  return { ...state, schema: valid.schema, cases };
}

// Only an existing binding authorizes overwriting a file during a batch save.
export async function newWorkspaceFile(directory, path, lang) {
  if (!safeRelativePath(path)) throw new Error(lang === "ja" ? "無効なパスです。" : "Invalid file path.");
  const parts = path.split("/");
  const name = parts.pop();
  for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
  try {
    await directory.getFileHandle(name);
  } catch (error) {
    if (error.name !== "NotFoundError") throw error;
    return directory.getFileHandle(name, { create: true });
  }
  throw new Error(lang === "ja" ? "同名ファイルがあります。個別に保存してください。" : "A file already exists. Save it individually.");
}

export function copyPath(path, format) {
  return path.replace(/\.[^./]+$/, "") + "." + format;
}

export function saveControls({ snapshot, saved, current, requiresJSON, remove, getLang, message, download, signal, pickers = window }) {
  const get = id => document.getElementById(id);
  const menu = get("save-menu");
  const formatButtons = menu.querySelectorAll("button[data-format]");
  const deleteFile = get("delete-file");
  const ja = () => getLang() === "ja";
  let writing = false, target;
  function closeMenu(focus = false) {
    if (!target) return;
    const { anchor } = target;
    target = undefined;
    menu.hidden = true;
    anchor.setAttribute("aria-expanded", "false");
    if (focus) anchor.focus();
  }
  function positionMenu() {
    if (!target) return;
    const rect = target.anchor.getBoundingClientRect();
    if (!rect.width || rect.bottom < 0 || rect.top > innerHeight) return closeMenu();
    const top = rect.bottom + 5 + menu.offsetHeight <= innerHeight ? rect.bottom + 5 : rect.top - menu.offsetHeight - 5;
    menu.style.top = Math.max(6, top) + "px";
    menu.style.left = Math.max(6, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 6)) + "px";
  }
  function showMenu(anchor, paths, batch, canCopy) {
    if (anchor === target?.anchor) return closeMenu(true);
    closeMenu();
    if (writing || !paths.length) return;
    const modules = canCopy ? paths.filter(requiresJSON).length : 0, linked = modules === paths.length;
    target = { anchor, paths, batch };
    get("save-heading").textContent = batch
      ? (ja() ? "全ファイルのコピーを保存　" + paths.length + " 件" : "Save copies of all files · " + paths.length)
      : paths[0];
    get("copy-label").hidden = batch || !canCopy;
    get("copy-label").textContent = ja() ? "コピーを保存" : "Save a copy";
    for (const item of formatButtons) item.hidden = item.disabled = !canCopy || linked !== (item.dataset.format === "json");
    deleteFile.hidden = deleteFile.disabled = batch;
    deleteFile.replaceChildren(icon("remove"), ja() ? "削除" : "Delete");
    get("save-hint").hidden = !canCopy;
    const note = ja() ? "結合用モジュールは JSON で保存します。" : "Linked modules are saved as JSON.";
    get("save-hint").textContent = linked ? note
      : (ja() ? "Markdown は定義とテスト、Turtle・JSON-LD は定義のみを保存します。Turtle は書き出し専用です。"
        : "Markdown includes rules and tests. Turtle and JSON-LD contain rules only. Studio cannot open Turtle files.") + (modules ? " " + note : "");
    anchor.setAttribute("aria-expanded", "true");
    menu.hidden = false;
    positionMenu();
    menu.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
  }
  function update(source) {
    const main = get("save");
    if (!main) return;
    main.title = (source?.handle ? (ja() ? "上書き保存　" : "Overwrite ") + source.handle.name
      : (ja() ? "名前を付けて保存" : "Save as")) + "  (Ctrl+S)";
  }
  function failure(error) {
    return ["NotAllowedError", "SecurityError", "NotFoundError", "NoModificationAllowedError"].includes(error.name)
      ? (ja() ? "書き込めません。ファイルの場所と権限を確認するか、▼ からコピーを保存してください。"
        : "Could not write the file. Check its location and permissions or save a copy from ▾.") : error.message;
  }
  async function saveOne(state, copyFormat, directory) {
    const { source, basename, linked, lang, path } = state;
    const format = linked ? "json" : copyFormat ?? source.format;
    const text = serializeFile(format, state);
    const name = basename + "." + format;
    let handle = copyFormat ? undefined : source.handle;
    let expected = handle ? source.raw : undefined;
    if (!handle && directory) {
      handle = await newWorkspaceFile(directory, copyFormat ? copyPath(path, format) : path, lang);
      expected = "";
    } else if (!handle && !pickers.showSaveFilePicker) {
      download(name, text);
      return { download: name };
    } else if (!handle) {
      handle = await pickers.showSaveFilePicker({ suggestedName: name, types: [formats[format]] });
      if (source.handle && await source.handle.isSameEntry(handle)) {
        throw new Error(ja() ? "コピーは元ファイルとは別の場所に保存してください。" : "Choose a different location for the copy.");
      }
    }
    signal.throwIfAborted();
    if (!current(state)) throw new DOMException("Project changed", "AbortError");
    const overwrite = handle === source.handle;
    const raw = await writeFile(handle, text, expected, lang);
    if (overwrite || (!source.handle && !copyFormat)) {
      Object.assign(source, { handle, raw, format });
      saved(state, format);
    }
    return { name: overwrite && path || handle.name, rulesOnly: format !== "md" && state.cases.length > 0 };
  }
  async function save(copyFormat, paths = [undefined], batch = false) {
    if (writing || !paths.length) return;
    closeMenu();
    const errors = [], downloads = [], definitions = [], states = [];
    let count = 0;
    writing = true;
    const main = get("save");
    main?.setAttribute("aria-busy", "true");
    get("explorer").setAttribute("aria-busy", "true");
    try {
      for (const path of paths) {
        try {
          const state = snapshot(path);
          if (state) states.push(state);
        } catch (error) { errors.push(path + " · " + failure(error)); }
      }
      const directory = batch && states.length && (copyFormat || (states.length > 1 && states.some(state => !state.source.handle))) && pickers.showDirectoryPicker
        ? await pickers.showDirectoryPicker({ mode: "readwrite" }) : undefined;
      for (const state of states) {
        if (!current(state) || signal.aborted) break;
        try {
          const result = await saveOne(state, copyFormat, directory);
          if (signal.aborted) return;
          if (result.download) downloads.push(result.download);
          else {
            count++;
            if (result.rulesOnly && !copyFormat) definitions.push(state.path ?? result.name);
          }
          if (!batch) {
            if (result.download) return message((ja() ? "コピーをダウンロードしました。元ファイルは変更していません。 " : "Downloaded a copy. Original file unchanged. ") + result.download);
            return message((copyFormat ? (ja() ? "コピーを保存しました　" : "Saved a copy · ") : (ja() ? "保存しました　" : "Saved ")) + result.name + (result.rulesOnly
              ? (ja() ? "　定義のみ。テストを残すには Markdown でも保存してください。" : " · Rules only. Save as Markdown to keep tests.") : ""));
          }
        } catch (error) {
          if (error.name === "AbortError") {
            if (!batch) return;
            errors.push(ja() ? "保存を中断しました。" : "Save cancelled.");
            break;
          }
          errors.push((state.path ? state.path + " · " : "") + failure(error));
        }
      }
      const lines = batch ? [ja() ? count + " / " + paths.length + " 件を保存しました。" : "Saved " + count + " of " + paths.length + " files."] : [];
      if (copyFormat && count) lines.push(ja() ? "コピーを保存しました。元ファイルは変更していません。" : "Copies saved. The original files are unchanged.");
      if (downloads.length) lines.push((ja() ? "コピーをダウンロード　" : "Downloaded copies · ") + downloads.join(", "));
      if (definitions.length) lines.push((ja() ? "定義のみ保存。テストは Markdown で保存してください。 " : "Rules only. Save tests as Markdown. ") + definitions.join(", "));
      if (lines.length || errors.length) message([...lines, ...errors].join("\n"));
    } catch (error) {
      if (error.name !== "AbortError") message(failure(error));
    } finally {
      writing = false;
      main?.removeAttribute("aria-busy");
      get("explorer").removeAttribute("aria-busy");
    }
  }
  for (const item of formatButtons) item.onclick = () => {
    if (!target) return;
    const { paths, batch } = target;
    closeMenu(true);
    save(item.dataset.format, paths, batch);
  };
  deleteFile.onclick = () => {
    if (!target || target.batch || !target.anchor.isConnected) return;
    const [path] = target.paths;
    closeMenu(true);
    remove(path);
  };
  const outside = e => {
    if (target && !target.anchor.contains(e.target) && !menu.contains(e.target)) closeMenu();
  };
  document.addEventListener("pointerdown", outside, { signal });
  document.addEventListener("focusin", outside, { signal });
  window.addEventListener("resize", positionMenu, { signal });
  document.addEventListener("scroll", positionMenu, { signal, capture: true });
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (!e.repeat && !e.isComposing && !document.querySelector("dialog[open]")) save();
    } else if (e.key === "Escape" && !menu.hidden) {
      closeMenu(true);
    }
  }, { signal });
  return { update, showMenu, saveFile: path => save(undefined, [path]),
    saveAll: paths => save(undefined, paths, true) };
}
