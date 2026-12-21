/// <reference types="node" />
import { liveInstructions, openAIVoiceConfig, studioTools } from "../editor-ai.ts";
import type { Provider } from "./editor-profiles.ts";

export function liveSetup(provider: Provider, lang: "ja" | "en", voice: string) {
  if (provider.preset.live === "gemini") {
    const model = provider.model.replace(/^models\//, "");
    return {
      model: "models/" + model,
      systemInstruction: { parts: [{ text: liveInstructions(lang) }] },
      inputAudioTranscription: {}, outputAudioTranscription: {},
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: {
        ...(model === "gemini-live-1" && { languageCode: lang === "ja" ? "ja" : "en-US" }),
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
      } },
      tools: [{ functionDeclarations: studioTools.map(({ name, description, parameters }) => ({
        name, description, ...(Object.keys(parameters.properties).length && {
          parameters: { type: "object", properties: parameters.properties, required: parameters.required },
        }),
      })) }],
    };
  }
  const config = openAIVoiceConfig(lang);
  return { ...config, model: provider.model, tools: studioTools.map(t => ({ type: "function", ...t })),
    audio: { ...config.audio, output: { voice } } };
}

/** Keep persistent credentials server-side. Exchange SDP for OpenAI, a single-use constrained token for Gemini. */
export async function openLive(provider: Provider, body: Record<string, unknown>, signal: AbortSignal) {
  if (!provider.key || !provider.preset.live || typeof body.voice !== "string" || !/^[a-zA-Z0-9_-]{1,48}$/.test(body.voice)) {
    throw new Error("Invalid Live profile");
  }
  const setup = liveSetup(provider, body.lang === "ja" ? "ja" : "en", body.voice);
  if (provider.preset.live === "gemini") {
    const result = await fetch(provider.base + "/auth_tokens", {
      method: "POST", redirect: "error", signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": provider.key },
      body: JSON.stringify({ uses: 1, newSessionExpireTime: new Date(Date.now() + 60000).toISOString(),
        expireTime: new Date(Date.now() + 30 * 60000).toISOString(), bidiGenerateContentSetup: setup }),
    });
    if (!result.ok) throw new Error("Live token failed");
    const { name } = await result.json() as { name?: string };
    if (!name) throw new Error("Invalid Live token");
    return { token: name, setup };
  }
  if (typeof body.sdp !== "string" || !body.sdp.startsWith("v=0")) throw new Error("Invalid SDP offer");
  const form = new FormData();
  form.set("session", JSON.stringify(setup));
  form.set("sdp", body.sdp);
  const result = await fetch(provider.base + "/realtime/calls", {
    method: "POST", redirect: "error", signal, headers: { Authorization: "Bearer " + provider.key }, body: form,
  });
  if (!result.ok) throw new Error("Realtime call failed");
  return { sdp: await result.text() };
}
