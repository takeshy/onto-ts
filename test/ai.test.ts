import { strict as assert } from "node:assert";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { it } from "node:test";
import { chatTurn, readAssistant } from "../packages/studio/editor/chat.js";
import { chatThread, matchingProvider } from "../packages/studio/src/editor-chats.js";
import { renderAnswerMarkdown } from "../packages/studio/src/editor-markdown.ts";
import { ONTOLOGY_TOOLS, runOntologyTool } from "../src/ai.ts";
import { runStudioTool, sameDocument, studioTools, type StudioProposal, type StudioState } from "../packages/studio/src/editor-ai.ts";
import { configuredProviders } from "../packages/studio/src/node/editor-ai.ts";
import { editorServer } from "../packages/studio/src/node/editor.ts";
import { extractOntologyTests, schemaToJSON, validateOntology } from "../src/index.ts";

const original = readFileSync(new URL("../examples/shipping.md", import.meta.url), "utf8");
const valid = validateOntology(original);
assert.ok(valid.ok);
const { schema } = valid;
const definition = JSON.stringify(schemaToJSON(schema));
const tests = extractOntologyTests(original)[0]!;
const selected = { caseNumber: 1, individual: "pending", concept: "FreeShipping" };

it("formats Japanese replies, preserving line breaks, tables and code without inline styles", () => {
  const html = renderAnswerMarkdown([
    "## 検査結果", "", "**3件**合格", "次の手順", "", "1. `FreeShipping`", "2. 条件を確認", "",
    "| 項目 | 値 |", "| --- | ---: |", "| 注文額 | 4200 |", "", "> 注意", "",
    "```html", "<span>**literal**</span>", "```",
  ].join("\n"));
  assert.match(html, /<h2>検査結果<\/h2>/);
  assert.match(html, /<strong>3件<\/strong>合格<br>\n次の手順/);
  assert.match(html, /<ol>\s*<li><code>FreeShipping<\/code>/);
  assert.match(html, /<td class="align-right">4200<\/td>/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<pre><code class="language-html">&lt;span&gt;\*\*literal\*\*&lt;\/span&gt;/);
  assert.doesNotMatch(html, / style=/);
});

it("keeps model HTML inert and allows only explicit web links without loading images", () => {
  const html = renderAnswerMarkdown([
    '<img src=x onerror="alert(1)"> <script>danger()</script>',
    "![<b>image</b>](https://example.org/pixel) [help](https://example.org/guide)",
    "[unsafe](javascript:alert(1)) [data](data:text/html,hello) [local](/api/ai) [file](file:///private)",
  ].join("\n"));
  assert.match(html, /&lt;script&gt;danger\(\)&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;image&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<(?:img|script|b)\b|example\.org\/pixel/);
  assert.equal(html.match(/<a /g)?.length, 1);
  assert.match(html, /href="https:\/\/example.org\/guide" target="_blank" rel="noopener noreferrer"/);
});

it("resumes only on a matching file, model, endpoint and folder permission without storing profile secrets", () => {
  const source = { id: "temp", name: "Compatible", model: "demo", origin: "https://example.org", key: "private" };
  const chat = chatThread(source, "rules.md", true, "  教えて\n この注文  ");
  assert.equal(chat.title, "教えて この注文");
  assert.ok(!JSON.stringify(chat).includes("private"));
  const again = { ...source, id: "recreated" };
  const match = (input: object) => matchingProvider(chat, [input], "rules.md", true);
  assert.equal(match(again), again);
  for (const changed of [{ origin: "https://somewhere.invalid" }, { model: "other" }, { name: "other" }, { live: true }]) {
    assert.equal(match({ ...source, ...changed }), undefined);
  }
  assert.equal(matchingProvider(chat, [again], "rules.md", false), undefined);
  assert.equal(matchingProvider(chat, [again], "other.md", true), undefined);
  assert.equal(matchingProvider({ ...chat, live: true }, [again], "rules.md", true), undefined);
});
const state: StudioState = { original, definition, tests, lang: "ja", selection: { result: selected } };
const facts = JSON.stringify({ individuals: { order: { types: ["Order"], values: { total: 0 } }, pending: { types: ["Order"] } } });

