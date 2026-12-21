#!/usr/bin/env node
import { parseArgs } from "node:util";
import { serveEditor } from "../dist/node/editor.js";

try {
  const { values } = parseArgs({ options: {
    port: { type: "string" },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) console.log("Usage: onto-ts-studio [--port 4317]");
  else serveEditor(values.port === undefined ? undefined : Number(values.port));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
