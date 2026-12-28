import {
  complementOf, define, intersectionOf, someValuesFrom, unionOf, type World,
} from "../src/index.ts";

export interface CaseExample {
  readonly name: string;
  readonly world: World;
  readonly individual: string;
  readonly concept: string;
  readonly expected: "entailed" | "refuted" | "unknown" | "inconsistent";
}

/** Conclusions that need every alternative of a union. Also compared with HermiT. */
export function caseExamples(): CaseExample[] {
  const schema = define({ prefix: "https://example.org/cases#" }, s => {
    for (const name of ["A", "B", "K", "L"]) s.concept(name, c => { if (name === "A") c.property("p", { multiple: true }); });
    s.concept("C");
    s.concept("Neither", c => { c.disjointWith("A"); c.disjointWith("B"); });
    s.concept("AorB", c => c.subClassOf(unionOf("A", "B")));
    s.concept("KorL", c => c.subClassOf(unionOf("K", "L")));
    s.concept("AorImpossible", c => c.subClassOf(unionOf(intersectionOf("A", "K"), intersectionOf("B", complementOf("B")))));
    s.concept("NotBoth", c => c.subClassOf(complementOf(intersectionOf("A", "B"))));
    s.concept("Distributed", c => c.equivalentTo(unionOf(intersectionOf("A", "K"), intersectionOf("B", "K"))));
    s.concept("FourWays", c => c.equivalentTo(unionOf(
      intersectionOf("A", "K"), intersectionOf("A", "L"), intersectionOf("B", "K"), intersectionOf("B", "L"))));
    s.concept("OneMissing", c => c.equivalentTo(unionOf(complementOf("A"), complementOf("B"))));
    s.concept("PointsToEither", c => c.equivalentTo(unionOf(someValuesFrom("p", { isA: "A" }), someValuesFrom("p", { isA: "B" }))));
    s.concept("Resolved", c => {
      c.subClassOf(unionOf("A", "C"));
      c.subClassOf(unionOf(complementOf("A"), "C"));
    });
    s.concept("Contradictory", c => {
      c.subClassOf(unionOf("A", "B"));
      c.subClassOf(unionOf(complementOf("A"), "B"));
      c.subClassOf(unionOf("A", complementOf("B")));
      c.subClassOf(unionOf(complementOf("A"), complementOf("B")));
    });
  });
  const example = (
    name: string, types: string[], concept: string, expected: CaseExample["expected"], edit?: (world: World) => void,
  ): CaseExample => {
    const world = schema.newWorld();
    world.individual("x", { type: types });
    edit?.(world);
    return { name, world, individual: "x", concept, expected };
  };
  return [
    example("distributes a shared condition over a union", ["AorB", "K"], "Distributed", "entailed"),
    example("needs the shared condition", ["AorB"], "Distributed", "unknown"),
    example("combines two unions", ["AorB", "KorL"], "FourWays", "entailed"),
    example("excludes a class disjoint with every alternative", ["AorB"], "Neither", "refuted"),
    example("drops an impossible alternative", ["AorImpossible"], "K", "entailed"),
    example("treats a negated intersection as a union", ["NotBoth"], "OneMissing", "entailed"),
    example("resolves complementary unions", ["Resolved"], "C", "entailed"),
    example("does not choose an alternative", ["Resolved"], "A", "unknown"),
    example("detects that no alternative is possible", ["Contradictory"], "K", "inconsistent"),
    example("reaches a related individual", [], "PointsToEither", "entailed", world => {
      world.individual("y", { type: "AorB" });
      world.get("x").set("p", ["y"]);
    }),
  ];
}
