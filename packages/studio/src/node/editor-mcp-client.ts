/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { json, readBody, studioRequest } from "./editor-http.ts";
import type { IncomingMessage, ServerResponse } from "node:http";

type RemoteTool = { name: string; description?: string; inputSchema: object };
type Remote = {
  url: URL; key: string; session: string; version: string; tools: RemoteTool[]; expires: number;
};
type Reply = { id: unknown; error?: unknown; result?: {
  protocolVersion?: string; tools?: RemoteTool[]; nextCursor?: string;
  content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean;
} };
const ttl = 30 * 60000;
const protocols = ["2025-11-25", "2025-06-18", "2025-03-26"];

function headers(conn: Remote) {
  return { Accept: "application/json, text/event-stream", "Content-Type": "application/json",
    ...(conn.key && { Authorization: "Bearer " + conn.key }),
    ...(conn.version && { "MCP-Protocol-Version": conn.version }),
    ...(conn.session && { "MCP-Session-Id": conn.session }) };
}

async function rpc(conn: Remote, method: string, params: object, signal: AbortSignal) {
  const id = method === "notifications/initialized" ? undefined : randomUUID();
  const result = await fetch(conn.url, { method: "POST", signal, redirect: "error", headers: headers(conn),
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  if (!result.ok) throw new Error("MCP failed");
  if (method === "initialize") conn.session = result.headers.get("mcp-session-id") ?? "";
  if (!id) { await result.body?.cancel(); return {}; }
  if (!result.body) throw new Error("Missing response");
  const events = result.headers.get("content-type")?.includes("text/event-stream");
  let buffer = "", size = 0;
  const decoder = new TextDecoder();
  const parse = (text: string) => {
    const reply = JSON.parse(text) as Reply;
    if (reply.id !== id) return;
    if (reply.error || !reply.result) throw new Error("RPC error");
    return reply.result;
  };
  for await (const chunk of result.body) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new RangeError("MCP response too large");
    buffer += decoder.decode(chunk, { stream: true });
    if (!events) continue;
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop()!;
    for (const frame of frames) {
      const data = frame.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).trim()).join("\n");
      const found = data && parse(data);
      if (found) return found;
    }
  }
  const answer = !events && parse(buffer + decoder.decode());
  if (!answer) throw new Error("Mismatched response");
  return answer;
}

export function mcpClient() {
  // The token is a tab-local capability. Credentials, session IDs and endpoints never enter model input.
  const connections = new Map<string, Remote>();
  function endSession(conn?: Remote) {
    if (conn?.session) void fetch(conn.url, { method: "DELETE", headers: headers(conn), redirect: "error",
      signal: AbortSignal.timeout(3000) }).then(r => r.body?.cancel()).catch(() => {});
  }
  function disconnect(id: string) {
    endSession(connections.get(id));
    connections.delete(id);
  }
  const expire = () => { for (const [id, c] of connections) if (c.expires <= Date.now()) disconnect(id); };
  const timer = setInterval(expire, 60000);
  timer.unref();
  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== "POST" || !studioRequest(req)) return json(res, 403, {});
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]);
    expire();
    let opening: Remote | undefined;
    try {
      const input = await readBody(req, 128 * 1024);
      if (input.action === "connect") {
        if (connections.size >= 24) return json(res, 429, {});
        if (typeof input.url !== "string" || !URL.canParse(input.url)) return json(res, 400, {});
        const url = new URL(input.url);
        if (url.username || url.password || url.hash || url.href.length > 4096 ||
          !(url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))) {
          return json(res, 400, {});
        }
        const conn: Remote = { url, key: String(input.key ?? "").trim(), session: "", version: "", tools: [], expires: Date.now() + ttl };
        opening = conn;
        const init = await rpc(conn, "initialize", { protocolVersion: protocols[0], capabilities: {},
          clientInfo: { name: "onto-ts-studio", version: "1.1.0" } }, signal);
        if (!init.protocolVersion || !protocols.includes(init.protocolVersion)) throw new Error("Version");
        conn.version = init.protocolVersion;
        await rpc(conn, "notifications/initialized", {}, signal);
        let cursor: string | undefined;
        for (let page = 0; page < 8; page++) {
          const result = await rpc(conn, "tools/list", { cursor }, signal);
          if (!Array.isArray(result.tools)) throw new Error("Invalid catalog");
          for (const tool of result.tools) {
            if (!tool || typeof tool.name !== "string" || !tool.name || tool.name.length > 128 || !tool.inputSchema) continue;
            conn.tools.push({ name: tool.name, description: String(tool.description ?? "").slice(0, 500), inputSchema: tool.inputSchema });
          }
          cursor = result.nextCursor;
          if (!cursor || conn.tools.length >= 100) break;
        }
        const id = randomUUID();
        conn.tools = conn.tools.slice(0, 100);
        connections.set(id, conn);
        opening = undefined;
        return json(res, 200, { id, tools: conn.tools });
      }
      const conn = connections.get(input.id);
      if (!conn) return json(res, 404, {});
      if (input.action === "disconnect") { disconnect(input.id); return json(res, 200, {}); }
      if (input.action !== "call" || !conn.tools.some(t => t.name === input.name) ||
        !input.args || typeof input.args !== "object" || Array.isArray(input.args)) return json(res, 400, {});
      conn.expires = Date.now() + ttl;
      const result = await rpc(conn, "tools/call", { name: input.name, arguments: input.args }, signal);
      const data = result.structuredContent ?? result.content?.filter(c => c.type === "text").map(c => c.text).join("\n");
      const text = typeof data === "string" ? data : JSON.stringify(data ?? null);
      return json(res, 200, { isError: !!result.isError, ...(text.length > 48000
        ? { result: text.slice(0, 48000), truncated: true } : { result: data ?? null }) });
    } catch (error) {
      endSession(opening);
      if (!res.destroyed) json(res, error instanceof RangeError ? 413 : 502, {});
    }
  }
  return { handle, close() { clearInterval(timer); for (const id of connections.keys()) disconnect(id); } };
}
