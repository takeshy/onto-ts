import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { it } from "node:test";
import ts from "typescript";
import {
  FactDiff, FactsJSONError, StaleWorldError, answerQuestion, evaluateOntologySuite, extractOntologyTests,
  factsJSONSchema, generateBoundaryTests, generateTypes, ontologyDocument, replayAudit,
  schemaFromJSON, schemaTimeline, updateOntologyDocument, validateOntology, worldFromFacts,
} from "../src/index.ts";
import { editorServer } from "../packages/studio/src/node/editor.ts";

const shop = (gte = 5000) => schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/shop#", version: "v" + gte,
  sources: { offer: { title: "Shipping terms" } },
  properties: {
    total: { type: "integer", functional: true, label: "金額" },
    date: { type: "date", functional: true }, items: { multiple: true }, prices: { type: "integer", multiple: true },
  },
  concepts: {
    Free: { equivalentTo: [{ op: "dataSome", property: "total", range: { gte } }], sources: ["offer"] },
    Extra: { equivalentTo: [{ op: "dataSome", property: "total", range: { gt: 9000 } }] },
    Early: { equivalentTo: [{ op: "dataSome", property: "date", range: { lt: "2024-03-01" } }] },
    Other: {},
  },
});
const schema = shop();
const facts = {
  sources: { bill: { name: "請求書", url: "https://example.org/bill" } },
  individuals: {
    order: { values: { total: 4200 }, valueSources: { total: ["bill"] } },
    exact: { values: { total: 5000 }, valueSources: { total: ["bill"] } },
    pending: {},
  },
};
const first = { ...facts, expected: { order: { Free: "refuted" }, pending: { Free: "unknown" } } } as const;
const second = { individuals: { order: { values: { total: 5000 } } }, expected: { order: { Free: "entailed" } } } as const;
const note = ontologyDocument(schema, { facts: [first, second], body: "Keep me\n\n```json\n{\"unrelated\":true}\n```" });

it("executes independent blocks in order, including malformed and failing later cases", () => {
  const result = evaluateOntologySuite(schema, note, { coverage: true });
  assert.equal(result.passed, 3);
  assert.deepEqual(result.checks.map(c => c.caseNumber), [1, 1, 2]);
  assert.deepEqual(result.coverage?.ruleOutcomes["Free[0]"], ["refuted", "unknown", "entailed"]);
  assert.equal(result.coverage?.concepts.covered, 1);
  assert.equal(result.coverage?.rules.covered, 1);
  assert.equal(result.coverage?.outcomes.unknown.covered, 1);
  assert.ok(result.coverage?.rules.untested.includes("Early[0]"));
  const broken = note.replace('"entailed"', '"refuted"') + '\n```json\n{"individuals":\n```\n';
  const failed = evaluateOntologySuite(schema, broken);
  assert.equal(failed.failed, 2);
  assert.equal(failed.errors[0]?.caseNumber, 3);
  assert.equal(evaluateOntologySuite(schema, [facts]).errors[0]?.code, "no_expectations");
  assert.equal(evaluateOntologySuite(schema, [first, second]).failed, 0);
});

it("preserves prose, unrelated examples and CRLF through Markdown editing", () => {
  const input = note.replaceAll("\n", "\r\n");
  const doc = updateOntologyDocument(input, shop(4000), [second]);
  assert.ok(doc.includes("Keep me\r\n\r\n```json\r\n{\"unrelated\":true}"));
  assert.doesNotMatch(doc, /(?<!\r)\n/);
  assert.equal(extractOntologyTests(doc).length, 1);
  const appended = updateOntologyDocument(doc, schema, [first, second]);
  const read = validateOntology(appended);
  assert.ok(read.ok);
  assert.equal(evaluateOntologySuite(read.schema, appended).passed, 3);
});

it("proposes adjacent integer values and real calendar days, without copying an old citation", () => {
  const generated = generateBoundaryTests(schema, { concept: "Free", individual: "order", facts });
  assert.deepEqual(generated.map(t => t.individuals.order?.values?.total), [4999, 5000, 5001]);
  assert.equal(generated[0]?.individuals.order?.valueSources?.total, undefined);
  assert.deepEqual(generated.map(t => t.expected?.order?.Free), ["refuted", "entailed", "entailed"]);
  const dates = generateBoundaryTests(schema, { concept: "Early" });
  assert.deepEqual(dates.map(t => t.individuals.example?.values?.date), ["2024-02-29", "2024-03-01", "2024-03-02"]);
  assert.equal(evaluateOntologySuite(schema, JSON.stringify(dates)).passed, 3);
});

