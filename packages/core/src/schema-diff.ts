import { Conflict, InconsistencyError } from "./conflict.ts";
import type { Contract, ContractViolation } from "./contract.ts";
import { expressionText } from "./document-calculations.ts";
import type { Schema } from "./schema.ts";
import { SnapshotDiff } from "./diff.ts";
import type { Snapshot } from "./snapshot.ts";
import { Taxonomy } from "./taxonomy.ts";
import { World } from "./world.ts";

export class SemanticDiff {
  readonly addedConcepts: readonly string[];
  readonly removedConcepts: readonly string[];
  readonly addedSubsumptions: readonly (readonly [string, string])[];
  readonly removedSubsumptions: readonly (readonly [string, string])[];
  readonly addedEquivalences: readonly (readonly [string, string])[];
  readonly removedEquivalences: readonly (readonly [string, string])[];
  readonly addedDisjointness: readonly (readonly [string, string])[];
  readonly removedDisjointness: readonly (readonly [string, string])[];
  readonly newlyUnsatisfiable: readonly string[];
  readonly noLongerUnsatisfiable: readonly string[];

  constructor(before: Schema, after: Schema) {
    const beforeNames = new Set(before.concepts.keys());
    const afterNames = new Set(after.concepts.keys());
    const common = [...beforeNames].filter((n) => afterNames.has(n)).sort();

    this.addedConcepts = Object.freeze([...afterNames].filter((n) => !beforeNames.has(n)).sort());
    this.removedConcepts = Object.freeze([...beforeNames].filter((n) => !afterNames.has(n)).sort());

    const taxBefore = new Taxonomy(before);
    const taxAfter = new Taxonomy(after);

    const addedSub: (readonly [string, string])[] = [];
    const removedSub: (readonly [string, string])[] = [];
    const addedEq: (readonly [string, string])[] = [];
    const removedEq: (readonly [string, string])[] = [];
    const addedDisj: (readonly [string, string])[] = [];
    const removedDisj: (readonly [string, string])[] = [];

    for (const a of common) {
      for (const b of common) {
        if (a === b) continue;
        const subB = taxBefore.subsumption(a, b) === "entailed";
        const subA = taxAfter.subsumption(a, b) === "entailed";
        if (!subB && subA) addedSub.push(Object.freeze([a, b] as const));
        if (subB && !subA) removedSub.push(Object.freeze([a, b] as const));

        if (a < b) {
          const eqB = subB && taxBefore.subsumption(b, a) === "entailed";
          const eqA = subA && taxAfter.subsumption(b, a) === "entailed";
          if (!eqB && eqA) addedEq.push(Object.freeze([a, b] as const));
          if (eqB && !eqA) removedEq.push(Object.freeze([a, b] as const));

          const disjB = taxBefore.disjointness(a, b) === "entailed";
          const disjA = taxAfter.disjointness(a, b) === "entailed";
          if (!disjB && disjA) addedDisj.push(Object.freeze([a, b] as const));
          if (disjB && !disjA) removedDisj.push(Object.freeze([a, b] as const));
        }
      }
    }

    const unsatBefore = new Set(taxBefore.unsatisfiableConcepts());
    const unsatAfter = new Set(taxAfter.unsatisfiableConcepts());
    this.newlyUnsatisfiable = Object.freeze(common.filter((n) => !unsatBefore.has(n) && unsatAfter.has(n)));
    this.noLongerUnsatisfiable = Object.freeze(common.filter((n) => unsatBefore.has(n) && !unsatAfter.has(n)));

    this.addedSubsumptions = Object.freeze(addedSub);
    this.removedSubsumptions = Object.freeze(removedSub);
    this.addedEquivalences = Object.freeze(addedEq);
    this.removedEquivalences = Object.freeze(removedEq);
    this.addedDisjointness = Object.freeze(addedDisj);
    this.removedDisjointness = Object.freeze(removedDisj);
    Object.freeze(this);
  }

  get empty(): boolean {
    return (
      this.addedConcepts.length === 0 &&
      this.removedConcepts.length === 0 &&
      this.addedSubsumptions.length === 0 &&
      this.removedSubsumptions.length === 0 &&
      this.addedEquivalences.length === 0 &&
      this.removedEquivalences.length === 0 &&
      this.addedDisjointness.length === 0 &&
      this.removedDisjointness.length === 0 &&
      this.newlyUnsatisfiable.length === 0 &&
      this.noLongerUnsatisfiable.length === 0
    );
  }

