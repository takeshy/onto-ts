/// <reference types="node" preserve="true" />
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { configuredProviders, handleAI } from "./editor-ai.ts";
import { mcpEndpoint } from "./editor-mcp.ts";
import { mcpClient } from "./editor-mcp-client.ts";
import { json } from "./editor-http.ts";

const root = new URL("../../", import.meta.url);
const core = new URL("./", import.meta.resolve("onto-ts-core"));
const assets = new Map([
  ["/", "editor/index.html"], ["/start.js", "editor/start.js"], ["/app.js", "editor/app.js"], ["/style.css", "editor/style.css"],
  ["/assistant.js", "editor/assistant.js"], ["/chat.js", "editor/chat.js"],
  ["/plugins.js", "editor/plugins.js"], ["/plugins.css", "editor/plugins.css"],
  ["/history.js", "editor/history.js"], ["/mcp.js", "editor/mcp.js"],
  ["/workspace.js", "editor/workspace.js"],
  ["/profiles.js", "editor/profiles.js"], ["/live.js", "editor/live.js"], ["/recorder.js", "editor/recorder.js"],
  ["/examples/shipping.md", "dist/shipping.md"],
]);
const mime: Record<string, string> = {
  html: "text/html", js: "text/javascript", css: "text/css", md: "text/markdown",
};

/** Local editor, same-origin AI relay and explicitly published read-only MCP snapshots. */
export function editorServer(env: NodeJS.ProcessEnv = process.env) {
  const providers = configuredProviders(env);
  const mcp = mcpEndpoint();
  const client = mcpClient();
  const server = createServer(async (request, response) => {
    const path = request.url?.split("?")[0] ?? "";
    if (path === "/api/mcp-client") return client.handle(request, response);
    if (["/api/ai", "/api/profiles", "/api/live", "/api/search"].includes(path)) return handleAI(request, response, providers, env);
    if (path === "/api/mcp" || path.startsWith("/mcp/")) {
      try { await mcp.handle(request, response, path); }
      catch (error) { json(response, error instanceof RangeError ? 413 : 400, { error: "Invalid request." }); }
      return;
    }
    // Only the flat browser modules are public. Node adapters and package metadata stay private.
    const coreModule = /^\/core\/([a-z0-9-]+\.js)$/.exec(path)?.[1];
    const asset = coreModule ?? assets.get(path) ?? (/^\/dist\/[a-z0-9-]+\.js$/.test(path) ? path.slice(1) : undefined);
    if (!asset || !["GET", "HEAD"].includes(request.method ?? "")) {
      response.writeHead(404).end();
      return;
    }
    try {
      const data = await readFile(new URL(asset, coreModule ? core : root));
      const nonce = path === "/" ? randomUUID() : undefined;
      const scripts = nonce ? "script-src 'self' 'nonce-" + nonce + "'; " : "";
      response.writeHead(200, {
        "Content-Type": mime[asset.split(".").at(-1)!] + "; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": scripts + "default-src 'self'; connect-src 'self' wss://generativelanguage.googleapis.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      }).end(nonce ? data.toString("utf8").replace('type="importmap"', 'type="importmap" nonce="' + nonce + '"') : data);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.on("close", mcp.close);
  server.on("close", client.close);
  return server;
}

export function serveEditor(port = 4317): void {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError("Invalid port.");
  const server = editorServer();
  server.on("error", error => {
    console.error(JSON.stringify({ error: error.message }));
    process.exitCode = 2;
  });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address === "object") console.log("http://127.0.0.1:" + address.port + "/");
  });
}
