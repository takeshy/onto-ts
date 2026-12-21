import { el, button, iconButton } from "./editor-controls.js";

const stores = ["session", "projects", "files"];
const keyRange = id => IDBKeyRange.bound([id], [id, []]);

export function singleFileFolder(root, path) {
  return { root, virtual: true, active: path, tabs: [path], folded: false,
    closed: new Set(), manifests: new Map(), issues: new Map(), skipped: 0 };
}

// Older sessions put the built-in sample under the empty path used for loose files.
export function upgradeSample(header, documents) {
  if (!header || header.folder || documents.length !== 1) return;
  const [file] = documents;
  if (file.path !== "" || file.doc.filename !== "shipping.md") return;
  const initial = file.entries[0]?.state ?? file.doc;
  const first = file.sources[initial.ref];
  if (header.id !== "default" && (Object.hasOwn(first.source ?? {}, "handle") || !first.original?.includes("# Free shipping"))) return;
  const name = header.name === "shipping.md" ? "default" : header.name;
  const folder = singleFileFolder(name, "shipping.md");
  return {
    header: { ...header, version: crypto.randomUUID(), name, folder },
    file: { ...file, path: folder.active, original: file.original ?? initial,
      sources: file.sources.map((item, i) => i === initial.ref ? { ...item, source: { ...item.source, sample: true } } : item) },
  };
}

export function openDatabase() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("onto-ts-studio-workspace", 2);
    req.onupgradeneeded = event => {
      const db = req.result;
      const projects = db.createObjectStore("projects", { keyPath: "id" });
      const files = db.createObjectStore("files");
      if (!event.oldVersion) { db.createObjectStore("session"); return; }
      const tx = req.transaction;
      const meta = tx.objectStore("session");
      const previous = meta.get("current");
      const docs = tx.objectStore("documents").getAll();
      docs.onsuccess = () => {
        if (!previous.result?.enabled || !docs.result.length) return;
        const id = crypto.randomUUID(), { folder, version } = previous.result;
        const name = folder?.root ?? docs.result[0].doc.filename ?? "ontology.md";
        for (const doc of docs.result) files.put(doc, [id, doc.path]);
        projects.put({ id, folder, name, version, time: Date.now() });
        meta.put({ id, enabled: true }, "current");
        tx.objectStore("documents").clear();
      };
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function readProject(db, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    const meta = tx.objectStore("session");
    const current = meta.get("current");
    let header, documents = [];
    current.onsuccess = () => {
      const target = id ?? current.result?.id;
      if (!target || current.result?.enabled === false) return;
      const projects = tx.objectStore("projects"), files = tx.objectStore("files");
      const project = projects.get(target), records = files.getAll(keyRange(target));
      records.onsuccess = () => {
        header = project.result;
        documents = records.result;
        const upgrade = upgradeSample(header, documents);
        if (upgrade) {
          header = upgrade.header;
          documents = [upgrade.file];
          files.delete([target, ""]);
          storeDocument(files, target, upgrade.file);
          projects.put(header);
        }
        if (id && header) meta.put({ id, enabled: true }, "current");
      };
    };
    tx.oncomplete = () => resolve({
      firstVisit: current.result === undefined, enabled: current.result?.enabled !== false,
      header, documents,
    });
    tx.onabort = () => reject(tx.error);
  });
}

function storeDocument(store, id, record) {
  const key = [id, record.path];
  try { store.put(record, key); }
  catch (error) {
    if (error.name !== "DataCloneError") throw error;
    for (const item of record.sources) item.source = { format: item.source.format };
    store.put(record, key);
  }
}

// Compare and write atomically so another tab cannot overwrite a newer draft.
export function writeProject(db, header, records, previous, replace, force) {
  const tx = db.transaction(stores, "readwrite");
  const meta = tx.objectStore("session"), projects = tx.objectStore("projects"), files = tx.objectStore("files");
  if (!header) {
    projects.clear();
    files.clear();
    meta.put({ enabled: false }, "current");
    return tx;
  }
  const current = meta.get("current");
  const check = projects.get(header.id);
  check.onsuccess = () => {
    if (!force && (current.result?.enabled === false || check.result?.version !== previous)) {
      tx.abort();
      return;
    }
    if (replace) files.delete(keyRange(header.id));
    for (const record of records) storeDocument(files, header.id, record);
    projects.put(header);
    meta.put({ id: header.id, enabled: true }, "current");
  };
  return tx;
}

export function createProject(db, name) {
  return new Promise((resolve, reject) => {
    const header = { id: crypto.randomUUID(), name, empty: true, version: crypto.randomUUID(), time: Date.now() };
    const tx = writeProject(db, header, [], undefined, false, false);
    tx.oncomplete = () => resolve({ enabled: true, header, documents: [] });
    tx.onabort = () => reject(tx.error ?? new Error("Browser recovery is disabled."));
  });
}

