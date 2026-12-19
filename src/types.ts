import type { Evidence } from "./evidence.ts";
import type { Property, PropertyScalar } from "./property.ts";
import type { Vocabulary } from "./vocabulary.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyMethod = (this: any, ...args: any[]) => any;
export type MethodMap = Record<string, AnyMethod>;

export interface ConceptToken<
  Name extends string = string,
  Methods extends MethodMap = MethodMap,
> {
  readonly kind: "concept";
  readonly name: Name;
  /** Phantom type carrier for TypeScript inference (never set at runtime). */
  readonly _methods?: Methods;
}

export type ConceptRef = string | ConceptToken<string, MethodMap>;

export function conceptName(ref: ConceptRef): string {
  return typeof ref === "string" ? ref : ref.name;
}

export interface IndividualLike {
  readonly id: string;
}

export type IndividualRef = string | IndividualLike;

export function individualId(ref: IndividualRef): string {
  return typeof ref === "string" ? ref : ref.id;
}

export interface SchemaLike {
  readonly prefix: string;
  property(name: string): Property;
  objectProperty(name: string): Property;
  ancestorsOf(name: string): ReadonlySet<string>;
  conceptsDisjoint(a: string, b: string): boolean;
  superPropertiesOf(name: string): ReadonlySet<string>;
  vocabulary(name: string): Vocabulary;
  emptyPropertyProof(name: string): Evidence | undefined;
  readonly properties: ReadonlyMap<string, Property>;
  readonly disjointPropertyPairs: readonly (readonly [string, string])[];
  readonly inverses: ReadonlyMap<string, string>;
  emptyConceptProof(name: string): Evidence | null;
}

export type Consequence =
  | {
      readonly kind: "type";
      readonly targetId: string;
      readonly concept: string;
      readonly evidence: Evidence;
    }
  | {
      readonly kind: "exclude";
      readonly targetId: string;
      readonly concept: string;
      readonly evidence: Evidence;
    }
  | {
      readonly kind: "value";
      readonly targetId: string;
      readonly prop: string;
      readonly value: PropertyScalar;
      readonly evidence: Evidence;
    }
  | {
      readonly kind: "same";
      readonly leftId: string;
      readonly rightId: string;
      readonly evidence: Evidence;
    }
  | {
      readonly kind: "different";
      readonly leftId: string;
      readonly rightId: string;
      readonly evidence: Evidence;
    }
  | {
      /** 個体 targetId が満たすべき匿名の条件。値を作らずに制約だけを引き継ぐ。 */
      readonly kind: "restrict";
      readonly targetId: string;
      readonly rule: Axiom;
      readonly evidence: Evidence;
    };

export interface Violation {
  readonly messageJa?: string;
  readonly message: string;
  readonly evidence: Evidence;
}

export interface ReasoningContext {
  readonly schema: SchemaLike;
  hasRecord(id: string): boolean;
  instanceOf(id: string, concept: string): boolean;
  disjointFrom(id: string, concept: string): boolean;
  typeEvidence(id: string, concept: string): Evidence;
  exclusionEvidence(id: string, concept: string): Evidence | null;
  propertyValues(id: string, prop: string): readonly PropertyScalar[];
  valueEvidence(
    id: string,
    prop: string,
    value: PropertyScalar,
    premises?: readonly Evidence[],
  ): Evidence;
  closureOwner(id: string, prop: string): string | null;
  closureEvidence(id: string, prop: string): Evidence;
  identityEvidence(a: string, b: string): Evidence;
  sameAs(a: string, b: string): boolean;
  differentFrom(a: string, b: string): boolean;
  differenceEvidence(a: string, b: string): Evidence | null;
  isNegatedValue(id: string, prop: string, value: PropertyScalar): boolean;
  negativeEvidence?(id: string, prop: string, value: PropertyScalar): Evidence | null;
  /** 個体の型が課す必要条件（積集合は展開済み）と、その型への所属の証拠。 */
  requiredRules(id: string): readonly (readonly [Axiom, Evidence])[];
}

export interface Axiom {
  readonly kind: string;
  validate(schema: SchemaLike): void;
  satisfied(ctx: ReasoningContext, id: string): boolean;
  evidence(ctx: ReasoningContext, id: string): Evidence;
  refutation(ctx: ReasoningContext, id: string): Evidence | null;
  explainFailure(ctx: ReasoningContext, id: string, lang?: string | null): readonly string[];
  consequences?(ctx: ReasoningContext, id: string, membership: Evidence): readonly Consequence[];
  violations?(ctx: ReasoningContext, id: string): readonly Violation[];
  schemaKey?(): unknown;
  toTurtleExpr?(schema?: SchemaLike): string;
}
