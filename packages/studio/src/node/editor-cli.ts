/// <reference types="node" />
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { externalTool, studioInstructions, studioTools } from "../editor-ai.ts";

export type Agent = "Codex CLI" | "Claude CLI";
const format = (mcp: boolean) => ({
  type: "object", additionalProperties: false, required: ["tool", "arguments", "text"],
  properties: {
    tool: { type: "string", enum: ["answer", ...studioTools.map(tool => tool.name), ...(mcp ? [externalTool.name] : [])] },
    arguments: { type: "string", description: "JSON object encoded as a string. Use {} for an answer." },
    text: { type: "string", description: "Final answer or empty string for a tool request." },
  },
});

function program(agent: Agent, env: NodeJS.ProcessEnv) {
  const codex = agent === "Codex CLI";
  let file = codex ? env.ONTO_TS_CODEX_PATH : env.ONTO_TS_CLAUDE_PATH;
  if (!file && process.platform === "win32" && env.APPDATA) {
    const npm = join(env.APPDATA, "npm", "node_modules", ...(codex
      ? ["@openai", "codex", "bin", "codex.js"] : ["@anthropic-ai", "claude-code", "cli.js"]));
    const native = !codex && env.USERPROFILE ? join(env.USERPROFILE, ".local", "bin", "claude.exe") : "";
    if (native && existsSync(native)) file = native;
    else if (existsSync(npm)) file = npm;
  }
  file ||= codex ? "codex" : "claude";
  return /\.[cm]?js$/i.test(file) ? [process.execPath, file] as const : [file] as const;
}

export function agentArgs(agent: Agent, model: string, effort: string, schemaPath: string, web = false, images: string[] = [], mcp = false) {
  const selected = model === "default" ? [] : ["--model", model];
  if (agent === "Codex CLI") return ["exec", "--ephemeral", "--ignore-user-config", "--no-subagents",
    "--disable", "shell_tool", "--disable", "plugins", "--sandbox", "read-only", "--skip-git-repo-check",
    ...images.flatMap(path => ["--image", path]),
    "-c", web ? 'web_search="live"' : 'web_search="disabled"', "--output-schema", schemaPath, ...selected,
    ...(effort ? ["-c", "model_reasoning_effort=" + JSON.stringify(effort)] : []), "-"];
  return ["-p", "--restricted", "--tools", web ? "WebSearch" : "", ...(web ? ["--allowedTools", "WebSearch"] : []),
    "--strict-mcp-config", "--disallowedTools", "mcp__*",
    "--disable-slash-commands", "--no-session-persistence", "--permission-mode", "dontAsk",
    "--output-format", "json", "--json-schema", JSON.stringify(format(mcp)), ...selected, ...(effort ? ["--effort", effort] : [])];
}

async function execute(agent: Agent, env: NodeJS.ProcessEnv, signal: AbortSignal, prompt?: string, model = "default", effort = "",
  web = false, images: string[] = [], mcp = false) {
  const [file, ...prefix] = program(agent, env);
  const dir = await mkdtemp(join(tmpdir(), "onto-studio-"));
  const paths: string[] = [];
  try {
    const path = join(dir, "format.json");
    if (prompt && agent === "Codex CLI") await writeFile(path, JSON.stringify(format(mcp)));
    for (const image of images) {
      const ext = /^data:image\/(png|jpeg|webp|gif);base64,/.exec(image)?.[1];
      if (agent !== "Codex CLI" || !ext) throw new Error("Unsupported attachment");
      const file = join(dir, "attachment-" + paths.length + "." + ext);
      paths.push(file);
      await writeFile(file, Buffer.from(image.slice(image.indexOf(",") + 1), "base64"), { mode: 0o600 });
    }
    const args = prompt ? agentArgs(agent, model, effort, path, web, paths, mcp) : ["--version"];
    const childEnv = { ...process.env };
    for (const k of Object.keys(childEnv)) {
      if (k.startsWith("ONTO_TS_") || k === "CODEX_THREAD_ID" || k === "CLAUDECODE" ||
        (k.endsWith("_API_KEY") && k !== (agent === "Codex CLI" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY"))) delete childEnv[k];
    }
    return await new Promise<string>((resolve, reject) => {
      const child = execFile(file, [...prefix, ...args], {
        cwd: dir, env: childEnv, windowsHide: true, shell: false, signal, timeout: prompt ? 120000 : 10000,
        maxBuffer: 4 * 1024 * 1024, encoding: "utf8",
      }, (error, stdout) => error ? reject(new Error("CLI failed")) : resolve(stdout.trim()));
      child.stdin?.on("error", () => {});
      child.stdin?.end(prompt ?? "");
    });
  } finally {
    for (const file of paths) await unlink(file).catch(() => {});
    if (agent === "Codex CLI" && prompt) await unlink(join(dir, "format.json")).catch(() => {});
    await rmdir(dir).catch(() => {});
  }
}

export async function agentVersion(agent: Agent, env: NodeJS.ProcessEnv, signal: AbortSignal) {
  return (await execute(agent, env, signal)).split("\n")[0]!.slice(0, 128);
}

export async function agentChat(agent: Agent, model: string, effort: string, messages: unknown[], lang: "ja" | "en",
  env: NodeJS.ProcessEnv, signal: AbortSignal, web = false, mcp = false, images: string[] = []) {
  const tools = mcp ? [...studioTools, externalTool] : studioTools;
  const prompt = [
    studioInstructions(lang),
    "Only emit JSON matching the response schema. Do not access the filesystem.",
    web ? "Use built-in web search for this question. Cite sources with Markdown links. Never search using private file contents." : "Do not use built-in tools.",
    "To request a Studio tool, put its name in tool and JSON-stringified parameters in arguments. The next invocation will include the result.",
    "To reply, set tool to answer, arguments to {} and text to your reply.",
    "Available Studio tools " + JSON.stringify(tools),
    "Transcript " + JSON.stringify(messages),
  ].join("\n");
  const raw = JSON.parse(await execute(agent, env, signal, prompt, model, effort, web, images, mcp));
  if (raw.is_error) throw new Error("CLI error");
  const value = agent === "Claude CLI" ? raw.structured_output ?? JSON.parse(raw.result) : raw;
  if (value.tool === "answer" && typeof value.text === "string") return { role: "assistant", content: value.text };
  if (!tools.some(t => t.name === value.tool) || typeof value.arguments !== "string") throw new Error("Invalid CLI output");
  return { role: "assistant", content: null, tool_calls: [
    { id: "call_" + messages.length, type: "function", function: { name: value.tool, arguments: value.arguments } },
  ] };
}
