import { language, minimum, play, render } from "./studio.js";

export default {
  title: "Studio/Editor",
  render, play,
  args: { language: "ja" },
  argTypes: { language },
};

const samples = {
  args: { example: "shipping" },
  argTypes: { example: { options: ["shipping", "purchase"], control: "inline-radio" } },
};

export const Diagram = {
  ...samples,
  parameters: { scene: { visible: "#graph .rule-tile" } },
};
export const RulesJSON = {
  ...samples,
  parameters: { scene: { open: "definition", visible: "#input" } },
};
export const SaveOptions = {
  ...samples,
  parameters: { scene: { open: "save-more", visible: "#save-menu" } },
};
export const InvalidJSON = {
  parameters: { scene: { invalid: true, visible: "#output .error" } },
};
export const TestData = {
  ...samples,
  parameters: { scene: { open: "tests", visible: "#case-view" } },
};
export const ChangedResults = {
  args: { minimum: 4000 },
  argTypes: { minimum },
  parameters: { scene: { edit: true, visible: "#output .metrics" } },
};
export const DecisionTable = {
  parameters: { scene: { open: "table", visible: "dialog.table-editor" } },
};
export const DecisionForm = {
  args: { example: "purchase" },
  parameters: { scene: { open: "try-form", visible: "dialog.try-form" } },
};
