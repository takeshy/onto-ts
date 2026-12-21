import { Conflict, InconsistencyError } from "./conflict.ts";
import type { Contract, ContractViolation } from "./contract.ts";
import { FactDiff } from "./fact-diff.ts";
import { closedSlotKey, negativeSlotKey, negTypeSlotKey, typeSlotKey, valueSlotKey } from "./fact-sources.ts";
import type { PropertyScalar } from "./property.ts";
import type { Snapshot } from "./snapshot.ts";
import { runTransaction, type TransactionResult } from "./transaction.ts";
import type { ValidationProfile, ValidationViolation } from "./validation.ts";
import type { World } from "./world.ts";

export type RepairEdit =
  | { readonly kind: "retract_type"; readonly id: string; readonly concept: string }
  | { readonly kind: "retract_not_type"; readonly id: string; readonly concept: string }
  | { readonly kind: "retract_value"; readonly id: string; readonly prop: string; readonly value: PropertyScalar }
  | { readonly kind: "retract_negative"; readonly id: string; readonly prop: string; readonly value: PropertyScalar }
  | { readonly kind: "open_property"; readonly id: string; readonly prop: string }
  | { readonly kind: "retract_different"; readonly left: string; readonly right: string }
  | { readonly kind: "retract_same"; readonly left: string; readonly right: string }
  | { readonly kind: "add_type"; readonly id: string; readonly concept: string }
  | { readonly kind: "add_value"; readonly id: string; readonly prop: string; readonly value: PropertyScalar };

export interface RepairCandidate {
  readonly edits: readonly RepairEdit[];
  readonly snapshot: Snapshot;
  readonly rank: number;
  readonly sources: readonly string[];
  readonly affectedIds: readonly string[];
  readonly lostMethods: Readonly<Record<string, readonly string[]>>;
  readonly addedMethods: Readonly<Record<string, readonly string[]>>;
  readonly lostTypes: Readonly<Record<string, readonly string[]>>;
  readonly addedTypes: Readonly<Record<string, readonly string[]>>;
  readonly openedProperties: readonly (readonly [string, string])[];
  readonly violations: readonly ValidationViolation[];
  toWorld(): World;
  explain(): string;
}

export interface RepairDiagnostics {
  readonly inferenceCounts: Readonly<{ full: number; incremental: number; failed: number }>;
  readonly stopReason: "completed" | "limit" | "max_trials";
  readonly eligibleCount: number;
  readonly excluded: readonly string[];
  readonly rejected: readonly string[];
  readonly trials: number;
}

export interface RepairOptions {
  readonly maxChanges?: number;
  readonly limit?: number;
  readonly maxTrials?: number;
  readonly validate?: ValidationProfile | null;
  readonly requireValid?: boolean;
  readonly ensureContract?: Contract | null;
  readonly strictMethods?: boolean;
  readonly protectTypes?: readonly (readonly [string, string])[];
  readonly protectMethods?: readonly (readonly [string, string])[];
  readonly protectFacts?: readonly RepairEdit[];
  readonly protectSources?: readonly string[];
  readonly preferRetracting?: readonly string[];
  readonly sourceWeights?: Readonly<Record<string, number>>;
  readonly baseline?: Snapshot | null;
  /** Restrict permitted retractions. An empty list allows additions only. */
  readonly retract?: readonly RepairEdit[];
  readonly add?: readonly (
    | { readonly kind: "add_type"; readonly id: string; readonly concept: string }
    | { readonly kind: "add_value"; readonly id: string; readonly prop: string; readonly value: PropertyScalar }
  )[];
}

export interface RepairApplyOptions {
  readonly validate?: ValidationProfile | null;
  readonly ensureContract?: Contract | null;
  readonly strictMethods?: boolean;
  readonly confirmedBy?: string | null;
}

export class RepairRecheck {
  readonly status: "matched" | "changed" | "invalid";
  readonly previous: RepairCandidate;
  readonly report: RepairReport;
  readonly candidate: RepairCandidate | null;
  readonly inputDiff: FactDiff;
  readonly diff: ReturnType<Snapshot["diff"]> | null;

