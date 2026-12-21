import { chatTurn, providers } from "./chat.js";
import { openProfiles } from "./profiles.js";
import { liveSession } from "./live.js";
import { openAIVoiceConfig, runStudioTool, sameDocument } from "/dist/editor-ai.js";
import { matchesModelMode } from "/dist/editor-providers.js";
import { statusNamesFor } from "/dist/editor-i18n.js";
import { renderAnswerMarkdown } from "/dist/editor-markdown.js";
import { browserChats, chatThread, matchingProvider, openChats } from "/dist/editor-chats.js";
import { createContext } from "/dist/editor-context.js";

const node = (tag, text = "", cls = "") => {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
};
const action = (label, click, cls = "quiet") => {
  const button = node("button", label, cls);
  button.type = "button";
  button.onclick = click;
  return button;
};
function details(label, value) {
  const el = node("details");
  el.append(node("summary", label), node("pre", JSON.stringify(value, null, 2)));
  return el;
}

function formatAnswer(answer, text) {
  try {
    const html = renderAnswerMarkdown(text);
    if (html.trim()) {
      answer.innerHTML = html;
      return;
    }
  } catch { /* Keep the original reply visible if Markdown parsing fails. */ }
  answer.textContent = text;
}

function reviewCard(proposal, ja) {
  const { impact, changes, addition } = proposal;
  const { mode, passed, total, changed, failures, decisions, decisionErrors, warnings, errors } = impact;
  const card = node("div", "", "ai-card");
  const titles = ja ? { new: "新規ドキュメント", edit: "ルールの変更案", tests: "テストの追加案" }
    : { new: "New document", edit: "Proposed rule changes", tests: "Proposed tests" };
  card.append(node("strong", titles[mode]));
  for (const { path, before, after } of changes) {
    const item = node("div", "", "ai-change");
    item.append(node("b", path));
    if (before !== undefined) item.append(node("del", JSON.stringify(before)));
    if (after !== undefined) item.append(node("ins", JSON.stringify(after)));
    card.append(item);
  }
  if (addition.length) card.append(details((ja ? "追加ケース " : "New cases · ") + addition.length, addition));
  card.append(node("strong", (ja ? "テスト合格 " : "Checks passed · ") + passed + " / " + total,
    failures.length || errors.length ? "fail" : "ok"));
  const names = statusNamesFor(ja ? "ja" : "en");
  for (const c of changed) {
    const label = "#" + c.caseNumber + " " + c.individual + " · " + c.concept + "\n";
    card.append(node("p", label + (c.changed ? names[c.before] + " → " + names[c.after]
      : ja ? "根拠の変更" : "Evidence changed"), c.regression ? "fail" : ""));
  }
  for (const [label, data] of [
    [ja ? "期待値との不一致" : "Mismatches", failures], [ja ? "未検査" : "Unchecked", errors],
    [ja ? "決定表の変更" : "Decision changes", decisions], [ja ? "比較エラー" : "Comparison errors", decisionErrors],
    [ja ? "警告" : "Warnings", warnings],
  ]) if (data.length) card.append(details(label + " · " + data.length, data));
  if (mode === "new") card.append(node("p", ja ? "現在の作業を置き換えます。必要な変更は先に保存してください。"
    : "This replaces the open document. Save any work you want to keep first."));
  return card;
}

