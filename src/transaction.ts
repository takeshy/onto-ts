import { Conflict, InconsistencyError, MethodConflictError } from "./conflict.ts";
import type { Contract, ContractViolation } from "./contract.ts";
import { FactDiff } from "./fact-diff.ts";
import type { Snapshot } from "./snapshot.ts";
import type { ValidationProfile, ValidationViolation } from "./validation.ts";
import type { World } from "./world.ts";

export interface TransactionOptions {
  readonly validate?: ValidationProfile | null;
  readonly ensureContract?: Contract | null;
  readonly strictMethods?: boolean;
  readonly changes?: FactDiff | null;
}

export class TransactionResult {
  readonly committed: boolean;
  readonly stale: boolean;
  readonly inputDiff: FactDiff | null;
  readonly snapshot: Snapshot | null;
  readonly violations: readonly ValidationViolation[];
  readonly contractViolations: readonly ContractViolation[];
  readonly conflicts: readonly Conflict[];
  readonly methodConflicts: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
  readonly error: Error | null;

  constructor(params: {
    committed: boolean;
    stale?: boolean;
    inputDiff?: FactDiff | null;
    snapshot?: Snapshot | null;
    violations?: readonly ValidationViolation[];
    contractViolations?: readonly ContractViolation[];
    conflicts?: readonly Conflict[];
    methodConflicts?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
    error?: Error | null;
  }) {
    this.committed = params.committed;
    this.stale = params.stale ?? false;
    this.inputDiff = params.inputDiff ?? null;
    this.snapshot = params.snapshot ?? null;
    this.violations = Object.freeze([...(params.violations ?? [])]);
    this.contractViolations = Object.freeze([...(params.contractViolations ?? [])]);
    this.conflicts = Object.freeze([...(params.conflicts ?? [])]);
    this.methodConflicts = params.methodConflicts ?? Object.freeze({});
    this.error = params.error ?? null;
    Object.freeze(this);
  }
}

export function runTransaction(
  world: World,
  options: TransactionOptions = {},
  edit?: (copy: World) => void,
): TransactionResult {
  const initialWorld = world.clone();
  const initialSig = initialWorld.factsSignature();

  if (options.changes) {
    if (!world.sameFacts(options.changes.beforeWorld)) {
      return new TransactionResult({
        committed: false,
        stale: true,
        inputDiff: new FactDiff(options.changes.beforeWorld, world),
      });
    }
  }

  const working = options.changes ? options.changes.afterWorld.clone() : world.clone();
  try {
    if (edit) edit(working);
  } catch (err) {
    return new TransactionResult({
      committed: false,
      error: err instanceof Error ? err : new Error(String(err)),
    });
  }

  if (world.factsSignature() !== initialSig) {
    return new TransactionResult({
      committed: false,
      stale: true,
      inputDiff: new FactDiff(initialWorld, world),
    });
  }

  let snap: Snapshot;
  try {
    snap = working.reason({ strictMethods: options.strictMethods ?? false });
  } catch (err) {
    if (err instanceof InconsistencyError) {
      return new TransactionResult({
        committed: false,
        conflicts: err.conflicts,
        error: err,
      });
    }
    if (err instanceof MethodConflictError) {
      return new TransactionResult({
        committed: false,
        methodConflicts: err.conflicts,
        error: err,
      });
    }
    return new TransactionResult({
      committed: false,
      error: err instanceof Error ? err : new Error(String(err)),
    });
  }

  const violations = options.validate ? options.validate.validate(snap) : [];
  const contractViolations = options.ensureContract ? options.ensureContract.validate(snap) : [];
  if (violations.length > 0 || contractViolations.length > 0) {
    return new TransactionResult({
      committed: false,
      snapshot: snap,
      violations,
      contractViolations,
    });
  }

  const diff = new FactDiff(initialWorld, working);
  world.replaceStateFrom(working);
  return new TransactionResult({
    committed: true,
    inputDiff: diff,
    snapshot: snap,
  });
}