  constructor(
    status: "matched" | "changed" | "invalid",
    previous: RepairCandidate,
    report: RepairReport,
    candidate: RepairCandidate | null,
    inputDiff: FactDiff,
  ) {
    this.status = status;
    this.previous = previous;
    this.report = report;
    this.candidate = candidate;
    this.inputDiff = inputDiff;
    this.diff = candidate ? previous.snapshot.diff(candidate.snapshot) : null;
    Object.freeze(this);
  }

  get matched(): boolean {
    return this.status === "matched";
  }

  explain(): string {
    if (this.matched) return "同じ修正案が現在の World でも有効です。";
    return `修正案の再確認結果: ${this.status}`;
  }

  applyTo(world: World, options: RepairApplyOptions = {}): TransactionResult {
    if (!this.candidate) {
      return runTransaction(world, {}, () => {
        throw new Error("適用できる修正候補がありません。");
      });
    }
    return this.report.applyTo(world, this.candidate, options);
  }
}

export class RepairReport {
  readonly baseWorld: World;
  readonly conflicts: readonly Conflict[];
  readonly contractViolations: readonly ContractViolation[];
  readonly candidates: readonly RepairCandidate[];
  readonly truncated: boolean;
  readonly trials: number;
  readonly diagnostics: RepairDiagnostics;
  private readonly options: RepairOptions;
  private readonly goalContract: Contract | null;

  constructor(params: {
    baseWorld: World;
    conflicts: readonly Conflict[];
    contractViolations: readonly ContractViolation[];
    candidates: readonly RepairCandidate[];
    truncated: boolean;
    trials: number;
    diagnostics: RepairDiagnostics;
    options: RepairOptions;
    goalContract: Contract | null;
  }) {
    this.baseWorld = params.baseWorld;
    this.conflicts = Object.freeze([...params.conflicts]);
    this.contractViolations = Object.freeze([...params.contractViolations]);
    this.candidates = Object.freeze([...params.candidates]);
    this.truncated = params.truncated;
    this.trials = params.trials;
    this.diagnostics = Object.freeze(params.diagnostics);
    this.options = params.options;
    this.goalContract = params.goalContract;
    Object.freeze(this);
  }

  get resolved(): boolean {
    return this.conflicts.length === 0 && this.contractViolations.length === 0;
  }

  explainFailure(): string {
    if (this.candidates.length > 0) {
      return `${this.candidates.length} 件の修正候補が見つかりました。`;
    }
    const lines: string[] = [
      `修正候補が見つかりませんでした (停止理由: ${this.diagnostics.stopReason}, 試行回数: ${this.trials}, 対象操作数: ${this.diagnostics.eligibleCount})。`,
    ];
    if (this.diagnostics.excluded.length > 0) {
      lines.push(`除外: ${this.diagnostics.excluded.slice(0, 5).join("; ")}`);
    }
    if (this.diagnostics.rejected.length > 0) {
      lines.push(`不採用: ${this.diagnostics.rejected.slice(0, 5).join("; ")}`);
    }
    return lines.join("\n");
  }

  recheck(world: World, candidate: RepairCandidate): RepairRecheck {
    if (!this.candidates.includes(candidate)) throw new TypeError("Candidate belongs to another repair report.");
    const inputDiff = new FactDiff(this.baseWorld, world);
    const nextReport = this.goalContract
      ? findRepairsFor(world, this.goalContract, this.options)
      : findRepairs(world, this.options);
    const targetSig = editsSignature(candidate.edits);
    const found = nextReport.candidates.find((c) => editsSignature(c.edits) === targetSig) ?? null;
    if (found) {
      return new RepairRecheck("matched", candidate, nextReport, found, inputDiff);
    }
    if (nextReport.candidates.length > 0) {
      return new RepairRecheck("changed", candidate, nextReport, nextReport.candidates[0]!, inputDiff);
    }
    return new RepairRecheck("invalid", candidate, nextReport, null, inputDiff);
  }

