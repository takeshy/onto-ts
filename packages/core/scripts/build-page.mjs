// Bundle the actual engine once at build time. Consumers need no bundler or network.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const { outputFiles } = await build({
  stdin: {
    contents: `import { mountPage } from "./src/page-view.ts";
      mountPage(document.querySelector("main"), JSON.parse(document.getElementById("rules").textContent));`,
    resolveDir: process.cwd(),
  },
  bundle: true, platform: "browser", target: "es2022", format: "iife", minify: true,
  write: false, legalComments: "none", supported: { "inline-script": false },
});
const read = file => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const assets = {
  runtime: outputFiles[0].text,
  scriptHash: createHash("sha256").update(outputFiles[0].text).digest("base64"),
  css: read("src/page.css"),
  license: read("NOTICE") + "\n" + read("LICENSE"),
};
writeFileSync("dist/page-assets.js", Object.entries(assets)
  .map(([name, text]) => "export const " + name + " = " + JSON.stringify(text) + ";\n").join(""));
