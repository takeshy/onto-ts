import {
  allValuesFrom, complementOf, dataExactCardinality, dataMaxCardinality, dataMinCardinality, dataSomeValuesFrom, define, exactCardinality, intersectionOf, maxCardinality, minCardinality, someValuesFrom, unionOf, type Axiom, type World,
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

/** Requirements that a property with at most one value can or cannot meet. Also compared with HermiT. */
export function limitExamples(): CaseExample[] {
  const example = (
    name: string, rules: Axiom[], expected: CaseExample["expected"],
    { concept = "Required", edit }: { concept?: string; edit?: (world: World) => void } = {},
  ): CaseExample => {
    const schema = define({ prefix: "https://example.org/limits#" }, s => {
      s.concept("A", c => {
        c.disjointWith("B");
        c.property("one", { functional: true });
        c.property("sub", { multiple: true, subPropertyOf: ["one"] });
        c.property("many", { multiple: true });
        c.property("age", { type: "integer", functional: true });
        c.property("scores", { type: "integer", multiple: true });
      });
      s.concept("B");
      s.concept("Required", c => { for (const rule of rules) c.subClassOf(rule); });
      s.concept("OnlyA", c => c.equivalentTo(allValuesFrom("one", { isA: "A" })));
    });
    const world = schema.newWorld();
    world.individual("x", concept === "Required" && !edit ? { type: "Required" } : {});
    edit?.(world);
    return { name, world, individual: "x", concept, expected };
  };
  const typed = (world: World) => { world.get("x").assertType("Required"); };
  const pointing = (type: string) => (world: World) => {
    world.individual("y", { type });
    world.get("x").set("one", "y");
    typed(world);
  };
  return [
    example("two values", [minCardinality("one", 2)], "inconsistent"),
    example("exactly two values", [exactCardinality("one", 2)], "inconsistent"),
    example("two values of a subproperty", [minCardinality("sub", 2)], "inconsistent"),
    example("two values of a related individual", [someValuesFrom("many", { isA: minCardinality("one", 2) })], "inconsistent"),
    example("disjoint classes for one value", [someValuesFrom("one", { isA: "A" }), someValuesFrom("sub", { isA: "B" })], "inconsistent"),
    example("a class and its complement for one value", [someValuesFrom("one", { isA: "A" }), someValuesFrom("one", { isA: complementOf("A") })], "inconsistent"),
    example("a known value of another class", [someValuesFrom("one", { isA: "A" })], "inconsistent", { edit: pointing("B") }),
    example("ranges without a common number", [dataSomeValuesFrom("age", { gte: 5 }), dataSomeValuesFrom("age", { lt: 5 })], "inconsistent"),
    example("ranges for the only allowed number", [
      dataMaxCardinality("scores", 1), dataSomeValuesFrom("scores", { gte: 5 }), dataSomeValuesFrom("scores", { lt: 5 })], "inconsistent"),
    example("more numbers than allowed", [dataMinCardinality("scores", 2), dataMaxCardinality("scores", 1)], "inconsistent"),
    example("a required number where none is allowed", [dataExactCardinality("scores", 0), dataSomeValuesFrom("scores", { gte: 5 })], "inconsistent"),
    example("a contradictory class without members", [minCardinality("one", 2)], "refuted", { edit: () => {} }),
    example("the class of the only value", [someValuesFrom("one", { isA: "A" })], "entailed", { concept: "OnlyA", edit: typed }),
    example("one value", [minCardinality("one", 1)], "entailed"),
    example("one value in two compatible classes", [someValuesFrom("one", { isA: "A" }), someValuesFrom("one", { isA: "Required" })], "entailed"),
    example("disjoint classes for separate values", [someValuesFrom("many", { isA: "A" }), someValuesFrom("many", { isA: "B" })], "entailed"),
    example("overlapping ranges", [dataSomeValuesFrom("age", { gte: 5 }), dataSomeValuesFrom("age", { lt: 6 })], "entailed"),
    example("separate ranges for separate numbers", [dataSomeValuesFrom("scores", { gte: 5 }), dataSomeValuesFrom("scores", { lt: 5 })], "entailed"),
  ];
}
