import { language, minimum, play, render } from "./studio.js";
import { expect } from "storybook/test";

export default {
  title: "Studio/History",
  render, play,
  args: { language: "ja" },
  argTypes: { language },
};

export const Original = {
  parameters: { scene: { open: "compare", visible: ".revision-dialog" } },
};
export const CompareRevisions = {
  args: { minimum: 4000 },
  argTypes: { minimum },
  parameters: { scene: { edit: true, open: "compare", visible: ".revision-body" } },
  async play(context) {
    await play(context);
    const get = selector => document.querySelector(".revision-dialog[open] " + selector);
    if (context.args.minimum === 5000) {
      await expect(get(".revision-empty")).toBeVisible();
      return;
    }
    await expect(get(".before .revision-node.changed b")).toHaveTextContent("≥ 5000");
    await expect(get(".after .revision-node.changed b")).toHaveTextContent("≥ " + context.args.minimum);
    const filter = get(".revision-switch input");
    filter.click();
    await expect(get(".before").querySelectorAll(".tree .tree .revision-node")).toHaveLength(1);
    filter.click();
    get(".revision-switch button:last-child").click();
    await expect(get(".revision-body table")).toHaveTextContent("range.gte");
    get(".revision-switch button:first-child").click();
    await expect(get(".revision-pair")).toBeVisible();
  },
};
export const TextComparison = {
  args: { minimum: 4000 },
  argTypes: { minimum },
  parameters: { scene: { edit: true, open: "compare" } },
  async play(context) {
    await play(context);
    document.querySelector(".revision-dialog[open] .revision-switch button:last-child").click();
    await expect(document.querySelector(".revision-dialog[open] .revision-body h3")).toBeVisible();
  },
};
export const RestoredAfterAIEdit = {
  args: { minimum: 4000 },
  argTypes: { minimum: { control: false, table: { disable: true } } },
  parameters: { scene: { ai: true, reply: "proposal", restore: true, visible: "dialog[open] .revision-graph" } },
};
