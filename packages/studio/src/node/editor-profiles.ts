/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { matchesModelMode, presets, type ProviderPreset } from "../editor-providers.ts";
import { agentVersion } from "./editor-cli.ts";

export interface Provider {
  id: string;
  model: string;
  preset: ProviderPreset;
  base: string;
  key?: string;
  temporary?: boolean;
}

function endpoint(base: string) {
  const url = new URL(base);
  if (url.username || url.password || url.search || url.hash ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))) {
    throw new TypeError("Expected HTTPS or loopback HTTP for Studio AI.");
  }
  return url.href.replace(/\/+$/, "");
}

export function configuredProviders(env: NodeJS.ProcessEnv): Provider[] {
  const providers: Provider[] = [];
  for (const preset of presets) {
    const key = preset.key ? env[preset.key] : !preset.env ? env.ONTO_TS_AI_API_KEY : undefined;
    if (preset.key && !key) continue;
    const source = preset.env ? env["ONTO_TS_AI_" + preset.env + "_MODEL"] : env.ONTO_TS_AI_MODEL;
    const base = preset.env ? preset.base : env.ONTO_TS_AI_BASE_URL;
    if (!base && !preset.cli) continue;
    const models = new Set(source?.split(",").map(m => m.trim()).filter(Boolean));
    let index = 1;
    for (const model of models) {
      const id = index === 1 ? preset.name : preset.name + "-" + index;
      index++;
      providers.push({ id, model, preset, base: base ? endpoint(base) : "", ...(key && { key }) });
    }
  }
  return providers;
}

export function describeProvider(p: Provider) {
  return { id: p.id, model: p.model, origin: p.base ? new URL(p.base).origin : p.preset.name,
    ...(p.temporary && { temporary: true }), ...(p.preset.name !== p.id && { name: p.preset.name }),
    ...(p.preset.cli && { cli: true }), ...(p.preset.live && { live: p.preset.live }) };
}

async function modelList(p: Provider, env: NodeJS.ProcessEnv, signal: AbortSignal) {
  if (p.preset.cli) return { version: await agentVersion(p.preset.cli, env, signal), models: ["default"] };
  const headers: Record<string, string> = {};
  if (p.key) {
    if (p.preset.live === "gemini") headers["x-goog-api-key"] = p.key;
    else if (p.preset.name === "Anthropic") {
      headers["x-api-key"] = p.key;
      headers["anthropic-version"] = "2023-06-01";
    } else headers.Authorization = "Bearer " + p.key;
  }
  const result = await fetch(p.base + "/models", { signal, redirect: "error", headers });
  if (!result.ok) throw new Error("Provider rejected request");
  const data = await result.json() as { data?: { id: string }[]; models?: { name: string }[] };
  const names = data.data?.map(m => m.id) ?? data.models?.map(m => m.name.replace(/^models\//, "")) ?? [];
  return { models: names.filter(m => typeof m === "string" && m.length <= 256 &&
    matchesModelMode(m, p.preset.live)).sort().slice(0, 2000) };
}

export async function profileAction(body: Record<string, unknown>, providers: Provider[], env: NodeJS.ProcessEnv, signal: AbortSignal) {
  if (body.action === "remove") {
    const index = providers.findIndex(p => p.temporary && p.id === body.id);
    if (index < 0) throw new Error("Unknown profile");
    providers.splice(index, 1);
    return { removed: true };
  }
  const preset = presets.find(p => p.name === body.name);
  if (!preset) throw new Error("Unknown provider");
  const model = String(body.model ?? "").trim();
  const key = preset.cli ? undefined : String(body.key || (preset.key ? env[preset.key] : "") || "").trim();
  if (preset.key && !key) throw new Error("Missing key");
  const base = preset.cli ? "" : endpoint(preset.base || String(body.base));
  const provider: Provider = { preset, id: randomUUID(), base, model, temporary: true, ...(key && { key }) };
  if (body.action === "discover") return modelList(provider, env, signal);
  if (body.action !== "add" || providers.length >= 64 || !model || model.length > 256 ||
    (preset.cli && !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(model))) throw new Error("Invalid model");
  if (preset.cli) await agentVersion(preset.cli, env, signal);
  providers.push(provider);
  return describeProvider(provider);
}
