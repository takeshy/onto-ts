// Bundle the actual engine once at build time. Consumers need no bundler or network.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const { outputFiles } = await build({
  stdin: {
    contents: `export { mountPage } from "./src/page-view.ts";
      export { defineElement } from "./src/page-element.ts";`,
    resolveDir: process.cwd(),
  },
  bundle: true, platform: "browser", target: "es2022", format: "iife", globalName: "ontoPage", minify: true,
  write: false, legalComments: "none", supported: { "inline-script": false },
});
const read = file => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
// Share the bundle without putting anything on window, even when several scripts run.
const runtime = "(()=>{" + outputFiles[0].text + "return ontoPage})()";
const startHTML = '.mountPage(document.querySelector("main"), JSON.parse(document.getElementById("rules").textContent));';
const assets = {
  runtime, startHTML,
  scriptHash: createHash("sha256").update(runtime + startHTML).digest("base64"),
  css: read("src/page.css"),
  license: read("NOTICE") + "\n" + read("LICENSE"),
};
writeFileSync("dist/page-assets.js", Object.entries(assets)
  .map(([name, text]) => "export const " + name + " = " + JSON.stringify(text) + ";\n").join(""));
