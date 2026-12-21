/// <reference types="node" />
import type { IncomingMessage, ServerResponse } from "node:http";
import { once } from "node:events";
import { externalTool, studioInstructions, studioTools } from "../editor-ai.ts";
import { searchWeb } from "./editor-search.ts";
import { json, readBody, studioRequest } from "./editor-http.ts";
import { describeProvider, profileAction, type Provider } from "./editor-profiles.ts";
import { agentChat } from "./editor-cli.ts";
import { openLive } from "./editor-live.ts";
export { configuredProviders } from "./editor-profiles.ts";

const tools = studioTools.map(tool => ({ type: "function", function: tool }));
const limit = 1024 * 1024;

export async function handleAI(request: IncomingMessage, response: ServerResponse, providers: Provider[], env: NodeJS.ProcessEnv) {
  const reply = (status: number, data: unknown) => json(response, status, data);
  if (!studioRequest(request)) return reply(403, {});
  if (request.method === "GET") return reply(200, providers.map(describeProvider));
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  const controller = new AbortController();
  response.on("close", () => controller.abort());
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]);
  let upstream = false;
  try {
    const input = await readBody(request, request.url === "/api/ai" ? 10 * limit : limit);
    if (request.url === "/api/profiles") {
      upstream = true;
      return reply(200, await profileAction(input, providers, env, signal));
    }
    const { provider, messages, lang } = input;
    const target = providers.find(item => item.id === provider);
    if (!target) return reply(400, {});
    if (request.url === "/api/search") {
      upstream = true;
      return reply(200, await searchWeb(target, input.query, signal));
    }
    if (request.url === "/api/live") {
      if (!target.preset.live) return reply(400, {});
      upstream = true;
      return reply(200, await openLive(target, input, signal));
    }
    if (target.preset.live || !Array.isArray(messages) || !messages.length || messages.length > 160 ||
      !messages.every(m => m && ["user", "assistant", "tool"].includes(m.role) &&
        (typeof m.content === "string" || (m.role === "assistant" && m.content === null)))) {
      return reply(400, { error: "Invalid provider or messages." });
    }
    const images: string[] = input.images ?? [];
    if (!Array.isArray(images) || images.length > 6 || images.some(image =>
      typeof image !== "string" || !/^data:image\/(png|jpeg|webp|gif);base64,[0-9A-Za-z+/]+={0,2}$/.test(image)) ||
      (images.length && target.preset.cli === "Claude CLI")) return reply(400, { error: "Unsupported images" });
    const mcp = input.mcp === true;
    upstream = true;
    if (target.preset.cli) {
      const effort = ["low", "medium", "high"].includes(input.effort) ? input.effort : "";
      const message = await agentChat(target.preset.cli, target.model, effort, messages, lang === "ja" ? "ja" : "en",
        env, signal, input.web === true, mcp, images);
      return reply(200, { choices: [{ message }] });
    }
    if (images.length) {
      const latest = messages.findLast((m: { role: string }) => m.role === "user");
      if (!latest) return reply(400, {});
      latest.content = [{ type: "text", text: latest.content },
        ...images.map(url => ({ type: "image_url", image_url: { url } }))];
    }
    const body = JSON.stringify({
      model: target.model, stream: true, tools: mcp ? [...tools, { type: "function", function: externalTool }] : tools,
      messages: [{ role: "system", content: studioInstructions(lang === "ja" ? "ja" : "en") }, ...messages],
    });
    const result = await fetch(target.base + "/chat/completions", {
      method: "POST", signal, redirect: "error", body,
      headers: { "Content-Type": "application/json", ...(target.key && { Authorization: "Bearer " + target.key }) },
    });
    if (!result.ok || !result.body) {
      await result.body?.cancel();
      return reply(502, { status: result.status });
    }
    const json = result.headers.get("content-type")?.startsWith("application/json");
    response.writeHead(200, { "Content-Type": (json ? "application/json" : "text/event-stream") + "; charset=utf-8" });
    let received = 0;
    for await (const chunk of result.body) {
      received += chunk.byteLength;
      if (received > 4 * limit) throw new RangeError("Response too large.");
      if (!response.write(chunk)) await once(response, "drain", { signal });
    }
    response.end();
  } catch (error) {
    if (response.headersSent) response.destroy();
    else if (!response.destroyed) reply(!upstream ? (error instanceof RangeError ? 413 : 400) : signal.aborted ? 504 : 502, { error: "Request failed." });
  }
}