function manage(db, project, name) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    const projects = tx.objectStore("projects"), meta = tx.objectStore("session");
    const current = meta.get("current"), check = projects.get(project.id);
    check.onsuccess = () => {
      if (check.result?.version !== project.version) return tx.abort();
      if (name) return projects.put({ ...check.result, name });
      projects.delete(project.id);
      tx.objectStore("files").delete(keyRange(project.id));
      if (current.result?.id === project.id) meta.put({ enabled: true }, "current");
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Project changed in another tab."));
  });
}

export function showProjects({ db, active, t, create, select, renamed, removed, recovery, addFiles, addFolder }) {
  const modal = el("dialog", "studio-dialog projects-dialog");
  const top = el("div", "studio-line"), list = el("div", "project-list"), alert = el("p", "fail");
  alert.setAttribute("role", "alert");
  const error = e => { alert.textContent = e.message; };
  const browse = el("div"), form = el("form", "new-project-form");
  const heading = el("h2");
  const label = el("label", "", t("プロジェクト名", "Project name"));
  const input = el("input");
  input.maxLength = 120;
  input.required = true;
  input.autocomplete = "off";
  label.append(input);
  const add = button(t("＋ 新規作成", "+ New project"), "primary new-project", () => editing(true));
  const cancel = button(t("キャンセル", "Cancel"), "", () => editing(false));
  const submit = el("button", "primary", t("作成", "Create"));
  submit.type = "submit";
  const controls = el("div", "project-form-actions");
  controls.append(cancel, submit);
  form.append(label, controls);
  function editing(show) {
    heading.textContent = show ? t("新規プロジェクト", "New project") : t("プロジェクトを切り替え", "Switch project");
    form.hidden = !show;
    browse.hidden = show;
    alert.textContent = input.value = "";
    if (modal.open) (show ? input : add).focus();
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = input.value.trim();
    if (!name) {
      alert.textContent = t("プロジェクト名を入力してください。", "Enter a project name.");
      input.focus();
      return;
    }
    submit.disabled = cancel.disabled = true;
    try { await create(name); modal.close(); }
    catch (e) { error(e); }
    finally { submit.disabled = cancel.disabled = false; }
  };
  editing(false);
  top.append(heading, button(t("閉じる", "Close"), "", () => modal.close()));
  const toolbar = el("div", "studio-line project-toolbar");
  const hint = el("p");
  toolbar.append(hint, add);
  const actions = el("div", "project-actions");
  for (const [label, action] of [[t("ファイルを追加", "Add files"), addFiles], [t("フォルダから一括追加", "Add folder contents"), addFolder]]) {
    actions.append(button(label, "", () => { modal.close(); action(); }));
  }
  browse.append(toolbar, list, actions,
    el("p", "", t("今のプロジェクトに追加します。サーバーには送信しません。",
      "Added to this project in your browser. Files stay on this device.")),
    button(t("自動保存の設定", "Recovery settings"), "quiet", () => { modal.close(); recovery(); }));
  modal.append(top, browse, form, alert);
  function draw() {
    const req = db.transaction("projects").objectStore("projects").getAll();
    req.onerror = () => error(req.error);
    req.onsuccess = () => {
      list.replaceChildren();
      hint.textContent = req.result.some(p => p.id !== active)
        ? t("移動先のプロジェクト名を選んでください。", "Select a project name to switch.")
        : t("「＋ 新規作成」でプロジェクトを追加できます。", "Choose + New project to add a project.");
      if (!req.result.length) list.append(el("p", "", t("保存されたプロジェクトはありません。", "No saved projects.")));
      for (const project of req.result.sort((a, b) => b.time - a.time)) {
        const { name, id, time, folder } = project;
        const row = el("div", "project-row");
        const item = button("", "quiet project-item", async () => {
          if (id === active) return modal.close();
          try { await select(id); modal.close(); } catch (e) { error(e); }
        }, name);
        if (id === active) item.setAttribute("aria-current", "true");
        item.append(el("strong", "", name), el("small", "", [
          id === active && t("選択中", "Current"), project.empty ? t("空のプロジェクト", "Empty project") : folder?.active ?? t("ファイル", "File"),
          new Date(time).toLocaleString(),
        ].filter(Boolean).join(" · ")));
        row.append(item, iconButton("edit", t("名前を変更 ", "Rename ") + name, async () => {
          const next = prompt(t("プロジェクト名", "Project name"), name)?.trim().slice(0, 120);
          if (!next || next === name) return;
          try { await manage(db, project, next); if (id === active) renamed(next); draw(); } catch (e) { error(e); }
        }), iconButton("remove", t("削除 ", "Delete ") + name, async () => {
          if (!confirm(t("「" + name + "」の下書きと履歴をこのブラウザから削除しますか？元ファイルは残ります。",
            'Delete drafts and revisions for "' + name + '" from this browser? The original files are kept.'))) return;
          try {
            await manage(db, project);
            if (id === active) { modal.close(); await removed(); } else draw();
          } catch (e) { error(e); }
        }));
        list.append(row);
      }
    };
  }
  modal.onclose = () => modal.remove();
  document.body.append(modal);
  modal.showModal();
  draw();
}