it("distinguishes rule citations from evidence on facts and replays serialized decisions", () => {
  const snap = worldFromFacts(schema, facts).reason();
  const record = snap.audit({ at: "2026-01-01", individuals: ["exact", "order"], concepts: ["Free"] });
  for (const report of record.reports) {
    const decision = report.concepts[0]!;
    assert.equal(decision.citations[0]?.id, "offer");
    assert.equal(decision.factSources?.[0]?.name, "請求書");
    assert.equal(decision.factSources?.[0]?.url, facts.sources.bill.url);
  }
  const saved = JSON.parse(JSON.stringify(record));
  assert.equal(replayAudit(schema, saved).matched, true);
  saved.reports[0].concepts[0].status = "unknown";
  assert.equal(replayAudit(schema, saved).matched, false);
  assert.throws(() => replayAudit(shop(4000), saved), /original/);
  assert.throws(() => worldFromFacts(schema, { individuals: facts.individuals }), FactsJSONError);
  assert.throws(() => worldFromFacts(schema, { ...facts, individuals: { order: { valueSources: { total: ["bill"] } } } }), FactsJSONError);
  assert.ok(factsJSONSchema(schema).properties.individuals.additionalProperties.properties.typeSources);
});

it("validates additions before mutation and preserves record references when merging input", () => {
  const target = schema.newWorld();
  const rec = target.individual("order").set("total", 100);
  const before = target.clone();
  assert.throws(() => worldFromFacts(schema, { individuals: facts.individuals }, target), FactsJSONError);
  assert.ok(target.sameFacts(before));
  assert.equal(worldFromFacts(schema, facts, target), target);
  assert.equal(target.get("order"), rec);
  assert.equal(rec.get("total"), 4200);
  const changing = target.clone();
  changing.get("order").set("total", 4200, { source: "note" });
  const diff = target.factDiff(changing);
  assert.deepEqual(diff.changedIds, ["order"]);
  const raw = JSON.parse(JSON.stringify(diff.toJSON({ compact: true })));
  assert.ok(FactDiff.fromJSON(schema, raw, { base: target }).afterWorld.sameFacts(changing));
});

it("ranks shared inputs, supports skipping and leaves the original snapshot intact", () => {
  const snap = worldFromFacts(schema, facts).reason();
  const opts = { concepts: ["Early", "Free", "Extra"], lang: "ja" };
  const q = snap.nextQuestion("pending", opts)!;
  assert.equal(q.property, "total");
  assert.equal(q.affectedConcepts, 2);
  assert.equal(q.rules.length, 2);
  assert.match(q.question, /金額/);
  assert.equal(snap.nextQuestion("pending", { ...opts, skip: [q] })?.property, "date");
  const next = answerQuestion(snap, q, 6000, "bill");
  assert.equal(next.status("pending", "Free"), "entailed");
  assert.equal(next.status("pending", "Extra"), "refuted");
  assert.equal(next.nextQuestion("pending", { concepts: ["Free", "Extra"] }), null);
  assert.equal(next.report("pending", opts).concepts[1]?.factSources?.[0]?.id, "bill");
  assert.equal(snap.status("pending", "Free"), "unknown");
  const member = snap.nextQuestion("pending", { concepts: ["Other"] })!;
  assert.equal(answerQuestion(snap, member, false).status("pending", "Other"), "refuted");
});

it("follows an existing owner and appends to multi-valued answers", () => {
  const nested = schemaFromJSON({
    format: "onto-schema/1", prefix: "https://example.org/nested#",
    properties: { owner: { functional: true }, flags: { type: "string", multiple: true } },
    concepts: {
      Ready: { equivalentTo: [{ op: "some", property: "owner", isA: "Member" }] },
      Member: { equivalentTo: [{ op: "hasValue", property: "flags", value: "active" }] },
    },
  });
  const start = worldFromFacts(nested, { individuals: {
    cart: { values: { owner: "user" } }, user: { values: { flags: ["other"] } },
  } }).reason();
  const q = start.nextQuestion("cart", { concepts: ["Ready"] })!;
  assert.equal(q.individual, "user");
  assert.deepEqual(q.path, ["owner", "flags"]);
  const next = answerQuestion(start, q, "active");
  assert.equal(next.status("cart", "Ready"), "entailed");
  assert.deepEqual(next.propertyValues("user", "flags"), ["other", "active"]);
  assert.equal(next.nextQuestion("cart", { concepts: ["Ready"] }), null);
});

