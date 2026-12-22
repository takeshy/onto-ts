/// <reference types="node" />
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

const { name, version }: { name: string; version: string } =
  JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
export const studioInfo = { name, version };

export function localOrigin(req: IncomingMessage) {
  const host = req.headers.host;
  return ["127.0.0.1", "localhost"].some(h => host === h + ":" + req.socket.localPort)
    && (!req.headers.origin || req.headers.origin === "http://" + host);
}
export function studioRequest(req: IncomingMessage) {
  return localOrigin(req) && req.headers["x-onto-studio"] === "1" &&
    (req.method === "GET" || (req.method === "POST" && !!req.headers.origin &&
      req.headers["content-type"]?.split(";")[0] === "application/json"));
}

export function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
    .end(JSON.stringify(data));
}

export async function readBody(req: IncomingMessage, limit = 1024 * 1024) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw new RangeError("Request too large");
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