export function createAssistant({ getLang, snapshot, apply, ready, request: transport, connectLive = liveSession,
  chatFile, chatStore = browserChats(), library }) {
  const elements = new Map(Array.from(document.querySelectorAll('[id^="ai-"]'), el => [el.id, el]));
  const $ = id => elements.get("ai-" + id);
  const panel = document.getElementById("assistant");
  const log = $("log"), input = $("input"), chatModel = $("provider"), liveModel = $("live-provider");
  let selector = chatModel, messages = $("messages"), history = [], voiceMode = false, other;
  messages.hidden = false;
  $("transcripts").hidden = true;
  let thread, historyDialog, readOnly = false, saveFailed = false;
  let available, controller, review, connectionError, live, listening = false, muted = false, disposed = false;
  const current = () => available?.find(p => p.id === selector.value);
  const japanese = () => getLang() === "ja";
  const context = createContext({ $, japanese, current, request: transport, library, refresh: () => busy() });
  const scroll = () => { log.scrollTop = log.scrollHeight; };
  const atBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 32;
  function displayMessage({ role, content, resources }) {
    if (role === "user") {
      messages.append(node("p", content, "ai-user"));
      if (resources?.length) messages.append(node("p",
        (japanese() ? "当時の参照　" : "Used then · ") + resources.join(" · "), "ai-resource-names"));
      return;
    }
    const answer = node("div", "", "ai-answer");
    formatAnswer(answer, content);
    messages.append(answer);
  }
  function updateThread() {
    const ja = japanese();
    $("current").textContent = thread?.title || (ja ? "このブラウザに自動保存" : "Saved in this browser");
    $("current").title = $("current").textContent;
    $("note").hidden = !saveFailed && !readOnly;
    $("note").textContent = saveFailed ? (ja ? "履歴を保存できませんでした。" : "Chat history could not be saved.")
      : readOnly && thread.live ? (ja ? "Live の文字起こしです。" : "Saved Live transcript.")
      : readOnly ? (ja ? "閲覧のみ。同じ文書、モデル、フォルダ参照設定で再開できます。"
        : "Read only. Reopen with the same document, model and folder access to resume.") : "";
  }
  function detachThread() {
    history.length = 0;
    thread = undefined;
    readOnly = saveFailed = false;
    updateThread();
  }
  function remember(...entries) {
    history.push(...entries);
    thread ??= chatThread(current(), chatFile(), $("folder").checked, entries[0].content);
    const previousTime = thread.time;
    thread.time = Math.max(Date.now(), (previousTime ?? 0) + 1);
    const saved = thread;
    updateThread();
    // Snapshot the array before a tab switch or a new conversation resets it.
    chatStore.save({ ...thread }, history.slice(), previousTime).then(() => {
      if (thread === saved && saveFailed) { saveFailed = false; updateThread(); }
    }, () => {
      if (thread === saved) { saveFailed = true; updateThread(); }
    });
  }
  const busy = () => {
    const ja = japanese();
    const voice = current()?.live;
    $("chat-mode").disabled = $("live-mode").disabled = !!controller || !!live;
    $("resources").hidden = voiceMode;
    context.busy(!!controller || !!live);
    $("history").disabled = $("new").disabled = !!controller || !!live;
    $("form").hidden = !selector.value || readOnly;
    input.disabled = !selector.value || !!controller || !!voice;
    input.hidden = !!voice;
    selector.disabled = $("settings").disabled = !!controller || !!live;
    $("folder").disabled = !!controller || !!live;
    $("effort").hidden = !current()?.cli;
    $("effort").disabled = !!controller;
    $("voice").hidden = !voice;
    $("voice").disabled = !!live;
    $("mute").hidden = !live || !listening;
    $("send").classList.toggle("live", !!live);
    if (voice) {
      $("send").disabled = false;
      $("send").textContent = live ? (ja ? "終了" : "End") : (ja ? "音声対話を開始" : "Start Live");
      $("status").textContent = !live ? "Live" : !listening ? (ja ? "接続中…" : "Connecting…")
        : muted ? (ja ? "ミュート中" : "Muted") : (ja ? "通話中" : "Live");
      $("mute").textContent = muted ? (ja ? "解除" : "Unmute") : (ja ? "ミュート" : "Mute");
      return;
    }
    $("send").disabled = !selector.value || (!controller && (!input.value.trim() || !context.ready()));
    $("send").textContent = controller ? (ja ? "停止" : "Stop") : (ja ? "送信" : "Send");
    $("status").textContent = controller ? (ja ? "応答を待っています…" : "Waiting for AI…") : "Ctrl + Enter";
  };
  function translate() {
    const ja = japanese();
    live?.setLanguage?.(getLang());
    $("toggle").title = $("title").textContent = ja ? "AI アシスタント" : "AI assistant";
    $("close").setAttribute("aria-label", ja ? "閉じる" : "Close");
    $("history").textContent = ja ? "履歴" : "History";
    $("history").title = ja ? "チャット履歴" : "Chat history";
    $("new").textContent = ja ? "＋ 新規" : "+ New";
    $("new").title = ja ? "新しいチャット" : "New chat";
    updateThread();
    $("settings").textContent = ja ? "モデル" : "Models";
    $("chat-mode").textContent = ja ? "チャット" : "Chat";
    $("live-mode").textContent = ja ? "音声" : "Live";
    $("chat-mode").setAttribute("aria-pressed", String(!voiceMode));
    $("live-mode").setAttribute("aria-pressed", String(voiceMode));
    chatModel.hidden = voiceMode;
    liveModel.hidden = !voiceMode;
    chatModel.setAttribute("aria-label", ja ? "チャットモデル" : "Chat model");
    liveModel.setAttribute("aria-label", ja ? "音声モデル" : "Live model");
    context.render();
    $("effort").setAttribute("aria-label", ja ? "推論の強さ" : "Reasoning effort");
    $("voice").setAttribute("aria-label", ja ? "音声" : "Voice");
    const effort = $("effort").value;
    $("effort").replaceChildren(...["", "low", "medium", "high"].map((v, i) =>
      new Option(ja ? ["推論の強さ · 既定", "低", "中", "高"][i] : "Reasoning · " + (v || "default"), v)));
    $("effort").value = effort;
    input.placeholder = ja ? "規程を貼り付けるか、変更内容を入力…" : "Paste a policy or describe an edit…";
    input.setAttribute("aria-label", ja ? "メッセージ" : "Message");
    const welcome = $("welcome");
    welcome.replaceChildren();
    if (!selector.value) {
      if (connectionError) welcome.append(node("p", connectionError, "fail"));
      if (!available) return busy();
      welcome.append(node("h3", voiceMode ? (ja ? "音声モデルを接続" : "Connect a Live model") : (ja ? "モデルを接続" : "Connect a model")),
        node("p", voiceMode ? (ja ? "Gemini Live または OpenAI Realtime を選んでください。" : "Choose Gemini Live or OpenAI Realtime.")
          : ja ? "Codex・Claude CLI、クラウド、ローカル LLM から選べます。" : "Choose Codex or Claude CLI, cloud or a local LLM."),
        action(ja ? "接続先を追加" : "Add connection", () => $("settings").click(), "primary"));
      if (voiceMode) return busy();
      welcome.append(
        node("h3", ja ? "環境変数を使う場合" : "Environment setup"),
        node("pre", "$env:ONTO_TS_AI_OLLAMA_MODEL='llama3.2'\nnpx onto-ts editor"),
        node("p", ja ? "上は PowerShell の例です。Ollama に導入済みのツール対応モデル名を指定してください。"
          : "PowerShell example. Choose a tool-capable model installed in Ollama."),
        node("h3", ja ? "クラウドモデル" : "Cloud models"),
        node("p", ja ? "モデル名と対応するキーを設定します。" : "Set a model name and the corresponding key."),
        node("pre", ["OPENAI", "GEMINI", "ANTHROPIC"].map(id => "ONTO_TS_AI_" + id + "_MODEL\n" + id + "_API_KEY").join("\n\n")),
        node("p", ja ? "キーはサーバー側で管理します。AI を使わない場合は設定不要です。"
          : "Keys stay on the server. AI is optional."));
      busy();
    } else {
      const provider = current();
      if (provider.live) {
        const voices = provider.live === "openai" ? ["marin", "cedar", "alloy", "coral", "sage"] : ["Kore", "Puck", "Aoede", "Charon", "Fenrir"];
        const previous = $("voice").value;
        $("voice").replaceChildren(...voices.map(v => new Option(v)));
        if (voices.includes(previous)) $("voice").value = previous;
        $("privacy").textContent = (ja ? "開始すると音声とツール結果を共有します。送信先 " : "Start to send audio and tool results to ") + provider.origin;
        welcome.append(node("h3", provider.name ?? provider.id), node("p", ja
          ? "日本語で応答し、会話を文字でも表示します。ルール変更は提案を確認してから適用できます。パネルを閉じると通話は終了します。"
          : "Hear replies in English and see transcripts. Review proposals before applying them. Closing this panel ends the call."));
        return busy();
      }
      $("privacy").textContent = (ja ? "会話・添付・選んだ資料・ツール結果を送信します。送信先 "
        : "Chat, attachments, selected resources and tool results go to ") + provider.origin;
      welcome.append(node("h3", ja ? "ルールの作成と検証" : "Draft and test rules"),
        node("p", ja ? "変更案は確認してから適用できます。" : "Review proposed changes before applying them."));
      for (const suggestion of ja
        ? ["選択中の判定の根拠を教えて", "テストの抜けを調べて", "次の規程から新しいルールを作って。\n"]
        : ["Explain the selected result", "Find gaps in test coverage", "Draft a new document from this policy.\n"]) {
        welcome.append(action(suggestion, () => { input.value = suggestion; input.focus(); busy(); }, "ai-suggestion"));
      }
    }
    busy();
  }
  function resetCurrent() {
    live?.stop();
    controller?.abort();
    controller = review = undefined;
    messages.replaceChildren();
    detachThread();
    if (!voiceMode) { input.value = ""; context.reset(); }
    $("welcome").hidden = false;
    busy();
  }
  function resetOther() {
    other = undefined;
    (voiceMode ? $("messages") : $("transcripts")).replaceChildren();
    if (voiceMode) { input.value = ""; context.reset(); }
  }
  function reset() {
    resetCurrent();
    resetOther();
  }
  function setMode(voice) {
    if (voice === voiceMode || live || controller) return;
    const saved = other;
    other = { history, thread, readOnly, saveFailed, review, scrollTop: log.scrollTop };
    messages.hidden = true;
    voiceMode = voice;
    selector = voice ? liveModel : chatModel;
    messages = voice ? $("transcripts") : $("messages");
    messages.hidden = false;
    ({ history = [], thread, readOnly = false, saveFailed = false, review } = saved ?? {});
    $("welcome").hidden = !!messages.children.length;
    translate();
    log.scrollTop = saved?.scrollTop ?? 0;
  }
  function resume(saved, entries) {
    setMode(saved.live);
    resetCurrent();
    const provider = matchingProvider(saved, available, chatFile(), $("folder").checked);
    if (provider) selector.value = provider.id;
    readOnly = !provider;
    thread = saved;
    $("welcome").hidden = true;
    for (const { role, content, resources } of entries) {
      if (!["user", "assistant"].includes(role) || typeof content !== "string") continue;
      const entry = { role, content, ...(Array.isArray(resources) && { resources }) };
      history.push(entry);
      displayMessage(entry);
    }
    if (!readOnly && history.some(entry => entry.resources?.length)) {
      messages.append(node("p", japanese() ? "前回の添付や資料・ツールを使う場合は、もう一度選んでください。"
        : "Select previous attachments, resources or tools again to use them in this chat.", "ai-resource-names"));
    }
    translate();
    scroll();
    if (!readOnly) input.focus();
  }
  async function refresh(id) {
    const list = (await providers(transport)).filter(p => !p.live || matchesModelMode(p.model, p.live));
    if (disposed) return;
    const added = list.find(p => p.id === id);
    available = list;
    for (const [menu, voice] of [[chatModel, false], [liveModel, true]]) {
      const options = list.filter(p => !!p.live === voice);
      const previous = menu.value;
      const preferred = options.find(p => p === added)?.id ?? previous;
      menu.replaceChildren(...options.map(p => new Option((p.name ?? p.id) + " · " + p.model, p.id)));
      if (options.some(p => p.id === preferred)) menu.value = preferred;
      if (previous && menu.value !== previous) {
        if (menu === selector) resetCurrent();
        else resetOther();
      }
    }
    if (added) setMode(!!added.live);
    translate();
  }
  $("settings").onclick = () => openProfiles(available ?? [], japanese(), refresh, transport, voiceMode);
  async function toggle(open) {
    panel.hidden = !open;
    $("toggle").setAttribute("aria-expanded", String(open));
    if (!open) { live?.stop(); return $("toggle").focus(); }
    if (!available) {
      try {
        await refresh();
      } catch (error) { connectionError = error.message; }
    }
    if (disposed) return;
    translate();
    if (!panel.hidden) (readOnly ? $("history") : !selector.value ? $("settings") : current()?.live ? $("send") : input).focus();
  }
  function showReview(proposal, state) {
    const ja = japanese(), card = reviewCard(proposal, ja);
    const controls = node("div", "", "ai-actions");
    const note = node("p", "", "fail");
    const stale = base => {
      if (!ready() || !sameDocument(base, snapshot())) {
        note.textContent = ja ? "編集中または内容が変わりました。編集を確定し、もう一度依頼してください。"
          : "Finish pending edits and request a fresh proposal for this document.";
        return true;
      }
      return false;
    };
    const dismiss = () => {
      note.textContent = "";
      controls.textContent = ja ? "見送りました" : "Dismissed";
      review = undefined;
    };
    review = dismiss;
    controls.append(action(ja ? "見送る" : "Dismiss", dismiss),
      action(ja ? "適用" : "Apply", () => {
        if (stale(state)) return;
        try {
          const restore = apply(proposal);
          note.textContent = "";
          controls.textContent = ja ? "適用しました" : "Applied";
          review = undefined;
          if (restore) {
            // Avoid sending the previous document's conversation along with the new one.
            live?.stop();
            detachThread();
            resetOther();
            if (!voiceMode) context.reset();
            const applied = snapshot();
            controls.append(action(ja ? "前の文書に戻す" : "Restore previous document", () => {
              if (stale(applied)) return;
              restore();
              reset();
            }));
          }
        } catch (error) { note.textContent = error.message; }
      }, "primary"));
    card.append(note, controls);
    messages.append(card);
    card.scrollIntoView({ block: "nearest" });
  }

  $("mute").onclick = () => {
    muted = !muted;
    live?.mute(muted);
    busy();
  };
  function toggleLive() {
    if (live) return live.stop();
    if (!ready()) return;
    muted = listening = false;
    $("welcome").hidden = true;
    const lang = getLang(), provider = current();
    const session = connectLive({
      provider, voice: $("voice").value, lang, openAIVoiceConfig,
      connected() { listening = true; busy(); },
      ended(error) {
        live = undefined;
        listening = false;
        const restart = provider.live === "gemini" && lang !== getLang();
        const text = restart ? (japanese() ? "日本語で話すには、音声対話をもう一度開始してください。" : "Start Live again to speak in English.")
          : (japanese() ? "通話を終了しました。" : "Call ended.");
        messages.append(node("p", error?.message || text, error ? "fail" : ""));
        busy();
        scroll();
      },
      transcript(role, text) {
        if (session !== live || !text) return;
        const entry = { role, content: text };
        displayMessage(entry);
        remember(entry);
        scroll();
      },
      async run(name, args) {
        if (session !== live) return { error: "Disconnected" };
        const state = snapshot();
        const result = await runStudioTool(name, args, state, proposal => {
          review?.();
          showReview(proposal, state);
        });
        if (session === live) { messages.append(details(name, result)); scroll(); }
        return result;
      },
    });
    live = session;
    busy();
  }
  async function submit() {
    if (readOnly) return;
    if (current()?.live) return toggleLive();
    if (controller) return controller.abort();
    const prompt = input.value.trim();
    if (!prompt || !selector.value || !context.ready() || !ready()) return;
    review?.();
    const state = snapshot();
    const ja = japanese();
    const user = { role: "user", content: prompt };
    const request = controller = new AbortController();
    let pending, reply, partial;
    const parts = [];
    function finishReply() {
      if (!reply) return;
      const follow = atBottom();
      reply.classList.remove("streaming");
      parts.push(partial.data);
      formatAnswer(reply, partial.data);
      reply.removeAttribute("aria-busy");
      reply = partial = undefined;
      if (follow) scroll();
    }
    input.value = "";
    $("welcome").hidden = true;
    messages.append(node("p", prompt, "ai-user"));
    busy();
    scroll();
    try {
      if (context.usingWeb()) $("status").textContent = ja ? "Web 検索中…" : "Searching…";
      const extras = await context.prepare(prompt, request.signal);
      if (request !== controller) return;
      if (extras.names.length) {
        user.resources = extras.names;
        messages.append(node("p", extras.names.join(" · "), "ai-resource-names"));
      }
      busy();
      await chatTurn({
        request: transport,
        provider: selector.value, effort: $("effort").value, cli: current()?.cli, lang: state.lang,
        history: [...history.slice(-16).map(({ role, content }) => ({ role, content })),
          { role: "user", content: extras.content }], signal: request.signal,
        web: extras.web, images: extras.images, mcp: extras.mcp,
        run(name, args) {
          if (name === "call_mcp_tool") return context.runMcp(args, request.signal);
          if (name === "propose_changes" || name === "add_test_cases") pending = undefined;
          return runStudioTool(name, args, state, proposal => { pending = proposal; });
        },
        onText(text) {
          if (request !== controller) return;
          const follow = atBottom();
          // readAssistant gives the full prefix. Never replace a visible node mid-stream.
          if (!reply) {
            reply = node("div", "", "ai-answer streaming");
            reply.setAttribute("aria-busy", "true");
            partial = document.createTextNode("");
            reply.append(partial);
            messages.append(reply);
          }
          partial.appendData(text.slice(partial.length));
          if (follow) scroll();
        },
        onTool(name, result) {
          if (request !== controller) return;
          finishReply();
          const follow = atBottom();
          const item = details(name, result);
          if (result.error || result.valid === false) item.className = "fail";
          messages.append(item);
          if (follow) scroll();
        },
      });
      if (request !== controller) return;
      finishReply();
      if (request.signal.aborted) return;
      if (extras.sources) {
        const follow = atBottom();
        parts.push(extras.sources);
        displayMessage({ role: "assistant", content: extras.sources });
        if (follow) scroll();
      }
      context.sent();
      remember(user, { role: "assistant", content: parts.join("\n\n") });
      if (pending) showReview(pending, state);
    } catch (error) {
      if (request !== controller) return;
      finishReply();
      input.value = prompt;
      messages.append(node("p", request.signal.aborted ? (ja ? "停止しました" : "Stopped") : error.message, "fail"));
      scroll();
    } finally {
      if (request === controller) {
        controller = undefined;
        busy();
        if (!panel.hidden) input.focus({ preventScroll: true });
      }
    }
  }
  $("toggle").onclick = () => toggle(panel.hidden);
  $("close").onclick = () => toggle(false);
  $("chat-mode").onclick = () => setMode(false);
  $("live-mode").onclick = () => setMode(true);
  $("new").onclick = () => { resetCurrent(); input.focus(); };
  $("history").onclick = () => {
    historyDialog = openChats({ store: chatStore, ja: japanese(), active: thread?.id, select: resume, clear: resetCurrent,
      removed(id) {
        if (other?.thread?.id !== id) return;
        resetOther();
      } });
  };
  $("folder").onchange = reset;
  chatModel.onchange = liveModel.onchange = () => { resetCurrent(); translate(); };
  $("form").onsubmit = event => { event.preventDefault(); submit(); };
  input.oninput = busy;
  input.onkeydown = event => {
    if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  };
  panel.onkeydown = event => { if (event.key === "Escape" && !event.isComposing) toggle(false); };
  translate();
  return { reset, translate, dispose() {
    disposed = true;
    reset();
    context.dispose();
    historyDialog?.close();
    chatStore.close?.();
    $("settings").onclick = $("mute").onclick = null;
    $("folder").onchange = null;
    $("folder").checked = false;
    panel.hidden = true;
    $("toggle").setAttribute("aria-expanded", "false");
    $("chat-mode").onclick = $("live-mode").onclick = chatModel.onchange = liveModel.onchange = null;
    $("toggle").onclick = $("history").onclick = $("new").onclick = $("close").onclick = null;
    panel.onkeydown = $("form").onsubmit = input.oninput = input.onkeydown = null;
    chatModel.replaceChildren();
    liveModel.replaceChildren();
  } };
}
