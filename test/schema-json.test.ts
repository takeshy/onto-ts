import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  dataSomeValuesFrom,
  define,
  hasValue,
  lintSchema,
  SCHEMA_JSON_SCHEMA,
  SchemaJSONError,
  schemaFromJSON,
  schemaToJSON,
  schemaToJSONLD,
  schemaFromJSONLD,
  worldFromFacts,
  FactsJSONError,
  type FactNeed,
} from "../src/index.ts";
import * as demos from "./fixtures/demos.ts";

const taxJSON = readFileSync(new URL("./fixtures/shori-kubun.json", import.meta.url), "utf8");

function taxWorld() {
  const schema = schemaFromJSON(taxJSON);
  const world = worldFromFacts(schema, {
    individuals: {
      me: { types: ["Taxpayer"], values: { blue_return: true, employees: 1 } },
      pc: {
        types: ["Asset"],
        values: {
          acquisition_cost: 150000,
          acquired_on: "2026-06-01",
          lease_asset: false,
          lent_not_main: false,
          short_life: false,
          owner: "me",
        },
      },
      desk: { types: ["Asset"], values: { acquisition_cost: 150000 } },
    },
  });
  return { schema, world };
}

function issuesOf(fn: () => unknown): readonly { path: string; message: string }[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof SchemaJSONError) return error.issues;
    throw error;
  }
  assert.fail("SchemaJSONError が投げられませんでした");
}

describe("schema JSON", () => {
  it("round-trips every demo schema with the same fingerprint", () => {
    for (const value of Object.values(demos)) {
      if (typeof value === "function") continue;
      const json = schemaToJSON(value);
      const back = schemaFromJSON(JSON.stringify(json));
      assert.equal(back.fingerprint, value.fingerprint);
      assert.deepEqual(schemaToJSON(back), json);
      assert.deepEqual(schemaToJSON(schemaFromJSONLD(schemaToJSONLD(value))), json);
    }
  });

  it("round-trips vocabularies, annotations, sources and data ranges", () => {
    const schema = define({ prefix: "https://example.org/rt#" }, (s) => {
      s.title("Round trip");
      s.source("law-1", { title: "第1条", resource: "/sources/law-1.md", revision: "r1" });
      s.vocabulary("origins", (v) => {
        v.title("Origins");
        v.term("africa", { code: "AF" }, (t) => t.prefLabel("アフリカ", { lang: "ja" }));
        v.term("ethiopia", { code: "ET" }, (t) => {
          t.prefLabel("エチオピア");
          t.broader("africa");
        });
        v.term("abyssinia", { deprecated: true, replacedBy: "ethiopia" });
      });
      s.concept("Bean", (c) => {
        c.prefLabel("豆");
        c.altLabel("bean", { lang: "en" });
        c.property("origin", { vocabulary: "origins" });
        c.property("roasted_on", { type: "date", functional: true, label: "焙煎日", sources: ["law-1"] });
      });
      s.concept("African", (c) => {
        c.subClassOf("Bean", { sources: ["law-1"] });
        c.equivalentTo(hasValue("origin", "africa", { includeNarrower: true }), { sources: ["law-1"] });
        c.disjointWith("Fresh", { sources: ["law-1"] });
      });
      s.concept("Fresh", (c) => {
        c.cites("law-1");
        c.equivalentTo(dataSomeValuesFrom("roasted_on", { gte: "2026-01-01" }));
      });
    });
    const json = schemaToJSON(schema);
    const back = schemaFromJSON(json);
    assert.equal(back.fingerprint, schema.fingerprint);
    assert.deepEqual(schemaToJSON(back), json);
    assert.equal(back.sources.get("law-1")?.revision, "r1");
    assert.equal(back.property("roasted_on").label, "焙煎日");
    assert.equal(back.vocabulary("origins").get("abyssinia").replacement?.name, "ethiopia");
    assert.deepEqual(schemaToJSON(schemaFromJSONLD(schemaToJSONLD(schema))), json);
  });

  it("reports every problem with its location", () => {
    const issues = issuesOf(() =>
      schemaFromJSON({
        format: "onto-schema/1",
        prefix: "https://example.org/x#",
        properties: { cost: { type: "integer", functionl: true } },
        concepts: {
          Cheap: {
            equivalentTo: [
              { op: "dataSome", property: "cost", range: { lt: "100" } },
              { op: "smaller", property: "cost" },
            ],
            sources: ["missing"],
          },
          Bad: { subClassOf: [{ op: "some", property: "cost" }] },
        },
      }),
    );
    const paths = issues.map((i) => i.path);
    assert.ok(paths.includes("$.properties.cost.functionl"), paths.join("\n"));
    assert.ok(paths.includes("$.concepts.Cheap.equivalentTo[0]"), paths.join("\n"));
    assert.ok(paths.includes("$.concepts.Cheap.equivalentTo[1].op"), paths.join("\n"));
    assert.ok(paths.includes("$.concepts.Bad.subClassOf[0].isA"), paths.join("\n"));
  });

  it("reports cross references that only the whole schema can check", () => {
    const issues = issuesOf(() =>
      schemaFromJSON({
        format: "onto-schema/1",
        prefix: "https://example.org/x#",
        concepts: { A: { subClassOf: ["Missing"], sources: ["nowhere"] } },
      }),
    );
    assert.equal(issues[0]!.path, "$");
    assert.match(issues[0]!.message, /Missing|nowhere/);
  });

  it("publishes a JSON Schema that names every axiom operator", () => {
    const text = JSON.stringify(SCHEMA_JSON_SCHEMA);
    for (const op of ["some", "all", "hasValue", "union", "intersection", "not", "min", "max", "exact", "dataSome", "dataAll", "dataMin", "dataMax", "dataExact"]) {
      assert.ok(text.includes(`"${op}"`), op);
    }
    assert.equal(SCHEMA_JSON_SCHEMA.properties.format.const, "onto-schema/1");
  });
});

