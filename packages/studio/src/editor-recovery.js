import { openDatabase, readProject, writeProject, createProject, showProjects, singleFileFolder } from "./editor-projects.js";
import { revisionLog } from "./editor-history.js";
import { button, el } from "./editor-controls.js";

// Store source metadata once per document. Revisions must share the latest disk
// comparison text and file handle, even when restoring an older rule definition.
export function packDocument({ path, doc, original, entries }) {
  const sources = [], ids = new Map();
  function pack(state) {
    if (!state) return;
    const { source, baselineDefinition, original, definition, tests, linkedDefinition,
      filename, basename, tab, rawTests, caseIndex, scrollTop, selected } = state;
    if (!ids.has(source)) {
      ids.set(source, sources.length);
      sources.push({ source, baselineDefinition, original });
    }
    return { ref: ids.get(source), definition, tests, linkedDefinition, filename, basename,
      tab, rawTests, caseIndex, scrollTop, selected };
  }
  return { path, sources, doc: pack(doc), original: pack(original),
    entries: entries.map(({ state, ...entry }) => ({ ...entry, state: pack(state) })) };
}

export function unpackDocument({ path, sources, doc, original, entries }) {
  function unpack(value) {
    if (!value) return;
    const { ref, ...rest } = value;
    return { ...rest, ...sources[ref] };
  }
  return { path, doc: unpack(doc), original: unpack(original),
    log: revisionLog(30, entries.map(({ state, ...entry }) => ({ ...entry, state: unpack(state) }))) };
}

export function unpackProject({ enabled, header, documents }) {
  if (!enabled || !header) return;
  // Missing documents in an older project must not silently become a new blank workspace.
  if (!documents.length) {
    if (header.empty !== true) return;
    return { empty: true, files: [], ...(header.folder && { folder: header.folder }) };
  }
  const files = documents.map(unpackDocument);
  if (!header.folder && files.length === 1) {
    const file = files[0];
    file.path = file.doc.filename ?? (file.doc.basename ?? "ontology") + ".md";
    file.original ??= file.log.entries[0]?.state ?? file.doc;
    file.doc.source.single = true;
    return { folder: singleFileFolder(header.name, file.path), files };
  }
  return { folder: header.folder, files };
}

