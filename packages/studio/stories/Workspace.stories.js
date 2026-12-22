import { expect, spyOn } from "storybook/test";
import { language, minimum, play, render } from "./studio.js";

export default {
  title: "Studio/Workspace",
  render, play,
  args: { language: "ja" },
  argTypes: { language },
  parameters: { scene: { folder: true } },
};

export const FileTabs = {
  parameters: { scene: { visible: "#file-tree" } },
  async play(context) {
    await play(context);
    await expect(context.canvasElement.querySelectorAll(".file-tab")).toHaveLength(2);
    const tree = context.canvasElement.querySelector("#explorer");
    await expect(tree.querySelectorAll(".tree-actions button")).toHaveLength(2);
    await expect(tree.querySelectorAll(".tree-save-more")).toHaveLength(4);
    await expect(tree.querySelectorAll(".tree-save")).toHaveLength(3);
    await expect(context.canvasElement.querySelector("header #save")).toBeNull();
  },
};
export const FileListClosed = {
  parameters: { scene: { open: "fold-tree", visible: "#expand-tree" } },
  async play(context) {
    await play(context);
    const root = context.canvasElement;
    await expect(root.querySelector("#explorer")).not.toBeVisible();
    root.querySelector("#expand-tree").click();
    await expect(root.querySelector("#file-tree")).toBeVisible();
    root.querySelector("#fold-tree").click();
  },
};
export const SaveOptions = {
  args: { minimum: 4000 },
  parameters: { scene: { edit: true, open: "save-more", visible: "#save-menu" } },
  async play(context) {
    await play(context);
    const root = context.canvasElement;
    await expect(root.querySelector("#save-more")).toHaveAttribute("aria-expanded", "true");
    await expect(root.querySelectorAll("#save-menu [data-format]:enabled")).toHaveLength(3);
    await expect(root.querySelector("#delete-file svg")).toBeVisible();
  },
};
export const CopyAllOptions = {
  parameters: { scene: { open: "save-all-more", visible: "#save-menu" } },
  async play(context) {
    await play(context);
    const root = context.canvasElement;
    await expect(root.querySelector("#save-all")).toBeDisabled();
    await expect(root.querySelector('[data-format="ttl"]')).toBeEnabled();
    await expect(root.querySelector('[data-format="json"]')).not.toBeVisible();
    await expect(root.querySelector("#delete-file")).not.toBeVisible();
  },
};
export const DeleteFile = {
  args: { minimum: 4000 },
  parameters: { scene: { edit: true } },
  async play(context) {
    await play(context);
    const root = context.canvasElement;
    const remove = path => {
      root.querySelector('.tree-file[title="' + path + '"] ~ .tree-save-more').click();
      root.querySelector("#delete-file").click();
    };
    const confirm = spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    try {
      remove("orders/rules.md");
      await expect(confirm).toHaveBeenCalledWith(expect.stringContaining("orders/rules.md"));
      await expect(root.querySelector("#save-all")).toBeEnabled();
      remove("orders/rules.md");
      await expect(root.querySelector("#save-all")).toBeDisabled();
      await expect(root.querySelector(".tree-file[aria-current]")).toHaveAttribute("title", "purchases/rules.md");
      await expect(root.querySelectorAll(".file-tab")).toHaveLength(1);
      remove("orders/manifest.json");
      remove("orders/priority.json");
      await expect(root.querySelectorAll("#file-tree details")).toHaveLength(1);
      remove("purchases/rules.md");
      await expect(root.querySelector("#file-tree")).toBeEmptyDOMElement();
      await expect(root.querySelector("#empty-project")).toBeVisible();
    } finally { confirm.mockRestore(); }
  },
};
export const UnsavedChanges = {
  args: { minimum: 4000 },
  parameters: { scene: { edit: true, visible: "#save-all" } },
  async play(context) {
    await play(context);
    const root = context.canvasElement;
    await expect(root.querySelectorAll(".tree-file.modified")).toHaveLength(1);
    await expect(root.querySelector(".tree-file.modified + button")).toBeEnabled();
    await expect(root.querySelector("#save-all")).toBeEnabled();
    root.querySelector("#tree-folders").click();
    await expect(root.querySelectorAll("#file-tree details[open]")).toHaveLength(0);
    root.querySelector("#tree-folders").click();
    await expect(root.querySelector(".tree-file.modified")).toBeVisible();
  },
};
export const ValidateFolder = {
  args: { missing: false, minimum: 4000 },
  argTypes: { missing: { control: "boolean" }, minimum },
  parameters: { scene: { edit: true, open: "check-folder", visible: ".folder-report" } },
};
export const FileHistory = {
  args: { minimum: 4000 },
  argTypes: { minimum },
  parameters: { scene: { edit: true, open: "compare", visible: ".revision-body" } },
};
export const LinkedModule = {
  parameters: { scene: { module: true, visible: "#input" } },
  async play(context) {
    await play(context);
    context.canvasElement.querySelector("#save-more").click();
    await expect(context.canvasElement.querySelector('[data-format="json"]')).toBeEnabled();
    await expect(context.canvasElement.querySelector('[data-format="md"]')).toBeDisabled();
  },
};
export const AssistantAccess = {
  parameters: { scene: { ai: true, reply: "workspace", visible: "#ai-folder-label" } },
  async play(context) {
    await play(context);
    await expect(context.canvasElement.querySelector(".ai-answer")).toHaveTextContent("purchases/rules.md");
  },
};
export const ShareFolder = {
  args: { includeTests: false },
  argTypes: { includeTests: { control: "boolean" } },
  parameters: { scene: { mcp: true, sharing: true, visible: "dialog[open] input[readonly]" } },
};