describe("tax rules from JSON", () => {
  it("classifies with integer, date and boolean conditions", () => {
    const { world } = taxWorld();
    const s = world.reason();
    assert.equal(s.status("pc", "ShogakuAsset"), "refuted");
    assert.equal(s.status("pc", "IkkatsuOption"), "entailed");
    assert.equal(s.status("pc", "ChushoTokureiOption"), "entailed");
    world.get("pc").retractValue("acquired_on", "2026-06-01").set("acquired_on", "2029-04-01");
    assert.equal(world.reason().status("pc", "ChushoTokureiOption"), "refuted");
  });

  it("rejects malformed dates in facts and in ranges", () => {
    const schema = schemaFromJSON(taxJSON);
    assert.throws(() => worldFromFacts(schema, { individuals: { a: { values: { acquired_on: "2026-02-30" } } } }), FactsJSONError);
    assert.throws(() => dataSomeValuesFrom("acquired_on", { gte: "2026/01/01" }), /YYYY-MM-DD/);
    assert.throws(() => dataSomeValuesFrom("acquired_on", { gte: "2026-01-01", lt: 5 }), /integer bounds|date bounds/);
  });

  it("cites the provisions behind a judgement", () => {
    const { world } = taxWorld();
    const report = world.reason().report("pc", { concepts: ["ChushoTokureiOption"] });
    const entry = report.concepts[0]!;
    assert.equal(entry.status, "entailed");
    const ids = entry.citations.map((c) => c.id);
    assert.ok(ids.includes("sochi-28-2"));
    const cited = entry.citations.find((c) => c.id === "sochi-28-2")!;
    assert.equal(cited.resource, "/sources/sochiho-28-2.md");
    assert.ok(cited.via.includes(":SmallBlueBusiness"));
    assert.ok(entry.evidence);
    assert.deepEqual(report.values.acquired_on, ["2026-06-01"]);
    assert.doesNotThrow(() => JSON.stringify(report));
  });

  it("lists the facts that would decide an unknown judgement", () => {
    const { world } = taxWorld();
    const s = world.reason();
    assert.equal(s.status("desk", "ChushoTokureiOption"), "unknown");
    const needs = s.missingFacts("desk", "ChushoTokureiOption");
    const flat: FactNeed[] = [];
    const visit = (n: FactNeed): void => {
      flat.push(n);
      n.needs?.forEach(visit);
      n.options?.forEach((o) => o.forEach(visit));
    };
    needs.forEach(visit);
    const props = new Set(flat.map((n) => n.property).filter(Boolean));
    for (const p of ["lease_asset", "lent_not_main", "acquired_on", "owner"]) assert.ok(props.has(p), p);
    assert.ok(!props.has("acquisition_cost"), "既に分かっている条件は挙げない");
    const date = flat.find((n) => n.property === "acquired_on")!;
    assert.equal(date.kind, "value");
    assert.equal(date.propertyType, "date");
    assert.equal(date.propertyLabel, "取得日");
    assert.deepEqual(date.rule, { op: "dataSome", property: "acquired_on", range: { gte: "2006-04-01", lte: "2029-03-31" } });
    assert.equal(new Set(needs.map((n) => JSON.stringify(n))).size, needs.length, "重複しない");
    assert.deepEqual(s.missingFacts("pc", "ChushoTokureiOption"), []);
  });

  it("asks to assert a primitive concept and offers defined subconcepts", () => {
    const { world } = taxWorld();
    world.individual("x");
    const needs = world.reason().missingFacts("x", "Asset");
    assert.equal(needs[0]!.kind, "assert");
    assert.equal(needs[0]!.concept, "Asset");
  });

  it("lints the sample bundle clean and flags uncited or impossible rules", () => {
    assert.deepEqual(lintSchema(schemaFromJSON(taxJSON)), []);
    const schema = schemaFromJSON({
      format: "onto-schema/1",
      prefix: "https://example.org/lint#",
      sources: { a: { title: "A" }, unused: { title: "U" } },
      properties: { n: { type: "integer" }, spare: { type: "string" } },
      concepts: {
        Cited: { equivalentTo: [{ op: "dataSome", property: "n", range: { gte: 1 }, sources: ["a"] }] },
        Uncited: { equivalentTo: [{ op: "dataAll", property: "n", range: { lt: 0 } }] },
        Impossible: {
          subClassOf: [
            { op: "dataAll", property: "n", range: { lt: 0 }, sources: ["a"] },
            { op: "dataSome", property: "n", range: { gt: 5 }, sources: ["a"] },
          ],
        },
      },
    });
    const codes = lintSchema(schema).map((i) => `${i.code}:${i.path}`);
    assert.ok(codes.includes("uncited_rule:$.concepts.Uncited.equivalentTo[0]"), codes.join("\n"));
    assert.ok(codes.includes("unused_source:$.sources.unused"), codes.join("\n"));
    assert.ok(codes.includes("unused_property:$.properties.spare"), codes.join("\n"));
    assert.ok(codes.includes("data_all_needs_functional:$.properties.n"), codes.join("\n"));
    assert.ok(codes.includes("unsatisfiable_concept:$.concepts.Impossible"), codes.join("\n"));
  });

  it("reports fact errors with their location", () => {
    const schema = schemaFromJSON(taxJSON);
    try {
      worldFromFacts(schema, {
        individuals: { a: { types: ["Nope"], values: { acquisition_cost: "高い" }, extra: 1 } },
      });
      assert.fail("throws");
    } catch (error) {
      assert.ok(error instanceof FactsJSONError);
      const paths = error.issues.map((i) => i.path);
      assert.ok(paths.includes("$.individuals.a.types[0]"), paths.join("\n"));
      assert.ok(paths.includes("$.individuals.a.values.acquisition_cost"), paths.join("\n"));
      assert.ok(paths.includes("$.individuals.a.extra"), paths.join("\n"));
    }
  });
});

