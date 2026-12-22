import { checkWorkspace, linkWorkspace, readWorkspace, workspaceCandidate, workspaceSources } from "/dist/editor-workspace.js";
import { revisionLog } from "/dist/editor-history.js";
import { directoryFiles, openOptions, readSource } from "/dist/editor-files.js";
import { icon, iconButton } from "/dist/editor-controls.js";
import { schemaToJSON } from "onto-ts-core";

const $ = id => document.getElementById(id);
function element(tag, text, cls = "") {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}
const filename = path => path.split("/").at(-1);

export function createWorkspace({ getLang, ready, capture, activate, removed, message, download, pickers, changed, begin, recoverable, save }) {
  let project, active, generation = 0;
  const original = new Map(), logs = new Map(), tabs = new Set(), buttons = new Map();
  const modified = new Set(), savedPaths = new Set();
  const ja = () => getLang() === "ja";
  const rootName = () => project?.virtual ? $("root-name").textContent : project?.root;
  const dirty = path => {
    const a = original.get(path), b = project.documents.get(path);
    return a.definition !== b.definition || a.tests !== b.tests || a.original !== b.original;
  };
  function updateCount() {
    const count = buttons.size, pending = modified.size;
    $("folder-count").textContent = ja() ? count + " ファイル　未保存 " + pending + " 件" : count + " files · " + pending + " unsaved";
    $("check-folder").disabled = !count;
    $("save-all").disabled = !pending;
    $("save-all-more").disabled = !project?.documents.size;
    $("save-all").textContent = (ja() ? "一括保存" : "Save all") + (pending ? " (" + pending + ")" : "");
    $("expand-tree").classList.toggle("modified", !!pending);
  }
  function mark(path) {
    const next = dirty(path);
    const button = buttons.get(path);
    if (button) {
      button.classList.toggle("modified", next);
      button.setAttribute("aria-label", path + (next ? (ja() ? " 未保存" : " unsaved") : ""));
    }
    if (modified.has(path) === next) return;
    if (next) modified.add(path);
    else modified.delete(path);
    updateCount();
  }
  function remember() {
    if (!active) return;
    project.documents.set(active, capture());
    mark(active);
    $("file-tabs").querySelector('[aria-current="page"]')?.classList.toggle("modified", modified.has(active));
  }
  function canReplace() {
    remember();
    return !active || recoverable() || ![...original.keys()].some(dirty) || confirm(ja()
      ? "フォルダ内に未保存の変更があります。すべての編集内容と履歴を閉じますか？"
      : "This folder contains changes. Close all edits and history?");
  }
  function drawTabs() {
    const root = $("file-tabs");
    root.replaceChildren();
    const names = new Map();
    for (const path of tabs) names.set(filename(path), (names.get(filename(path)) ?? 0) + 1);
    for (const path of tabs) {
      const wrap = element("div", "", "file-tab");
      const tab = element("button", names.get(filename(path)) > 1 ? path : filename(path));
      tab.setAttribute("aria-current", path === active ? "page" : "false");
      tab.classList.toggle("modified", dirty(path));
      tab.title = path;
      tab.onclick = () => select(path);
      wrap.append(tab);
      if (tabs.size > 1) {
        const close = element("button", "×", "quiet");
        close.setAttribute("aria-label", (ja() ? "タブを閉じる " : "Close tab ") + path);
        close.onclick = () => {
          if (path === active && !select([...tabs].find(p => p !== path))) return;
          tabs.delete(path);
          drawTabs();
          changed();
        };
        wrap.append(close);
      }
      root.append(wrap);
      if (path === active) root.scrollLeft = wrap.offsetLeft - root.offsetLeft;
    }
  }
  function linkedModule(target = active) {
    if (!target) return;
    for (const path of project.manifests.keys()) {
      try {
        const linked = linkWorkspace(project, path);
        if (linked.paths.includes(target)) return { path, definition: JSON.stringify(schemaToJSON(linked.schema)) };
      } catch { /* See the folder report for individual manifest errors. */ }
    }
  }
  function activeControls(path) {
    for (const id of ["save", "save-more"]) {
      const old = $(id);
      if (old) {
        old.removeAttribute("id");
        old.removeAttribute("aria-keyshortcuts");
        old.disabled = false;
        old.title = old.getAttribute("aria-label");
      }
    }
    const write = buttons.get(path).nextElementSibling;
    write.id = "save";
    write.setAttribute("aria-keyshortcuts", "Control+S Meta+S");
    write.nextElementSibling.id = "save-more";
  }
  function select(path) {
    if (path === active) return true;
    if (!ready()) return false;
    remember();
    buttons.get(active)?.removeAttribute("aria-current");
    active = path;
    if (!logs.has(path)) logs.set(path, revisionLog());
    tabs.add(path);
    buttons.get(path).setAttribute("aria-current", "page");
    activeControls(path);
    activate(project.documents.get(path), filename(path), logs.get(path));
    drawTabs();
    changed();
    return true;
  }
  function selectFirst() {
    const paths = [...project.documents.keys()].sort();
    select(paths.find(path => project.documents.get(path).original) ?? paths[0]);
  }
  function remove(path) {
    if (!buttons.has(path) || !ready()) return;
    remember();
    const warning = project.documents.has(path)
      ? (ja() ? "未保存の変更と変更履歴も削除されます。" : "Unsaved changes and revision history will also be deleted. ")
      : "";
    if (!confirm(ja()
      ? "「" + path + "」をこのプロジェクトから削除しますか？\n" + warning + "PC 上のファイルは残ります。"
      : 'Delete "' + path + '" from this project?\n' + warning + "Files on disk will be kept.")) return;

    let row = buttons.get(path).parentElement;
    while (row.parentElement.tagName === "DETAILS" && row.parentElement.childElementCount === 2) {
      // Only the folder heading would remain.
      row = row.parentElement;
    }
    row.remove();
    for (const collection of [project.documents, project.manifests, project.issues, original, logs, tabs, buttons, modified, savedPaths]) {
      collection.delete(path);
    }
    if (path === active) active = undefined;
    if (!active && project.documents.size) {
      if (tabs.size) select(tabs.values().next().value);
      else selectFirst();
    } else {
      drawTabs();
      if (!active) {
        $("file-strip").hidden = $("ai-folder-label").hidden = true;
        $("ai-folder").checked = false;
      }
    }
    updateFolders();
    updateCount();
    removed(path);
    changed(true);
    (buttons.get(active) ?? $("empty-add-files")).focus({ preventScroll: true });
  }
  function report(data) {
    if (!ready()) return;
    remember();
    const rows = checkWorkspace(data, getLang());
    const dialog = element("dialog", "", "studio-dialog folder-report");
    const header = element("div", "", "studio-line");
    const close = element("button", ja() ? "閉じる" : "Close");
    close.onclick = () => dialog.close();
    header.append(element("h2", $("check-folder").textContent), close);
    const bad = rows.filter(row => row.errors.length).length;
    dialog.append(header, element("p", ja()
      ? rows.length + " ファイル　問題あり " + bad + " 件　対象外 " + data.skipped + " 件"
      : rows.length + " files · " + bad + " with errors · " + data.skipped + " skipped"));
    for (const row of rows) {
      const item = element("div", "", "report-item");
      const line = element("div", "", "studio-line");
      const name = element(data.documents.has(row.path) ? "button" : "strong", row.path);
      name.onclick = () => { if (data.documents.has(row.path)) { dialog.close(); select(row.path); } };
      const status = row.errors.length ? (ja() ? "要確認" : "Error") : row.module ? (ja() ? "結合時に有効" : "Linked module") : "OK";
      line.append(name, element("b", status + (row.total ? " · " + row.passed + " / " + row.total : ""), row.errors.length ? "fail" : "ok"));
      item.append(line);
      if (row.links.length) {
        item.append(element("p", (ja() ? "読み込み順　" : "Load order · ") + row.links.join(" → ")));
        const save = element("button", ja() ? "結合 JSON を保存" : "Download merged JSON", "quiet");
        save.onclick = () => download("combined.json", JSON.stringify(schemaToJSON(linkWorkspace(data, row.path).schema), null, 2));
        item.append(save);
      }
      for (const issue of row.errors) item.append(element("p", issue, "fail"));
      for (const note of row.warnings) item.append(element("p", note, "warning"));
      dialog.append(item);
    }
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  function updateFolders() {
    const toggle = $("tree-folders");
    const collapse = !!$("file-tree").querySelector("details[open]");
    toggle.hidden = !$("file-tree").querySelector("details");
    toggle.replaceChildren(icon(collapse ? "collapse" : "expand"), collapse
      ? (ja() ? "フォルダをすべて閉じる" : "Collapse all folders") : (ja() ? "フォルダをすべて開く" : "Expand all folders"));
  }
  function closedFolders() {
    return new Set([...$("file-tree").querySelectorAll("details:not([open])")].map(d => d.dataset.path));
  }
  function drawTree(closed = new Set()) {
    const tree = $("file-tree");
    tree.replaceChildren();
    const dirs = new Map([["", tree]]);
    const paths = [...project.documents.keys(), ...project.manifests.keys(), ...project.issues.keys()].sort();
    for (const path of paths) {
      let parent = tree, key = "";
      for (const dir of path.split("/").slice(0, -1)) {
        key += "/" + dir;
        if (!dirs.has(key)) {
          const folder = element("details", "");
          folder.dataset.path = key;
          folder.open = !closed.has(key);
          folder.dataset.expanded = String(folder.open);
          folder.ontoggle = () => {
            if (!folder.isConnected || folder.dataset.expanded === String(folder.open)) return;
            folder.dataset.expanded = String(folder.open);
            updateFolders();
            changed();
          };
          const heading = element("summary", "");
          heading.title = dir;
          heading.append(icon("chevron"), icon("folder"), element("span", dir));
          folder.append(heading);
          parent.append(folder);
          dirs.set(key, folder);
        }
        parent = dirs.get(key);
      }
      // Keep existing row controls and their validation state when the tree changes.
      if (buttons.has(path)) {
        parent.append(buttons.get(path).parentElement);
        continue;
      }
      const file = element("button", filename(path), "tree-file");
      file.title = path;
      buttons.set(path, file);
      const row = element("div", "", "tree-row");
      row.append(file);
      if (project.documents.has(path)) {
        file.onclick = () => select(path);
        const write = iconButton("save", "", () => save(path));
        write.classList.add("tree-save");
        row.append(write);
      } else {
        file.classList.add(project.issues.has(path) ? "file-issue" : "file-manifest");
        file.onclick = () => report(project);
      }
      const more = element("button", "▾", "tree-save-more");
      more.setAttribute("aria-controls", "save-menu");
      more.setAttribute("aria-expanded", "false");
      more.onclick = () => save(path, more);
      row.append(more);
      parent.append(row);
    }
  }
  function translate() {
    $("upload-files-label").textContent = ja() ? "ファイルを追加" : "Add files";
    $("upload-folder-label").textContent = ja() ? "フォルダを追加" : "Add folder";
    $("upload-files").title = ja() ? "選んだファイルをこのプロジェクトに追加" : "Add selected files to this project";
    $("upload-folder").title = ja() ? "フォルダの中身をこのプロジェクトに一括追加" : "Add folder contents to this project";
    $("save-all-more").title = ja() ? "形式を選んで全ファイルのコピーを保存" : "Save copies of all files in another format";
    $("save-all-more").setAttribute("aria-label", $("save-all-more").title);
    $("check-folder").textContent = ja() ? "フォルダを検証" : "Validate folder";
    $("file-tree").ariaLabel = ja() ? "ファイル一覧" : "Files";
    for (const [id, title] of [["expand-tree", ja() ? "ファイル一覧を開く" : "Show files"], ["fold-tree", ja() ? "ファイル一覧を閉じる" : "Hide files"]]) {
      $(id).title = title;
      $(id).querySelector("span").textContent = title;
    }
    $("file-tabs").ariaLabel = ja() ? "開いているファイル" : "Open files";
    $("ai-folder-text").textContent = ja() ? "フォルダ内のルール・テストも AI に許可" : "Allow AI to read folder rules and tests";
    for (const [path, file] of buttons) {
      const more = file.parentElement.lastElementChild;
      more.title = (ja() ? "ファイル操作 " : "File actions for ") + path;
      more.setAttribute("aria-label", more.title);
      if (!project.documents.has(path)) continue;
      const write = file.nextElementSibling;
      const label = (ja() ? "保存 " : "Save ") + path;
      if (write.id !== "save") write.title = label;
      write.setAttribute("aria-label", label);
      mark(path);
    }
    updateFolders();
    updateCount();
    drawTabs();
  }
  function fold(collapsed) {
    $("explorer").hidden = collapsed;
    $("expand-tree").hidden = !collapsed;
    $("file-strip").hidden = !project?.documents.size;
    $("expand-tree").setAttribute("aria-expanded", String(!collapsed));
    changed();
  }
  function clear() {
    generation++;
    project = active = undefined;
    for (const collection of [original, logs, tabs, buttons, modified, savedPaths]) collection.clear();
    $("file-tabs").replaceChildren();
    $("file-tree").replaceChildren();
    $("file-strip").hidden = $("expand-tree").hidden = $("ai-folder-label").hidden = true;
    $("explorer").hidden = false;
    $("root-name").textContent = "";
    updateFolders();
    updateCount();
    $("ai-folder").checked = false;
  }
  async function open(files, add = false) {
    if (!files.length || !ready()) return;
    const current = ++generation;
    const root = files[0].webkitRelativePath?.split("/")[0] || files[0].name;
    const entries = [];
    const sources = new Map(), unreadable = new Map();
    for (const file of files) {
      if (current !== generation) return;
      if (!add && !file.webkitRelativePath.startsWith(root + "/")) continue;
      const path = add ? file.webkitRelativePath || file.name : file.webkitRelativePath.slice(root.length + 1);
      if (!workspaceCandidate(path) || sources.has(path)) continue;
      try {
        const { text, source } = await readSource(file);
        entries.push({ path, text });
        sources.set(path, source);
      } catch (error) {
        unreadable.set(path, error.message);
      }
    }
    if (current !== generation || !ready()) return;
    const data = readWorkspace(entries, getLang());
    for (const [path, error] of unreadable) data.issues.set(path, error);
    data.skipped += files.length - entries.length - unreadable.size;
    if (!data.documents.size) {
      if (data.issues.size || data.manifests.size) return report(data);
      return message(ja() ? "フォルダにルール定義がありません。" : "No ontology files found in the folder.");
    }
    for (const [path, doc] of data.documents) {
      doc.source = sources.get(path);
    }
    if (add && project) return append(data);
    if (!canReplace()) return;
    clear();
    const projectName = begin(root, add);
    project = data;
    project.root = root;
    project.virtual = !!projectName;
    for (const [path, doc] of data.documents) original.set(path, doc);
    $("root-name").textContent = projectName ?? root;
    $("file-strip").hidden = $("ai-folder-label").hidden = false;
    fold(false);
    drawTree();
    translate();
    selectFirst();
    changed(true);
    if (project.issues.size) report(project);
  }
  function append(data) {
    remember();
    const seen = new Set([...project.documents.keys(), ...project.manifests.keys(), ...project.issues.keys()]);
    const conflicts = [...data.documents.keys(), ...data.manifests.keys()].filter(path => seen.has(path));
    const added = [...data.documents.keys()].filter(path => !seen.has(path));
    const summary = (ja() ? added.length + " 件追加" : "Added " + added.length) +
      (conflicts.length ? (ja() ? "　同じパスのためスキップ　" : " · Skipped existing paths · ") + conflicts.join(", ") : "");
    if (!added.length) return message(summary);
    for (const path of added) {
      const doc = data.documents.get(path);
      project.documents.set(path, doc);
      original.set(path, doc);
    }
    for (const key of ["manifests", "issues"]) {
      for (const [path, value] of data[key]) if (!seen.has(path)) project[key].set(path, value);
    }
    project.skipped += data.skipped;
    drawTree(closedFolders());
    // Adding documents must not silently broaden a conversation's scope.
    if ($("ai-folder").checked) $("ai-folder").click();
    translate();
    if (!active) {
      $("file-strip").hidden = $("ai-folder-label").hidden = false;
      selectFirst();
    }
    changed(true);
    message(summary);
    if (data.issues.size) report(project);
  }
  function snapshot(full) {
    if (!buttons.size) return { empty: true, files: [] };
    remember();
    const folder = {
      root: rootName(), virtual: project.virtual, active, tabs: [...tabs], folded: $("explorer").hidden,
      closed: closedFolders(),
      manifests: project.manifests, issues: project.issues, skipped: project.skipped,
    };
    // A manifest or a file with a read error can outlive the last editable file.
    if (!active) return { empty: true, folder, files: [] };
    // An inactive tab can now be saved without rewriting every other file in IndexedDB.
    savedPaths.add(active);
    const paths = full ? [...project.documents.keys()] : [...savedPaths];
    savedPaths.clear();
    return { folder, files: paths.map(path => ({ path, doc: project.documents.get(path),
      original: original.get(path), entries: logs.get(path)?.entries ?? [] })) };
  }
  function restore(folder, files) {
    clear();
    const { root, manifests, issues, skipped, folded, closed } = folder;
    project = { documents: new Map(), root, virtual: folder.virtual, manifests, issues, skipped };
    for (const file of files) {
      project.documents.set(file.path, file.doc);
      original.set(file.path, file.original);
      if (file.log) logs.set(file.path, file.log);
    }
    for (const path of folder.tabs) if (project.documents.has(path)) tabs.add(path);
    $("root-name").textContent = root;
    $("ai-folder-label").hidden = !files.length;
    fold(folded);
    drawTree(closed);
    translate();
    if (files.length) select(folder.active);
  }
  // Handles let Save write to the original file. Other browsers can only read a copy.
  async function pick(choose, input) {
    if (!ready()) return;
    if (choose) {
      try { return await open(await choose(), true); }
      catch (error) {
        if (error.name === "AbortError") return;
        if (error.name !== "SecurityError") return message(error.message);
      }
    }
    input.click();
  }
  const addFiles = () => pick(pickers.showOpenFilePicker && (async () =>
    (await pickers.showOpenFilePicker(openOptions)).map(handle => ({ name: handle.name, handle }))), $("add-files"));
  const addFolder = () => pick(pickers.showDirectoryPicker && (async () => {
    const files = await directoryFiles(await pickers.showDirectoryPicker({ mode: "read" }));
    if (!files.length) message(ja() ? "フォルダにルール定義がありません。" : "No ontology files found in the folder.");
    return files;
  }), $("add-folder"));
  for (const id of ["add-files", "add-folder"]) {
    $(id).onchange = async () => {
      const files = Array.from($(id).files);
      $(id).value = "";
      try { await open(files, true); } catch (e) { message(e.message); }
    };
  }
  $("fold-tree").onclick = () => { fold(true); $("expand-tree").focus(); };
  $("expand-tree").onclick = () => { fold(false); $("fold-tree").focus(); };
  $("tree-folders").onclick = () => {
    const expand = !$("file-tree").querySelector("details[open]");
    for (const folder of $("file-tree").querySelectorAll("details")) {
      folder.dataset.expanded = String(expand);
      folder.open = expand;
    }
    updateFolders();
    changed();
  };
  $("save-all").onclick = () => save();
  $("save-all-more").onclick = () => save(undefined, $("save-all-more"));
  $("check-folder").onclick = () => report(project);
  translate();
  return { open, addFiles, addFolder, remove, clear, remember, canReplace, translate, linkedModule, snapshot, restore, rootName, path: () => active,
    document: path => project?.documents.get(path),
    modified: () => [...modified],
    paths: () => [...project?.documents.keys() ?? []],
    saved(state, format) {
      const previous = original.get(state.path);
      if (!previous || state.source !== project.documents.get(state.path)?.source) return;
      original.set(state.path, { ...previous, original: state.original, source: state.source,
        definition: state.definition, tests: format === "md" ? state.tests : previous.tests });
      mark(state.path);
      drawTabs();
      savedPaths.add(state.path);
      changed();
    },
    dispose() { generation++; },
    sources(includeTests) { remember(); return project && workspaceSources(project, includeTests); },
  };
}
