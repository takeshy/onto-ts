import { InconsistencyError } from "./conflict.ts";
import { pairKey, sortedPair } from "./name.ts";
import type { Schema } from "./schema.ts";
import { conceptName, type ConceptRef } from "./types.ts";

export interface RedundantAxiom {
  readonly concept: string;
  readonly kind: "sub_class_of" | "disjoint_with";
  readonly target: string;
  readonly explain: string;
}

export class Taxonomy {
  private readonly schema: Schema;
  private readonly unsatisfiableMap = new Map<string, string>();
  private readonly subsumptions = new Map<string, Map<string, string>>();
  private readonly disjointMap = new Map<string, string>();
  private readonly computed = { done: false };

  constructor(schema: Schema) {
    this.schema = schema;
  }

  private ensureComputed(): void {
    if (this.computed.done) return;
    this.computed.done = true;

    const names = [...this.schema.concepts.keys()].sort();

    // 1. Check satisfiability & subsumption per concept via synthetic witness
    for (const name of names) {
      const world = this.schema.newWorld();
      world.individual("__witness__", { type: name });
      try {
        const snap = world.reason();
        const entailed = new Map<string, string>();
        for (const other of names) {
          if (other === name) continue;
          if (snap.instanceOf("__witness__", other)) {
            entailed.set(other, snap.explain("__witness__", other));
          }
        }
        this.subsumptions.set(name, entailed);
      } catch (err) {
        if (err instanceof InconsistencyError) {
          const reason = err.conflicts.map((c) => c.toText()).join("\n");
          this.unsatisfiableMap.set(name, reason);
          // Unsatisfiable concept is subsumed by every concept (ex falso)
          const allMap = new Map<string, string>();
          for (const other of names) {
            if (other !== name) {
              allMap.set(other, `:${name} は所属不能のため :${other} に包含されます。\n${reason}`);
            }
          }
          this.subsumptions.set(name, allMap);
        }
      }
    }

    // 2. Check pairwise disjointness
    for (let i = 0; i < names.length; i++) {
      const a = names[i]!;
      for (let j = i + 1; j < names.length; j++) {
        const b = names[j]!;
        const key = pairKey(a, b);
        if (this.schema.conceptsDisjoint(a, b)) {
          this.disjointMap.set(key, `:${a} と :${b} は排他と宣言されています。`);
          continue;
        }
        if (this.unsatisfiableMap.has(a)) {
          this.disjointMap.set(key, `:${a} は所属不能です。\n${this.unsatisfiableMap.get(a)!}`);
          continue;
        }
        if (this.unsatisfiableMap.has(b)) {
          this.disjointMap.set(key, `:${b} は所属不能です。\n${this.unsatisfiableMap.get(b)!}`);
          continue;
        }
        const world = this.schema.newWorld();
        world.individual("__witness__", { type: [a, b] });
        try {
          world.reason();
        } catch (err) {
          if (err instanceof InconsistencyError) {
            this.disjointMap.set(key, err.message);
          }
        }
      }
    }
  }

  unsatisfiableConcepts(): readonly string[] {
    this.ensureComputed();
    return Object.freeze([...this.unsatisfiableMap.keys()].sort());
  }

  explainUnsatisfiable(ref: ConceptRef): string | null {
    this.ensureComputed();
    const name = conceptName(ref);
    this.schema.conceptMeta(name);
    return this.unsatisfiableMap.get(name) ?? null;
  }

  subsumption(child: ConceptRef, parent: ConceptRef): "entailed" | "unknown" {
    this.ensureComputed();
    const c = conceptName(child);
    const p = conceptName(parent);
    this.schema.conceptMeta(c);
    this.schema.conceptMeta(p);
    if (c === p) return "entailed";
    return this.subsumptions.get(c)?.has(p) ? "entailed" : "unknown";
  }

  explainSubsumption(child: ConceptRef, parent: ConceptRef): string | null {
    this.ensureComputed();
    const c = conceptName(child);
    const p = conceptName(parent);
    this.schema.conceptMeta(c);
    this.schema.conceptMeta(p);
    if (c === p) return `:${c} は自身に包含されます。`;
    return this.subsumptions.get(c)?.get(p) ?? null;
  }