describe("OKF entry points", () => {
  it("embeds an ontology in a Markdown document and reads it back", async () => {
    const { ontologyDocument, extractOntologyJSON, validateOntology } = await import("../src/index.ts");
    const json = JSON.parse(taxJSON);
    const md = ontologyDocument(json, { description: "処理区分の判定規則" });
    assert.match(md, /^---\ntype: Ontology\n/);
    assert.match(md, /```jsonld/);
    assert.ok(JSON.parse(extractOntologyJSON(md)!)["@graph"]);
    const result = validateOntology(md);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.lint, []);
      assert.ok(result.summary.properties.some((p) => p.name === "acquired_on" && p.type === "date"));
    }
    const bad = validateOntology("# no ontology here");
    assert.equal(bad.ok, false);
  });

  it("evaluates facts without throwing", async () => {
    const { evaluateFacts } = await import("../src/index.ts");
    const schema = schemaFromJSON(taxJSON);
    const ok = evaluateFacts(schema, {
      individuals: { pc: { types: ["Asset"], values: { acquisition_cost: 50000, lease_asset: false, lent_not_main: false } } },
    }, { concepts: ["ShogakuAsset"], evidence: false });
    assert.equal(ok.status, "ok");
    if (ok.status === "ok") assert.equal(ok.individuals[0]!.concepts[0]!.status, "entailed");

    const invalid = evaluateFacts(schema, { individuals: { pc: { values: { acquisition_cost: "x" } } } });
    assert.equal(invalid.status, "invalid_facts");

    const inconsistent = evaluateFacts(schema, {
      individuals: { pc: { types: ["ShogakuAsset"], values: { acquisition_cost: 500000, short_life: false, lease_asset: false, lent_not_main: false } } },
    });
    assert.equal(inconsistent.status, "inconsistent");
    if (inconsistent.status === "inconsistent") {
      assert.ok(inconsistent.conflicts[0]!.citations.some((c) => c.id === "shorei-138"));
    }
  });
});
