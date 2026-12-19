import type { PropertyScalar } from "./property.ts";
import type { ClassificationStatus, Snapshot } from "./snapshot.ts";

export interface IndividualDiff {
  readonly id: string;
  readonly addedTypes: readonly string[];
  readonly removedTypes: readonly string[];
  readonly newlyRefutedTypes: readonly string[];
  readonly noLongerRefutedTypes: readonly string[];
  readonly addedNegativeTypes: readonly string[];
  readonly removedNegativeTypes: readonly string[];
  readonly addedNegatives: readonly (readonly [string, PropertyScalar])[];
  readonly removedNegatives: readonly (readonly [string, PropertyScalar])[];
  readonly changedClassifications: Readonly<
    Record<string, readonly [ClassificationStatus, ClassificationStatus]>
  >;
  readonly changedEvidence: readonly string[];
  readonly changedMethodConflicts: readonly string[];
  readonly empty: boolean;
}

export class SnapshotDiff {
  readonly before: Snapshot;
  readonly after: Snapshot;
  readonly addedIds: readonly string[];
  readonly removedIds: readonly string[];
  readonly changedIds: readonly string[];
  readonly changedSources: readonly string[];
  readonly addedIdentityPairs: readonly (readonly [string, string])[];
  readonly removedIdentityPairs: readonly (readonly [string, string])[];
  readonly addedAssertedIdentityPairs: readonly (readonly [string, string])[];
  readonly removedAssertedIdentityPairs: readonly (readonly [string, string])[];

  private readonly byId = new Map<string, IndividualDiff>();