it("describes and classifies the active schema, preserving missing vs zero, sources and invalid inputs", async () => {
  const call = (name: string, args = {}) => runOntologyTool(name, args, { schema, lang: "ja" });
  assert.equal(ONTOLOGY_TOOLS.length, 3);
  assert.equal(studioTools.length, new Set(studioTools.map(t => t.name)).size);
  const summary = await call("describe_ontology");
  assert.equal(summary.title, schema.title);
  const result = await call("classify_with_ontology", { facts, concepts: ["FreeShipping"] });
  const [a, b] = JSON.parse(JSON.stringify(result.individuals));
  assert.equal(a.concepts[0].status, "refuted");
  assert.equal(b.concepts[0].status, "unknown");
  assert.equal(b.concepts[0].missing[0].property, "total");
  assert.match(b.concepts[0].explanation, /[ぁ-ん]/);
  for (const invalid of [{ facts: "?" }, { facts, concepts: ["NoSuchConcept"] }, { facts, individuals: ["ghost"] }]) {
    const res = await call("classify_with_ontology", invalid);
    assert.equal(res.status, "invalid_facts");
    assert.ok(res.retry);
  }
  assert.ok((await call("other")).error);
});

it("does not fall back to the active schema when file or bundle resolution fails", async () => {
  const load = async (id: string) => id === "selected" ? { path: "shop.md", content: original } : null;
  const call = (args: object) => runOntologyTool("describe_ontology", { ...args }, {
    schema, loadSelectedFile: load, activeBundleIds: ["selected"], loadOntology: load,
  });
  for (const key of ["ontologyId", "bundleId"]) {
    assert.equal((await call({ [key]: "selected" })).ontology, "shop.md");
    assert.ok((await call({ [key]: "other" })).error);
  }
  assert.ok((await call({ ontologyId: "selected", bundleId: "selected" })).error);
});

it("validates drafts, retains independent blocks and never returns a document with invalid facts", async () => {
  const call = (ontology: string, extra = {}) => runOntologyTool("validate_ontology", { ontology, ...extra });
  const note = await call(definition, { facts: tests });
  assert.equal(note.valid, true);
  assert.ok(validateOntology(String(note.document)).ok);
  const multi = await call(String(note.document) + "\n~~~json\n" + tests + "\n~~~\n");
  assert.equal(extractOntologyTests(String(multi.document)).length, 2);
  assert.equal((await call("{}")).valid, false);
  assert.equal((await call(definition, { facts: "not json" })).document, undefined);
});

it("compares an edit against the live definition, without mutating tests or committing proposals", async () => {
  const proposals: StudioProposal[] = [];
  const tool = (name: string, args = {}) => runStudioTool(name, args, state, p => proposals.push(p));
  assert.equal((await tool("run_tests")).passed, 3);
  assert.ok((await tool("analyze_coverage")).coverage);
  const { report } = await tool("get_selection");
  assert.equal(JSON.parse(JSON.stringify(report)).individuals[0].concepts[0].status, "unknown");
  const edit = { mode: "edit", ontology: definition.replace("5000", "4000") };
  for (const bad of [{ ...edit, tests }, { ...edit, mode: "tests" }, { ...edit, ontology: "{}" }, { mode: "edit", ontology: definition }]) {
    assert.ok((await tool("propose_changes", bad)).error);
  }
  assert.ok((await tool("add_test_cases", { tests: "[{}]" })).error);
  assert.equal(proposals.length, 0);
  assert.equal((await tool("propose_changes", edit)).pendingReview, true);
  assert.equal(proposals[0]!.impact.passed, 2);
  assert.equal(proposals[0]!.impact.failures[0]!.individual, "order");
  assert.ok(proposals[0]!.impact.changed.some(c => c.regression));
  assert.deepEqual(proposals[0]!.changes.map(c => [c.before, c.after]), [[5000, 4000]]);
  assert.equal((await tool("run_tests")).passed, 3);
  assert.equal(sameDocument(state, { ...state, definition: edit.ontology }), false);
  assert.equal(sameDocument(state, { ...state, tests: "[]" }), false);
  await tool("add_test_cases", { tests });
  assert.equal(proposals[1]!.impact.total, 6);
  await tool("propose_changes", { mode: "new", ontology: definition, tests });
  assert.equal(proposals[2]!.impact.total, 3);
});

it("only enables configured models and keeps vendor credentials away from custom origins", () => {
  assert.deepEqual(configuredProviders({ OPENAI_API_KEY: "existing" }), []);
  const env = { OPENAI_API_KEY: "a", GEMINI_API_KEY: "b", ANTHROPIC_API_KEY: "c", ONTO_TS_AI_OPENAI_MODEL: "o",
    ONTO_TS_AI_GEMINI_MODEL: "g", ONTO_TS_AI_ANTHROPIC_MODEL: "a", ONTO_TS_AI_OLLAMA_MODEL: "l",
    ONTO_TS_AI_BASE_URL: "https://example.org/v1/", ONTO_TS_AI_MODEL: "test" };
  assert.deepEqual(configuredProviders(env).map(p => p.key), ["a", "b", "c", undefined, undefined]);
  assert.throws(() => configuredProviders({ ...env, ONTO_TS_AI_BASE_URL: "http://example.org" }));
});

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return "http://127.0.0.1:" + address.port;
}

