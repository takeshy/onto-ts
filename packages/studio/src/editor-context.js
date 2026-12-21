import { el, button, iconButton } from "./editor-controls.js";
import { builtinSkill, imageFiles, loadFile, loadMaterials, localLibrary, textFiles } from "./editor-library.js";
import { maxAttachmentBytes, searchAvailable, turnResources } from "./editor-resources.js";

export function createContext({ $, japanese, current, request = fetch, library = localLibrary(), refresh }) {
  const files = [], items = new Map([[builtinSkill.id, builtinSkill]]), chosen = new Set(), servers = new Map();
  let web = false, locked = false, loading = false, closed = false, epoch = 0, serial = 0, dialog;
  const t = (ja, en) => japanese() ? ja : en;
  const label = () => current()?.name ?? current()?.id;
  const selected = () => [...chosen].map(id => items.get(id)).filter(Boolean);
  const active = () => [...servers.values()].filter(s => s.enabled);
  const error = message => { $("file-error").textContent = message; $("file-error").hidden = !message; };
  const select = (text, checked, change) => {
    const row = el("label", "resource-select");
    const box = el("input", "");
    box.type = "checkbox";
    box.checked = checked;
    box.onchange = () => change(box.checked);
    row.append(box, text);
    return row;
  };
  async function post(path, body, signal) {
    const response = await request(path, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Onto-Studio": "1" },
      signal, body: JSON.stringify(body), keepalive: body.action === "disconnect",
    });
    if (!response.ok) throw new Error((path === "/api/search" ? t("検索結果を取得できません。", "No cited search results. ") : "MCP · ") + "HTTP " + response.status);
    return response.json();
  }
  const remote = (body, signal) => post("/api/mcp-client", body, signal);
  function disconnectAll() {
    for (const s of servers.values()) remote({ action: "disconnect", id: s.id }).catch(() => {});
    servers.clear();
  }
  window.addEventListener("pagehide", disconnectAll);
  function render() {
    const canSearch = current() && searchAvailable(label(), current().model);
    if (current() && !current().live && !canSearch) web = false;
    $("web").disabled = !canSearch || locked;
    $("web").setAttribute("aria-pressed", String(web));
    $("web").title = canSearch ? t("質問をウェブで検索します。追加料金が発生する場合があります。", "Search the web. Additional fees may apply.")
      : t("このモデルでは検索できません。", "Search is unavailable for this model.");
    $("attach").disabled = $("tools").disabled = locked || loading;
    $("attach").textContent = t("＋ 添付", "+ Attach");
    $("attach").title = t("テキスト、PDF、画像（合計6 MBまで）", "Text, PDF and images (6 MB total)");
    $("tools").textContent = t("資料・ツール", "Resources");
    $("tools").title = "Knowledge · Skill · MCP";
    $("web").textContent = t("Web 検索", "Web search");
    $("web-note").hidden = !web;
    $("web-note").textContent = current()?.cli
      ? t("今回だけ CLI の検索を許可します。検索内容は CLI が決めます。", "Allow search for this turn. The CLI chooses its queries.")
      : t("今回の質問を検索に送ります。追加料金がかかる場合があります。", "Search with this question only. Additional fees may apply.");
    const chips = $("files");
    chips.replaceChildren();
    function chip(text, remove) {
      const item = el("span", "ai-chip");
      const title = el("span", "", text);
      title.title = text;
      const close = button("×", "quiet", () => { remove(); render(); refresh(); }, t("外す ", "Remove ") + text);
      close.disabled = locked;
      item.append(title, close);
      chips.append(item);
    }
    files.forEach((file, index) => chip(file.name, () => files.splice(index, 1)));
    for (const item of selected()) chip((item.kind === "skill" ? "Skill · " : "K · ") + item.name, () => chosen.delete(item.id));
    for (const server of active()) chip("MCP · " + server.name, () => { server.enabled = false; });
    if (loading) chips.append(el("span", "", t("読込中…", "Reading…")));
    chips.hidden = !chips.children.length;
  }
  async function attach(batch) {
    if (locked || loading || !batch.length) return;
    const generation = epoch;
    loading = true;
    error("");
    render();
    refresh();
    try {
      if (files.length + batch.length > 6 || [...files, ...batch].reduce((n, f) => n + f.size, 0) > maxAttachmentBytes) {
        throw new Error(t("添付は6件、合計6 MBまでです。", "Up to 6 files and 6 MB total."));
      }
      const next = [];
      for (const file of batch) {
        if (file.type.startsWith("image/") && label() === "Claude CLI") {
          throw new Error(t("Claude CLI ではテキストと PDF を添付できます。", "Claude CLI accepts text and PDF attachments."));
        }
        next.push({ ...await loadFile(file, japanese()), size: file.size });
      }
      if (generation === epoch) files.push(...next);
    } catch (e) { if (generation === epoch) error(e.message); }
    finally { if (generation === epoch) { loading = false; render(); refresh(); } }
  }
  const picker = $("file");
  picker.accept = textFiles + "," + imageFiles;
  picker.onchange = () => { const batch = [...picker.files]; picker.value = ""; attach(batch); };
  $("attach").onclick = () => picker.click();
  $("input").ondragover = event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); };
  $("input").ondrop = event => {
    if (event.dataTransfer.files.length) { event.preventDefault(); attach([...event.dataTransfer.files]); }
  };
  $("input").onpaste = event => {
    if (event.clipboardData.files.length) { event.preventDefault(); attach([...event.clipboardData.files]); }
  };
  $("web").onclick = () => { web = !web; render(); };

  function open() {
    const modal = dialog = el("dialog", "studio-dialog resource-dialog");
    const header = el("div", "studio-line");
    header.append(el("h2", "", t("資料・ツール", "Resources")), button(t("完了", "Done"), "", () => modal.close()));
    const tabs = el("div", "resource-tabs");
    const body = el("div", "resource-body"), status = el("p", "fail");
    status.setAttribute("role", "alert");
    modal.append(header, tabs, body, status);
    const fail = e => { status.textContent = e.message; };
    function documents(kind) {
      const skill = kind === "skill";
      body.append(el("p", "", skill
        ? t("SKILL.md の指示をチャットに追加します。スクリプトは実行しません。", "Use instructions from SKILL.md in chat. Scripts are never run.")
        : t("質問に関連する箇所を端末内で探し、最大8か所を送ります。テキスト、Markdown、JSON、CSV、PDF などに対応します。", "Search locally and send up to eight matching passages from text, Markdown, JSON, CSV, PDF and other documents.")));
      const actions = el("div", "resource-import");
      for (const folder of [false, true]) {
        const input = el("input", "");
        input.type = "file";
        input.multiple = input.hidden = true;
        if (folder) input.webkitdirectory = true;
        else input.accept = skill ? ".md" : textFiles;
        const pick = button(folder ? t("フォルダから", "From folder") : t("ファイルを追加", "Add files"), "", () => input.click());
        input.onchange = async () => {
          status.textContent = "";
          try {
            pick.disabled = true;
            const added = await loadMaterials(input.files, kind, japanese());
            if (!modal.open) return;
            if (added.some(d => items.has(d.id)) && !confirm(t("同じ名前の資料を更新しますか？", "Update items with the same name?"))) return;
            await library.save(added);
            for (const d of added) items.set(d.id, d);
            if (modal.open) {
              if (!folder) for (const d of added) chosen.add(d.id);
              draw(kind);
              render();
            }
          } catch (e) { fail(e); }
          finally { input.value = ""; pick.disabled = false; }
        };
        actions.append(pick, input);
      }
      body.append(actions, el("p", "", t("このブラウザに保存し、チェックした項目だけを使用します。フォルダから読み込んだ後は、使う項目を選んでください。",
        "Saved in this browser. Only checked items are used. After a folder import, select the items to use.")));
      if (skill) body.append(el("p", "", t("選んだ Skill の本文をモデルへの指示に使います。信頼する内容だけを選んでください。",
        "Selected skills give instructions to the model. Choose only trusted content.")));
      for (const item of items.values()) {
        if (item.kind !== kind) continue;
        const row = el("div", "resource-row");
        row.append(select(item.name, chosen.has(item.id), on => { if (on) chosen.add(item.id); else chosen.delete(item.id); render(); }));
        const preview = el("details", "");
        preview.append(el("summary", "", t("内容を確認", "Preview")), el("pre", "", item.text));
        if (item !== builtinSkill) row.append(iconButton("remove", t("削除 ", "Delete ") + item.name, async () => {
          if (!confirm(t("削除しますか？ ", "Delete? ") + item.name)) return;
          try { await library.remove(item.id); chosen.delete(item.id); items.delete(item.id); row.remove(); render(); }
          catch (e) { fail(e); }
        }));
        row.append(preview);
        body.append(row);
      }
    }
    function mcp() {
      body.append(el("p", "", t("外部 MCP のツールをチャットに追加します。実行のたびに引数を確認します。未使用の接続は30分で終了します。",
        "Add Streamable HTTP tools to chat. Review each call before it runs. Idle connections expire after 30 minutes.")));
      for (const server of servers.values()) {
        const row = el("div", "resource-row");
        row.append(select(server.name, server.enabled, on => { server.enabled = on; render(); }),
          button(t("切断", "Disconnect"), "quiet", () => {
            servers.delete(server.id);
            remote({ action: "disconnect", id: server.id }).catch(() => {});
            row.remove(); render();
          }));
        const tools = el("details", "");
        tools.append(el("summary", "", server.origin + " · " + server.tools.length + t(" ツール", " tools")));
        server.tools.forEach(tool => tools.append(select(tool.name, server.allowed.has(tool.name), on => {
          if (on) server.allowed.add(tool.name); else server.allowed.delete(tool.name);
          render();
        })));
        row.append(tools);
        body.append(row);
      }
      const field = (title, type, placeholder) => {
        const label = el("label", "", title), input = el("input", "");
        input.type = type;
        input.autocomplete = "off";
        input.placeholder = placeholder;
        label.append(input); body.append(label); return input;
      };
      const name = field(t("接続名", "Name"), "text", "Rules");
      const url = field("Streamable HTTP URL", "url", "https://example.org/mcp");
      const key = field(t("Bearer トークン（任意）", "Bearer token (optional)"), "password", "");
      const add = button(t("接続してツールを取得", "Connect and list tools"), "primary", async () => {
        status.textContent = "";
        try {
          add.disabled = true;
          const origin = new URL(url.value).origin;
          const result = await remote({ action: "connect", url: url.value, key: key.value });
          if (!modal.open || !result.tools.length) {
            remote({ action: "disconnect", id: result.id }).catch(() => {});
            throw new Error(t("ツールがありません。", "No tools available."));
          }
          serial++;
          servers.set(result.id, { ...result, origin, name: name.value.trim() || "MCP " + serial, alias: "server" + serial,
            enabled: true, allowed: new Set(result.tools.map(tool => tool.name)) });
          render();
          draw("mcp");
        } catch (e) { fail(e); }
        finally { key.value = ""; add.disabled = false; }
      });
      body.append(add);
    }
    function draw(tab) {
      body.replaceChildren();
      for (const btn of tabs.children) btn.setAttribute("aria-pressed", String(btn.dataset.tab === tab));
      if (tab === "mcp") mcp(); else documents(tab);
    }
    for (const [kind, name] of [["knowledge", "Knowledge"], ["skill", "Skill"], ["mcp", "MCP"]]) {
      const tab = button(name, "quiet", () => { status.textContent = ""; draw(kind); });
      tab.dataset.tab = kind;
      tabs.append(tab);
    }
    modal.onclose = () => modal.remove();
    document.body.append(modal);
    modal.showModal();
    draw("knowledge");
    library.list().then(saved => {
      if (!modal.open) return;
      for (const item of saved) items.set(item.id, item);
      const tab = tabs.querySelector('[aria-pressed="true"]').dataset.tab;
      if (tab !== "mcp") draw(tab);
    }).catch(fail);
  }
  $("tools").onclick = open;

  function approve(server, name, args, signal) {
    return new Promise(resolve => {
      const modal = el("dialog", "studio-dialog resource-dialog");
      modal.append(el("h2", "", t("MCP の実行確認", "Review MCP call")),
        el("p", "", server.name + " · " + server.origin), el("strong", "", name),
        el("pre", "", JSON.stringify(args, null, 2)),
        el("p", "", t("引数をこの接続先へ送り、実行結果をモデルと共有します。", "Send these arguments to this server and share its result with the model.")),
        button(t("拒否", "Decline"), "", () => modal.close()),
        button(t("実行", "Run tool"), "primary", () => modal.close("run")));
      const cancel = () => modal.close();
      signal.addEventListener("abort", cancel, { once: true });
      modal.onclose = () => { signal.removeEventListener("abort", cancel); modal.remove(); resolve(modal.returnValue === "run" && !signal.aborted); };
      document.body.append(modal);
      modal.showModal();
    });
  }
  async function runMcp({ server, tool, arguments: params }, signal) {
    const target = active().find(item => item.alias === server);
    if (!target?.allowed.has(tool)) return { error: "Unavailable MCP tool." };
    const args = typeof params === "string" ? JSON.parse(params) : params;
    if (!args || typeof args !== "object" || Array.isArray(args)) return { error: "Invalid MCP arguments" };
    signal.throwIfAborted();
    if (!await approve(target, tool, args, signal)) return { error: "User declined. Do not retry." };
    try { return await remote({ action: "call", id: target.id, name: tool, args }, signal); }
    catch (e) { return { error: e.message + " · Reconnect in MCP settings." }; }
  }

  async function prepare(prompt, signal) {
    const provider = current();
    const { images, ...resources } = turnResources(selected(), files, prompt);
    const catalog = active().map(s => ({ server: s.alias, name: s.name, tools: s.tools.filter(tool => s.allowed.has(tool.name)) }))
      .filter(server => server.tools.length);
    const search = web && !provider.cli ? await post("/api/search", { provider: provider.id, query: prompt }, signal) : undefined;
    const context = files.length || chosen.size || catalog.length || search
      ? "\n\nStudio context (JSON)\n" + JSON.stringify({ ...resources, mcpCatalog: catalog, webSearch: search }) : "";
    if (context.length > 600000) throw new Error(t("資料が多すぎます。選択を減らしてください。", "Too much context. Select fewer resources."));
    const link = (title, url) => "[" + title.replace(/[\[\]\\\r\n]/g, " ") + "](<" + url + ">)";
    const sources = search?.sources.map(({ url, title }) => link(title, url)).join(" · ");
    const queries = search?.queries?.map(q => link(q, "https://www.google.com/search?q=" + encodeURIComponent(q))).join(" · ");
    return { content: prompt + context, images, web: web && !!provider.cli, mcp: !!catalog.length,
      sources: (sources ? t("参照元　", "Sources · ") + sources : "") + (queries ? "\n\nGoogle · " + queries : ""),
      names: [...files.map(f => f.name), ...resources.skills.map(f => f.name),
        ...new Set(resources.knowledge.map(f => f.source)), ...catalog.map(s => s.name), ...(web ? ["Web"] : [])] };
  }
  function reset() {
    epoch++; loading = false; web = false; chosen.clear(); files.length = 0;
    for (const s of servers.values()) s.enabled = false;
    dialog?.close();
    error("");
    render();
  }
  return { render, reset, prepare, runMcp, ready: () => !loading, usingWeb: () => web,
    busy(value) { if (locked !== value) { locked = value; render(); } },
    sent() { files.length = 0; web = false; render(); },
    dispose() {
      if (closed) return;
      closed = true;
      reset();
      window.removeEventListener("pagehide", disconnectAll);
      disconnectAll();
      library.close?.();
      picker.onchange = $("attach").onclick = $("tools").onclick = $("web").onclick = null;
      $("input").ondrop = $("input").ondragover = $("input").onpaste = null;
    },
  };
}
