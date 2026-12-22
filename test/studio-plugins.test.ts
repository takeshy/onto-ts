import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { compareRevisions, revisionLog } from "../packages/studio/src/editor-history.ts";
import { agentChat, agentVersion } from "../packages/studio/src/node/editor-cli.ts";
import { liveSetup, openLive } from "../packages/studio/src/node/editor-live.ts";
import { configuredProviders, describeProvider, profileAction } from "../packages/studio/src/node/editor-profiles.ts";
import { editorServer } from "../packages/studio/src/node/editor.ts";
import { geminiTools, openAIEvent } from "../packages/studio/editor/live.js";

const read = (path: string) => readFileSync(new URL("../skills/onto-ts/assets/discount." + path + ".json", import.meta.url), "utf8");
const original = { definition: read("schema"), tests: read("tests"), original: null };
const revised = { ...original, definition: original.definition.replace('"gte": 5000', '"gte": 6000') };
const studioVersion = JSON.parse(readFileSync(new URL("../packages/studio/package.json", import.meta.url), "utf8")).version;

it("keeps the opening document and the latest edits, including restored revisions", () => {
  const log = revisionLog<typeof original>(2);
  log.record(original);
  log.record(original);
  log.record(revised, "AI");
  log.record({ ...revised, tests: "[]" });
  log.record(original, "Restored");
  assert.deepEqual(log.entries.map(x => x.id), [1, 3, 4]);
  const result = compareRevisions(original, revised, "ja");
  assert.equal(result.before.passed, 4);
  assert.ok(result.regressions > 0);
  assert.ok(result.changes.some(change => change.after === 6000 && change.before === 5000));
  assert.deepEqual(result.diagrams.map(d => d.name), ["MemberDiscount"]);
  const tree = result.diagrams[0]!;
  assert.equal(tree.before!.children[1]!.children[0]!.value, "≥ 5000");
  assert.equal(tree.after!.children[1]!.children[0]!.value, "≥ 6000");
  assert.deepEqual(tree.after!.children[1]!.children.map(node => node.mark), ["changed", "same"]);
  assert.deepEqual(compareRevisions(original, original, "ja").diagrams, []);
  const editedTests = compareRevisions(revised, log.entries[1]!.state, "en");
  assert.ok(editedTests.changes[0]?.path.startsWith("tests"));
  assert.equal(editedTests.diagrams[0]!.group, "test");
  assert.equal(editedTests.diagrams[0]!.before!.mark, "removed");
  assert.equal(editedTests.diagrams[0]!.after, undefined);
  assert.equal(editedTests.after.checks.length, 0);
  log.clear();
  assert.equal(log.entries.length, 0);
});

it("matches nested condition branches across an insertion and a threshold edit in either direction", () => {
  const model = JSON.parse(original.definition);
  const concept = model.concepts.MemberDiscount;
  const group = { op: "union", of: concept.equivalentTo };
  concept.equivalentTo = [group];
  const old = { ...original, definition: JSON.stringify(model) };
  group.of[0].range.gte = 3200;
  group.of.unshift("Order");
  const next = { ...old, definition: JSON.stringify(model) };
  const pair = compareRevisions(old, next, "ja").diagrams[0]!;
  const nested = pair.after!.children[1]!.children[0]!;
  assert.equal(nested.label, "いずれかの条件を満たす");
  assert.equal(nested.mark, "context");
  assert.deepEqual(nested.children.map(x => [x.value, x.mark]), [
    ["Order", "added"], ["≥ 3200", "changed"], ["= true", "same"],
  ]);
  const reverse = compareRevisions(next, old, "en").diagrams[0]!;
  assert.deepEqual(reverse.before!.children[1]!.children[0]!.children.map(x => x.mark), ["removed", "changed", "same"]);
  group.op = "intersection";
  const changed = compareRevisions(next, { ...next, definition: JSON.stringify(model) }, "en");
  assert.equal(changed.diagrams[0]!.after!.children[1]!.children[0]!.mark, "changed");
});

