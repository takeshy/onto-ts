import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  ExactCardinality,
  InconsistencyError,
  MaxCardinality,
  MinCardinality,
  SomeValuesFrom,
  type Schema,
  type Snapshot,
  type World,
} from "../src/index.ts";
import { IDS, KNOWN_GAPS } from "./w3c/manifest.ts";
import { WorldBuilder, type Row, type Term } from "./w3c/world-builder.ts";

// W3C OWL 2 Conformance から選んだ 98 件の回帰テスト。Ruby 版 test/w3c_test.rb の移植。
interface Case {
  readonly creator: string;
  readonly premise: readonly Row[];
  readonly expected: "ConsistencyTest" | "InconsistencyTest" | { readonly notEntailed: Row } | readonly Row[];
}

const cases = JSON.parse(
  readFileSync(new URL("./w3c/cases.json", import.meta.url), "utf8"),
) as Record<string, Case>;

const concept = WorldBuilder.conceptName;
const values = (snap: Snapshot, id: string, prop: string): readonly unknown[] =>
  snap.hasRecord(id) ? snap.propertyValues(id, prop) : [];

function transitivityProbe(world: World, prop: string): readonly unknown[] {
  world.individual("probe_start").set(prop, ["probe_middle"]);
  world.individual("probe_middle").set(prop, ["probe_end"]);
  world.individual("probe_end");
  const targets = values(world.reason(), "probe_start", prop);
  assert.ok(targets.includes("probe_middle"));
  return targets;
}

function assertNonEntailment(world: World, query: Row): void {
  const [subject, predicate, object, filler] = query as [string, string, Term, string | undefined];
  if (predicate === "owl:sameAs") {
    const snap = world.reason();
    assert.equal(snap.sameAs(subject, object as string), false);
    assert.equal(snap.differentFrom(subject, object as string), false);
    return;
  }
  if (predicate === "rdf:type" && object === "owl:TransitiveProperty") {
    assert.equal(transitivityProbe(world, subject).includes("probe_end"), false);
    return;
  }

  assert.equal(predicate, "someValuesFrom");
  const id = subject;
  const prop = object as string;
  const exists = new SomeValuesFrom(prop, concept(filler!));
  const snap = world.reason();
  assert.equal(exists.satisfied(snap, id), false);
  assert.equal(exists.refutation(snap, id), null);
  assert.deepEqual(values(snap, id, prop), []);

  // 同じ前提で空の閉鎖も可能。辺を一つ加えれば必要な型が伝わり、存在が成立する。
  world.get(id).closeProperty(prop);
  assert.notEqual(exists.refutation(world.reason(), id), null);
  world.get(id).openProperty(prop);
  world.individual("witness");
  world.get(id).set(prop, ["witness"]);
  assert.equal(exists.satisfied(world.reason(), id), true);
}

function probeWorld(schema: Schema, type: string): Snapshot {
  const probe = schema.newWorld();
  probe.individual("probe", { type: concept(type) });
  return probe.reason();
}

function edgeProbe(schema: Schema, prop: string): Snapshot {
  const probe = schema.newWorld();
  probe.individual("source").set(prop, ["target"]);
  probe.individual("target");
  return probe.reason();
}

