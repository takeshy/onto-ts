/// <reference types="node" />
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const assets = new Map([
  ["/", "editor/index.html"], ["/app.js", "editor/app.js"], ["/style.css", "editor/style.css"],
  ["/examples/shipping.md", "examples/shipping.md"],
]);
const mime: Record<string, string> = {
  html: "text/html", js: "text/javascript", css: "text/css", md: "text/markdown",
};

/** Read-only loopback server. Files opened by the user stay in the browser. */
export function editorServer() {
  return createServer(async (request, response) => {
    const path = request.url?.split("?")[0] ?? "";
    const asset = assets.get(path) ?? (/^\/dist\/[a-z0-9-]+\.js$/.test(path) ? path.slice(1) : undefined);
    if (!asset || !["GET", "HEAD"].includes(request.method ?? "")) {
      response.writeHead(404).end();
      return;
    }
    try {
      const data = await readFile(new URL(asset, root));
      response.writeHead(200, {
        "Content-Type": mime[asset.split(".").at(-1)!] + "; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      }).end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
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
