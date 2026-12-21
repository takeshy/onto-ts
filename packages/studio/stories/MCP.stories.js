import { expect } from "storybook/test";
import { language, play, render } from "./studio.js";

export default {
  title: "Studio/MCP",
  render, play,
  args: { language: "ja" },
  argTypes: { language },
  parameters: { scene: { mcp: true } },
};

export const StartSharing = {
  parameters: { scene: { visible: "dialog.studio-dialog" } },
};
export const SelectOntologies = {
  parameters: { scene: { folder: true, visible: ".share-options" } },
  async play(context) {
    await play(context);
    const dialog = document.querySelector("dialog.share-dialog[open]");
    const hint = dialog.querySelector(".share-hint");
    await expect(dialog.querySelector("select")).toBeNull();
    await expect(hint).not.toBeVisible();
    const [first, second] = dialog.querySelectorAll(".share-options input");
    second.click();
    await expect(hint).toBeVisible();
    first.click();
    await expect(hint).not.toBeVisible();
    second.click();
    await expect(dialog.querySelector(".primary")).toBeDisabled();
    dialog.querySelector(".studio-line button:nth-child(2)").click();
    await expect(hint).toBeVisible();
    await expect(dialog.querySelector(".primary")).toBeEnabled();
  },
};
export const Sharing = {
  args: { includeTests: false },
  argTypes: { includeTests: { control: "boolean" } },
  parameters: { scene: { sharing: true, visible: 'dialog[open] input[readonly]' } },
};
