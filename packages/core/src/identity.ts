import { Evidence } from "./evidence.ts";
import { pairKey, sortedPair } from "./name.ts";

export class IdentityGraph {
  readonly assertedPairs: readonly (readonly [string, string])[];
  private readonly assertedPairKeys = new Set<string>();
  private readonly groupMap = new Map<string, string[]>();
  private readonly links = new Map<string, Map<string, Evidence>>();

  constructor(assertedPairs: readonly (readonly [string, string])[] = []) {
    this.assertedPairs = assertedPairs;
    for (const [a, b] of assertedPairs) {
      this.assertedPairKeys.add(pairKey(a, b));
    }
    const sorted = [...assertedPairs].sort((x, y) =>
      x[0] !== y[0] ? x[0].localeCompare(y[0]) : x[1].localeCompare(y[1]),
    );
    for (const [a, b] of sorted) {
      this.connect(a, b, [new Evidence("identity", a, "same_as", b)]);
    }
  }

  get empty(): boolean {
    return this.groupMap.size === 0;
  }

  same(a: string, b: string): boolean {
    if (a === b) return true;
    const ga = this.groupMap.get(a);
    return ga !== undefined && ga === this.groupMap.get(b);
  }

  members(id: string): readonly string[] {
    return this.groupMap.get(id) ?? [id];
  }

  neighbors(id: string): ReadonlyMap<string, Evidence> | undefined {
    return this.links.get(id);
  }

  groups(): readonly (readonly string[])[] {
    const seen = new Set<string[]>();
    const out: (readonly string[])[] = [];
    for (const grp of this.groupMap.values()) {
      if (!seen.has(grp)) {
        seen.add(grp);
        out.push(grp);
      }
    }
    return out;
  }

  pairs(): readonly (readonly [string, string])[] {
    const out: (readonly [string, string])[] = [];
    for (const grp of this.groups()) {
      const sorted = [...grp].sort();
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          out.push(Object.freeze([sorted[i]!, sorted[j]!] as const));
        }
      }
    }
    out.sort((x, y) => (x[0] !== y[0] ? x[0].localeCompare(y[0]) : x[1].localeCompare(y[1])));
    return Object.freeze(out);
  }

  connect(a: string, b: string, premises: readonly Evidence[]): boolean {
    if (this.same(a, b)) return false;

    let ga = this.groupMap.get(a);
    if (!ga) {
      ga = [a];
      this.groupMap.set(a, ga);
    }
    let gb = this.groupMap.get(b);
    if (!gb) {
      gb = [b];
      this.groupMap.set(b, gb);
    }

    const [small, large] = ga.length <= gb.length ? [ga, gb] : [gb, ga];
    for (const id of small) {
      large.push(id);
      this.groupMap.set(id, large);
    }

    const proof = new Evidence("identity", a, "same_as", b, premises);
    let linksA = this.links.get(a);
    if (!linksA) {
      linksA = new Map();
      this.links.set(a, linksA);
    }
    linksA.set(b, proof);

    let linksB = this.links.get(b);
    if (!linksB) {
      linksB = new Map();
      this.links.set(b, linksB);
    }
    linksB.set(a, proof);

    return true;
  }

  proof(a: string, b: string): Evidence | null {
    if (!this.same(a, b)) return null;
    if (a === b) return new Evidence("identity", a, "same_as", b);
    if (this.assertedPairKeys.has(pairKey(a, b))) {
      const [x, y] = sortedPair(a, b);
      return new Evidence("identity", a, "same_as", b, [
        new Evidence("identity", x, "same_as", y),
      ]);
    }

    const prev = new Map<string, string | null>([[a, null]]);
    const queue: string[] = [a];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i]!;
      if (cur === b) break;
      const neigh = this.links.get(cur);
      if (!neigh) continue;
      for (const other of neigh.keys()) {
        if (!prev.has(other)) {
          prev.set(other, cur);
          queue.push(other);
        }
      }
    }

    const path: Evidence[] = [];
    let cur = b;
    while (cur !== a) {
      const parent = prev.get(cur)!;
      path.push(this.links.get(parent)!.get(cur)!);
      cur = parent;
    }
    path.reverse();
    if (path.length === 1 && path[0]!.subject === a) {
      return path[0]!;
    }
    return new Evidence("identity", a, "same_as", b, path);
  }
}
