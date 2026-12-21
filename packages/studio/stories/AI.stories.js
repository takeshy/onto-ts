import { language, minimum, play, render } from "./studio.js";
import { expect, waitFor } from "storybook/test";

export default {
  title: "Studio/AI",
  render, play,
  args: { language: "ja" },
  argTypes: { language },
  parameters: { scene: { ai: true } },
};

const chat = {
  args: { provider: "Codex CLI" },
  argTypes: { provider: { options: ["Codex CLI", "Claude CLI", "Ollama"], control: "select" } },
};
const live = {
  args: { provider: "Gemini Live" },
  argTypes: { provider: { options: ["Gemini Live", "OpenAI Realtime"], control: "inline-radio" } },
};

export const NoConnections = {
  parameters: { scene: { empty: true, visible: "#ai-welcome button" } },
};
export const ModelSettings = {
  parameters: { scene: { settings: true, visible: "dialog.profile-dialog" } },
  async play(context) {
    await play(context);
    const picker = document.querySelector(".profile-dialog select");
    await expect(picker).toHaveTextContent("Codex CLI");
    await expect(picker).not.toHaveTextContent(/Gemini Live|OpenAI Realtime/);
  },
};
export const LiveSettings = {
  ...live,
  parameters: { scene: { settings: true, visible: "dialog.profile-dialog" } },
  async play(context) {
    await play(context);
    const picker = document.querySelector(".profile-dialog select");
    await expect(Array.from(picker.options, o => o.value)).toEqual(["Gemini Live", "OpenAI Realtime"]);
    const models = () => Array.from(document.querySelectorAll("#model-options option"), o => o.value);
    await expect(models()).toEqual(["gemini-live-1"]);
    picker.value = "OpenAI Realtime";
    picker.dispatchEvent(new Event("change"));
    await expect(models()).toEqual(["gpt-realtime-2.1", "gpt-realtime-2.1-mini"]);
    picker.value = "Gemini Live";
    picker.dispatchEvent(new Event("change"));
  },
};
export const Chat = {
  ...chat,
  parameters: { scene: { reply: "chat", visible: ".ai-answer strong" } },
};
export const Resources = {
  ...chat,
  async play(context) {
    await play(context);
    const get = selector => context.canvasElement.querySelector(selector);
    get("#ai-tools").click();
    const dialog = document.querySelector(".resource-dialog");
    await waitFor(() => expect(dialog.querySelector(".resource-row input")).toBeVisible());
    dialog.querySelector(".resource-row input").click();
    dialog.querySelector('[data-tab="skill"]').click();
    dialog.querySelector(".resource-row input").click();
    await expect(get("#ai-files")).toHaveTextContent("onto-ts");
    await expect(get("#ai-files")).toHaveTextContent("shipping.md");
    await expect(get("#ai-web")).toHaveAttribute("aria-pressed", "false");
  },
};
export const ChatHistory = {
  ...chat,
  parameters: { scene: { reply: "chat" } },
  async play(context) {
    await play(context);
    const get = selector => context.canvasElement.querySelector(selector);
    get("#ai-new").click();
    await expect(get("#ai-messages")).toBeEmptyDOMElement();
    get("#ai-history").click();
    await waitFor(() => expect(document.querySelector(".chat-open")).toBeVisible());
    document.querySelector(".chat-open").click();
    await waitFor(() => expect(get(".ai-answer li code")).toHaveTextContent("FreeShipping"));
    await expect(get(".ai-answer table")).toBeVisible();
    await expect(get("#ai-input")).toBeEnabled();
    get("#ai-history").click();
    await waitFor(() => expect(document.querySelector(".chat-open[aria-current]")).toBeVisible());
  },
};
export const ReviewProposal = {
  args: { ...chat.args, minimum: 4000 },
  argTypes: { ...chat.argTypes, minimum: { control: { ...minimum.control, max: 4900 } } },
  parameters: { scene: { reply: "proposal", visible: ".ai-card .ai-actions" } },
};
export const ConnectionError = {
  ...chat,
  parameters: { scene: { reply: "error", visible: "#ai-messages .fail" } },
};
export const LiveReady = {
  ...live,
  parameters: { scene: { visible: "#ai-voice" } },
};
export const LiveCall = {
  args: { ...live.args, muted: false },
  argTypes: { ...live.argTypes, muted: { control: "boolean" } },
  parameters: { scene: { call: true, visible: "#ai-mute" } },
};
