import { expect, waitFor } from "storybook/test";
import html from "../editor/index.html?raw";
import { mountStudio } from "../editor/app.js";
import { folderFiles, services, shippingRule } from "./services.js";

const body = new DOMParser().parseFromString(html, "text/html").body;

// Controls can re-render a story without changing its ID. Each canvas gets fresh editor state.
if (!customElements.get("studio-preview")) {
  customElements.define("studio-preview", class extends HTMLElement {
    connectedCallback() { this.ready = this.start(); }
    disconnectedCallback() { this.studio?.dispose(); }
  });
}

export const language = { options: ["ja", "en"], control: "inline-radio" };
export const minimum = { control: { type: "range", min: 3000, max: 6000, step: 100 } };

export function render(args, { parameters: { scene = {} } }) {
  const root = document.createElement("studio-preview");
  root.style.display = "block";
  root.append(...body.cloneNode(true).children);
  root.start = async () => {
    root.studio = mountStudio(services(args, scene));
    await root.studio.loaded;
    if (!root.isConnected) return;
    const get = id => root.querySelector("#" + id);
    const click = id => get(id).click();
    const change = (id, value, event = "input") => {
      get(id).value = value;
      get(id).dispatchEvent(new Event(event, { bubbles: true }));
    };
    if (scene.folder) {
      await root.studio.openFolder(folderFiles(args.missing));
      if (!root.isConnected) return;
      root.querySelector('[title="purchases/rules.md"]').click();
      root.querySelector('[title="orders/rules.md"]').click();
      if (scene.module) root.querySelector('[title="orders/priority.json"]').click();
    }
    if (scene.invalid || scene.edit) {
      click("definition");
      change("input", scene.invalid ? get("input").value.slice(0, -1) : shippingRule(args.minimum));
      click("run");
      if (scene.edit) click("diagram");
    }
    if (scene.open) click(scene.open);
    if (scene.mcp) {
      click("mcp-toggle");
      if (scene.sharing) {
        const dialog = document.querySelector("dialog[open]");
        if (scene.folder) dialog.querySelector(".studio-line button:nth-child(2)").click();
        dialog.querySelector(":scope > label > input[type=checkbox]").checked = args.includeTests;
        dialog.querySelector("button.primary").click();
        await waitFor(() => expect(get("mcp-toggle")).toHaveAttribute("aria-pressed", "true"));
      }
    }
    if (scene.ai) {
      click("ai-toggle");
      await waitFor(() => expect(get("ai-welcome")).not.toBeEmptyDOMElement());
      if (!root.isConnected) return;
      if (args.provider) {
        const live = ["Gemini Live", "OpenAI Realtime"].includes(args.provider);
        if (live) click("ai-live-mode");
        change(live ? "ai-live-provider" : "ai-provider", args.provider, "change");
      }
      if (scene.settings) click("ai-settings");
      if (scene.reply) {
        const ja = args.language === "ja";
        if (scene.folder) click("ai-folder");
        change("ai-input", scene.reply === "workspace" ? (ja ? "参照できるルールは？" : "Which rules can you access?")
          : scene.reply === "proposal"
          ? (ja ? "送料無料の下限を " + args.minimum + " 円に変更して" : "Set the minimum for free shipping to " + args.minimum)
          : (ja ? "この注文に送料がかかる理由は？" : "Why is this order charged for shipping?"));
        click("ai-send");
        await waitFor(() => expect(get("ai-input")).toBeEnabled());
        if (scene.restore && root.isConnected) {
          root.querySelector(".ai-actions .primary").click();
          await expect(root.querySelector(".metrics strong")).toHaveTextContent("2 / 3");
          click("ai-close");
          click("compare");
          document.querySelector(".history-pair button").click();
          await expect(root.querySelector(".metrics strong")).toHaveTextContent("3 / 3");
          click("compare");
        }
      }
      if (scene.call) {
        click("ai-send");
        await waitFor(() => expect(get("ai-mute")).toBeVisible());
        if (args.muted) click("ai-mute");
      }
    }
  };
  return root;
}

export async function play({ canvasElement, parameters: { scene = {} } }) {
  const root = canvasElement.firstElementChild;
  await root.ready;
  await expect(root.querySelector("#title")).not.toHaveTextContent("Loading");
  await expect(root.querySelector("#save").disabled).toBe(!!scene.invalid);
  if (scene.visible) await expect(document.querySelector(scene.visible)).toBeVisible();
}
