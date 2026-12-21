import { liveModels, matchesModelMode, presets } from "/dist/editor-providers.js";

async function send(request, body) {
  const response = await request("/api/profiles", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Onto-Studio": "1" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json();
}

export function openProfiles(profiles, ja, change, request = fetch, voice = false) {
  const dialog = document.createElement("dialog");
  dialog.className = "studio-dialog profile-dialog";
  const add = (tag, text = "", root = dialog) => {
    const el = document.createElement(tag);
    el.textContent = text;
    root.append(el);
    return el;
  };
  const head = add("div");
  head.className = "studio-line";
  add("h2", voice ? (ja ? "音声の接続設定" : "Live connections") : (ja ? "チャットの接続設定" : "Chat connections"), head);
  add("button", ja ? "閉じる" : "Close", head).onclick = () => dialog.close();
  const hint = add("p", ja ? "追加した接続先とキーは Studio サーバーの終了時に消えます。継続して使う場合は環境変数で指定できます。"
    : "Profiles and keys added here last until the Studio server stops. Use environment variables for persistent configuration.");
  for (const profile of profiles.filter(p => !!p.live === voice)) {
    const line = add("div");
    line.className = "studio-line";
    add("span", (profile.name ?? profile.id) + " · " + profile.model, line);
    if (profile.temporary) {
      const remove = add("button", ja ? "削除" : "Remove", line);
      remove.className = "quiet";
      remove.onclick = async () => {
        try { await send(request, { action: "remove", id: profile.id }); line.remove(); await change(); }
        catch (e) { hint.textContent = e.message; }
      };
    } else add("small", ja ? "環境変数" : "Environment", line);
  }
  const vendor = add("select", "", add("label", ja ? "接続先" : "Provider"));
  const options = presets.filter(p => !!p.live === voice);
  for (const p of options) vendor.add(new Option(p.name));
  const endpoint = add("input", "", add("label", "Base URL"));
  endpoint.placeholder = "http://127.0.0.1:8080/v1";
  const key = add("input", "", add("label", ja ? "API キー" : "API key"));
  key.type = "password";
  key.autocomplete = "off";
  const about = add("p");
  const model = add("input", "", add("label", ja ? "モデル名" : "Model ID"));
  if (voice) model.autocomplete = "off";
  const choices = add("datalist");
  choices.id = "model-options";
  model.setAttribute("list", choices.id);
  const status = add("p");
  status.setAttribute("role", "status");
  const actions = add("div");
  actions.className = "studio-line";
  const verify = add("button", "", actions);
  const save = add("button", ja ? "追加して選択" : "Add and select", actions);
  save.className = "primary";
  const preset = () => options[vendor.selectedIndex];
  function redraw() {
    const p = preset();
    key.value = endpoint.value = status.textContent = "";
    choices.replaceChildren();
    endpoint.parentElement.hidden = p.name !== "Compatible";
    key.parentElement.hidden = !!p.cli || (!p.key && p.name !== "Compatible");
    key.placeholder = p.key ? (ja ? "入力または " : "Enter or use ") + p.key : (ja ? "任意" : "Optional");
    verify.textContent = p.cli ? (ja ? "CLI を確認" : "Verify CLI") : (ja ? "モデル一覧を取得" : "Fetch models");
    about.textContent = p.cli
      ? (ja ? "インストール済みの CLI とそのログインを使用します。default で既定モデルを使います。"
        : "Uses the installed CLI and its own sign-in. Use default for the CLI’s default model.")
      : p.base || (ja ? "Chat Completions 対応の HTTPS またはローカル HTTP を指定します。"
        : "Use HTTPS or loopback HTTP with Chat Completions.");
    model.value = p.cli ? "default" : "";
    model.placeholder = p.live ? liveModels[p.live][0]
      : ja ? "手入力または一覧から選択" : "Type or choose a model";
    if (p.live) choices.replaceChildren(...liveModels[p.live].map(id => new Option(id, id)));
  }
  vendor.onchange = redraw;
  redraw();
  async function submit(action) {
    if (action === "add" && !model.value.trim()) return model.focus();
    const live = preset().live;
    if (action === "add" && live && !matchesModelMode(model.value.trim(), live)) {
      status.textContent = (ja ? "対応する音声モデルを選んでください。 " : "Choose a supported voice model. ") + liveModels[live].join(", ");
      return model.focus();
    }
    save.disabled = verify.disabled = vendor.disabled = true;
    status.textContent = ja ? "接続を確認しています…" : "Checking connection…";
    try {
      const result = await send(request, { action, name: vendor.value, key: key.value, base: endpoint.value.trim(), model: model.value.trim() });
      if (action === "add") {
        await change(result.id);
        dialog.close();
      } else {
        const models = result.models.filter(id => matchesModelMode(id, live));
        choices.replaceChildren(...models.map(id => new Option(id, id)));
        status.textContent = live && !models.length
          ? (ja ? "この接続先には対応する音声モデルが見つかりませんでした。" : "No supported voice models found for this connection.")
          : result.version || models.length + (ja ? " 件。モデル名の欄から選択できます。" : " models. Choose in the model field.");
        model.focus();
      }
    } catch (error) {
      status.textContent = error.message + (preset().cli
        ? ja ? "　CLI のパスとインストールを確認してください。" : " · Check the installed CLI and path."
        : ja ? "　接続先とキーを確認してください。モデル名は直接入力もできます。" : " · Check the endpoint and key, or enter the model manually.");
    } finally { save.disabled = verify.disabled = vendor.disabled = false; }
  }
  save.onclick = () => submit("add");
  verify.onclick = () => submit("discover");
  dialog.onclose = () => { key.value = ""; dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
}
