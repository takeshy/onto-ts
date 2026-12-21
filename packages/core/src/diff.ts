import { english, type LanguageOptions } from "./language.ts";
import { MethodResolution } from "./projected-individual.ts";
import type { PropertyValue, PropertyScalar } from "./property.ts";
import type { ClassificationStatus, Snapshot } from "./snapshot.ts";

type Changes<T> = Readonly<Record<string, readonly [T | undefined, T | undefined]>>;

function changes<T>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>): Changes<T> {
  const rows: [string, readonly [T | undefined, T | undefined]][] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const prev = a.get(key), next = b.get(key);
    if (JSON.stringify(prev) !== JSON.stringify(next)) rows.push([key, Object.freeze([prev, next])]);
  }
  return Object.freeze(Object.fromEntries(rows));
}

function difference(a: Iterable<string>, b: ReadonlySet<string>): readonly string[] {
  return Object.freeze([...a].filter(k => !b.has(k)).sort());
}

function pairs(keys: readonly string[]): readonly (readonly [string, string])[] {
  return Object.freeze(keys.map(k => Object.freeze(k.split("\0") as [string, string])));
}

export interface IndividualDiff {
  readonly changedProperties: Changes<PropertyValue | null>;
  readonly changedInferredProperties: Changes<readonly PropertyScalar[]>;
  readonly changedFactSources: Changes<readonly string[]>;
  readonly changedTypeSources: Changes<readonly string[]>;
  readonly changedMethodSources: Changes<readonly string[]>;
  readonly addedMethods: readonly string[];
  readonly removedMethods: readonly string[];
  readonly changedMethodOwners: Changes<string>;
  readonly closedProperties: readonly string[];
  readonly openedProperties: readonly string[];
  readonly addedAssertedTypes: readonly string[];
  readonly removedAssertedTypes: readonly string[];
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

  readonly addedDifferentPairs: readonly (readonly [string, string])[];
  readonly removedDifferentPairs: readonly (readonly [string, string])[];

  private readonly byId = new Map<string, IndividualDiff>();