  constructor(before: Snapshot, after: Snapshot) {
    this.before = before;
    this.after = after;

    const beforeIds = new Set(before.records.keys());
    const afterIds = new Set(after.records.keys());
    this.addedIds = Object.freeze([...afterIds].filter((id) => !beforeIds.has(id)).sort());
    this.removedIds = Object.freeze([...beforeIds].filter((id) => !afterIds.has(id)).sort());

    const srcChanges = new Set<string>();
    for (const [id, info] of after.sources) {
      const old = before.sources.get(id);
      if (!old || old.name !== info.name || old.url !== info.url) srcChanges.add(id);
    }
    for (const id of before.sources.keys()) {
      if (!after.sources.has(id)) srcChanges.add(id);
    }
    this.changedSources = Object.freeze([...srcChanges].sort());

    const pairSig = (p: readonly [string, string]): string => `${p[0]}\0${p[1]}`;
    const bPairs = new Map(before.identityPairs().map((p) => [pairSig(p), p]));
    const aPairs = new Map(after.identityPairs().map((p) => [pairSig(p), p]));
    this.addedIdentityPairs = Object.freeze(
      [...aPairs.entries()].filter(([k]) => !bPairs.has(k)).map(([, p]) => p),
    );
    this.removedIdentityPairs = Object.freeze(
      [...bPairs.entries()].filter(([k]) => !aPairs.has(k)).map(([, p]) => p),
    );

    const bAsserted = new Map(before.assertedIdentityPairs.map((p) => [pairSig(p), p]));
    const aAsserted = new Map(after.assertedIdentityPairs.map((p) => [pairSig(p), p]));
    this.addedAssertedIdentityPairs = Object.freeze(
      [...aAsserted.entries()].filter(([k]) => !bAsserted.has(k)).map(([, p]) => p),
    );
    this.removedAssertedIdentityPairs = Object.freeze(
      [...bAsserted.entries()].filter(([k]) => !aAsserted.has(k)).map(([, p]) => p),
    );

    const commonIds = [...beforeIds].filter((id) => afterIds.has(id)).sort();
    const commonConcepts = [...before.schema.concepts.keys()]
      .filter((c) => after.schema.concepts.has(c))
      .sort();
    const changed: string[] = [];

    for (const id of commonIds) {
      const bRec = before.records.get(id)!;
      const aRec = after.records.get(id)!;
      const bItem = before.get(id);
      const aItem = after.get(id);

      const addedTypes = [...aItem.allTypes].filter((t) => !bItem.allTypes.includes(t)).sort();
      const removedTypes = [...bItem.allTypes].filter((t) => !aItem.allTypes.includes(t)).sort();
      const addedNegativeTypes = [...aRec.negativeTypes]
        .filter((t) => !bRec.negativeTypes.has(t))
        .sort();
      const removedNegativeTypes = [...bRec.negativeTypes]
        .filter((t) => !aRec.negativeTypes.has(t))
        .sort();

      const bNegs = flattenNegatives(bRec.negativeAssertions);
      const aNegs = flattenNegatives(aRec.negativeAssertions);
      const addedNegatives = [...aNegs.entries()]
        .filter(([k]) => !bNegs.has(k))
        .map(([, pair]) => pair);
      const removedNegatives = [...bNegs.entries()]
        .filter(([k]) => !aNegs.has(k))
        .map(([, pair]) => pair);

      const changedClassifications: Record<
        string,
        readonly [ClassificationStatus, ClassificationStatus]
      > = {};
      const newlyRefutedTypes: string[] = [];
      const noLongerRefutedTypes: string[] = [];
      const changedEvidence: string[] = [];

      for (const c of commonConcepts) {
        const bs = before.status(id, c);
        const as_ = after.status(id, c);
        if (bs !== as_) {
          changedClassifications[c] = Object.freeze([bs, as_] as const);
          if (as_ === "refuted") newlyRefutedTypes.push(c);
          if (bs === "refuted") noLongerRefutedTypes.push(c);
        } else if (bs === "entailed") {
          const bEv = JSON.stringify(before.evidence(id, c).toJSON());
          const aEv = JSON.stringify(after.evidence(id, c).toJSON());
          if (bEv !== aEv) changedEvidence.push(c);
        }
      }

      const bConf = before.methodConflicts(id) as Readonly<Record<string, readonly string[]>>;
      const aConf = after.methodConflicts(id) as Readonly<Record<string, readonly string[]>>;
      const methodNames = new Set([...Object.keys(bConf), ...Object.keys(aConf)]);
      const changedMethodConflicts: string[] = [];
      for (const m of [...methodNames].sort()) {
        if (JSON.stringify(bConf[m] ?? []) !== JSON.stringify(aConf[m] ?? [])) {
          changedMethodConflicts.push(m);
        }
      }

      const empty =
        addedTypes.length === 0 &&
        removedTypes.length === 0 &&
        addedNegativeTypes.length === 0 &&
        removedNegativeTypes.length === 0 &&
        addedNegatives.length === 0 &&
        removedNegatives.length === 0 &&
        Object.keys(changedClassifications).length === 0 &&
        changedEvidence.length === 0 &&
        changedMethodConflicts.length === 0;

      const diff: IndividualDiff = Object.freeze({
        id,
        addedTypes: Object.freeze(addedTypes),
        removedTypes: Object.freeze(removedTypes),
        newlyRefutedTypes: Object.freeze(newlyRefutedTypes),
        noLongerRefutedTypes: Object.freeze(noLongerRefutedTypes),
        addedNegativeTypes: Object.freeze(addedNegativeTypes),
        removedNegativeTypes: Object.freeze(removedNegativeTypes),
        addedNegatives: Object.freeze(addedNegatives),
        removedNegatives: Object.freeze(removedNegatives),
        changedClassifications: Object.freeze(changedClassifications),
        changedEvidence: Object.freeze(changedEvidence),
        changedMethodConflicts: Object.freeze(changedMethodConflicts),
        empty,
      });

      this.byId.set(id, diff);
      if (!empty) changed.push(id);
    }

    this.changedIds = Object.freeze(changed);
    Object.freeze(this);
  }

  get(id: string): IndividualDiff | undefined {
    return this.byId.get(id);
  }

  get empty(): boolean {
    return (
      this.addedIds.length === 0 &&
      this.removedIds.length === 0 &&
      this.changedIds.length === 0 &&
      this.changedSources.length === 0 &&
      this.addedIdentityPairs.length === 0 &&
      this.removedIdentityPairs.length === 0
    );
  }
}

function flattenNegatives(
  map: ReadonlyMap<string, ReadonlySet<PropertyScalar>>,
): Map<string, readonly [string, PropertyScalar]> {
  const out = new Map<string, readonly [string, PropertyScalar]>();
  for (const [prop, vals] of map) {
    for (const v of vals) {
      out.set(`${prop}\0${typeof v}:${String(v)}`, Object.freeze([prop, v] as const));
    }
  }
  return out;
}
