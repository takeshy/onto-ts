// Optional cross-check of generated nested expressions. Run with npm run test:hermit:generated.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { InconsistencyError, schemaFromJSON, worldFromFacts, type FactsJSON, type FillerJSON } from "../src/index.ts";
import { checkWithHermit } from "../src/node/hermit.ts";

interface Case {
  seed: number;
  expression: FillerJSON;
  facts: FactsJSON;
}

function generate(seed: number): Case {
  let state = seed;
  const random = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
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
  const queries = cases.map(({ expression, facts }) => {
    const schema = schemaFromJSON({
      format: "onto-schema/1", prefix: "https://example.org/generated#",
      concepts: { A: { disjointWith: ["B"] }, B: {}, Target: { equivalentTo: [expression] } },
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
  shrink: { type: "boolean" }, replay: { type: "string" },
} });
const seed = Number(values.seed), count = Number(values.count);
if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(count) || count < 1) throw new RangeError("Invalid seed or count");
const cases: Case[] = values.replay ? [JSON.parse(readFileSync(values.replay, "utf8"))] :
  Array.from({ length: count }, (_, i) => generate(seed + i));
const results = compare(cases);
const index = results.findIndex(r => r.actual !== r.expected);
if (index < 0) {
  console.log("HermiT matched " + cases.length + " generated cases.");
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
