import shipping from "../../../examples/shipping.md?raw";
import purchase from "../../../examples/purchase.md?raw";
import { schemaToJSON, validateOntology } from "onto-ts-core";
import { liveModels, presets } from "../dist/editor-providers.js";

export function folderFiles(missing) {
  const sources = {
    "orders/rules.md": shipping,
    "purchases/rules.md": purchase,
    "orders/priority.json": JSON.stringify({ format: "onto-schema/1", prefix: "https://example.org/shop#",
      concepts: { Priority: { subClassOf: ["Order"] } } }),
    "orders/manifest.json": JSON.stringify({ entry: "policy", modules: {
      shipping: { path: "rules.md" },
      policy: { path: missing ? "missing.json" : "priority.json", requires: { shipping: "*" } },
    } }),
  };
  return Object.entries(sources).map(([path, text]) => ({ webkitRelativePath: "policies/" + path, text: async () => text }));
}

export function shippingRule(minimum) {
  const rule = schemaToJSON(validateOntology(shipping).schema);
  rule.concepts.FreeShipping.equivalentTo[0].range.gte = minimum;
  return JSON.stringify(rule, null, 2);
}

function profile(name, model, id = name) {
  const { cli, live } = presets.find(p => p.name === name);
  model ??= live ? liveModels[live][0] : "demo";
  return { id, name, model, cli, live, origin: "Storybook (mock)", temporary: true };
}

function chat({ messages, lang }, { reply, minimum }) {
  if (reply === "error") return Response.json({ status: 503 }, { status: 503 });
  const ja = lang === "ja";
  let message;
  if (reply === "workspace") {
    const last = messages.at(-1);
    if (last.role !== "tool") {
      message = { tool_calls: [{ id: "list", type: "function", function: { name: "list_workspace_files", arguments: "{}" } }] };
    } else {
      const data = JSON.parse(last.content);
      message = { content: data.files?.map(f => f.path).join("\n") ?? data.error };
    }
  } else if (reply !== "proposal") {
    message = { content: ja
      ? "### 送料がかかる理由\n\n送料無料まで **あと 800 円** です。\n\n|項目|金額|\n|---|---:|\n|注文額|4,200 円|\n|送料無料の下限|5,000 円|\n\n- 判定対象は `FreeShipping` です。"
      : "### Why shipping applies\n\nThe order is **800 short** of free shipping.\n\n|Item|Amount|\n|---|---:|\n|Order total|4,200|\n|Free shipping minimum|5,000|\n\n- The rule is `FreeShipping`." };
  } else if (messages.at(-1).role === "tool") {
    message = { content: ja ? "変更案とテスト結果を確認してください。" : "Review the proposed change and its test results." };
  } else {
    const change = { mode: "edit", ontology: shippingRule(minimum) };
    message = { tool_calls: [{ id: "demo", type: "function",
      function: { name: "propose_changes", arguments: JSON.stringify(change) } }] };
  }
  return Response.json({ choices: [{ message }] });
}

function connectLive({ lang, connected, transcript, ended }) {
  let stopped = false;
  queueMicrotask(() => {
    if (stopped) return;
    connected();
    transcript("user", lang === "ja" ? "送料無料になるのはいくらから？" : "When is shipping free?");
    transcript("assistant", lang === "ja" ? "注文額が 5,000 円以上のときです。" : "Shipping is free on orders of 5,000 or more.");
  });
  return {
    mute() {},
    stop() {
      if (stopped) return;
      stopped = true;
      ended();
    },
  };
}

// Each story owns its profiles and preferences. Never forward unhandled requests to a real server.
export function services(args, scene) {
  const settings = new Map([["onto-studio.plugin.mcp", JSON.stringify(!!scene.mcp)]]);
  const chats = new Map();
  const documents = new Map();
  if (scene.ai) documents.set("shipping", { id: "shipping", kind: "knowledge", name: "shipping.md", text: shipping });
  let profiles = scene.empty ? [] : ["Codex CLI", "Claude CLI", "Ollama", "Gemini Live", "OpenAI Realtime"].map(name => profile(name));
  let sequence = 0;
  return {
    language: args.language,
    pickers: {},
    recovery: false,
    library: {
      async list() { return [...documents.values()]; },
      async save(items) { for (const item of items) documents.set(item.id, item); },
      async remove(id) { documents.delete(id); },
    },
    chatStore: {
      async list() { return Array.from(chats.values(), value => value.thread); },
      async read(id) { return chats.get(id)?.messages; },
      async save(thread, messages) { chats.set(thread.id, { thread, messages }); },
      async remove(id) { chats.delete(id); },
    },
    preferences: { getItem: key => settings.get(key) ?? null, setItem: (key, value) => settings.set(key, value) },
    connectLive,
    async request(url, options = {}) {
      if (url === "/examples/shipping.md") return new Response(args.example === "purchase" ? purchase : shipping);
      const data = options.body && JSON.parse(options.body);
      switch (url) {
        case "/api/ai":
          return data ? chat(data, { ...args, reply: scene.reply }) : Response.json(profiles);
        case "/api/profiles": {
          if (data.action === "discover") {
            const { live, cli } = presets.find(p => p.name === data.name);
            if (live) return Response.json({ models: [...liveModels[live], "gpt-4o-realtime-preview", "gemini-2.5-flash-native-audio-preview"] });
            return Response.json(cli ? { models: ["default"], version: data.name + " (mock)" } : { models: ["demo", "demo-small"] });
          }
          if (data.action === "remove") {
            profiles = profiles.filter(p => p.id !== data.id);
            return Response.json({});
          }
          const item = profile(data.name, data.model, "demo-" + ++sequence);
          profiles.push(item);
          return Response.json({ id: item.id });
        }
        case "/api/mcp":
          return Response.json({ owner: "demo", url: "https://studio.invalid/mcp/preview" });
        case "/api/mcp-client":
          return Response.json(data.action === "connect" ? { id: "demo", tools: [
            { name: "describe_ontology", inputSchema: { type: "object" } },
          ] } : {});
        default:
          throw new Error("Unexpected Studio request " + url);
      }
    },
  };
}
