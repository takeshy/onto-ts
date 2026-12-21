// Bundled plugins receive a narrow editor API. Enabling a plugin never starts a network session.
const catalog = [
  { id: "ai", title: ["AI assistant & Live", "AI アシスタント・Live"], enabled: true,
    hint: ["Chat, voice and reviewed proposals", "チャット・音声対話・変更案の確認"],
    load: async () => (await import("./assistant.js")).createAssistant },
  { id: "mcp", title: ["MCP server", "MCP サーバー"], enabled: false,
    hint: ["Share an explicit read-only snapshot with local clients", "指定した版をローカルのクライアントに読み取り専用で共有"],
    load: async () => (await import("./mcp.js")).createMCP },
];

export function createPlugins(host) {
  let disposed = false;
  const instances = new Map();
  const button = document.getElementById("plugins");
  const ja = () => host.getLang() === "ja";
  const key = item => "onto-studio.plugin." + item.id;
  function translate() {
    button.textContent = ja() ? "プラグイン" : "Plugins";
    for (const instance of instances.values()) instance.translate?.();
  }
  async function enable(item, active) {
    const toggle = document.getElementById(item.id + "-toggle");
    if (!active) {
      instances.get(item.id)?.dispose();
      instances.delete(item.id);
    } else if (!instances.has(item.id)) {
      const create = await item.load();
      if (disposed) return;
      instances.set(item.id, create(host));
    }
    toggle.hidden = !active;
    toggle.disabled = false;
  }
  const loaded = Promise.all(catalog.map(item => {
    let enabled = item.enabled;
    try { enabled = JSON.parse(host.preferences.getItem(key(item))) ?? enabled; } catch {}
    document.getElementById(item.id + "-toggle").disabled = true;
    return enable(item, enabled).catch(host.error);
  }));
  button.onclick = () => {
    const dialog = document.createElement("dialog");
    dialog.className = "studio-dialog";
    const title = document.createElement("h2");
    title.textContent = button.textContent;
    dialog.append(title);
    for (const item of catalog) {
      const label = document.createElement("label");
      label.className = "plugin-option";
      const control = document.createElement("input");
      control.type = "checkbox";
      control.checked = instances.has(item.id);
      control.onchange = async () => {
        control.disabled = true;
        try {
          await enable(item, control.checked);
          try { host.preferences.setItem(key(item), JSON.stringify(control.checked)); } catch {}
        } catch (error) {
          control.checked = !control.checked;
          host.error(error);
        } finally { control.disabled = false; }
      };
      const hint = document.createElement("small");
      hint.textContent = item.hint[Number(ja())];
      label.append(control, item.title[Number(ja())], hint);
      dialog.append(label);
    }
    const close = document.createElement("button");
    close.className = "primary";
    close.textContent = ja() ? "完了" : "Done";
    close.onclick = () => dialog.close();
    dialog.append(close);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  };
  translate();
  const reset = (except, reason) => { for (const [id, instance] of instances) if (id !== except) instance.reset(reason); };
  const onHide = () => reset();
  window.addEventListener("pagehide", onHide);
  return { loaded, translate, reset, dispose() {
    disposed = true;
    window.removeEventListener("pagehide", onHide);
    for (const instance of instances.values()) instance.dispose();
    instances.clear();
    button.onclick = null;
  } };
}
