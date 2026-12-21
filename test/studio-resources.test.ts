import assert from "node:assert/strict";
import { it } from "node:test";
import { once } from "node:events";
import { createServer } from "node:http";
import { readSkill, searchAvailable, turnResources } from "../packages/studio/src/editor-resources.ts";
import { loadMaterials, loadFile } from "../packages/studio/dist/editor-library.js";
import { agentArgs } from "../packages/studio/src/node/editor-cli.ts";
import { configuredProviders } from "../packages/studio/src/node/editor-profiles.ts";
import { searchWeb } from "../packages/studio/src/node/editor-search.ts";
import { editorServer } from "../packages/studio/src/node/editor.ts";

it("ranks Japanese knowledge by passage, includes only selected skills and separates image data", () => {
  const skill = readSkill("notes/SKILL.md", '\uFEFF---\r\nname: "review"\r\n---\r\nCheck totals.');
  const materials = [{ id: "1", kind: "knowledge" as const, name: "terms.txt",
    text: "x".repeat(3000) + "返金条件は未開封のみ。" }, skill];
  const data = turnResources(materials, [{ name: "a.md", text: "policy" }, { name: "b.png", image: "data" }], "返金の条件");
  assert.deepEqual(data.skills, [{ name: "review", text: "Check totals." }]);
  assert.equal(data.knowledge[0]?.part, 3);
  assert.match(data.knowledge[0]!.text, /未開封/);
  assert.deepEqual(data.attachments, [{ name: "a.md", text: "policy" }]);
  assert.deepEqual(data.images, ["data"]);
  assert.deepEqual(turnResources([], [], "again"), { attachments: [], skills: [], images: [], knowledge: [] });
  assert.throws(() => readSkill("invalid.md", "---\nname: bad\n---\n"));
});

it("filters folder imports, reads UTF-8 text and rejects unsupported or binary attachments", async () => {
  const file = (path: string, text: string) => Object.assign(new File([text], path.split("/").pop()!), { webkitRelativePath: path });
  const input = [file("rules/docs.md", "Guide"), file("rules/strict/SKILL.md", "Check ranges"),
    file("rules/.hidden/token.txt", "secret"), file("rules/node_modules/lib/SKILL.md", "hidden")];
  const [skill] = await loadMaterials(input, "skill", true);
  assert.equal(skill?.name, "strict");
  assert.deepEqual((await loadMaterials(input, "knowledge", true)).map(m => m.name), ["rules/docs.md", "rules/strict/SKILL.md"]);
  await assert.rejects(loadFile(file("a.exe", "x"), false), /Unsupported/);
  await assert.rejects(loadFile(file("a.txt", "\0"), false), /No readable/);
  await assert.rejects(loadFile(file("a.txt", "x".repeat(120001)), false), /large/);
});

it("only enables web search on supported chat models and keeps CLI tools opt-in", () => {
  for (const [name, model] of [["OpenAI", "gpt-4.1-nano"], ["Gemini", "gemini-2.5-flash-live"],
    ["OpenAI Realtime", "gpt-realtime"], ["Ollama", "gpt-5"], ["Compatible", "gpt-4o"]] as const) {
    assert.equal(searchAvailable(name, model), false);
  }
  assert.ok(agentArgs("Codex CLI", "default", "", "schema").includes('web_search="disabled"'));
  const args = agentArgs("Codex CLI", "default", "", "schema", true, ["a.png"]);
  assert.ok(args.includes('web_search="live"'));
  assert.equal(args[args.indexOf("--image") + 1], "a.png");
  assert.doesNotMatch(agentArgs("Claude CLI", "default", "", "").join(" "), /WebSearch|call_mcp_tool/);
  const enabled = agentArgs("Claude CLI", "default", "", "", true, [], true);
  assert.equal(enabled[enabled.indexOf("--tools") + 1], "WebSearch");
  assert.match(enabled.join(" "), /call_mcp_tool/);
});