it("keeps added concepts, property metadata and test changes separate in the diagram", () => {
  const model = JSON.parse(original.definition);
  model.concepts.Express = { subClassOf: ["Order"] };
  model.properties.subtotal.label = "Order total";
  const next = { ...original, definition: JSON.stringify(model), tests: "[]" };
  const { diagrams } = compareRevisions(original, next, "en");
  assert.equal(diagrams[0]!.name, "Express");
  assert.equal(diagrams[0]!.before, undefined);
  assert.equal(diagrams[0]!.after!.mark, "added");
  assert.equal(diagrams[1]!.group, "property");
  assert.equal(diagrams[1]!.after!.children.find(x => x.label === "Label")?.value, "Order total");
  assert.equal(diagrams[2]!.group, "test");
});

async function studio(t: TestContext) {
  const server = editorServer({}).listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const origin = "http://127.0.0.1:" + address.port;
  const post = (path: string, input: object, ref = origin) => fetch(origin + path, {
    method: "POST", headers: { "X-Onto-Studio": "1", "Content-Type": "application/json", origin: ref },
    body: JSON.stringify(input),
  });
  return { origin, post };
}

it("publishes an explicit MCP file list and revokes workspace access when switching back to a single snapshot", async t => {
  const { post } = await studio(t);
  const files = [{ path: "a/rule.json", definition: original.definition }, { path: "b/rule.json", definition: revised.definition }];
  const input = { action: "publish", active: files[0]!.path, definition: original.definition, workspace: files };
  for (const file of [{ ...files[1], path: "../escape" }, { ...files[1], tests: original.tests }, files[0]]) {
    assert.equal((await post("/api/mcp", { ...input, workspace: [files[0], file] })).status, 400);
  }
  const { url, owner } = await (await post("/api/mcp", input)).json() as { url: string; owner: string };
  const call = async (name: string, args = {}) => JSON.parse(await (await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  })).text());
  const filePath = files[1]!.path;
  assert.equal((await call("list_workspace_files")).result.structuredContent.files.length, 2);
  assert.deepEqual((await call("get_current_schema", { filePath })).result.structuredContent.ontology, JSON.parse(revised.definition));
  assert.ok((await call("get_current_schema", { filePath: "absent" })).result.isError);
  assert.equal((await call("run_tests", { filePath })).error.code, -32602);
  await post("/api/mcp", { ...input, owner, tests: original.tests, workspace: files.map(f => ({ ...f, tests: original.tests })) });
  assert.ok((await call("run_tests", { filePath })).result.structuredContent.failed > 0);
  await post("/api/mcp", { action: "publish", owner, definition: original.definition });
  assert.equal((await call("list_workspace_files")).error.code, -32602);
  assert.ok((await call("get_current_schema", { filePath })).result.isError);
});