  applyTo(
    world: World,
    candidate: RepairCandidate,
    options: RepairApplyOptions = {},
  ): TransactionResult {
    if (!this.candidates.includes(candidate)) throw new TypeError("Candidate belongs to another repair report.");
    if (!world.sameFacts(this.baseWorld)) {
      return runTransaction(world, {
        changes: new FactDiff(this.baseWorld, this.baseWorld),
      });
    }
    return runTransaction(
      world,
      {
        validate: options.validate ?? this.options.validate ?? null,
        ensureContract: options.ensureContract ?? this.goalContract ?? this.options.ensureContract ?? null,
        strictMethods: options.strictMethods ?? this.options.strictMethods ?? false,
      },
      (copy) => {
        for (const edit of candidate.edits) {
          applyEdit(copy, edit, options.confirmedBy ?? null);
        }
      },
    );
  }
}

export function findRepairs(world: World, options: RepairOptions = {}): RepairReport {
  return searchRepairs(world, null, options);
}

export function findRepairsFor(
  world: World,
  goalContract: Contract,
  options: RepairOptions = {},
): RepairReport {
  return searchRepairs(world, goalContract, options);
}

function searchRepairs(
  world: World,
  goalContract: Contract | null,
  options: RepairOptions,
): RepairReport {
  if (options.baseline && options.baseline.schema !== world.schema) {
    throw new TypeError("The baseline and world must use the same schema.");
  }
  let previous = options.baseline ?? null;
  const baseCopy = world.clone();
  let initialConflicts: readonly Conflict[] = [];
  let initialContractViolations: readonly ContractViolation[] = [];

  try {
    const snap = baseCopy.reason({ strictMethods: options.strictMethods ?? false });
    previous = snap;
    const activeContract = goalContract ?? options.ensureContract ?? null;
    if (activeContract) {
      initialContractViolations = activeContract.validate(snap);
    }
  } catch (err) {
    if (err instanceof InconsistencyError) {
      initialConflicts = err.conflicts;
    } else {
      throw err;
    }
  }

  const maxChanges = options.maxChanges ?? 1;
  const limit = options.limit ?? 10;
  const maxTrials = options.maxTrials ?? 100;
  const requireValid = options.requireValid ?? true;
  const protectedFactSigs = new Set((options.protectFacts ?? []).map((e) => editKey(e)));
  const protectedSources = new Set(options.protectSources ?? []);
  const excluded: string[] = [];
  const rejected: string[] = [];

  const allowed = options.retract && new Set(options.retract.map(editKey));
  const allEdits = collectCandidateEdits(baseCopy, options.add ?? [], protectedFactSigs, protectedSources, excluded, allowed);

  // Spend a limited budget on the subjects of conflicts and failed checks first.
  const subjects = new Set([...initialConflicts, ...initialContractViolations].map(v => v.subject));
  const priority = (edit: RepairEdit) => editIds(edit).some(id => subjects.has(id)) ? 0 : 1;
  if (subjects.size) allEdits.sort((a, b) => priority(a) - priority(b));
  const inferenceCounts = { full: 0, incremental: 0, failed: 0 };
  const candidates: RepairCandidate[] = [];
  let trials = 0;
  let stopReason: RepairDiagnostics["stopReason"] = "completed";

  const tryCombination = (edits: readonly RepairEdit[]): void => {
    if (trials >= maxTrials) {
      stopReason = "max_trials";
      return;
    }
    if (candidates.some(c => c.edits.every(edit => edits.includes(edit)))) return;
    trials++;
    const copy = baseCopy.clone();
    const openedProperties: (readonly [string, string])[] = [];
    for (const edit of edits) {
      if (edit.kind === "add_value") {
        const rec = copy.get(edit.id);
        const raw = rec.get(edit.prop);
        if (rec.isClosed(edit.prop) || (raw != null && (!Array.isArray(raw) || raw.includes(edit.value)))) {
          rejected.push("Cannot add to a closed or occupied field: " + describeEdit(edit));
          return;
        }
      }
      if (edit.kind === "retract_value" && copy.has(edit.id) && copy.get(edit.id).isClosed(edit.prop)) {
        openedProperties.push(Object.freeze([edit.id, edit.prop] as const));
      } else if (edit.kind === "open_property") {
        openedProperties.push(Object.freeze([edit.id, edit.prop] as const));
      }
      applyEdit(copy, edit, null);
    }

    let snap: Snapshot;
    try {
      snap = copy.reason({ previous, strictMethods: options.strictMethods ?? false });
      inferenceCounts[snap.incremental ? "incremental" : "full"]++;
    } catch {
      inferenceCounts.failed++;
      rejected.push(`不整合が残存: ${edits.map(describeEdit).join(", ")}`);
      return;
    }

    const activeContract = goalContract ?? options.ensureContract ?? null;
    if (activeContract && activeContract.validate(snap).length > 0) {
      rejected.push(`契約違反: ${edits.map(describeEdit).join(", ")}`);
      return;
    }

    // Protection checks
    for (const [pid, ptype] of options.protectTypes ?? []) {
      if (!snap.hasRecord(pid) || !snap.instanceOf(pid, ptype)) {
        rejected.push(`保護型喪失 (:${pid} / :${ptype}): ${edits.map(describeEdit).join(", ")}`);
        return;
      }
    }
    for (const [pid, pmethod] of options.protectMethods ?? []) {
      if (!snap.hasRecord(pid) || snap.methodProviders(pid, pmethod).length === 0) {
        rejected.push(`保護メソッド喪失 (:${pid}.${pmethod}): ${edits.map(describeEdit).join(", ")}`);
        return;
      }
    }

    const violations = options.validate ? options.validate.validate(snap) : [];
    if (requireValid && violations.length > 0) {
      rejected.push(`検証違反: ${edits.map(describeEdit).join(", ")}`);
      return;
    }

    const diff = options.baseline?.diff(snap);
    const affectedIds = [...new Set([
      ...edits.flatMap(editIds), ...(diff?.changedIds ?? []), ...(diff?.addedIds ?? []), ...(diff?.removedIds ?? []),
    ])].sort();
    const affected = (field: "addedMethods" | "removedMethods" | "addedTypes" | "removedTypes") => {
      const rows: [string, readonly string[]][] = [];
      for (const id of diff?.changedIds ?? []) {
        const values = diff!.get(id)![field];
        if (values.length) rows.push([id, values]);
      }
      return Object.freeze(Object.fromEntries(rows));
    };
    const rank = computeRank(edits, baseCopy, violations.length, options);
    const frozenEdits = Object.freeze([...edits]);
    const savedWorld = copy.clone();

    candidates.push(
      Object.freeze({
        edits: frozenEdits,
        snapshot: snap,
        rank,
        sources: Object.freeze(collectEditSources(edits, baseCopy)),
        affectedIds: Object.freeze(affectedIds),
        lostMethods: affected("removedMethods"),
        addedMethods: affected("addedMethods"),
        lostTypes: affected("removedTypes"),
        addedTypes: affected("addedTypes"),
        openedProperties: Object.freeze(openedProperties),
        violations,
        toWorld: () => savedWorld.clone(),
        explain: () => frozenEdits.map(describeEdit).join(" / "),
      }),
    );
  };

  // Iterative deepening over combination size 1..maxChanges
  for (let size = 1; size <= maxChanges; size++) {
    if (trials >= maxTrials) {
      stopReason = "max_trials";
      break;
    }
    enumerateCombinations(allEdits, size, (combo) => {
      if (trials >= maxTrials) {
        stopReason = "max_trials";
        return false;
      }
      tryCombination(combo);
      return true;
    });
  }

  const count = (losses: RepairCandidate["lostTypes"]) =>
    Object.values(losses).reduce((n, list) => n + list.length, 0);
  candidates.sort((a, b) => a.violations.length - b.violations.length ||
    a.edits.length - b.edits.length || a.rank - b.rank ||
    count(a.lostMethods) - count(b.lostMethods) || count(a.lostTypes) - count(b.lostTypes) ||
    a.affectedIds.length - b.affectedIds.length);
  let truncated = stopReason === "max_trials";
  if (candidates.length > limit) {
    candidates.length = limit;
    if (stopReason === "completed") stopReason = "limit";
    truncated = true;
  }

  return new RepairReport({
    baseWorld: baseCopy,
    conflicts: initialConflicts,
    contractViolations: initialContractViolations,
    candidates,
    truncated,
    trials,
    diagnostics: {
      inferenceCounts: Object.freeze(inferenceCounts),
      stopReason,
      eligibleCount: allEdits.length,
      excluded: Object.freeze(excluded),
      rejected: Object.freeze(rejected),
      trials,
    },
    options,
    goalContract,
  });
}