it("selects effective rules at the boundary, reports affected decisions and rejects overlaps", () => {
  const next = shop(4000);
  const timeline = schemaTimeline().register(next, { validFrom: "2026-01-01" })
    .register(schema, { validFrom: "2025-01-01" });
  assert.equal(timeline.versions[0]?.validUntil, "2026-01-01T00:00:00.000Z");
  assert.equal(timeline.schemaAt("2025-12-31"), schema);
  assert.equal(timeline.evaluate(facts, { at: "2026-01-01" }).version, next.version);
  const result = timeline.diff(facts, { from: "2025-12-31", to: "2026-01-01" });
  assert.deepEqual(result.diff?.changedDecisionIds, ["order"]);
  assert.deepEqual(result.diff?.get("exact")?.changedEvidence, ["Free"]);
  assert.ok(replayAudit(next, timeline.audit(facts, { at: "2026-01-02" })).matched);
  assert.throws(() => timeline.schemaAt("2024-12-01"), RangeError);
  assert.throws(() => timeline.schemaAt("2026-02-30"), RangeError);
  assert.throws(() => timeline.register(shop(), { validFrom: "2025-09-01", validUntil: "2026-03-01" }), RangeError);
  assert.equal(timeline.versions.length, 2);
  const limited = schemaTimeline().register(schema, { validFrom: "2026-01-01", validUntil: "2026-05-01" });
  assert.throws(() => limited.schemaAt("2026-05-01"), RangeError);
});

it("keeps incomplete totals unknown, traces contributors and counts sameAs only once", () => {
  const world = worldFromFacts(schema, facts);
  const cart = world.individual("cart").set("items", ["order", "exact", "alias"]);
  world.individual("alias");
  world.assertSame("alias", "exact");
  const opts = { op: "sum", via: "items", property: "total", range: { gte: 9200 } } as const;
  assert.equal(world.reason().aggregate("cart", opts).status, "unknown");
  cart.closeProperty("items");
  const snap = world.reason();
  const total = snap.aggregate("cart", opts);
  assert.equal(total.value, 9200);
  assert.equal(total.status, "entailed");
  assert.equal(total.inputs.length, 2);
  assert.deepEqual(total.inputs[0]?.sources, ["bill"]);
  assert.equal(snap.aggregate("cart", { ...opts, op: "min" }).value, 4200);
  assert.equal(snap.aggregate("cart", { ...opts, op: "max" }).value, 5000);
  assert.equal(snap.aggregate("cart", { ...opts, op: "average" }).value, 4600);
  assert.equal(snap.aggregate("cart", { ...opts, range: { gt: 9200 } }).status, "refuted");
  cart.set("items", ["pending"]);
  assert.equal(world.reason().aggregate("cart", { ...opts, complete: true }).value, null);
  cart.set("items", []);
  assert.equal(world.reason().aggregate("cart", opts).value, 0);
  assert.equal(world.reason().aggregate("cart", { ...opts, op: "min" }).status, "unknown");
  cart.set("prices", [3, 4]);
  assert.equal(world.reason().aggregate("cart", { property: "prices", op: "average", complete: true }).value, 3.5);
  assert.throws(() => snap.aggregate("cart", { ...opts, property: "date" }), TypeError);
});

it("stores a single change in a large world without embedding either world", () => {
  const base = schema.newWorld();
  for (let i = 0; i < 1000; i++) base.individual("order" + i).set("total", 4200);
  const after = base.clone();
  after.get("order0").set("total", 5000);
  const diff = new FactDiff(base, after);
  const compact = JSON.stringify(diff.toJSON({ compact: true }));
  assert.ok(compact.length < 600);
  assert.ok(!compact.includes("order999"));
  const raw = JSON.parse(compact);
  assert.equal(raw.changes.length, 1);
  assert.ok(FactDiff.fromJSON(schema, raw, { base }).afterWorld.sameFacts(after));
  assert.throws(() => FactDiff.fromJSON(schema, raw, { base: after }), StaleWorldError);
  const shorter = base.clone();
  shorter.removeIndividual("order0");
  const deletion = JSON.parse(JSON.stringify(base.factDiff(shorter).toJSON({ compact: true })));
  assert.ok(deletion.changes.length <= 3);
  assert.ok(FactDiff.fromJSON(schema, deletion, { base }).afterWorld.sameFacts(shorter));
  raw.changes[0][1] = 1;
  assert.throws(() => FactDiff.fromJSON(schema, raw, { base }), /does not match/);
});

