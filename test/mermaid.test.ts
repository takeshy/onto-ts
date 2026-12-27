import { strict as assert } from "node:assert";
import { it } from "node:test";
import { schemaFromJSON, schemaToMermaid, snapshotToMermaid } from "../src/index.ts";

const schema = schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/booking#",
  properties: { available: { type: "boolean", functional: true, label: "空きあり" } },
  concepts: {
    Shop: { properties: ["available"] },
    Open: { annotations: [{ kind: "pref_label", lang: "ja", text: "受付中" }],
      equivalentTo: [{ op: "hasValue", property: "available", value: true }] },
    Match: { label: "予約可能", equivalentTo: ["Open"] },
  },
});

it("shows definitions with language fallback, safe labels and optional focus", () => {
  const all = schemaToMermaid(schema, { lang: "ja-JP" });
  assert.match(all, /受付中/);
  assert.match(all, /空きあり = はい/);
  assert.match(all, /Shop/);
  assert.doesNotMatch(all, /classDef/);
  const focus = schemaToMermaid(schema, { concept: "Match", labels: { Open: '"]\nclick n1 "evil"<b>%%' } });
  assert.doesNotMatch(focus, /Shop|\nclick|<b>|%%/);
  assert.match(focus, /予約可能/);
  assert.throws(() => schemaToMermaid(schema, { concept: "Missing" }));
});

it("shows the actual three outcomes with accessible text and color", () => {
  const w = schema.newWorld();
  w.individual("yes", { type: "Shop" }).set("available", true);
  w.individual("no", { type: "Shop" }).set("available", false);
  w.individual("maybe", { type: "Shop" });
  const snap = w.reason();
  for (const [id, word, status] of [["yes", "成立", "entailed"], ["no", "不成立", "refuted"], ["maybe", "未確定", "unknown"]] as const) {
    const source = snapshotToMermaid(snap, id, { concept: "Match", lang: "ja" });
    assert.ok(source.includes('受付中 · ' + word + '"]:::' + status));
    assert.ok(source.includes('空きあり = はい · ' + word + '"]:::' + status));
  }
  assert.throws(() => snapshotToMermaid(snap, "other"));
});

it("shows a disjoint pair once from either focus, including the reason for refutation", () => {
  const pair = schemaFromJSON({
    format: "onto-schema/1", prefix: "https://example.org/pair#",
    concepts: { A: { disjointWith: ["B"] }, B: {}, Other: {} },
  });
  const w = pair.newWorld();
  w.individual("x", { type: "A" });
  const snap = w.reason();
  for (const concept of ["A", "B"]) {
    const focused = snapshotToMermaid(snap, "x", { concept, lang: "ja" });
    assert.match(focused, /A · 成立/);
    assert.match(focused, /B · 不成立/);
    assert.doesNotMatch(focused, /Other/);
    assert.equal(focused.match(/"排他"/g)?.length, 1);
  }
  assert.equal(schemaToMermaid(pair, { lang: "en" }).match(/"disjoint"/g)?.length, 1);
});