it("relays streaming chat to a fixed local provider and feeds tool results back to the next round", async t => {
  const received: { auth: string | undefined; path: string | undefined; body: string }[] = [];
  const mock = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    received.push({ auth: req.headers.authorization, path: req.url, body });
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const event = (delta: unknown, finish_reason: string | null = null) =>
      res.write("data: " + JSON.stringify({ choices: [{ delta, finish_reason }] }) + "\r\n\r\n");
    if (received.length === 1) {
      event({ tool_calls: [{ id: "1", index: 0, function: { name: "run_tests", arguments: "{" } }] });
      event({ tool_calls: [{ index: 0, function: { arguments: "}" } }] }, "tool_calls");
    } else {
      event({ content: "合格" });
      event({ content: "3件" }, "stop");
    }
    res.end("data: [DONE]\n\n");
  });
  const url = await listen(mock);
  const server = editorServer({ ONTO_TS_AI_BASE_URL: url + "/v1", ONTO_TS_AI_MODEL: "mock", ONTO_TS_AI_API_KEY: "private" });
  const origin = await listen(server);
  t.after(() => { server.close(); mock.close(); });
  const endpoint = origin + "/api/ai";
  const headers = { "X-Onto-Studio": "1", "Content-Type": "application/json", origin };
  assert.deepEqual(await (await fetch(endpoint, { headers })).json(), [{ id: "Compatible", model: "mock", origin: url }]);
  assert.equal((await fetch(endpoint)).status, 403);
  const body = JSON.stringify({ provider: "Compatible", messages: [{ role: "user", content: "test" }] });
  assert.equal((await fetch(endpoint, { method: "POST", headers: { ...headers, origin: "https://example.org" }, body })).status, 403);
  assert.equal((await fetch(endpoint, { method: "POST", headers, body: body.replace("Compatible", "Unknown") })).status, 400);
  assert.equal(received.length, 0);
  const request = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) =>
    path === "/api/ai" ? request(endpoint, { ...init, headers: { ...init.headers, origin } }) : request(path, init));
  const streamed: string[] = [];
  const answer = await chatTurn({
    lang: "ja", provider: "Compatible", history: [{ role: "user", content: "試験" }], signal: new AbortController().signal,
    run: (name: string, args: Record<string, unknown>) => runStudioTool(name, args, state, () => assert.fail()),
    onText: (text: string) => streamed.push(text), onTool: (name: string) => assert.equal(name, "run_tests"),
  });
  assert.equal(answer, "合格3件");
  assert.deepEqual(streamed, ["合格", "合格3件"]);
  assert.equal(received.length, 2);
  assert.equal(received[0]!.path, "/v1/chat/completions");
  assert.equal(received[0]!.auth, "Bearer private");
  const next = JSON.parse(received[1]!.body);
  assert.equal(next.tools.length, studioTools.length);
  assert.equal(next.messages.at(-1).tool_call_id, "1");
  assert.equal(JSON.parse(next.messages.at(-1).content).passed, 3);
});

it("rejects truncated calls instead of running partial arguments", async () => {
  const data = { choices: [{ delta: { tool_calls: [{ id: "1", function: { name: "propose_changes", arguments: "{" } }] } }] };
  await assert.rejects(readAssistant(new Response("data: " + JSON.stringify(data) + "\n\n"), assert.fail), /Incomplete/);
});

it("stops repeated tool calls, rejects malformed arguments and respects cancellation", async t => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return Response.json({ choices: [{ message: {
      content: null, tool_calls: [{ id: "t", function: { name: "run_tests", arguments: "[" } }],
    } }] });
  });
  const controller = new AbortController();
  const options = {
    lang: "en", provider: "Compatible", history: [], signal: controller.signal, onText: assert.fail,
    onTool: (_name: string, output: Record<string, unknown>) => assert.ok(output.error), run: assert.fail,
  };
  await assert.rejects(chatTurn(options), /limit/);
  assert.equal(requests, 8);
  controller.abort();
  await assert.rejects(chatTurn(options), { name: "AbortError" });
  assert.equal(requests, 8);
});
