// Ruby 版 test/nested_implications_test.rb の移植。script/hermit_cases.rb の build も移す。
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allValuesFrom,
  complementOf,
  define,
  exactCardinality,
  hasValue,
  intersectionOf,
  maxCardinality,
  minCardinality,
  someValuesFrom,
  unionOf,
  type Axiom,
  type World,
} from "../src/index.ts";
import { inconsistent } from "./helpers.ts";

type Expr = string | readonly unknown[];
type Row = readonly unknown[];

const TYPES = ["A", "B", "C", "D", "E", "F"];
const PROPS = ["links", "parts"];
const IDS = ["x", "y", "z"];

function compile(expr: Expr): string | Axiom {
  if (typeof expr === "string") return expr;
  const [op, a, b, c] = expr as [string, unknown, unknown, unknown];
  switch (op) {
    case "union_of":
      return unionOf(compile(a as Expr) as never, compile(b as Expr) as never);
    case "intersection_of":
      return intersectionOf(compile(a as Expr), compile(b as Expr));
    case "complement_of":
      return complementOf(compile(a as Expr) as never);
    case "has_value":
      return hasValue(a as string, b as string);
    case "some_values_from":
      return someValuesFrom(a as string, { isA: compile(b as Expr) as never });
    case "all_values_from":
      return allValuesFrom(a as string, { isA: compile(b as Expr) as never });
    case "min_cardinality":
    case "max_cardinality":
    case "exact_cardinality": {
      const fn = op === "min_cardinality" ? minCardinality : op === "max_cardinality" ? maxCardinality : exactCardinality;
      return c === undefined ? fn(a as string, b as number) : fn(a as string, b as number, { isA: compile(c as Expr) as never });
    }
    default:
      throw new Error(`Unknown expression ${JSON.stringify(expr)}`);
  }
}

function build(rows: readonly Row[]): World {
  const schema = define({ prefix: "https://example.org/fuzz#" }, (s) => {
    for (const name of TYPES) {
      s.concept(name, (c) => {
        if (name === "A") for (const prop of PROPS) c.property(prop, { multiple: true });
        for (const [op, subject, arg] of rows) {
          if (subject !== name) continue;
          if (op === "disjoint_with") c.disjointWith(arg as string);
          else if (op === "sub_class_of") c.subClassOf(compile(arg as Expr) as never);
          else if (op === "equivalent_to") c.equivalentTo(compile(arg as Expr) as never);
        }
      });
    }
  });
  const world = schema.newWorld();
  for (const id of IDS) world.individual(id);
  const edges = new Map<string, string[]>();
  for (const [op, id, prop, value] of rows) {
    if (op !== "edge") continue;
    const key = `${id as string}\u0000${prop as string}`;
    edges.set(key, [...(edges.get(key) ?? []), value as string]);
  }
  for (const [key, vals] of edges) {
    const [id, prop] = key.split("\u0000") as [string, string];
    world.get(id).set(prop, vals);
  }
  for (const [op, id, value] of rows) {
    if (op === "type") world.get(id as string).assertType(value as string);
    else if (op === "close") world.get(id as string).closeProperty(value as string);
    else if (op === "different") world.assertDifferent(id as string, value as string);
  }
  return world;
}

