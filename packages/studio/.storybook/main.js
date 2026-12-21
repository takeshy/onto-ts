/** @type {import("@storybook/html-vite").StorybookConfig} */
export default {
  framework: "@storybook/html-vite",
  stories: ["../stories/**/*.stories.js"],
  storySorts: [{ order: ["Studio", ["Editor", "Workspace", "AI", "History", "Plugins", "MCP"]] }],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  features: { sidebarOnboardingChecklist: false },
  viteFinal(config, { configType }) {
    // Studio imports dist/ as source. Vite excludes its own output directory from file watching.
    if (configType === "DEVELOPMENT") config.build = { ...config.build, outDir: "../../storybook-static" };
    return config;
  },
};