  inferredParentsOf(child: ConceptRef): readonly string[] {
    this.ensureComputed();
    const c = conceptName(child);
    const declared = this.schema.ancestorsOf(c);
    const all = this.subsumptions.get(c);
    if (!all) return Object.freeze([]);
    const inferred = [...all.keys()].filter((p) => !declared.has(p)).sort();
    return Object.freeze(inferred);
  }

  equivalentConcepts(ref: ConceptRef): readonly string[] {
    this.ensureComputed();
    const name = conceptName(ref);
    this.schema.conceptMeta(name);
    const out: string[] = [];
    for (const other of this.schema.concepts.keys()) {
      if (other === name) continue;
      if (this.subsumption(name, other) === "entailed" && this.subsumption(other, name) === "entailed") {
        out.push(other);
      }
    }
    out.sort();
    return Object.freeze(out);
  }

  explainEquivalence(a: ConceptRef, b: ConceptRef): string | null {
    const na = conceptName(a);
    const nb = conceptName(b);
    const forward = this.explainSubsumption(na, nb);
    const backward = this.explainSubsumption(nb, na);
    if (!forward || !backward) return null;
    return [`:${na} ⊑ :${nb}`, forward, `:${nb} ⊑ :${na}`, backward].join("\n");
  }

  disjointness(a: ConceptRef, b: ConceptRef): "entailed" | "unknown" {
    this.ensureComputed();
    const na = conceptName(a);
    const nb = conceptName(b);
    this.schema.conceptMeta(na);
    this.schema.conceptMeta(nb);
    if (na === nb) return this.unsatisfiableMap.has(na) ? "entailed" : "unknown";
    return this.disjointMap.has(pairKey(na, nb)) ? "entailed" : "unknown";
  }

  explainDisjointness(a: ConceptRef, b: ConceptRef): string | null {
    this.ensureComputed();
    const na = conceptName(a);
    const nb = conceptName(b);
    this.schema.conceptMeta(na);
    this.schema.conceptMeta(nb);
    if (na === nb) return this.unsatisfiableMap.get(na) ?? null;
    return this.disjointMap.get(pairKey(na, nb)) ?? null;
  }

  inferredDisjointWith(ref: ConceptRef): readonly string[] {
    this.ensureComputed();
    const name = conceptName(ref);
    this.schema.conceptMeta(name);
    const out: string[] = [];
    for (const other of this.schema.concepts.keys()) {
      if (other === name) continue;
      if (this.disjointness(name, other) === "entailed") {
        out.push(other);
      }
    }
    out.sort();
    return Object.freeze(out);
  }

  redundantAxioms(): readonly RedundantAxiom[] {
    this.ensureComputed();
    const out: RedundantAxiom[] = [];
    for (const [name, meta] of this.schema.concepts) {
      for (const parent of meta.parents) {
        // Check if parent is already reachable via another parent
        const viaOther = meta.parents.some(
          (other) => other !== parent && this.schema.ancestorsOf(other).has(parent),
        );
        if (viaOther) {
          out.push(
            Object.freeze({
              concept: name,
              kind: "sub_class_of" as const,
              target: parent,
              explain: `:${name} の親 :${parent} は他の親を通じてすでに継承されています。`,
            }),
          );
        }
      }
    }
    return Object.freeze(out);
  }

  toTurtle(): string {
    this.ensureComputed();
    const lines: string[] = [
      `@prefix : <${this.schema.prefix}> .`,
      "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
      "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
      "",
    ];
    for (const name of [...this.schema.concepts.keys()].sort()) {
      for (const parent of this.inferredParentsOf(name)) {
        lines.push(`:${name} rdfs:subClassOf :${parent} .`);
      }
      for (const eq of this.equivalentConcepts(name)) {
        if (name < eq) {
          lines.push(`:${name} owl:equivalentClass :${eq} .`);
        }
      }
    }
    const seenPairs = new Set<string>();
    for (const [key] of this.disjointMap) {
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      const [a, b] = key.split("\0") as [string, string];
      const [sa, sb] = sortedPair(a, b);
      if (!this.schema.conceptsDisjoint(sa, sb)) {
        lines.push(`:${sa} owl:disjointWith :${sb} .`);
      }
    }
    return lines.join("\n");
  }
}
