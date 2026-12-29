// Run with npm run test:component. Uses a fresh Chromium profile and local files only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { generateWebComponent, validateOntology, type GenerateWebComponentOptions } from "../src/index.ts";

const dir = mkdtempSync(join(tmpdir(), "onto-component-browser-"));
function component(name: string, options: GenerateWebComponentOptions) {
  const checked = validateOntology(readFileSync("examples/" + name + ".md", "utf8"));
  assert.ok(checked.ok);
  writeFileSync(join(dir, name + ".js"), generateWebComponent(checked.schema, options));
}
try {
  component("shipping", { element: "onto-shipping", title: "</script><img src=x>" });
  component("purchase-policy", { element: "onto-policy", table: JSON.parse(readFileSync("examples/purchase-table.json", "utf8")) });
  component("order-lines", { element: "onto-lines", concept: "Pair" });
  const page = join(dir, "index.html");
  writeFileSync(page, `<!doctype html><meta charset="utf-8">
<style>input, button, select { display: none }</style>
<onto-shipping id="first"></onto-shipping><onto-shipping id="second"></onto-shipping>
<onto-policy id="policy"></onto-policy><onto-lines id="lines"></onto-lines>
<script>
const first = document.getElementById("first"), second = document.getElementById("second");
const policy = document.getElementById("policy"), lines = document.getElementById("lines");
const events = [];
document.addEventListener("decision", e => events.push({ source: e.target, ...e.detail }));
first.value = {total: 5000};
</script>
<script src="shipping.js"></script><script src="purchase-policy.js"></script><script src="order-lines.js"></script>
<script>
function check(ok, label) { if (!ok) throw Error(label); }
try {
  check(events.length === 4 && events[0].status === "entailed" && events[1].status === "unknown", "upgrade");
  const root = first.shadowRoot;
  check(!root.querySelector("header, footer, .print, img") && root.querySelector("input").offsetWidth > 0, "isolation");
  first.value = {total: 0};
  check(events.at(-1).source === first && events.at(-1).status === "refuted" && first.value.total === 0, "zero");
  check(second.value.total === undefined, "independent instances");
  let rejected = false;
  try { first.value = {total: "6000"}; } catch { rejected = true; }
  check(rejected && first.value.total === 0, "atomic assignment");
  first.remove();
  document.body.append(first);
  check(first.value.total === 0 && first.shadowRoot === root, "reconnect");
  const input = root.querySelector("input");
  input.value = "1.5";
  input.dispatchEvent(new Event("input"));
  check(events.at(-1).status === "invalid", "invalid edit");
  first.reset();
  check(events.at(-1).missing.includes("total") && Object.keys(first.value).length === 0, "reset");
  policy.value = {special: true};
  check(events.at(-1).pending.includes("Personal") && events.at(-1).missing.join() === "personal", "pending");
  policy.value = {special: true, personal: false};
  check(events.at(-1).outcome === "manager" && events.at(-1).selected.join() === "Special", "selected");
  check(policy.value.personal === false && policy.shadowRoot.querySelector("[data-state=selected]"), "false");
  policy.value = {personal: true};
  check(events.at(-1).status === "notApplicable" && !("special" in policy.value), "replace and exclude");
  lines.value = {"lines/quantity": 1, "lines[1]/quantity": 2, "@closed/lines": true};
  check(events.at(-1).status === "entailed" && lines.value["lines[1]/quantity"] === 2, "repeated rows");
  lines.reset();
  check(!lines.shadowRoot.querySelector('[name="lines[1]/quantity"]'), "reset rows");
  document.body.textContent = "passed";
} catch (error) { document.body.textContent = error.stack; }
</script>`);
  const html = execFileSync(process.env.CHROMIUM_PATH || "chromium", ["--headless", "--disable-background-networking",
    "--user-data-dir=" + join(dir, "profile"), "--dump-dom", pathToFileURL(page).href],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000 });
  assert.match(html, /<body>passed\s*<\/body>/);
  console.log("Web Component browser checks passed");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