it("round-trips explicit nulls, negative assertions, source slots, closures and legacy diffs", () => {
  const base = worldFromFacts(schema, facts);
  const after = worldFromFacts(schema, { sources: facts.sources, individuals: {
    pending: { types: ["Other"], typeSources: { Other: ["bill"] }, closed: ["items"], closedSources: { items: ["bill"] } },
    order: { notTypes: ["Other"], notTypeSources: { Other: ["bill"] }, notValues: { total: 50 }, notValueSources: { total: ["bill"] } },
    extra: {},
  }, same: [["pending", "extra"]], different: [["order", "extra"]] });
  after.get("pending").set("date", null);
  const diff = new FactDiff(base, after);
  const full = JSON.parse(JSON.stringify(diff));
  const legacy = { ...full, format: "onto/fact-diff/2", beforeSignature: base.factsSignature() };
  for (const raw of [full, legacy, JSON.parse(JSON.stringify(diff.toJSON({ compact: true })))]) {
    const rebuilt = FactDiff.fromJSON(schema, raw, { base });
    assert.ok(rebuilt.afterWorld.sameFacts(after));
    assert.deepEqual([...rebuilt.afterWorld.recordMap.keys()], [...after.recordMap.keys()]);
    const copy = base.clone();
    rebuilt.applyTo(copy);
    rebuilt.reverse().applyTo(copy);
    assert.ok(copy.sameFacts(base));
  }
});

it("compiles generated facts, rejecting invalid fields, values and concepts", () => {
  const source = generateTypes(schema, { concept: "Free" }) + `
    const good: Facts = { individuals: { order: { values: { total: 123 } } } };
    // @ts-expect-error date is outside this concept
    const badField: Values = { date: "2025-01-01" };
    // @ts-expect-error total must be numeric
    const badType: Values = { total: "123" };
    // @ts-expect-error unknown concept
    const badConcept: ConceptName = "Unknown";
  `;
  const config = { strict: true, noEmit: true, types: [], skipLibCheck: true };
  const host = ts.createCompilerHost(config);
  const originalRead = host.readFile;
  host.readFile = file => file === "generated.ts" ? source : originalRead(file);
  const program = ts.createProgram(["generated.ts"], config, host);
  assert.deepEqual(ts.getPreEmitDiagnostics(program).map(d => d.messageText), []);
});

it("serves only local editor assets and the example, without a write endpoint", async () => {
  const server = editorServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const url = "http://127.0.0.1:" + address.port;
    const page = await fetch(url);
    const html = await page.text();
    assert.match(html, /onto-ts Studio/);
    const nonce = /type="importmap" nonce="([^"]+)"/.exec(html)?.[1];
    assert.ok(nonce && page.headers.get("content-security-policy")?.includes("'nonce-" + nonce + "'"));
    assert.match(html, /"onto-ts-core":"\/core\/index.js"/);
    assert.equal((await fetch(url + "/core/index.js")).status, 200);
    assert.equal((await fetch(url + "/core/integration.js")).status, 200);
    assert.equal((await fetch(url + "/core/node/editor.js")).status, 404);
    assert.match(await (await fetch(url + "/start.js")).text(), /mountStudio\(/);
    const app = await (await fetch(url + "/app.js")).text();
    assert.match(app, /createSuiteRunner\(/);
    assert.match(app, /openDecision\(/);
    assert.equal((await fetch(url + "/examples/shipping.md")).status, 200);
    assert.equal((await fetch(url + "/package.json")).status, 404);
    assert.equal((await fetch(url + "/dist/node/cli.js")).status, 404);
    assert.equal((await fetch(url, { method: "POST" })).status, 404);
  } finally {
    server.close();
  }
});

it("ignores the order in which fact citations were recorded", () => {
  const cited = (valueFirst: boolean) => {
    const world = schema.newWorld();
    world.source("bill", { name: "請求書", url: null });
    const rec = world.individual("order");
    const type = () => rec.assertType("Other", { source: "bill" });
    const value = () => rec.set("total", 5000, { source: "bill" });
    if (valueFirst) { value(); type(); } else { type(); value(); }
    return world;
  };
  assert.deepEqual(new FactDiff(cited(true), cited(false)).changedIds, []);
});

it("rejects offset-less date-times, which Date.parse reads as local time", () => {
  const timeline = schemaTimeline().register(schema, { validFrom: "2025-01-01" });
  assert.throws(() => timeline.schemaAt("2025-04-01T08:00"), RangeError);
  assert.equal(timeline.schemaAt("2025-04-01T08:00:00+09:00"), schema);
  assert.equal(timeline.schemaAt("2025-04-01T08:00Z"), schema);
});
