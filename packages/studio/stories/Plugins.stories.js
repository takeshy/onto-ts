import { language, play, render } from "./studio.js";

export default {
  title: "Studio/Plugins",
  render, play,
  args: { language: "ja" },
  argTypes: { language },
};

export const Manage = {
  parameters: { scene: { open: "plugins", visible: ".plugin-option" } },
};