  constructor(before: Snapshot, after: Snapshot) {
    this.before = before;
    this.after = after;
    this.addedDifferentPairs = pairs(difference(after.differentPairs, before.differentPairs));
    this.removedDifferentPairs = pairs(difference(before.differentPairs, after.differentPairs));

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
      const oldSources = new Map<string, readonly string[]>();
      const newSources = new Map<string, readonly string[]>();

      for (const c of commonConcepts) {
        const bs = before.status(id, c);
        const as_ = after.status(id, c);
        if (bs !== as_) {
          changedClassifications[c] = Object.freeze([bs, as_] as const);
          if (as_ === "refuted") newlyRefutedTypes.push(c);
          if (bs === "refuted") noLongerRefutedTypes.push(c);
        } else if (bs !== "unknown") {
          const prev = before.evidence(id, c), next = after.evidence(id, c);
          if (prev !== next && JSON.stringify(prev.toJSON()) !== JSON.stringify(next.toJSON())) {
            changedEvidence.push(c);
            oldSources.set(c, prev.sources);
            newSources.set(c, next.sources);
          }
        }
      }

      const oldMethods = new MethodResolution(bItem.allTypes, before.schema);
      const newMethods = new MethodResolution(aItem.allTypes, after.schema);
      const oldNames = new Set(Object.keys(oldMethods.owners));
      const newNames = new Set(Object.keys(newMethods.owners));
      const shared = [...oldNames].filter(m => newNames.has(m));
      const owners = (methods: MethodResolution) => new Map(shared.map(m => [m, methods.owners[m]!]));
      const methodSources = (snap: Snapshot, methods: MethodResolution) =>
        new Map(shared.map(m => [m, snap.typeEvidence(id, methods.owners[m]!).sources]));
      const changedMethodConflicts = Object.keys(changes(
        new Map(Object.entries(oldMethods.conflicts)), new Map(Object.entries(newMethods.conflicts)),
      )).sort();
      const detail = {
        changedProperties: changes(bRec.props, aRec.props),
        changedInferredProperties: changes(before.inferredProperties(id), after.inferredProperties(id)),
        changedFactSources: changes(bRec.factSources.entries(), aRec.factSources.entries()),
        changedTypeSources: changes(oldSources, newSources),
        changedMethodSources: changes(methodSources(before, oldMethods), methodSources(after, newMethods)),
        changedMethodOwners: changes(owners(oldMethods), owners(newMethods)),
        addedMethods: difference(newNames, oldNames),
        removedMethods: difference(oldNames, newNames),
        closedProperties: difference(aRec.closedProperties, bRec.closedProperties),
        openedProperties: difference(bRec.closedProperties, aRec.closedProperties),
        addedAssertedTypes: difference(aRec.assertedTypes, bRec.assertedTypes),
        removedAssertedTypes: difference(bRec.assertedTypes, aRec.assertedTypes),
      };
      const empty =
        Object.values(detail).every(v => Object.keys(v).length === 0) &&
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
        ...detail,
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

  /** Status changes for concepts present in both schemas. Evidence-only changes are excluded. */
  get changedDecisionIds(): readonly string[] {
    return this.changedIds.filter(id => Object.keys(this.byId.get(id)!.changedClassifications).length > 0);
  }

  get(id: string): IndividualDiff | undefined {
    return this.byId.get(id);
  }

  explain(options: LanguageOptions = {}): string {
    const en = english(options.lang);
    if (this.empty) return en ? "No changes." : "変更はありません。";
    const ja: Record<string, string> = {
      addedIds: "追加された個体", removedIds: "削除された個体", changedSources: "出典情報",
      addedDifferentPairs: "追加された相異性", removedDifferentPairs: "撤回された相異性",
      addedIdentityPairs: "新たに判明した同一性", removedIdentityPairs: "失われた同一性",
      addedAssertedIdentityPairs: "明示した同一性", removedAssertedIdentityPairs: "撤回した同一性",
      changedProperties: "入力値", changedInferredProperties: "推論値", changedFactSources: "事実の出典",
      changedTypeSources: "判定の出典", changedMethodSources: "メソッドの出典", changedMethodOwners: "メソッドの提供元",
      addedMethods: "追加されたメソッド", removedMethods: "失われたメソッド", closedProperties: "閉鎖した項目",
      openedProperties: "閉鎖を解除した項目", changedClassifications: "判定", changedEvidence: "根拠の変化",
      addedTypes: "追加された型", removedTypes: "失われた型", addedAssertedTypes: "明示した型",
      removedAssertedTypes: "撤回した型", addedNegativeTypes: "明示した非所属", removedNegativeTypes: "撤回した非所属",
      addedNegatives: "追加した否定", removedNegatives: "撤回した否定", changedMethodConflicts: "メソッド競合の変化",
      newlyRefutedTypes: "新たに否定された型", noLongerRefutedTypes: "非所属を証明できなくなった型",
    };
    const label = (field: string) => en ? field.replace(/[A-Z]/g, c => " " + c.toLowerCase()) : ja[field] ?? field;
    const lines: string[] = [];
    for (const field of ["addedIds", "removedIds", "changedSources", "addedDifferentPairs",
      "removedDifferentPairs", "addedIdentityPairs", "removedIdentityPairs",
      "addedAssertedIdentityPairs", "removedAssertedIdentityPairs"] as const) {
      if (this[field].length) lines.push(label(field) + " " + JSON.stringify(this[field]));
    }
    for (const id of this.changedIds) {
      lines.push(en ? "Changes to " + id : id + " の変更");
      for (const [field, values] of Object.entries(this.get(id)!)) {
        if (field === "id" || field === "empty") continue;
        if (Array.isArray(values)) {
          if (values.length) lines.push("  " + label(field) + " " + JSON.stringify(values));
        } else {
          for (const [key, [from, to]] of Object.entries(values as Changes<unknown>)) {
            lines.push("  " + label(field) + " " + key.replaceAll("\0", ".") + "  " +
              (JSON.stringify(from) ?? "∅") + " → " + (JSON.stringify(to) ?? "∅"));
          }
        }
      }
    }
    return lines.join("\n");
  }

  get empty(): boolean {
    return (
      this.addedIds.length === 0 &&
      this.removedIds.length === 0 &&
      this.changedIds.length === 0 &&
      this.changedSources.length === 0 &&
      this.addedIdentityPairs.length === 0 &&
      this.removedIdentityPairs.length === 0 &&
      this.addedDifferentPairs.length === 0 &&
      this.removedDifferentPairs.length === 0 &&
      this.addedAssertedIdentityPairs.length === 0 &&
      this.removedAssertedIdentityPairs.length === 0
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