function collectCandidateEdits(
  world: World,
  additions: readonly (
    | { readonly kind: "add_type"; readonly id: string; readonly concept: string }
    | { readonly kind: "add_value"; readonly id: string; readonly prop: string; readonly value: PropertyScalar }
  )[],
  protectedFacts: ReadonlySet<string>,
  protectedSources: ReadonlySet<string>,
  excluded: string[],
  allowed?: ReadonlySet<string>,
): RepairEdit[] {
  const edits: RepairEdit[] = [];
  const pushIfAllowed = (edit: RepairEdit): void => {
    const srcs = collectEditSources([edit], world);
    const adding = edit.kind === "add_type" || edit.kind === "add_value";
    if (!adding && allowed && !allowed.has(editKey(edit))) {
      excluded.push("Retraction not permitted: " + describeEdit(edit));
      return;
    }
    const opens = edit.kind === "retract_value" && world.get(edit.id).isClosed(edit.prop)
      && protectedFacts.has(editKey({ kind: "open_property", id: edit.id, prop: edit.prop }));
    if (opens || protectedFacts.has(editKey(edit))) {
      excluded.push(`保護事実: ${describeEdit(edit)}`);
      return;
    }
    if (srcs.some((s) => protectedSources.has(s))) {
      excluded.push(`保護出典: ${describeEdit(edit)}`);
      return;
    }
    edits.push(edit);
  };

  for (const [id, rec] of world.recordMap) {
    for (const t of rec.assertedTypes) {
      pushIfAllowed({ kind: "retract_type", id, concept: t });
    }
    for (const nt of rec.negativeTypes) {
      pushIfAllowed({ kind: "retract_not_type", id, concept: nt });
    }
    for (const prop of rec.closedProperties) {
      pushIfAllowed({ kind: "open_property", id, prop });
    }
    for (const [prop, raw] of rec.props) {
      if (raw == null) continue;
      const arr = Array.isArray(raw) ? raw : [raw];
      for (const v of arr) {
        pushIfAllowed({ kind: "retract_value", id, prop, value: v });
      }
    }
    for (const [prop, vals] of rec.negativeAssertions) {
      for (const v of vals) {
        pushIfAllowed({ kind: "retract_negative", id, prop, value: v });
      }
    }
  }
  for (const key of world.differentPairKeys) {
    const [left, right] = key.split("\0") as [string, string];
    pushIfAllowed({ kind: "retract_different", left, right });
  }
  for (const [left, right] of world.assertedIdentityPairs) {
    pushIfAllowed({ kind: "retract_same", left, right });
  }
  for (const add of additions) {
    pushIfAllowed(add);
  }
  return edits;
}