it("uses all selected MCP rules independently when no default path is set", async t => {
  const { post } = await studio(t);
  const files = [
    { path: "old/rules.json", definition: original.definition },
    { path: "new/rules.json", definition: revised.definition },
    { path: "unrelated.json", definition: JSON.stringify({ format: "onto-schema/1", prefix: "https://example.org/other#", concepts: { Other: {} } }) },
  ];
  const input = { action: "publish", active: null, includeTests: false, workspace: files };
  for (const change of [
    { workspace: [] }, { workspace: files.slice(0, 1) }, { workspace: [files[0], files[0]] },
    { definition: original.definition }, { includeTests: "true" }, { active: undefined },
    { workspace: [{ ...files[0], tests: original.tests }, files[1]] },
  ]) assert.equal((await post("/api/mcp", { ...input, ...change })).status, 400);

  const published = await post("/api/mcp", input);
  assert.equal(published.status, 200);
  const { url, owner } = await published.json() as { url: string; owner: string };
  const rpc = async (method: string, params = {}) => JSON.parse(await (await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  })).text());
  const call = async (name: string, args = {}) => (await rpc("tools/call", { name, arguments: args })).result;
  assert.match((await rpc("initialize")).result.instructions, /all shared files/);
  const catalog = (await rpc("tools/list")).result.tools;
  const describe = catalog.find((t: { name: string }) => t.name === "describe_ontology");
  assert.match(describe.inputSchema.properties.filePath.description, /all shared files/);
  const list = (await call("list_workspace_files")).structuredContent;
  assert.equal(list.active, null);
  assert.deepEqual(list.files, files.map(({ path }) => ({ path, tests: false })));
  assert.equal((await call("describe_ontology")).structuredContent.total, 3);
  assert.equal((await call("get_current_schema")).structuredContent.results[1].result.ontology.properties.subtotal.type, "integer");
  assert.equal((await call("get_current_schema", { filePath: "private.md" })).isError, true);
  assert.equal((await rpc("tools/call", { name: "run_tests" })).error.code, -32602);
  assert.equal((await call("validate_ontology", { ontology: original.definition })).structuredContent.valid, true);

  const args = { facts: JSON.stringify({ individuals: { item: { types: ["Order"], values: { subtotal: 5000, member: true } } } }),
    concepts: ["MemberDiscount"] };
  const batch = await call("classify_with_ontology", args);
  assert.deepEqual(JSON.parse(batch.content[0].text), batch.structuredContent);
  assert.equal(batch.isError, false);
  const { total, errors, results } = batch.structuredContent;
  assert.equal(total, 3);
  assert.equal(errors, 1);
  assert.deepEqual(results.map((r: { filePath: string }) => r.filePath), files.map(f => f.path));
  assert.equal(results[0].result.individuals[0].concepts[0].status, "entailed");
  assert.equal(results[1].result.individuals[0].concepts[0].status, "refuted");
  assert.equal(results[2].isError, true);
  assert.equal(results[2].result.status, "invalid_facts");
  assert.equal((await call("classify_with_ontology", { facts: "bad" })).isError, true);
  const filePath = files[1]!.path;
  assert.deepEqual((await call("classify_with_ontology", { ...args, filePath })).structuredContent, results[1].result);

  const updated = await post("/api/mcp", { ...input, owner, includeTests: true,
    workspace: [{ ...files[0], tests: original.tests }, { ...files[1], tests: revised.tests }] });
  assert.equal((await updated.json() as { url: string }).url, url);
  const suites = (await call("run_tests")).structuredContent.results;
  assert.equal(suites[0].result.failed, 0);
  assert.ok(suites[1].result.failed > 0);
  assert.equal((await call("analyze_coverage")).structuredContent.total, 2);
  assert.equal((await call("get_current_schema", { filePath: files[2]!.path })).isError, true);

  await post("/api/mcp", { action: "publish", owner, active: filePath, definition: revised.definition, workspace: files.slice(0, 2) });
  assert.equal((await call("list_workspace_files")).structuredContent.active, filePath);
  assert.deepEqual((await call("classify_with_ontology", args)).structuredContent, results[1].result);
  assert.equal((await rpc("tools/call", { name: "run_tests" })).error.code, -32602);
});

it("limits the MCP client to the selected snapshot and denies unknown tools and expired connections", async t => {
  const { post } = await studio(t);
  const selected = { path: "selected.json", definition: revised.definition };
  const input = { action: "publish", ...selected, active: selected.path, workspace: [selected] };
  assert.equal((await post("/api/mcp", { ...input, definition: original.definition })).status, 400);
  const { url } = await (await post("/api/mcp", input)).json() as { url: string };
  const client = "/api/mcp-client";
  assert.equal((await post(client, { action: "connect", url }, "https://other.example")).status, 403);
  assert.equal((await post(client, { action: "connect", url: "http://example.org" })).status, 400);
  const connection = await post(client, { action: "connect", url, key: "private-token" });
  assert.equal(connection.status, 200);
  const json = await connection.text();
  assert.ok(!json.includes(url) && !json.includes("private-token"));
  const { id } = JSON.parse(json);
  const call = (name: string, args = {}) => post(client, { id, action: "call", name, args });
  const list = JSON.parse(await (await call("list_workspace_files")).text());
  assert.deepEqual(list.result.files.map((f: { path: string }) => f.path), [selected.path]);
  assert.equal(JSON.parse(await (await call("get_current_schema", { filePath: "other.json" })).text()).isError, true);
  assert.equal((await call("run_tests")).status, 400);
  assert.equal((await call("call_mcp_tool")).status, 400);
  assert.equal((await post(client, { action: "disconnect", id })).status, 200);
  assert.equal((await call("get_current_schema")).status, 404);
});