it("extracts cited results across four native search APIs and refuses uncited output", async t => {
  const providers = configuredProviders({
    OPENAI_API_KEY: "secret", ONTO_TS_AI_OPENAI_MODEL: "gpt-5",
    ANTHROPIC_API_KEY: "secret", ONTO_TS_AI_ANTHROPIC_MODEL: "claude-sonnet-4-5",
    GEMINI_API_KEY: "secret", ONTO_TS_AI_GEMINI_MODEL: "gemini-2.5-flash",
    OPENROUTER_API_KEY: "secret", ONTO_TS_AI_OPENROUTER_MODEL: "provider/model",
  });
  assert.equal(providers.length, 4);
  const url = "https://example.org/news", citation = { url, title: "News" };
  const fixtures = new Map<string, [string, string, object]>([
    ["OpenAI", ["/responses", "web_search", { output: [{ content: [{ text: "found", annotations: [citation, { url: "javascript:alert(1)" }] }] }] }]],
    ["Anthropic", ["/messages", "web_search_20250305", { content: [{ text: "found", citations: [citation] }] }]],
    ["Gemini", ["/v1beta/models/gemini-2.5-flash:generateContent", "google_search", { candidates: [{
      content: { parts: [{ text: "found" }] }, groundingMetadata: { groundingChunks: [{ web: { uri: url, title: "News" } }] },
    }] }]],
    ["OpenRouter", ["/chat/completions", "plugins", { choices: [{ message: { content: "found", annotations: [{ url_citation: citation }] } }] }]],
  ]);
  let response: object, endpoint: string, tool: string;
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    assert.ok(path.endsWith(endpoint));
    assert.ok(String(init.body).includes(tool));
    assert.ok(String(init.body).includes("query"));
    assert.doesNotMatch(String(init.body), /secret/);
    return Response.json(response);
  });
  const signal = new AbortController().signal;
  for (const provider of providers) {
    [endpoint, tool, response] = fixtures.get(provider.id)!;
    const result = await searchWeb(provider, "query", signal);
    assert.equal(result.text, "found");
    assert.deepEqual(result.sources, [citation]);
    response = { content: [{ text: "uncited" }] };
    await assert.rejects(searchWeb(provider, "query", signal), /No cited/);
  }
});

it("forwards images on the latest user message only and gates the MCP function on selection", async t => {
  const upstream = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.writeHead(200, { "Content-Type": "application/json" }).end(body);
  }).listen(0, "127.0.0.1");
  t.after(() => { upstream.close(); });
  await once(upstream, "listening");
  const addr = upstream.address();
  assert.ok(addr && typeof addr === "object");
  const studio = editorServer({ ONTO_TS_AI_BASE_URL: "http://127.0.0.1:" + addr.port, ONTO_TS_AI_MODEL: "demo" }).listen(0, "127.0.0.1");
  t.after(() => { studio.close(); });
  await once(studio, "listening");
  const local = studio.address();
  assert.ok(local && typeof local === "object");
  const origin = "http://127.0.0.1:" + local.port;
  const send = (extra: object) => fetch(origin + "/api/ai", {
    method: "POST", headers: { origin, "Content-Type": "application/json", "X-Onto-Studio": "1" },
    body: JSON.stringify({ provider: "Compatible", messages: [{ role: "user", content: "old" }, { role: "user", content: "new" }], ...extra }),
  });
  assert.equal((await send({ images: ["https://example.org/image"] })).status, 400);
  const url = "data:image/png;base64,YWJj";
  for (const mcp of [true, false]) {
    const res = await send({ images: [url], mcp });
    assert.equal(res.status, 200);
    const body = JSON.parse(await res.text());
    assert.equal(body.messages[1].content, "old");
    assert.deepEqual(body.messages[2].content, [{ type: "text", text: "new" }, { type: "image_url", image_url: { url } }]);
    assert.equal(body.tools.some((t: { function: { name: string } }) => t.function.name === "call_mcp_tool"), mcp);
  }
});