describe("nested implications (ruby: nested_implications_test)", () => {
  it("empty nested witness is impossible even when open", () => {
    const w = build([
      ["sub_class_of", "C", "A"],
      ["disjoint_with", "C", "A"],
      ["equivalent_to", "D", ["some_values_from", "links", ["some_values_from", "parts", ["intersection_of", "C", "B"]]]],
    ]);
    assert.ok(w.schema.unsatisfiableConcepts().includes("D"));
    assert.equal(w.reason().status("x", "D"), "refuted");
    w.get("x").assertType("D");
    inconsistent(w);
  });

  it("empty scope propagates only through required witnesses", () => {
    const w = build([
      ["disjoint_with", "A", "B"],
      ["sub_class_of", "D", ["min_cardinality", "links", 2, ["exact_cardinality", "parts", 1, ["intersection_of", "A", "B"]]]],
      ["sub_class_of", "E", ["some_values_from", "links", ["exact_cardinality", "parts", 0, ["intersection_of", "A", "B"]]]],
      ["sub_class_of", "F", ["some_values_from", "links", ["all_values_from", "parts", ["intersection_of", "A", "B"]]]],
    ]);
    assert.deepEqual(w.schema.unsatisfiableConcepts(), ["D"]);
    assert.equal(w.reason().status("x", "F"), "unknown");
  });

  it("empty union requires every alternative to be impossible", () => {
    const w = build([
      ["disjoint_with", "A", "B"],
      ["sub_class_of", "C", "A"],
      ["sub_class_of", "C", "B"],
      ["sub_class_of", "D", ["some_values_from", "links", ["union_of", "C", ["intersection_of", "A", "B"]]]],
      ["sub_class_of", "E", ["some_values_from", "links", ["union_of", "C", "B"]]],
    ]);
    assert.ok(w.schema.unsatisfiableConcepts().includes("D"));
    assert.ok(!w.schema.unsatisfiableConcepts().includes("E"));
    assert.equal(w.reason().status("x", "D"), "refuted");
    assert.equal(w.reason().status("x", "E"), "unknown");
  });

  it("no values implies every universal without closure", () => {
    const w = build([
      ["sub_class_of", "D", ["complement_of", ["min_cardinality", "parts", 1]]],
      ["equivalent_to", "F", ["all_values_from", "parts", ["all_values_from", "parts", "A"]]],
      ["equivalent_to", "E", ["max_cardinality", "parts", 0]],
      ["type", "x", "D"],
    ]);
    assert.equal(w.schema.subsumption("D", "F"), "entailed");
    assert.equal(w.schema.subsumption("D", "E"), "entailed");
    const s = w.reason();
    assert.equal(s.status("x", "F"), "entailed");
    assert.equal(s.classifyValue("x", "parts", "y"), "refuted");
    assert.equal(s.status("y", "F"), "unknown");
    w.get("x").set("parts", ["y"]);
    inconsistent(w);
  });

  it("universal with empty filler forbids even unqualified existence", () => {
    const w = build([
      ["sub_class_of", "C", "A"],
      ["disjoint_with", "C", "A"],
      ["sub_class_of", "D", ["all_values_from", "parts", "C"]],
      ["equivalent_to", "E", ["max_cardinality", "parts", 0]],
      ["equivalent_to", "F", ["min_cardinality", "parts", 1]],
      ["type", "x", "D"],
    ]);
    assert.equal(w.schema.subsumption("D", "E"), "entailed");
    assert.equal(w.reason().status("x", "F"), "refuted");
    assert.equal(w.reason().classifyValue("x", "parts", "z"), "refuted");
    w.get("x").set("parts", ["z"]);
    inconsistent(w);
  });

  it("qualified zero is not an empty property", () => {
    const w = build([
      ["sub_class_of", "D", ["complement_of", ["min_cardinality", "parts", 1, "A"]]],
      ["equivalent_to", "E", ["all_values_from", "parts", ["complement_of", "A"]]],
      ["equivalent_to", "F", ["all_values_from", "parts", "B"]],
      ["type", "x", "D"],
      ["edge", "x", "parts", "y"],
    ]);
    assert.equal(w.schema.subsumption("D", "E"), "entailed");
    assert.equal(w.reason().status("x", "E"), "entailed");
    assert.equal(w.reason().status("y", "A"), "refuted");
    assert.equal(w.reason().status("x", "F"), "unknown");
  });

  it("case split does not assign either branch", () => {
    const w = build([
      ["equivalent_to", "D", ["union_of", ["intersection_of", "A", "C"], ["complement_of", "C"]]],
      ["type", "x", "A"],
    ]);
    assert.equal(w.schema.subsumption("A", "D"), "entailed");
    assert.equal(w.schema.subsumption("B", "D"), "unknown");
    const before = w.reason();
    assert.equal(before.status("x", "D"), "entailed");
    assert.equal(before.status("x", "C"), "unknown");
    assert.equal(before.status("y", "D"), "unknown");
    w.get("x").retractType("A");
    assert.equal(w.reason({ previous: before }).status("x", "D"), "unknown");
    assert.equal(before.status("x", "D"), "entailed");
  });

  it("non-membership of an existential can exclude a target", () => {
    const w = build([
      ["equivalent_to", "E", ["some_values_from", "links", ["union_of", "C", ["min_cardinality", "parts", 1, "D"]]]],
      ["edge", "x", "links", "z"],
    ]);
    assert.equal(w.reason().status("z", "C"), "unknown");
    w.assertNotType("x", "E");
    assert.equal(w.reason().status("z", "C"), "refuted");
    const guarded = build([
      ["sub_class_of", "E", "B"],
      ["equivalent_to", "E", ["some_values_from", "links", "C"]],
      ["edge", "x", "links", "z"],
    ]);
    guarded.assertNotType("x", "E");
    assert.equal(guarded.reason().status("z", "C"), "unknown");
    guarded.get("x").assertType("B");
    assert.equal(guarded.reason().status("z", "C"), "refuted");
  });
});