it("handles a session-based Streamable HTTP catalog, pagination and SSE tool results", async t => {
  const { post } = await studio(t);
  const seen: string[] = [];
  let clientInfo: unknown;
  const remote = createServer(async (req, res) => {
    if (req.headers.authorization !== "Bearer local-test") return res.writeHead(401).end();
    if (req.method === "DELETE") return res.writeHead(204).end();
    let body = "";
    for await (const chunk of req) body += chunk;
    const { method, id, params } = JSON.parse(body);
    seen.push(method);
    if (method === "initialize") {
      clientInfo = params.clientInfo;
      res.setHeader("Mcp-Session-Id", "session");
      return res.end(JSON.stringify({ id, result: { protocolVersion: "2025-06-18" } }));
    }
    if (req.headers["mcp-session-id"] !== "session" || req.headers["mcp-protocol-version"] !== "2025-06-18") {
      return res.writeHead(400).end();
    }
    if (!id) return res.writeHead(202).end();
    const result = method === "tools/list" ? (params.cursor ? { tools: [{ name: "find", inputSchema: {} }] }
      : { tools: [], nextCursor: "page2" }) : { content: [{ type: "text", text: params.arguments.query }] };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(': keepalive\r\n\r\ndata: {"method":"notifications/progress"}\n\n');
    res.end("data: " + JSON.stringify({ id, result }) + "\r\n\r\n");
  }).listen(0, "127.0.0.1");
  t.after(() => { remote.close(); });
  await once(remote, "listening");
  const address = remote.address();
  assert.ok(address && typeof address === "object");
  const client = "/api/mcp-client";
  const connection = await post(client, { action: "connect", url: "http://127.0.0.1:" + address.port, key: "local-test" });
  const { id } = JSON.parse(await connection.text());
  const answer = await post(client, { action: "call", id, name: "find", args: { query: "rule" } });
  assert.deepEqual(await answer.json(), { isError: false, result: "rule" });
  assert.deepEqual(seen, ["initialize", "notifications/initialized", "tools/list", "tools/list", "tools/call"]);
  assert.deepEqual(clientInfo, { name: "onto-ts-studio", version: studioVersion });
});