  explain(): string {
    if (this.empty) return "論理的な差分はありません。";
    const lines: string[] = [];
    if (this.addedConcepts.length > 0) lines.push(`追加された概念: ${this.addedConcepts.join(", ")}`);
    if (this.removedConcepts.length > 0) lines.push(`削除された概念: ${this.removedConcepts.join(", ")}`);
    for (const [c, p] of this.addedSubsumptions) lines.push(`追加された包含: :${c} ⊑ :${p}`);
    for (const [c, p] of this.removedSubsumptions) lines.push(`削除された包含: :${c} ⊑ :${p}`);
    for (const [a, b] of this.addedEquivalences) lines.push(`追加された同値: :${a} ≡ :${b}`);
    for (const [a, b] of this.removedEquivalences) lines.push(`削除された同値: :${a} ≡ :${b}`);
    for (const [a, b] of this.addedDisjointness) lines.push(`追加された排他: :${a} ⊥ :${b}`);
    for (const [a, b] of this.removedDisjointness) lines.push(`削除された排他: :${a} ⊥ :${b}`);
    if (this.newlyUnsatisfiable.length > 0) lines.push(`新たに所属不能: ${this.newlyUnsatisfiable.join(", ")}`);
    if (this.noLongerUnsatisfiable.length > 0) lines.push(`所属不能が解消: ${this.noLongerUnsatisfiable.join(", ")}`);
    return lines.join("\n");
  }
}

export class SchemaPreview {
  readonly diff: SnapshotDiff | null;
  readonly before: Snapshot;
  readonly after: Snapshot | null;
  readonly issues: readonly string[];
  readonly conflicts: readonly Conflict[];
  readonly beforeContractViolations: readonly ContractViolation[];
  readonly contractViolations: readonly ContractViolation[];

  constructor(
    before: Snapshot,
    after: Snapshot | null,
    issues: readonly string[],
    conflicts: readonly Conflict[],
    beforeContractViolations: readonly ContractViolation[] = [],
    contractViolations: readonly ContractViolation[] = [],
  ) {
    this.before = before;
    this.after = after;
    this.diff = after ? new SnapshotDiff(before, after) : null;
    this.issues = Object.freeze([...issues]);
    this.conflicts = Object.freeze([...conflicts]);
    this.beforeContractViolations = Object.freeze([...beforeContractViolations]);
    this.contractViolations = Object.freeze([...contractViolations]);
    Object.freeze(this);
  }

  get snapshot(): Snapshot | null {
    return this.after;
  }

  get success(): boolean {
    return this.after !== null && this.issues.length === 0 && this.conflicts.length === 0 && this.contractViolations.length === 0;
  }

  explain(): string {
    if (this.success) return this.diff!.explain({ lang: "ja" });
    const lines: string[] = [...this.issues];
    for (const c of this.conflicts) lines.push(c.message);
    for (const v of this.contractViolations) lines.push(v.message);
    return lines.join("\n");
  }
}

export class SchemaDiff {
  readonly before: Schema;
  readonly after: Schema;
  readonly addedConcepts: readonly string[];
  readonly removedConcepts: readonly string[];
  readonly addedProperties: readonly string[];
  readonly removedProperties: readonly string[];
  readonly changedProperties: readonly string[];
  /** Properties with an added, removed or changed calculation. */
  readonly changedCalculations: readonly string[];
  readonly removedVocabularies: readonly string[];
  readonly removedTerms: readonly { readonly vocabulary: string; readonly term: string }[];

  constructor(before: Schema, after: Schema) {
    this.before = before;
    this.after = after;
    this.addedConcepts = Object.freeze(
      [...after.concepts.keys()].filter((k) => !before.concepts.has(k)).sort(),
    );
    this.removedConcepts = Object.freeze(
      [...before.concepts.keys()].filter((k) => !after.concepts.has(k)).sort(),
    );
    this.addedProperties = Object.freeze(
      [...after.properties.keys()].filter((k) => !before.properties.has(k)).sort(),
    );
    this.removedProperties = Object.freeze(
      [...before.properties.keys()].filter((k) => !after.properties.has(k)).sort(),
    );
    const changedProps: string[] = [];
    for (const [name, prop] of before.properties) {
      const other = after.properties.get(name);
      if (other && prop.signature() !== other.signature()) {
        changedProps.push(name);
      }
    }
    this.changedProperties = Object.freeze(changedProps.sort());
    const signatures = (schema: Schema) => new Map([...new Set(schema.calculationTargets.map(t => t.property))].map(name =>
      [name, JSON.stringify(schema.calculationTargets.filter(t => t.property === name).map(({ subject, formula, formulas }) =>
        [subject, formula, Object.entries(formulas).map(([key, expr]) => [key, expressionText(expr)])]))]));
    const [oldCalculations, newCalculations] = [signatures(before), signatures(after)];
    this.changedCalculations = Object.freeze([...new Set([...oldCalculations.keys(), ...newCalculations.keys()])]
      .filter(name => oldCalculations.get(name) !== newCalculations.get(name)).sort());
    this.removedVocabularies = Object.freeze([...before.vocabularies.keys()].filter(k => !after.vocabularies.has(k)).sort());
    this.removedTerms = Object.freeze([...before.vocabularies.keys()].sort().flatMap(vocabulary => {
      const next = after.vocabularies.get(vocabulary);
      return [...before.vocabulary(vocabulary).terms.keys()].filter(term => !next?.terms.has(term)).sort()
        .map(term => Object.freeze({ vocabulary, term }));
    }));
    Object.freeze(this);
  }

