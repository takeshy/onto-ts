import { readWorkspace, workspaceSources } from "/dist/editor-workspace.js";

async function post(request, body) {
  const response = await request("/api/mcp", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Onto-Studio": "1" },
    body: JSON.stringify(body), keepalive: body.action === "stop",
  });
  if (!response.ok) {
    if (response.status === 400 && body.active === null) {
      throw new Error(body.lang === "ja"
        ? "一括共有を開始できません。Studio サーバーを更新した場合は再起動してください。"
        : "Could not share all files together. If you updated Studio, restart the server.");
    }
    throw new Error("MCP · HTTP " + response.status);
  }
  return response.json();
}

export function createMCP({ getLang, ready, snapshot, chatFile, error, request = fetch }) {
  const send = body => post(request, body);
  const toggle = document.getElementById("mcp-toggle");
  let share, pendingSources, timer, modal, serial = 0;
  const extra = new Map();
  function reset(reason) {
    if (reason === "tab" && share?.folder) return;
    if (reason?.removed && !share?.sources.has(reason.removed) && !pendingSources?.has(reason.removed)) return;
    serial++;
    pendingSources = undefined;
    clearInterval(timer);
    if (share) send({ action: "stop", owner: share.owner }).catch(error);
    share = undefined;
    extra.clear();
    modal?.close();
    toggle.setAttribute("aria-pressed", "false");
  }
  toggle.onclick = () => {
    const ja = getLang() === "ja";
    const dialog = modal = document.createElement("dialog");
    dialog.className = "studio-dialog share-dialog";
    const item = (tag, text) => {
      const el = document.createElement(tag);
      el.textContent = text;
      dialog.append(el);
      return el;
    };
    item("h2", ja ? "MCP サーバー" : "MCP server");
    item("p", ja ? "選択した定義と相対パスを読み取り専用で公開します。マニフェストを選ぶと依存先も含む結合結果を共有します。編集後は共有を更新してください。"
      : "Share only checked rules and paths, read-only. Manifests include their dependencies. Update the snapshot to publish edits.");
    let state = snapshot(true, true);
    if (state.workspace) item("small", ja ? "フォルダ内でタブを切り替えても、公開内容は変わりません。"
      : "Switching tabs within this folder keeps the same published snapshot.");
    const active = state.linked ?? state.path ?? chatFile();
    const available = () => [...(state.workspace ?? [{ path: active, definition: state.definition, tests: state.tests }]), ...extra.values()];
    const paths = new Set(available().map(f => f.path));
    const chosen = new Set((share?.paths ?? [active]).filter(path => paths.has(path)));
    const options = item("div", "");
    options.className = "studio-line";
    const all = document.createElement("button");
    all.textContent = ja ? "すべて選択" : "Select all";
    const only = document.createElement("button");
    only.textContent = ja ? "現在の文書のみ" : "Current only";
    only.disabled = !paths.has(active);
    const add = document.createElement("button");
    add.textContent = ja ? "ファイルを追加" : "Add files";
    options.append(only, all, add);
    const files = item("input", "");
    files.type = "file";
    files.hidden = files.multiple = true;
    files.accept = ".json,.jsonld,.md,.txt";
    add.onclick = () => files.click();
    const list = item("div", "");
    list.className = "share-options";
    const hint = item("small", ja ? "各ファイルのルールを個別に適用し、結果をファイル名付きでまとめて返します。"
      : "Rules run independently. Each result includes its file path.");
    hint.className = "share-hint";
    let publishing = false;
    function updateSelection() {
      hint.hidden = chosen.size < 2;
      publish.disabled = publishing || !chosen.size;
    }
    function draw() {
      list.replaceChildren();
      for (const { path, dependencies } of available()) {
        const row = document.createElement("label"), box = document.createElement("input");
        box.type = "checkbox";
        box.checked = chosen.has(path);
        box.value = path;
        box.onchange = () => {
          if (box.checked) chosen.add(path); else chosen.delete(path);
          updateSelection();
        };
        row.append(box, path);
        list.append(row);
        if (dependencies?.length) {
          const note = document.createElement("small");
          note.textContent = (ja ? "結合に含まれる定義　" : "Includes definitions from ") + dependencies.join(", ");
          list.append(note);
        }
      }
      updateSelection();
    }
    all.onclick = () => { for (const f of available()) chosen.add(f.path); draw(); };
    only.onclick = () => { chosen.clear(); chosen.add(active); draw(); };
    files.onchange = async () => {
      try {
        const entries = [];
        for (const file of files.files) {
          if (file.size > 8 * 1024 * 1024) throw new Error(file.name + " · > 8 MB");
          entries.push({ path: file.name, text: await file.text() });
        }
        const imports = workspaceSources(readWorkspace(entries, getLang()), true);
        if (!dialog.open) return;
        if (imports.length !== entries.length) throw new Error(ja ? "有効なオントロジーを選んでください。" : "Choose valid ontology files.");
        for (const file of imports) {
          const base = file.path;
          let index = 1;
          while (available().some(f => f.path === file.path)) file.path = ++index + "-" + base;
          extra.set(file.path, file);
          chosen.add(file.path);
        }
        draw();
      } catch (e) { info.textContent = e.message; }
      finally { files.value = ""; }
    };
    const include = document.createElement("input");
    include.type = "checkbox";
    include.checked = !!share?.tests;
    item("label", ja ? " テストデータも共有する" : " Include test data").prepend(include);
    const info = item("p", "");
    if (share) {
      info.textContent = (ja ? "共有中 · " : "Sharing · ") + share.time + " · " + share.paths.join(", ") + (share.tests ? " · + Tests" : "");
      const address = item("input", "");
      address.readOnly = true;
      address.setAttribute("aria-label", "Streamable HTTP URL");
      address.value = share.url;
      address.onclick = () => address.select();
      item("p", ja ? "Streamable HTTP の URL をクライアントに設定します。更新すると同じ URL の利用者に新しい選択内容が公開されます。接続先を変える場合は一度共有を停止してください。"
        : "Keep this Streamable HTTP URL private. Existing clients can read your new selection after an update. Stop sharing first to issue a new URL.");
      const copy = item("button", ja ? "URL をコピー" : "Copy URL");
      copy.onclick = async () => {
        try { await navigator.clipboard.writeText(share.url); copy.textContent = ja ? "コピー済み" : "Copied"; }
        catch { address.select(); }
      };
      item("button", ja ? "共有を停止" : "Stop sharing").onclick = reset;
    }
    const publish = item("button", share ? (ja ? "共有を更新" : "Update snapshot") : (ja ? "共有を開始" : "Start sharing"));
    publish.className = "primary";
    draw();
    publish.onclick = async () => {
      if (!ready() || (chosen.has(active) && document.getElementById("save").disabled)) {
        info.textContent = ja ? "編集を確定してエラーを解消してください。" : "Finish editing and resolve errors first.";
        return;
      }
      const id = ++serial, withTests = include.checked;
      publishing = publish.disabled = true;
      try {
        state = snapshot(true, true);
        const selectedFiles = available().filter(f => chosen.has(f.path));
        const selected = selectedFiles.map(({ path, definition, tests }) =>
          ({ path, definition, ...(withTests && tests !== undefined && { tests }) }));
        if (!selected.length || selected.length !== chosen.size) {
          throw new Error(ja ? "公開対象を選び直してください。" : "Select the targets again.");
        }
        const single = selected.length === 1 ? selected[0] : null;
        const folder = !!state.workspace || !single || single.path !== active;
        // The dialog may close and a shared file may be deleted while publishing.
        pendingSources = new Set(selectedFiles.flatMap(f => [f.path, ...(f.dependencies ?? [])]));
        const result = await send({ action: "publish", owner: share?.owner, lang: state.lang,
          ...(folder && { workspace: selected, active: single?.path ?? null }),
          ...(single ? { definition: single.definition, ...(withTests && { tests: single.tests ?? "[]" }) }
            : { includeTests: withTests }) });
        if (id !== serial) return void send({ action: "stop", owner: result.owner }).catch(error);
        share = { ...result, tests: withTests, folder, sources: pendingSources,
          paths: selected.map(f => f.path), time: new Date().toLocaleTimeString() };
        clearInterval(timer);
        timer = setInterval(() => send({ action: "renew", owner: result.owner }).catch(e => {
          if (share?.owner === result.owner) { reset(); error(e); }
        }), 60000);
        toggle.setAttribute("aria-pressed", "true");
        if (dialog.open) { dialog.close(); toggle.click(); }
      } catch (e) { info.textContent = e.message; publishing = false; updateSelection(); }
      finally { if (id === serial) pendingSources = undefined; }
    };
    item("button", ja ? "閉じる" : "Close").onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  };
  return { reset, dispose() { reset(); toggle.onclick = null; } };
}