it("serves read-only MCP snapshots, excludes private cases by default, renews, updates and revokes URLs", async t => {
  const { post } = await studio(t);
  const share = { action: "publish", definition: original.definition, lang: "ja" };
  assert.equal((await post("/api/mcp", share, "https://example.org")).status, 403);
  const { url, owner } = await (await post("/api/mcp", share)).json() as { url: string; owner: string };
  assert.ok(!url.includes(owner));
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  const send = (method: string, params = {}, id: number | undefined = 7) => fetch(url, {
    method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", method, params, ...(id ? { id } : {}) }),
  });
  const rpc = async (method: string, params = {}) => JSON.parse(await (await send(method, params)).text());
  assert.equal((await fetch(url, { headers: { origin: "https://example.org" } })).status, 403);
  assert.equal((await fetch(url)).status, 405);
  const init = await rpc("initialize", { protocolVersion: "2025-06-18" });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.deepEqual(init.result.serverInfo, { name: "onto-ts-studio", version: studioVersion });
  assert.equal((await send("notifications/initialized", {}, 0)).status, 202);
  const tools = (await rpc("tools/list")).result.tools;
  assert.equal(tools.length, 4);
  assert.ok(tools.every((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint));
  for (const name of ["run_tests", "propose_changes", "add_test_cases", "get_selection"]) {
    assert.equal((await rpc("tools/call", { name })).error.code, -32602);
  }
  const first = await rpc("tools/call", { name: "get_current_schema" });
  assert.deepEqual(first.result.structuredContent.ontology, JSON.parse(original.definition));
  assert.equal((await post("/api/mcp", { action: "renew", owner })).status, 200);
  const update = await post("/api/mcp", { ...share, owner, tests: original.tests, definition: revised.definition });
  assert.equal((await update.json() as { url: string }).url, url);
  const after = await rpc("tools/call", { name: "run_tests" });
  assert.ok(after.result.structuredContent.failed > 0);
  assert.equal((await post("/api/mcp", { action: "stop", owner })).status, 200);
  assert.equal((await send("tools/list")).status, 404);
});

it("limits model profiles to the local session, never returns credentials or accepts other origins", async t => {
  const { origin, post } = await studio(t);
  const profile = { action: "add", name: "Gemini Live", model: "voice", key: "test_secret" };
  assert.equal((await post("/api/profiles", profile, "https://example.org")).status, 403);
  const result = await post("/api/profiles", profile);
  const info = JSON.parse(await result.text());
  assert.equal(info.live, "gemini");
  const list = () => fetch(origin + "/api/ai", { headers: { "X-Onto-Studio": "1" } }).then(r => r.text());
  const publicData = await list();
  assert.equal(JSON.parse(publicData).length, 1);
  assert.doesNotMatch(publicData, /test_secret/);
  assert.equal((await post("/api/profiles", { action: "remove", id: info.id })).status, 200);
  assert.deepEqual(JSON.parse(await list()), []);
});

it("supports multiple model IDs, manual CLI profiles and catalog discovery without leaking unrelated keys", async t => {
  const list = configuredProviders({ ONTO_TS_AI_OLLAMA_MODEL: "first, second, first" });
  assert.deepEqual(list.map(p => p.model), ["first", "second"]);
  assert.equal(new Set(list.map(p => p.id)).size, 2);
  const signal = new AbortController().signal;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "http://127.0.0.1:9000/v1/models");
    assert.deepEqual(init.headers, {});
    return Response.json({ data: [{ id: "local" }] });
  });
  const result = await profileAction({ name: "Compatible", action: "discover", base: "http://127.0.0.1:9000/v1" },
    list, { OPENAI_API_KEY: "secret" }, signal);
  assert.deepEqual(result, { models: ["local"] });
  await assert.rejects(profileAction({ name: "Codex CLI", model: "--flag", action: "add" }, list, {}, signal));
});

it("separates chat and live model discovery for the same service", async t => {
  const signal = new AbortController().signal;
  const names = ["gemini-3-flash", "gemini-live-1", "gemini-2.5-flash-native-audio-preview", "gemini-3.1-flash-live-preview",
    "gemini-live-duplex-1", "gemini-transcribe-live-1", "gemini-4-live-translate"];
  t.mock.method(globalThis, "fetch", async () => Response.json({ models: names.map(name => ({ name: "models/" + name })) }));
  const discover = (name: string) => profileAction({ name, action: "discover", key: "demo" }, [], {}, signal);
  assert.deepEqual(await discover("Gemini"), { models: [names[0]] });
  assert.deepEqual(await discover("Gemini Live"), { models: ["gemini-live-1"] });
  names.push("gpt-realtime", "gpt-4o-realtime-preview", "gpt-realtime-2.1-2026-01-01", "gpt-realtime-2.1",
    "gpt-realtime-translate", "gpt-realtime-whisper", "gpt-realtime-2.1-mini", "gpt-realtime-1.5");
  assert.deepEqual(await discover("OpenAI Realtime"), { models: ["gpt-realtime-2.1", "gpt-realtime-2.1-mini"] });
});

