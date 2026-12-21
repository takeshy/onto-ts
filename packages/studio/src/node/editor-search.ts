import type { Provider } from "./editor-profiles.ts";
import { searchAvailable } from "../editor-resources.ts";

type Citation = { url?: string; title?: string; uri?: string; url_citation?: Citation };
type Part = { type?: string; text?: string; annotations?: Citation[]; citations?: Citation[]; content?: Part[] };
type SearchResponse = {
  content?: Part[]; output?: Part[];
  choices?: { message: { content: string; annotations?: Citation[] } }[];
  candidates?: { content?: { parts: Part[] }; groundingMetadata?: {
    groundingChunks?: { web?: Citation }[]; webSearchQueries?: string[];
  } }[];
};

/** A separate search pass avoids passing the workspace, attachments or MCP output to search. */
export async function searchWeb(provider: Provider, query: string, signal: AbortSignal) {
  const { preset, model, key, base } = provider;
  if (!key || preset.cli || !searchAvailable(preset.name, model) || typeof query !== "string" || !query.trim() || query.length > 32000) {
    throw new Error("Search unavailable");
  }
  const prompt = "Search the web for the following question and return factual findings with source links. " + query;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const messages = [{ role: "user", content: prompt }];
  let url: string, body: object;
  switch (preset.name) {
    case "Gemini":
      url = base.replace(/\/openai$/, "") + "/models/" + encodeURIComponent(model) + ":generateContent";
      headers["x-goog-api-key"] = key;
      body = { contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }] };
      break;
    case "Anthropic":
      url = base + "/messages";
      headers["x-api-key"] = key;
      headers["anthropic-version"] = "2023-06-01";
      body = { model, messages, max_tokens: 3200, tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }] };
      break;
    case "OpenRouter":
      url = base + "/chat/completions";
      headers.Authorization = "Bearer " + key;
      body = { model, messages, plugins: [{ id: "web", max_results: 5 }] };
      break;
    default:
      url = base + "/responses";
      headers.Authorization = "Bearer " + key;
      body = { model, store: false, input: prompt, tools: [{ type: "web_search" }], tool_choice: "required" };
  }
  const response = await fetch(url, { method: "POST", headers, signal, redirect: "error", body: JSON.stringify(body) });
  if (!response.ok) throw new Error("Search HTTP " + response.status);
  const result = await response.json() as SearchResponse;
  const candidate = result.candidates?.[0], choice = result.choices?.[0]?.message;
  const parts = result.output?.flatMap(item => item.content ?? []) ?? result.content ?? candidate?.content?.parts ?? [];
  const sources = new Map<string, string>();
  function cite(citation?: Citation) {
    const c = citation?.url_citation ?? citation;
    try {
      const u = new URL(c?.url ?? c?.uri ?? "");
      if (["http:", "https:"].includes(u.protocol) && !u.username && !u.password && u.href.length < 4096) {
        sources.set(u.href, (c?.title || u.hostname).slice(0, 200));
      }
    } catch { /* A malformed citation is not a link. */ }
  }
  choice?.annotations?.forEach(cite);
  for (const part of parts) {
    part.annotations?.forEach(cite);
    part.citations?.forEach(cite);
  }
  candidate?.groundingMetadata?.groundingChunks?.forEach(chunk => cite(chunk.web));
  const text = choice?.content ?? parts.map(p => p.text).filter(Boolean).join("\n");
  if (!text || !sources.size) throw new Error("No cited search result");
  return { text: text.slice(0, 24000), sources: [...sources].slice(0, 16).map(([url, title]) => ({ url, title })),
    queries: candidate?.groundingMetadata?.webSearchQueries?.slice(0, 6) ?? [] };
}