function applyEdit(world: World, edit: RepairEdit, confirmedBy: string | null): void {
  switch (edit.kind) {
    case "retract_type":
      world.get(edit.id).retractType(edit.concept);
      break;
    case "retract_not_type":
      world.get(edit.id).retractNotType(edit.concept);
      break;
    case "retract_value":
      world.get(edit.id).retractValue(edit.prop, edit.value);
      break;
    case "retract_negative":
      world.get(edit.id).retractNot(edit.prop, edit.value);
      break;
    case "open_property":
      world.get(edit.id).openProperty(edit.prop);
      break;
    case "retract_different":
      world.retractDifferent(edit.left, edit.right);
      break;
    case "retract_same":
      world.retractSame(edit.left, edit.right);
      break;
    case "add_type":
      world.get(edit.id).assertType(edit.concept, confirmedBy ? { source: confirmedBy } : {});
      break;
    case "add_value": {
      const rec = world.get(edit.id);
      const cur = rec.get(edit.prop);
      rec.set(edit.prop, Array.isArray(cur) ? [...cur, edit.value] : edit.value);
      if (confirmedBy) rec.factSources.add(valueSlotKey(edit.prop, edit.value), confirmedBy);
      break;
    }
  }
}

function enumerateCombinations<T>(
  items: readonly T[],
  size: number,
  visit: (combo: readonly T[]) => boolean,
): void {
  const chosen: T[] = [];
  const step = (start: number): boolean => {
    if (chosen.length === size) return visit(chosen);
    for (let i = start; i <= items.length - (size - chosen.length); i++) {
      chosen.push(items[i]!);
      const cont = step(i + 1);
      chosen.pop();
      if (!cont) return false;
    }
    return true;
  };
  step(0);
}

