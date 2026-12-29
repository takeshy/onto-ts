import { copyFileSync, cpSync, readFileSync, writeFileSync } from "node:fs";

const dist = new URL("../dist/", import.meta.url);
copyFileSync(new URL("../../../examples/shipping.md", import.meta.url), new URL("shipping.md", dist));

// Ship the standalone browser module so Studio also renders replies offline.
copyFileSync(new URL(import.meta.resolve("markdown-it/browser")), new URL("markdown-it.js", dist));
copyFileSync(new URL("LICENSE", import.meta.resolve("markdown-it/package.json")), new URL("markdown-it.LICENSE", dist));
const pdf = import.meta.resolve("unpdf/pdfjs");
copyFileSync(new URL(pdf), new URL("pdfjs.js", dist));
copyFileSync(new URL("../LICENSE", pdf), new URL("unpdf.LICENSE", dist));
cpSync(new URL("licenses/", pdf), new URL("pdfjs-licenses/", dist), { recursive: true });
const skill = ["SKILL.md", "references/modeling.md", "references/web.md"].map(name =>
  readFileSync(new URL("../../../skills/onto-ts/" + name, import.meta.url), "utf8")).join("\n\n");
writeFileSync(new URL("onto-skill.js", dist), "export default " + JSON.stringify(skill) + ";\n");
