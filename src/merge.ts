import { Conflict, InconsistencyError, MethodConflictError } from "./conflict.ts";
import type { Contract, ContractViolation } from "./contract.ts";
import { FactDiff } from "./fact-diff.ts";
import type { PropertyValue } from "./property.ts";
import type { Snapshot } from "./snapshot.ts";
import type { ValidationProfile, ValidationViolation } from "./validation.ts";
import type { World } from "./world.ts";

export interface MergeConflict {
  readonly id: string;
  readonly property: string;
  readonly baseValue: PropertyValue | null | undefined;
  readonly localValue: PropertyValue | null | undefined;
  readonly remoteValue: PropertyValue | null | undefined;
  readonly selectable: boolean;
  readonly message: string;
}

export interface MergeOptions {
  readonly validate?: ValidationProfile | null;
  readonly ensureContract?: Contract | null;
  readonly strictMethods?: boolean;
}

export type MergeChoice = "base" | "local" | "remote" | null;

export class MergeResult {
  readonly base: World;
  readonly local: World;
  readonly remote: World;
  readonly mergedWorld: World | null;
  readonly snapshot: Snapshot | null;
  readonly conflicts: readonly MergeConflict[];
  readonly reasoningConflicts: readonly Conflict[];
  readonly violations: readonly ValidationViolation[];
  readonly contractViolations: readonly ContractViolation[];
  readonly methodConflicts: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
  readonly changes: FactDiff | null;
  private readonly options: MergeOptions;

  constructor(params: {
    base: World;
    local: World;
    remote: World;
    mergedWorld: World | null;
    snapshot: Snapshot | null;
    conflicts: readonly MergeConflict[];
    reasoningConflicts?: readonly Conflict[];
    violations?: readonly ValidationViolation[];
    contractViolations?: readonly ContractViolation[];
    methodConflicts?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
    options: MergeOptions;
  }) {
    this.base = params.base;
    this.local = params.local;
    this.remote = params.remote;
    this.mergedWorld = params.mergedWorld;
    this.snapshot = params.snapshot;
    this.conflicts = Object.freeze([...params.conflicts]);
    this.reasoningConflicts = Object.freeze([...(params.reasoningConflicts ?? [])]);
    this.violations = Object.freeze([...(params.violations ?? [])]);
    this.contractViolations = Object.freeze([...(params.contractViolations ?? [])]);
    this.methodConflicts = params.methodConflicts ?? Object.freeze({});
    this.options = params.options;
    this.changes =
      this.mergedWorld && this.conflicts.length === 0
        ? new FactDiff(params.local, this.mergedWorld)
        : null;
    Object.freeze(this);
  }

  get success(): boolean {
    return (
      this.mergedWorld !== null &&
      this.snapshot !== null &&
      this.conflicts.length === 0 &&
      this.reasoningConflicts.length === 0 &&
      this.violations.length === 0 &&
      this.contractViolations.length === 0 &&
      Object.keys(this.methodConflicts).length === 0
    );
  }

  resolve(chooser: (conflict: MergeConflict) => MergeChoice): MergeResult {
    const resolvedChoices = new Map<string, MergeChoice>();
    for (const c of this.conflicts) {
      resolvedChoices.set(`${c.id}\0${c.property}`, chooser(c));
    }
    return mergeWorlds(this.base, this.local, this.remote, this.options, resolvedChoices);
  }

  applyTo(target: World): Snapshot {
    if (!this.success || !this.changes) {
      throw new Error(`マージを適用できません:\n${this.explain()}`);
    }
    return this.changes.applyTo(target, {
      validate: this.options.validate ?? null,
      ensureContract: this.options.ensureContract ?? null,
      strictMethods: this.options.strictMethods ?? false,
    });
  }

  explain(): string {
    if (this.success) return "三方向マージが成功しました。";
    const lines: string[] = [];
    for (const c of this.conflicts) lines.push(c.message);
    for (const rc of this.reasoningConflicts) lines.push(rc.message);
    for (const v of this.violations) lines.push(v.message);
    for (const cv of this.contractViolations) lines.push(cv.message);
    return lines.join("\n");
  }
}

function valSig(v: PropertyValue | null | undefined): string {
  return v === undefined ? "__UNDEF__" : JSON.stringify(v);
}