function editKey(edit: RepairEdit): string {
  return JSON.stringify(edit, Object.keys(edit).sort());
}

function editsSignature(edits: readonly RepairEdit[]): string {
  return JSON.stringify(edits.map(editKey).sort());
}

function editIds(edit: RepairEdit): readonly string[] {
  if ("id" in edit) return [edit.id];
  return [edit.left, edit.right];
}

function describeEdit(edit: RepairEdit): string {
  switch (edit.kind) {
    case "retract_type":
      return `:${edit.id} から型 :${edit.concept} を撤回`;
    case "retract_not_type":
      return `:${edit.id} から非所属 :${edit.concept} を撤回`;
    case "retract_value":
      return `:${edit.id} の :${edit.prop} から ${JSON.stringify(edit.value)} を撤回`;
    case "retract_negative":
      return `:${edit.id} の :${edit.prop} から否定 ${JSON.stringify(edit.value)} を撤回`;
    case "open_property":
      return `:${edit.id} の :${edit.prop} の閉鎖を解除`;
    case "retract_different":
      return `:${edit.left} と :${edit.right} の相異性を撤回`;
    case "retract_same":
      return `:${edit.left} と :${edit.right} の同一性を撤回`;
    case "add_type":
      return `:${edit.id} に型 :${edit.concept} を追加`;
    case "add_value":
      return `:${edit.id} の :${edit.prop} に ${JSON.stringify(edit.value)} を追加`;
  }
}

function collectEditSources(edits: readonly RepairEdit[], world: World): string[] {
  const srcs = new Set<string>();
  for (const edit of edits) {
    if (!("id" in edit) || !world.has(edit.id)) continue;
    const rec = world.get(edit.id);
    const include = (slot: string) => rec.factSources.get(slot).forEach(s => srcs.add(s));
    switch (edit.kind) {
      case "retract_type": include(typeSlotKey(edit.concept)); break;
      case "retract_not_type": include(negTypeSlotKey(edit.concept)); break;
      case "retract_negative": include(negativeSlotKey(edit.prop, edit.value)); break;
      case "retract_value":
        include(valueSlotKey(edit.prop, edit.value));
        include(closedSlotKey(edit.prop));
        break;
      case "open_property": include(closedSlotKey(edit.prop)); break;
    }
  }
  return [...srcs].sort();
}

function computeRank(
  edits: readonly RepairEdit[],
  world: World,
  violationCount: number,
  options: RepairOptions,
): number {
  let score = edits.length * 10 + violationCount * 100;
  const preferred = new Set(options.preferRetracting ?? []);
  const weights = options.sourceWeights ?? {};
  for (const src of collectEditSources(edits, world)) {
    if (preferred.has(src)) score -= 5;
    if (src in weights) score += weights[src]!;
  }
  return score;
}