function assertEntails(snap: Snapshot, row: Row): void {
  const [subject, predicate, object, count, kind, qualifier] = row as [
    string,
    string,
    string,
    number | undefined,
    string | undefined,
    string | undefined,
  ];
  const s = subject;
  const o = object;
  const type = concept(o);
  const schema = snap.schema as Schema;
  switch (predicate) {
    case "rdf:type":
      if (o === "owl:TransitiveProperty") {
        assert.ok(transitivityProbe(schema.newWorld(), s).includes("probe_end"));
        return;
      }
      assert.ok(snap.instanceOf(s, type), snap.explainNot(s, type));
      assert.equal(snap.status(s, type), "entailed");
      return;
    case "notType":
      // 補集合への所属には非所属の証明が必要。型が見つからないだけでは通さない。
      assert.ok(snap.disjointFrom(s, type), `Missing exclusion of ${o} for ${s}`);
      assert.equal(snap.status(s, type), "refuted");
      return;
    case "owl:differentFrom":
      assert.ok(snap.differentFrom(s, o), `Missing difference between ${s} and ${o}`);
      return;
    case "owl:sameAs":
      assert.ok(snap.sameAs(s, o), `Missing identity between ${s} and ${o}`);
      return;
    case "owl:minQualifiedCardinality": {
      assert.equal(kind, "member");
      const rule = new MinCardinality(o, count!, { isA: concept(qualifier!) });
      assert.ok(rule.satisfied(snap, s));
      return;
    }
    case "owl:minCardinality":
    case "owl:maxCardinality":
    case "owl:cardinality": {
      assert.equal(kind, "required");
      const Rule =
        predicate === "owl:minCardinality"
          ? MinCardinality
          : predicate === "owl:maxCardinality"
            ? MaxCardinality
            : ExactCardinality;
      assert.ok(new Rule(o, count!).satisfied(probeWorld(schema, s), "probe"));
      return;
    }
    case "rdfs:subClassOf":
      // 和集合の枝からの含意や積集合から各項への含意も、新しい個体を使って検査する。
      assert.ok(
        probeWorld(schema, s).instanceOf("probe", type),
        `Missing subclass entailment ${s} -> ${o}`,
      );
      return;
    case "owl:equivalentProperty":
      assertEntails(snap, [s, "rdfs:subPropertyOf", o]);
      assertEntails(snap, [o, "rdfs:subPropertyOf", s]);
      return;
    case "rdfs:subPropertyOf":
      assert.ok(values(edgeProbe(schema, s), "source", o).includes("target"));
      return;
    case "rdfs:domain":
    case "rdfs:range": {
      // 任意の新しい辺に対し、主語・目的語の該当側に上位型が付くか検査する。
      const endpoint = predicate === "rdfs:domain" ? "source" : "target";
      assert.ok(
        edgeProbe(schema, s).instanceOf(endpoint, type),
        `Missing ${predicate} ${o} for ${s}`,
      );
      return;
    }
    case "p":
    case "q":
    case "p1":
    case "p2":
    case "hasAunt":
    case "knows":
    case "path":
    case "hasHead":
      assert.ok(values(snap, s, predicate).includes(o), `Missing ${s} ${predicate} ${o}`);
      return;
    default:
      assert.fail(`Unsupported conclusion predicate ${predicate}`);
  }
}

describe("W3C OWL 2 conformance", () => {
  it("covers exactly the selected cases", () => {
    assert.deepEqual(Object.keys(cases), IDS);
    for (const id of Object.keys(KNOWN_GAPS)) assert.ok(IDS.includes(id), id);
  });

  for (const id of IDS) {
    const todo = KNOWN_GAPS[id];
    it(id, todo === undefined ? {} : { todo }, () => {
      const data = cases[id]!;
      const world = new WorldBuilder().build(data.premise);
      const expected = data.expected;

      if (expected === "ConsistencyTest") {
        const snap = world.reason();
        if (id === "New-Feature-Keys-005") {
          assert.deepEqual([...snap.propertyValues("Peter", "hasName")].sort(), [
            "Kichwa-Tembo",
            "Peter",
          ]);
          return;
        }
        assert.ok(snap.disjointFrom("witness", concept("a")));
        assert.equal(snap.status("witness", concept("a")), "refuted");
        assert.deepEqual(values(snap, "witness", "invR"), []);
        // 同じスキーマで具体的な経路からも分類できることを別途確認する。
        const rows: Row[] = data.premise.filter((row) => row[0] !== "witness");
        rows.push(
          ["sample", "notType", "a"],
          ["x", "rdf:type", "a"],
          ["y", "rdf:type", "a"],
          ["x", "f", "y"],
          ["y", "f", "sample"],
        );
        const probe = new WorldBuilder().build(rows).reason();
        assert.ok(probe.instanceOf("sample", concept("Satisfiable")));
        assert.ok(probe.explain("sample", concept("Satisfiable")).includes("invR"));
        return;
      }

      if (expected === "InconsistencyTest") {
        assert.throws(
          () => world.reason(),
          (error: unknown) => {
            assert.ok(error instanceof InconsistencyError, String(error));
            assert.notEqual(error.conflicts.length, 0);
            assert.equal(error.message, error.conflicts.map((c) => c.message).join("\n"));
            for (const conflict of error.conflicts) {
              assert.ok(conflict.evidence.premises.length >= 2, conflict.message);
              assert.ok(conflict.toText().includes(conflict.message));
            }
            return true;
          },
        );
        return;
      }

      if (!Array.isArray(expected)) {
        assertNonEntailment(world, (expected as { notEntailed: Row }).notEntailed);
        return;
      }

      const snap = world.reason();
      assert.notEqual(expected.length, 0);
      for (const row of expected as readonly Row[]) assertEntails(snap, row);
    });
  }
});
