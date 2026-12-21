/** Provider presets contain no credentials. Only the server may resolve environment values. */
export interface ProviderPreset {
  name: string;
  base: string;
  env: string;
  key?: string;
  cli?: "Claude CLI" | "Codex CLI";
  live?: "openai" | "gemini";
}

// Stable voice aliases for Studio's BidiGenerateContent and Realtime transports.
// Dated snapshots, preview releases and transcription/translation models stay out of the picker.
export const liveModels: Record<NonNullable<ProviderPreset["live"]>, string[]> = {
  gemini: ["gemini-live-1"],
  openai: ["gpt-realtime-2.1", "gpt-realtime-2.1-mini"],
};

export function matchesModelMode(model: string, live?: ProviderPreset["live"]) {
  if (live) return liveModels[live].includes(model.replace(/^models\//, ""));
  const audio = /\blive\b|realtime|native-audio/i.test(model);
  return !audio && !/transcribe|embedding|tts|image-gen/i.test(model);
}

export const presets: ProviderPreset[] = [
  { name: "Codex CLI", base: "", env: "CODEX", cli: "Codex CLI" },
  { name: "Claude CLI", base: "", env: "CLAUDE", cli: "Claude CLI" },
  { name: "OpenAI", base: "https://api.openai.com/v1", env: "OPENAI", key: "OPENAI_API_KEY" },
  { name: "Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", env: "GEMINI", key: "GEMINI_API_KEY" },
  { name: "Anthropic", base: "https://api.anthropic.com/v1", env: "ANTHROPIC", key: "ANTHROPIC_API_KEY" },
  { name: "OpenRouter", base: "https://openrouter.ai/api/v1", env: "OPENROUTER", key: "OPENROUTER_API_KEY" },
  { name: "OpenCode Go", base: "https://opencode.ai/zen/go/v1", env: "OPENCODE_GO", key: "OPENCODE_GO_API_KEY" },
  { name: "Ollama", base: "http://127.0.0.1:11434/v1", env: "OLLAMA" },
  { name: "LM Studio", base: "http://127.0.0.1:1234/v1", env: "LM_STUDIO" },
  { name: "Compatible", base: "", env: "" },
  { name: "Gemini Live", base: "https://generativelanguage.googleapis.com/v1beta", env: "GEMINI_LIVE", key: "GEMINI_API_KEY", live: "gemini" },
  { name: "OpenAI Realtime", base: "https://api.openai.com/v1", env: "OPENAI_REALTIME", key: "OPENAI_API_KEY", live: "openai" },
];
