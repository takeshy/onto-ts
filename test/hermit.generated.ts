// Optional cross-check of generated nested expressions. Run with npm run test:hermit:generated.
// --unions requires unresolved unions of the individuals. Reasoning by cases is bounded, so an
// undecided result is only counted there. A decision that differs from HermiT always fails.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { InconsistencyError, schemaFromJSON, worldFromFacts, type FactsJSON, type FillerJSON } from "../src/index.ts";
import { checkWithHermit } from "../src/node/hermit.ts";

interface Case {
  seed: number;
  expression: FillerJSON;
  facts: FactsJSON;
  /** Superclass expressions of the types U and V. */
  required?: { U: FillerJSON; V: FillerJSON };
}

function randomizer(state: number): (n: number) => number {
  return (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
}

function generateUnions(seed: number): Case {
  const random = randomizer(seed);
  const atom = () => ["A", "B", "C", "D"][random(4)]!;
  const expression = (depth: number): FillerJSON => {
    if (!depth || !random(4)) return random(4) ? atom() : { op: "not", of: atom() };
    const inner = expression(depth - 1);
    switch (random(8)) {
      case 0: case 1: case 2: return { op: "union", of: [inner, expression(depth - 1)] };
      case 3: case 4: return { op: "intersection", of: [inner, expression(depth - 1)] };
      case 5: return { op: "some", property: "p", isA: inner };
      case 6: return { op: "all", property: "p", isA: inner };
      default: return random(2) ? { op: "not", of: inner } : { op: "max", count: random(2), property: "p", isA: inner };
    }
  };
  const union = (): FillerJSON => ({ op: "union", of: [expression(1), expression(1), expression(1)] });
  const ids = ["x", "y", "z"];
  const rows = ids.map(id => {
    const types = [...(id === "x" || random(2) ? ["U"] : []), ...(random(2) ? ["V"] : []), ...(random(3) ? [] : [atom()])];
    return [id, { types, values: { p: random(3) ? [ids[random(3)]!] : [] }, closed: random(2) ? ["p"] : [] }];
  });
  return { seed, expression: expression(3), required: { U: union(), V: union() }, facts: { individuals: Object.fromEntries(rows) } };
}

function generate(seed: number): Case {
  const random = randomizer(seed);
  const expression = (depth: number): FillerJSON => {
    if (!depth) return random(2) ? "A" : "B";
    const inner = expression(depth - 1);
    switch (random(6)) {
      case 0: return { op: "not", of: inner };
      case 1: return { op: "intersection", of: [inner, "A"] };
      case 2: return { op: "union", of: [inner, "B"] };
      case 3: return { op: "some", property: "p", isA: inner };
      case 4: return { op: "all", property: "p", isA: inner };
      default: return { op: "min", count: 1, property: "p", isA: inner };
    }
  };
  const rows = ["x", "y", "z"].map((id, i) => {
    const target = ["y", "z", "x"][i]!;
    const types = [[], ["A"], ["B"]][random(3)]!;
    const values = { p: random(3) ? [target] : [] };
    return [id, { types, values, closed: random(2) ? ["p"] : [] }];
  });
  return { seed, expression: expression(2 + random(2)), facts: { individuals: Object.fromEntries(rows) } };
}

function compare(cases: Case[]) {
  const queries = cases.map(({ expression, facts, required }) => {
    const schema = schemaFromJSON({
      format: "onto-schema/1", prefix: "https://example.org/generated#",
      concepts: {
        A: { disjointWith: ["B"] }, B: {}, Target: { equivalentTo: [expression] },
        ...(required && { C: {}, D: {}, U: { subClassOf: [required.U] }, V: { subClassOf: [required.V] } }),
      },
      properties: { p: { multiple: true } },
    });
    return { world: worldFromFacts(schema, facts), individual: "x", concept: "Target" };
  });
  const oracle = checkWithHermit(queries);
  return queries.map(({ world, individual, concept }, i) => {
    const expected = oracle[i] === "both_possible" ? "unknown" : oracle[i]!;
    try {
      return { actual: world.reason().status(individual, concept), expected };
    } catch (error) {
      if (!(error instanceof InconsistencyError)) throw error;
      return { actual: "inconsistent", expected };
    }
  });
}

function reductions(input: Case): Case[] {
  const { expression: rule, facts } = input;
  const smaller: Case[] = [];
  if (typeof rule !== "string") {
    if ("isA" in rule && rule.isA) smaller.push({ ...input, expression: rule.isA });
    if ("of" in rule) {
      for (const expression of Array.isArray(rule.of) ? rule.of : [rule.of]) smaller.push({ ...input, expression });
    }
  }
  for (const [id, record] of Object.entries(facts.individuals)) {
    for (const key of Object.keys(record)) {
      const rest = Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
      smaller.push({ ...input, facts: { individuals: { ...facts.individuals, [id]: rest } } });
    }
  }
  return smaller;
}

const { values } = parseArgs({ options: {
  seed: { type: "string", default: "1729" }, count: { type: "string", default: "16" },
  shrink: { type: "boolean" }, unions: { type: "boolean" }, replay: { type: "string" },
} });
const seed = Number(values.seed), count = Number(values.count);
if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(count) || count < 1) throw new RangeError("Invalid seed or count");
const cases: Case[] = values.replay ? [JSON.parse(readFileSync(values.replay, "utf8"))] :
  Array.from({ length: count }, (_, i) => (values.unions ? generateUnions : generate)(seed + i));
const results = compare(cases);
const undecided = results.map((r, i) => !!cases[i]!.required && r.actual === "unknown" && r.expected !== "unknown");
const index = results.findIndex((r, i) => r.actual !== r.expected && !undecided[i]);
if (index < 0) {
  const count = undecided.filter(Boolean).length;
  console.log("HermiT matched " + (cases.length - count) + " generated cases." +
    (count ? " " + count + " were left unknown." : ""));
} else {
  let example = cases[index]!;
  const mismatch = results[index]!;
  if (values.shrink) {
    for (;;) {
      const smaller = reductions(example);
      const found = compare(smaller).findIndex(r => r.actual === mismatch.actual && r.expected === mismatch.expected);
      if (found < 0) break;
      example = smaller[found]!;
    }
  }
  console.error("HermiT mismatch", mismatch);
  console.log(JSON.stringify(example, null, 2));
  process.exitCode = 1;
}