  get directlyLoadable(): boolean {
    return this.before.fingerprint === this.after.fingerprint;
  }

  get storageCompatible(): boolean {
    if (this.before.prefix !== this.after.prefix || this.removedVocabularies.length || this.removedTerms.length) return false;
    if (this.removedConcepts.length > 0 || this.removedProperties.length > 0) return false;
    for (const name of this.changedProperties) {
      const b = this.before.property(name);
      const a = this.after.property(name);
      if (b.type !== a.type || b.vocabulary !== a.vocabulary) return false;
      if (b.multiple === true && a.multiple === false) return false;
    }
    return true;
  }

  semanticDiff(): SemanticDiff {
    return new SemanticDiff(this.before, this.after);
  }

  preview(
    snapshot: Snapshot,
    options: { readonly ensureContract?: Contract | null } = {},
  ): SchemaPreview {
    if (snapshot.schema !== this.before) throw new TypeError("Expected a snapshot of the original schema.");
    const beforeViolations = options.ensureContract
      ? options.ensureContract.validate(snapshot)
      : [];
    if (this.before.prefix !== this.after.prefix) {
      return new SchemaPreview(snapshot, null, ["Cannot compare different namespaces."], [], beforeViolations);
    }
    let targetContract: Contract | null;
    try {
      targetContract = options.ensureContract?.forSchema(this.after) ?? null;
    } catch (err) {
      return new SchemaPreview(snapshot, null, [String(err)], [], beforeViolations);
    }

    const world = new World(this.after);
    const issues: string[] = [];

    for (const src of snapshot.sources.values()) {
      world.source(src.id, { name: src.name, url: src.url });
    }
    const checkProperty = (prop: string) => {
      const prev = this.before.property(prop), next = this.after.property(prop);
      if (prev.type !== next.type || prev.vocabulary !== next.vocabulary) {
        throw new TypeError("Property type or vocabulary changed: " + prop);
      }
    };
    for (const [id, data] of snapshot.records) {
      try {
        const rec = world.individual(id, { type: [...data.assertedTypes] });
        for (const neg of data.negativeTypes) rec.assertNotType(neg);
        for (const prop of data.closedProperties) rec.closeProperty(prop);
        for (const [prop, val] of data.props) {
          checkProperty(prop);
          rec.set(prop, val);
        }
        for (const [prop, vals] of data.negativeAssertions) {
          checkProperty(prop);
          for (const v of vals) rec.assertNot(prop, v);
        }
        for (const [slot, sources] of data.factSources.entries()) {
          for (const source of sources) rec.factSources.add(slot, source);
        }
      } catch (err) {
        issues.push(id + " " + (err instanceof Error ? err.message : String(err)));
      }
    }
    for (const key of snapshot.differentPairs) {
      const [a, b] = key.split("\0") as [string, string];
      world.assertDifferent(a, b);
    }
    for (const [a, b] of snapshot.assertedIdentityPairs) {
      world.assertSame(a, b);
    }

    if (issues.length > 0) {
      return new SchemaPreview(snapshot, null, issues, [], beforeViolations, []);
    }

    try {
      const afterSnap = world.reason();
      const afterViolations = targetContract ? targetContract.validate(afterSnap) : [];
      return new SchemaPreview(snapshot, afterSnap, [], [], beforeViolations, afterViolations);
    } catch (err) {
      if (err instanceof InconsistencyError) {
        return new SchemaPreview(snapshot, null, [], err.conflicts, beforeViolations, []);
      }
      issues.push(err instanceof Error ? err.message : String(err));
      return new SchemaPreview(snapshot, null, issues, [], beforeViolations, []);
    }
  }
}
