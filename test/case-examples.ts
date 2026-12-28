import {
  allValuesFrom, complementOf, define, intersectionOf, maxCardinality, minCardinality, someValuesFrom, unionOf, type World,
} from "../src/index.ts";

export interface CaseExample {
  readonly name: string;
  readonly world: World;
  readonly individual: string;
  readonly concept: string;
  readonly expected: "entailed" | "refuted" | "unknown" | "inconsistent";
}

/** Conclusions from alternatives, double negation and conditions that always hold. Also compared with HermiT. */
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
    s.concept("NotNotA", c => c.subClassOf(complementOf(complementOf("A"))));
    s.concept("NotNotAorA", c => c.subClassOf(unionOf(complementOf(complementOf("A")), intersectionOf("A", "K"))));
    s.concept("NeitherNotANorB", c => c.subClassOf(complementOf(unionOf(complementOf("A"), "B"))));
    s.concept("Small", c => c.disjointWith("Large"));
    s.concept("Large");
    s.concept("SubA", c => c.subClassOf("A"));
    // These four hold for every individual.
    s.concept("AllDecided", c => c.equivalentTo(allValuesFrom("p", { isA: unionOf("A", complementOf("A")) })));
    s.concept("NotSubAOrA", c => c.equivalentTo(allValuesFrom("p", { isA: unionOf(complementOf("SubA"), "A") })));
    s.concept("NotSmallOrNotLarge", c => c.equivalentTo(unionOf(complementOf("Small"), complementOf("Large"))));
    s.concept("FewOrMany", c => c.equivalentTo(unionOf(maxCardinality("p", 1, { isA: "A" }), minCardinality("p", 2, { isA: "A" }))));
    // These look similar but depend on the individual.
    s.concept("AllAOrNotSubA", c => c.equivalentTo(allValuesFrom("p", { isA: unionOf("SubA", complementOf("A")) })));
    s.concept("Gap", c => c.equivalentTo(unionOf(maxCardinality("p", 1, { isA: "A" }), minCardinality("p", 3, { isA: "A" }))));
    s.concept("MixedPairs", c => c.equivalentTo(unionOf(
      intersectionOf("A", "K"), intersectionOf("B", "L"), complementOf(intersectionOf("A", "B")))));
    s.concept("NeverDecided", c => c.equivalentTo(complementOf(unionOf("A", complementOf("A")))));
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
    example("resolves double negation", ["NotNotA"], "A", "entailed"),
    example("resolves double negation in an alternative", ["NotNotAorA"], "A", "entailed"),
    example("resolves a negated union containing a negation", ["NeitherNotANorB"], "A", "entailed"),
    example("excludes the other member of a negated union", ["NeitherNotANorB"], "B", "refuted"),
    example("knows that everything is A or not A", [], "AllDecided", "entailed"),
    example("uses a superclass to see that a condition always holds", [], "NotSubAOrA", "entailed"),
    example("uses disjointness to see that a condition always holds", [], "NotSmallOrNotLarge", "entailed"),
    example("sees that two counts leave no gap", [], "FewOrMany", "entailed"),
    example("refutes the negation of a condition that always holds", [], "NeverDecided", "refuted"),
    example("does not reverse a superclass", [], "AllAOrNotSubA", "unknown"),
    example("does not ignore a gap between counts", [], "Gap", "unknown"),
    example("does not confuse different intersections", ["A", "B"], "MixedPairs", "unknown"),
    example("detects that no alternative is possible", ["Contradictory"], "K", "inconsistent"),
    example("reaches a related individual", [], "PointsToEither", "entailed", world => {
      world.individual("y", { type: "AorB" });
      world.get("x").set("p", ["y"]);
    }),
  ];
}