it("uses stdin and structured output to run both CLI adapters in a private working directory", async () => {
  const path = fileURLToPath(new URL("fixtures/studio-cli.mjs", import.meta.url));
  const env = { ONTO_TS_CODEX_PATH: path, ONTO_TS_CLAUDE_PATH: path };
  const signal = new AbortController().signal;
  for (const cli of ["Codex CLI", "Claude CLI"] as const) {
    assert.equal(await agentVersion(cli, env, signal), "test CLI");
    const result = await agentChat(cli, "default", "medium", [{ role: "user", content: "user message" }], "ja", env, signal);
    if (cli === "Claude CLI") assert.equal(result.content, "done");
    else assert.equal(result.tool_calls?.[0]?.function.name, "run_tests");
  }
});

it("exchanges WebRTC offers or constrained Gemini tokens and handles Live tools and transcripts", async t => {
  const profiles = configuredProviders({ ONTO_TS_AI_GEMINI_LIVE_MODEL: "gemini-live-1", GEMINI_API_KEY: "g-key",
    ONTO_TS_AI_OPENAI_REALTIME_MODEL: "gpt-realtime-2.1", OPENAI_API_KEY: "o-key" });
  const [gemini, openai] = profiles;
  assert.ok(gemini && openai);
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    if (url.endsWith("/auth_tokens")) {
      const payload = JSON.parse(String(options.body));
      assert.equal(payload.uses, 1);
      assert.equal(payload.bidiGenerateContentSetup.model, "models/gemini-live-1");
      assert.equal(payload.bidiGenerateContentSetup.generationConfig.speechConfig.languageCode, "ja");
      assert.match(payload.bidiGenerateContentSetup.systemInstruction.parts[0].text, /必ず日本語/);
      return Response.json({ name: "tokens/single" });
    }
    assert.ok(url.endsWith("/realtime/calls"));
    const body = options.body as FormData;
    assert.equal(body.get("sdp"), "v=0");
    const setup = JSON.parse(String(body.get("session")));
    assert.ok(setup.tools.some((t: { name: string }) => t.name === "run_tests"));
    assert.equal(setup.audio.input.transcription.language, "ja");
    assert.equal(setup.audio.output.voice, "marin");
    assert.match(setup.instructions, /必ず日本語/);
    return new Response("answer");
  });
  const signal = new AbortController().signal;
  const token = await openLive(gemini, { lang: "ja", voice: "Kore" }, signal);
  assert.equal(token.token, "tokens/single");
  assert.doesNotMatch(JSON.stringify([token, profiles.map(describeProvider)]), /g-key|o-key/);
  assert.equal((await openLive(openai, { lang: "ja", voice: "marin", sdp: "v=0" }, signal)).sdp, "answer");
  const english = liveSetup(openai, "en", "marin");
  assert.ok("instructions" in english);
  assert.match(english.instructions, /Speak in English/);
  assert.equal(liveSetup(gemini, "en", "Kore").generationConfig?.speechConfig.languageCode, "en-US");
  const sent: unknown[] = [];
  const run = async () => ({ passed: 4 });
  await openAIEvent({ type: "response.done", response: { status: "completed", output: [
    { type: "function_call", call_id: "abc", name: "run_tests", arguments: "{}" },
  ] } }, (msg: unknown) => sent.push(msg), run, assert.fail);
  assert.equal(sent.length, 2);
  assert.match(JSON.stringify(sent), /function_call_output/);
  const geminiReply = await geminiTools([{ id: "abc", name: "run_tests" }], run);
  assert.equal(geminiReply.toolResponse.functionResponses[0]?.response.result.passed, 4);
  await openAIEvent({ type: "response.output_audio_transcript.done", transcript: "done" }, assert.fail, run,
    (role: string, text: string) => assert.deepEqual([role, text], ["assistant", "done"]));
});