export function createRecovery({ capture, getLang, signal, restore, ready, reset, actions }) {
  const treeProjects = document.getElementById("tree-projects");
  const control = document.getElementById("recovery");
  const t = (ja, en) => getLang() === "ja" ? ja : en;
  let db, project, version, status = "on", started = false, enabled = true;
  let queued = false, full = false, hasData = false, firstVisit = false, error = "";
  function update(next = status) {
    status = next;
    treeProjects.disabled = !db;
    document.getElementById("document-kind").hidden = !!db;
    const switchLabel = t("プロジェクトを切り替え", "Switch project");
    document.getElementById("project-switch-label").textContent = switchLabel;
    if (project?.empty) document.getElementById("title").textContent = project.name;
    if (project) document.getElementById("root-name").textContent = project.name;
    treeProjects.title = switchLabel + (project ? " · " + project.name : "");
    // Report only problems. Settings are always available from the project list.
    control.hidden = !["off", "failed", "conflict"].includes(next);
    control.dataset.status = next;
    control.textContent = {
      on: t("自動復元オン", "Recovery on"), off: t("自動復元オフ", "Recovery off"),
      saving: t("下書きを保存中…", "Saving draft…"), saved: t("下書き保存済み", "Draft saved"),
      restored: t("下書き復元済み", "Draft restored"),
      failed: t("自動復元を利用できません", "Recovery unavailable"),
      conflict: t("別タブで更新済み", "Changed in another tab"),
    }[next];
    control.title = t("自動復元の設定。元ファイルへの書き込みは「保存」で行います。", "Browser recovery settings. Use Save to write to disk.");
  }
  function failed(reason) {
    error = reason?.message || "";
    update("failed");
  }
  async function load() {
    try {
      db = await openDatabase();
      if (signal.aborted) { db.close(); return; }
      db.onversionchange = () => { db.close(); failed(); };
      const data = await readProject(db);
      firstVisit = data.firstVisit;
      return resume(data);
    } catch (reason) { failed(reason); }
  }
  function resume(data, switching = false) {
    const workspace = unpackProject(data);
    if (switching && !workspace) throw new Error(t("プロジェクトが見つかりません。", "Project not found."));
    enabled = data.enabled;
    project = data.header;
    version = project?.version;
    hasData = !!workspace;
    return workspace;
  }
  function begin(name, id = crypto.randomUUID()) {
    if (!started) return;
    project = { id, name };
    hasData = false;
    version = undefined;
    update(enabled ? "on" : "off");
    changed(true);
  }
  function start(restored, sample = false) {
    started = true;
    if (status !== "failed") update(!enabled ? "off" : restored ? "restored" : "on");
    // Deleting a project also leaves the sample visible, but is not a first visit.
    if (firstVisit && sample) begin("default", "default");
    firstVisit = false;
  }
  function write(replace, force = false) {
    if (!db || signal.aborted) return;
    try {
      const snapshot = enabled ? capture(replace) : undefined;
      if (enabled && !snapshot) return;
      const records = snapshot?.files.map(packDocument) ?? [];
      const previous = version;
      const next = crypto.randomUUID();
      const header = enabled ? {
        id: project?.id ?? crypto.randomUUID(), name: project?.name ?? snapshot.folder?.root ?? records[0]?.doc.filename ?? "ontology.md",
        version: next, folder: snapshot.folder, time: Date.now(), empty: !!snapshot.empty,
      } : undefined;
      // A legacy loose file used the empty key. Replace it when first saving its tree.
      const tx = writeProject(db, header, records, previous, replace || (!!header?.folder && !project?.folder), force);
      project = header;
      version = next;
      hasData = enabled;
      update("saving");
      tx.oncomplete = () => {
        if (version === next) update(enabled ? "saved" : "off");
      };
      tx.onabort = () => {
        if (version !== next) return;
        if (tx.error) failed(tx.error);
        else update("conflict");
      };
    } catch (reason) { failed(reason); }
  }
  function changed(replace = false) {
    if (!started || !enabled || !db || signal.aborted || status === "conflict" || status === "failed") return;
    full ||= replace || !hasData;
    if (queued) return;
    queued = true;
    // Start a transaction in the editing event, including for temporarily invalid JSON.
    queueMicrotask(() => {
      queued = false;
      const replace = full;
      full = false;
      write(replace);
    });
  }
  async function switchProject(open, creating = false) {
    if (!enabled) throw new Error(t("自動復元をオンにしてください。", "Enable browser recovery first."));
    if (status === "conflict" || status === "failed") {
      throw new Error(t("下書きを保存できません。自動復元の設定を確認してください。", "Draft not saved. Check recovery settings first."));
    }
    const workspace = resume(await open(), true);
    started = false;
    try { restore(workspace); }
    finally {
      started = true;
      update(creating ? "saved" : "restored");
    }
  }
  treeProjects.onclick = () => {
    if (!ready()) return;
    showProjects({ ...actions, db, t, active: project?.id, recovery: showSettings,
      create: name => switchProject(() => createProject(db, name), true),
      select: id => switchProject(() => readProject(db, id)),
      renamed(name) { project.name = name; update(); },
      async removed() {
        project = version = undefined;
        hasData = started = false;
        try { await reset(); } finally { start(false); }
      },
    });
  };
  function showSettings() {
    const modal = el("dialog", "studio-dialog recovery-dialog");
    modal.append(el("h2", "", t("下書きの自動保存", "Draft recovery")),
      el("p", "", t("タブ、編集内容、変更履歴をこのブラウザに保存し、次回開いたときに復元します。",
        "This browser keeps your tabs, edits and revisions for next time.")),
      el("p", "", t("PC のファイルは、ファイル一覧の保存ボタンか「一括保存」で更新します。",
        "Use the save icon beside a file or Save all to write changes to disk.")));
    if (status === "conflict") modal.append(el("p", "fail", t("別のタブが更新したため自動保存を停止しました。再読み込みすると別タブの内容が開きます。",
      "Another tab updated the saved draft. Recovery paused. Reload to open that version.")));
    if (status === "failed") modal.append(el("p", "fail", error || t("ブラウザの保存設定を確認してください。", "Check browser storage settings.")));
    modal.append(button(t("閉じる", "Close"), "", () => modal.close()));
    if (db && status !== "saving") {
      if (status === "conflict" || status === "failed" || !enabled) {
        modal.append(button(enabled ? t("今の作業で置き換える", "Replace with this workspace") : t("自動復元をオン", "Enable recovery"), "primary", () => {
          enabled = true;
          write(true, true);
          modal.close();
        }));
      }
      if (enabled) modal.append(button(t("自動保存を停止して全プロジェクトを削除", "Disable recovery and delete all projects"), "", () => {
        if (!confirm(t("このブラウザ内の全プロジェクトと変更履歴を削除しますか？元ファイルは残ります。",
          "Remove all projects and revisions from this browser? Original files will be kept."))) return;
        enabled = false;
        write(true, true);
        modal.close();
      }));
    }
    modal.onclose = () => modal.remove();
    document.body.append(modal);
    modal.showModal();
  }
  control.onclick = showSettings;
  signal.addEventListener("abort", () => { db?.close(); control.onclick = treeProjects.onclick = null; }, { once: true });
  return { load, start, begin, changed, failed, active: () => !!project, name: () => project?.name,
    recoverable: () => enabled && hasData && ["saved", "restored"].includes(status), translate: () => update() };
}
