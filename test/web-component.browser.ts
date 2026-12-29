// Run with npm run test:component. Uses a fresh Chromium profile and local files only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { define, generateWebComponent, hasValue, intersectionOf, unionOf, validateOntology,
  type GenerateWebComponentOptions } from "../src/index.ts";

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
  const assets = validateOntology(readFileSync("test/fixtures/shori-kubun.json", "utf8"), { draft: true });
  assert.ok(assets.ok);
  writeFileSync(join(dir, "pc.js"), generateWebComponent(assets.schema, {
    element: "onto-pc", concepts: ["ShogakuAsset", "IkkatsuOption", "ChushoTokureiOption"],
    lang: "ja", ruleVersion: "2.1", revisionDate: "2026-12-20",
  }));
  // Many alternatives come before the one change that works, and Shut owns the disjoint pair.
  const terms = Array.from({ length: 30 }, (_, i) => "T" + i);
  const many = define({ prefix: "https://example.org/many#" }, s => {
    s.vocabulary("Kinds", v => { for (const term of terms) v.term(term); });
    s.concept("Request", c => {
      c.property("kind", { vocabulary: "Kinds", multiple: false });
      c.property("signed", { type: "boolean", functional: true });
      c.property("open", { type: "boolean", functional: true });
    });
    s.concept("Allowed", c => {
      c.subClassOf("Request");
      c.equivalentTo(unionOf(intersectionOf(hasValue("kind", "T0"), hasValue("signed", true)), hasValue("open", true)));
    });
    s.concept("Shut", c => { c.subClassOf("Request"); c.disjointWith("Allowed"); });
  });
  writeFileSync(join(dir, "many.js"), generateWebComponent(many, { element: "onto-many", concept: "Allowed" }));
  const page = join(dir, "index.html");
  writeFileSync(page, `<!doctype html><meta charset="utf-8">
<style>input, button, select { display: none }</style>
<onto-shipping id="first"></onto-shipping><onto-shipping id="second"></onto-shipping>
<onto-policy id="policy"></onto-policy><onto-lines id="lines"></onto-lines><onto-many id="many"></onto-many>
<div id="late"></div><script src="pc.js"></script>
<script>
const first = document.getElementById("first"), second = document.getElementById("second");
const policy = document.getElementById("policy"), lines = document.getElementById("lines");
const events = [];
document.addEventListener("decision", e => events.push({ source: e.target, ...e.detail }));
first.value = {total: 5000};
</script>
<script src="shipping.js"></script><script src="purchase-policy.js"></script><script src="order-lines.js"></script><script src="many.js"></script>
<script>
function check(ok, label) { if (!ok) throw Error(label); }
try {
  check(events.length === 5 && events[0].status === "entailed" && events[1].status === "unknown", "upgrade");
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
  check(Object.keys(first.value).length === 0 && input.getAttribute("aria-invalid") === "true", "value while invalid");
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
  const field = name => policy.shadowRoot.querySelector('[name="' + name + '"]');
  policy.value = {personal: false, special: true, amount: 100};
  field("amount").focus();
  field("amount").value = "";
  field("amount").dispatchEvent(new Event("input"));
  check(events.at(-1).status === "decided" && !field("amount").closest("label").hidden, "retype a value");
  field("personal").focus();
  field("personal").dispatchEvent(new Event("input"));
  check(field("amount").closest("label").hidden, "hide after leaving");
  const many = document.getElementById("many");
  many.value = {kind: "T5", signed: false, open: false};
  many.shadowRoot.querySelector(".result button").click();
  check(many.shadowRoot.querySelector(".result li")?.textContent.startsWith("open"), "possible change");
  check(many.shadowRoot.querySelector(".tree").textContent.includes("Shut"), "disjoint concept");
  const pc = document.createElement("onto-pc");
  document.body.append(pc);
  const meta = pc.shadowRoot.querySelector(".metadata").textContent;
  check(meta.includes("2.1") && meta.includes("改定日") && meta.includes("2026-12-20"), "revision metadata");
  const decision = name => pc.shadowRoot.querySelector('[data-concept="' + name + '"]');
  pc.value = {acquisition_cost: 150000, short_life: false, lent_not_main: false};
  const reason = decision("IkkatsuOption").textContent;
  check(reason.includes("「リース資産か」が未回答です") && !reason.includes("lease_asset"), "label for missing answer");
  pc.value = {...pc.value, lease_asset: false};
  const partial = events.at(-1);
  check(partial.status === "multiple" && partial.results.map(r => r.status).join() === "refuted,entailed,unknown", "independent decisions");
  check(partial.results[1].missing.length === 0 && partial.results[2].missing.includes("owner/employees"), "individual questions");
  check(!decision("ChushoTokureiOption").textContent.includes("owner/"), "owner label");
  pc.value = {...pc.value, acquired_on: "2026-01-02", "owner/blue_return": true, "owner/employees": 20};
  const full = events.at(-1);
  check(full.missing.length === 0 && full.results.filter(r => r.status === "entailed").length === 2, "two matching options");
  check(decision("IkkatsuOption").textContent.includes("200,000") &&
    !decision("ChushoTokureiOption").textContent.includes("200,000"), "separate reasons for negated conditions");
  pc.reset();
  check(events.at(-1).results.every(r => r.status === "unknown"), "reset all judgements");
  const reported = [];
  window.addEventListener("error", e => { reported.push(e.message); e.preventDefault(); });
  const late = document.createElement("onto-shipping");
  const plain = Object.getPrototypeOf(late);
  Object.setPrototypeOf(late, HTMLElement.prototype);
  late.value = {total: "6000"};
  Object.setPrototypeOf(late, plain);
  const count = events.length;
  document.getElementById("late").append(late);
  check(events.length === count + 1 && events.at(-1).source === late && events.at(-1).status === "unknown", "invalid initial value");
  check(reported.length === 1, "initial error is reported");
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
