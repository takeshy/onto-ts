// Chat Completions transport shared by the Studio providers. No editor or DOM dependencies.
const headers = { "X-Onto-Studio": "1" };
export async function providers(request = fetch) {
  const response = await request("/api/ai", { headers });
  if (!response.ok) throw new Error("Studio HTTP " + response.status);
  return response.json();
}

async function* events(response) {
  if (response.headers.get("content-type")?.startsWith("application/json")) {
    yield await response.json();
    return;
  }
  let pending = "";
  for await (const part of response.body.pipeThrough(new TextDecoderStream())) {
    pending += part;
    const lines = pending.split("\n");
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      if (data) yield JSON.parse(data);
    }
  }
  if (pending.startsWith("data:") && pending.slice(5).trim() !== "[DONE]") yield JSON.parse(pending.slice(5));
}

export async function readAssistant(response, onText) {
  const calls = new Map();
  let text = "", finished = false;
  for await (const event of events(response)) {
    if (event.error) throw new Error("AI stream error");
    const choice = event.choices?.[0];
    if (!choice) continue;
    const message = choice.delta ?? choice.message;
    if (choice.finish_reason && !["stop", "tool_calls"].includes(choice.finish_reason)) {
      throw new Error("AI · " + choice.finish_reason);
    }
    if (choice.finish_reason || choice.message) finished = true;
    if (message?.content) {
      text += message.content;
      onText(text);
    }
    for (const [i, delta] of (message?.tool_calls ?? []).entries()) {
      const index = delta.index ?? i;
      if (!calls.has(index)) calls.set(index, { type: "function", function: { name: "", arguments: "" } });
      const call = calls.get(index);
      if (delta.id) call.id = delta.id;
      if (delta.extra_content) call.extra_content = delta.extra_content;
      call.function.name += delta.function?.name ?? "";
      call.function.arguments += delta.function?.arguments ?? "";
    }
  }
  if (!finished || (!text && !calls.size)) throw new Error("Incomplete AI response");
  const message = { role: "assistant", content: text || null };
  if (calls.size) message.tool_calls = [...calls.values()];
  return message;
}

export async function chatTurn({ provider, effort = "", cli = false, lang, history, signal, onText, onTool, run, request = fetch,
  images = [], web = false, mcp = false }) {
  const messages = [...history];
  const ja = lang === "ja";
  for (let round = 0; round < 8; round++) {
    signal.throwIfAborted();
    const response = await request("/api/ai", {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" }, signal,
      body: JSON.stringify({ provider, lang, messages, effort, images, web, mcp }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      if (response.status === 413) throw new Error(ja ? "会話が長すぎます。履歴を消去してお試しください。" : "Too much context. Clear the conversation and retry.");
      const status = error.status ?? response.status;
      if (cli) throw new Error("HTTP " + status + (ja ? "　CLI のバージョン、ログイン状態、モデル名を確認してください。" : " · Check the CLI version, sign-in and model."));
      throw new Error("HTTP " + status + (ja ? "　接続先、モデル名、API キーを確認してください。" : " · Check the endpoint, model and API key."));
    }
    const reply = await readAssistant(response, onText);
    signal.throwIfAborted();
    if (!reply.tool_calls) return reply.content;
    if (reply.tool_calls.length > 12 || reply.tool_calls.some(c => !c.id || !c.function.name)) {
      throw new Error(ja ? "ツール呼び出しが不正です。" : "Invalid tool calls.");
    }
    messages.push(reply);
    for (const { id, function: fn } of reply.tool_calls) {
      signal.throwIfAborted();
      let result;
      try {
        const args = JSON.parse(fn.arguments || "{}");
        if (!args || typeof args !== "object" || Array.isArray(args)) throw new TypeError();
        result = await run(fn.name, args);
      } catch {
        result = { error: "Check tool arguments. Use a JSON object." };
      }
      onTool(fn.name, result);
      messages.push({ role: "tool", tool_call_id: id, content: JSON.stringify(result) });
    }
  }
  throw new Error(ja ? "ツール呼び出しの上限に達しました。" : "Tool call limit reached.");
}