export function mergeWorlds(
  base: World,
  local: World,
  remote: World,
  options: MergeOptions = {},
  choices?: ReadonlyMap<string, MergeChoice>,
): MergeResult {
  if (base.schema !== local.schema || base.schema !== remote.schema) {
    throw new TypeError("三方向マージには同じスキーマの World が必要です");
  }

  const merged = local.clone();
  const conflicts: MergeConflict[] = [];

  // Merge sources
  for (const [id, info] of remote.sources) {
    if (!merged.sources.has(id)) {
      merged.source(id, { name: info.name, url: info.url });
    }
  }

  // Merge individuals
  const allIds = new Set([
    ...base.recordMap.keys(),
    ...local.recordMap.keys(),
    ...remote.recordMap.keys(),
  ]);

  for (const id of [...allIds].sort()) {
    const bRec = base.recordMap.get(id);
    const lRec = local.recordMap.get(id);
    const rRec = remote.recordMap.get(id);

    // Added only in remote
    if (!bRec && !lRec && rRec) {
      const rec = merged.individual(id, { type: [...rRec.assertedTypes] });
      for (const nt of rRec.negativeTypes) rec.assertNotType(nt);
      for (const c of rRec.closedProperties) rec.closeProperty(c);
      for (const [p, v] of rRec.props) if (v !== null) rec.set(p, v);
      for (const [p, s] of rRec.negativeAssertions) for (const v of s) rec.assertNot(p, v);
      continue;
    }

    // Deleted in remote, untouched in local
    if (bRec && lRec && !rRec) {
      if (JSON.stringify(bRec.freezeCopy()) === JSON.stringify(lRec.freezeCopy())) {
        merged.removeIndividual(id);
      }
      continue;
    }

    if (!rRec || !merged.has(id)) continue;
    const target = merged.get(id);

    // Types: 3-way set merge
    const bTypes = bRec?.assertedTypes ?? new Set<string>();
    for (const t of rRec.assertedTypes) {
      if (!bTypes.has(t)) target.assertType(t);
    }
    for (const t of bTypes) {
      if (!rRec.assertedTypes.has(t) && lRec?.assertedTypes.has(t)) {
        target.retractType(t);
      }
    }

    // Negative types: 3-way set merge
    const bNegTypes = bRec?.negativeTypes ?? new Set<string>();
    for (const t of rRec.negativeTypes) {
      if (!bNegTypes.has(t)) target.assertNotType(t);
    }
    for (const t of bNegTypes) {
      if (!rRec.negativeTypes.has(t) && lRec?.negativeTypes.has(t)) {
        target.retractNotType(t);
      }
    }

    // Closed properties: 3-way set merge
    const bClosed = bRec?.closedProperties ?? new Set<string>();
    for (const p of rRec.closedProperties) {
      if (!bClosed.has(p)) target.closeProperty(p);
    }
    for (const p of bClosed) {
      if (!rRec.closedProperties.has(p) && lRec?.closedProperties.has(p)) {
        target.openProperty(p);
      }
    }

    // Properties: 3-way value merge with conflict detection
    const propNames = new Set([
      ...(bRec?.props.keys() ?? []),
      ...(lRec?.props.keys() ?? []),
      ...rRec.props.keys(),
    ]);
    for (const prop of [...propNames].sort()) {
      const bv = bRec?.props.get(prop);
      const lv = lRec?.props.get(prop);
      const rv = rRec.props.get(prop);
      const bSig = valSig(bv);
      const lSig = valSig(lv);
      const rSig = valSig(rv);

      if (lSig === rSig) continue;
      if (lSig === bSig) {
        if (rv !== undefined) target.set(prop, rv);
        else target.set(prop, null);
        continue;
      }
      if (rSig === bSig) continue;

      // Conflict! Check if resolved by chooser
      const choice = choices?.get(`${id}\0${prop}`);
      if (choice === "base") {
        target.set(prop, bv ?? null);
      } else if (choice === "local") {
        target.set(prop, lv ?? null);
      } else if (choice === "remote") {
        target.set(prop, rv ?? null);
      } else {
        conflicts.push(
          Object.freeze({
            id,
            property: prop,
            baseValue: bv,
            localValue: lv,
            remoteValue: rv,
            selectable: true,
            message: `:${id} の :${prop} が local (${JSON.stringify(lv)}) と remote (${JSON.stringify(rv)}) で競合しています。`,
          }),
        );
      }
    }
  }

  // Merge different / same pairs from remote
  for (const key of remote.differentPairKeys) {
    if (!base.differentPairKeys.has(key)) {
      const [a, b] = key.split("\0") as [string, string];
      merged.assertDifferent(a, b);
    }
  }
  for (const [a, b] of remote.assertedIdentityPairs) {
    merged.assertSame(a, b);
  }

  if (conflicts.length > 0) {
    return new MergeResult({
      base,
      local,
      remote,
      mergedWorld: null,
      snapshot: null,
      conflicts,
      options,
    });
  }

  try {
    const snap = merged.reason({ strictMethods: options.strictMethods ?? false });
    const violations = options.validate ? options.validate.validate(snap) : [];
    const contractViolations = options.ensureContract ? options.ensureContract.validate(snap) : [];
    return new MergeResult({
      base,
      local,
      remote,
      mergedWorld: merged,
      snapshot: snap,
      conflicts: [],
      violations,
      contractViolations,
      options,
    });
  } catch (err) {
    if (err instanceof InconsistencyError) {
      return new MergeResult({
        base,
        local,
        remote,
        mergedWorld: null,
        snapshot: null,
        conflicts: [],
        reasoningConflicts: err.conflicts,
        options,
      });
    }
    if (err instanceof MethodConflictError) {
      return new MergeResult({
        base,
        local,
        remote,
        mergedWorld: null,
        snapshot: null,
        conflicts: [],
        methodConflicts: err.conflicts,
        options,
      });
    }
    throw err;
  }
}
