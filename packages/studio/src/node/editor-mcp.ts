/// <reference types="node" />
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { json, localOrigin, readBody, studioRequest } from "./editor-http.ts";
import { fileTools, runStudioTool, studioTools, type StudioState } from "../editor-ai.ts";
import { validateOntology } from "onto-ts-core";
import { safeRelativePath, type WorkspaceSource } from "../editor-workspace.ts";

const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const shared = ["get_current_schema", "describe_ontology", "validate_ontology", "classify_with_ontology"];
const withCases = [...shared, "run_tests", "analyze_coverage"];
const snapshotLimit = 16 * 1024 * 1024;
const allFilesHint = "Omit filePath to run independently on all shared files. Results are grouped by filePath. " +
  "Pass an exact path from list_workspace_files to use just one file.";

interface Share {
  token: string;
  expires: number;
  tools: string[];
  all: boolean;
  state: StudioState;
}

function failed(result: Record<string, unknown>) {
  return !!result.error || result.valid === false || result.status === "invalid_facts";
}

async function callTool(share: Share, name: string, args: Record<string, unknown>) {
  const { state, all } = share;
  const readOnly = () => { throw new Error("Read only"); };
  if (!all || !state.workspace || args.filePath !== undefined || !fileTools.has(name)) {
    const result = await runStudioTool(name, args, state, readOnly);
    if (all && name === "list_workspace_files") result.active = null;
    return { result, isError: failed(result) };
  }

  // Keep each document's names, tests and validation errors scoped to its own rules.
  const results = [];
  let errors = 0, bytes = 0;
  for (const file of state.workspace) {
    const result = await runStudioTool(name, { ...args, filePath: file.path }, { ...state, workspace: [file] }, readOnly);
    const isError = failed(result);
    if (isError) errors++;
    bytes += Buffer.byteLength(JSON.stringify(result));
    if (bytes > snapshotLimit) return { result: { error: "Combined result too large. Specify filePath." }, isError: true };
    results.push({ filePath: file.path, isError, result });
  }
  return { result: { total: results.length, errors, results }, isError: errors === results.length };
}

/** Stateless Streamable HTTP (JSON responses). A tab owns one explicitly published snapshot. */
export function mcpEndpoint() {
  const shares = new Map<string, Share>();
  const expire = () => {
    for (const [owner, share] of shares) if (share.expires <= Date.now()) shares.delete(owner);
  };
  const timer = setInterval(expire, 60000);
  timer.unref();
  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    const reply = (status: number, data: unknown) => json(res, status, data);
    if (!localOrigin(req)) return reply(403, {});
    expire();
    if (path === "/api/mcp") {
      if (!studioRequest(req) || req.method !== "POST") return reply(403, {});
      const { action, owner, definition, tests, lang, workspace, active, includeTests } = await readBody(req, snapshotLimit);
      const previous = shares.get(owner);
      if (action === "stop") {
        shares.delete(owner);
        return reply(200, { active: false });
      }
      const expires = Date.now() + 5 * 60000;
      if (action === "renew") {
        if (!previous) return reply(404, {});
        previous.expires = expires;
        return reply(200, { active: true });
      }
      if (action !== "publish") return reply(400, {});
      // An explicit null selects the whole workspace. No implicit first file or extra definition is published.
      const all = active === null;
      if (all) {
        if (!Array.isArray(workspace) || workspace.length < 2 || definition !== undefined || tests !== undefined ||
          typeof includeTests !== "boolean") return reply(400, {});
      } else if (typeof definition !== "string" || (tests !== undefined && typeof tests !== "string") ||
        !validateOntology(definition, { draft: true }).ok) return reply(400, {});
      if (!previous && shares.size >= 16) return reply(429, {});
      const allowTests = all ? includeTests : !!tests;
      const tools = allowTests ? withCases : shared;
      const files: WorkspaceSource[] = [];
      if (workspace !== undefined) {
        if (!Array.isArray(workspace) || (!all && !safeRelativePath(active))) return reply(400, {});
        const seen = new Set<string>();
        for (const file of workspace) {
          if (!safeRelativePath(file?.path) || seen.has(file.path) || typeof file.definition !== "string" ||
            !validateOntology(file.definition, { draft: true }).ok ||
            (file.tests !== undefined && (!allowTests || typeof file.tests !== "string"))) return reply(400, {});
          seen.add(file.path);
          files.push({ path: file.path, definition: file.definition, ...(allowTests && file.tests && { tests: file.tests }) });
        }
        if (!all) {
          const primary = files.find(file => file.path === active);
          if (!primary || primary.definition !== definition ||
            (tests !== undefined && (primary.tests ?? "[]") !== tests)) return reply(400, {});
        }
      }
      const id = previous ? owner : randomUUID();
      const token = previous?.token ?? randomUUID();
      shares.set(id, {
        token, expires, all, tools: files.length ? [...tools, "list_workspace_files"] : tools,
        state: { definition: definition ?? "", tests: tests ?? "[]", original: null, selection: {}, lang: lang === "ja" ? "ja" : "en",
          ...(files.length && { workspace: files }), ...(!all && files.length && { path: active }) },
      });
      return reply(200, { owner: id, url: "http://" + req.headers.host + "/mcp/" + token });
    }
    const share = [...shares.values()].find(s => path === "/mcp/" + s.token);
    if (!share) return reply(404, {});
    if (req.method !== "POST") return res.writeHead(405, { Allow: "POST" }).end();
    if (req.headers["content-type"]?.split(";")[0] !== "application/json") return reply(415, {});
    const version = req.headers["mcp-protocol-version"];
    if (version && !versions.includes(String(version))) return reply(400, {});
    const rpc = await readBody(req);
    const id = rpc?.id ?? null;
    const error = (code: number, message: string) => reply(code === -32600 ? 400 : 200, { jsonrpc: "2.0", id, error: { code, message } });
    const ok = (result: unknown) => reply(200, { jsonrpc: "2.0", id, result });
    if (rpc?.jsonrpc !== "2.0" || typeof rpc.method !== "string") return error(-32600, "Invalid request");
    if (rpc.id === undefined) return res.writeHead(202).end();
    if (typeof id !== "string" && typeof id !== "number") return error(-32600, "Invalid id");
    const params = rpc.params ?? {};
    switch (rpc.method) {
      case "initialize":
        return ok({ protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
          capabilities: { tools: {} }, serverInfo: { name: "onto-ts-studio", version: "1.0.0" },
          instructions: "Read-only Studio snapshot. Omit ontologyId and bundleId." + (share.all ? " " + allFilesHint : "") });
      case "ping": return ok({});
      case "tools/list": return ok({ tools: studioTools.filter(t => share.tools.includes(t.name)).map(t => ({
        name: t.name, annotations: { readOnlyHint: true },
        description: share.all && t.name === "list_workspace_files" ? "List shared files. active is null when all files are used by default." : t.description,
        inputSchema: share.all && fileTools.has(t.name) ? { ...t.parameters, properties: { ...t.parameters.properties,
          filePath: { type: "string", description: allFilesHint },
        } } : t.parameters,
      })) });
      case "tools/call": {
        if (!share.tools.includes(params.name)) return error(-32602, "Tool unavailable");
        const args = params.arguments ?? {};
        if (typeof args !== "object" || Array.isArray(args)) return error(-32602, "Invalid arguments");
        const { result, isError } = await callTool(share, params.name, args);
        return ok({ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError });
      }
      default: return error(-32601, "Method not found");
    }
  }
  return { handle, close() { clearInterval(timer); shares.clear(); } };
}
