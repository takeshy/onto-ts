import { Conflict, InconsistencyError } from "./conflict.ts";
import { SnapshotDiff } from "./diff.ts";
import type { Snapshot } from "./snapshot.ts";
import type { World } from "./world.ts";

export class Preview {
  readonly before: Snapshot;
  readonly after: Snapshot | null;
  readonly diff: SnapshotDiff | null;
  readonly issues: readonly string[];
  readonly conflicts: readonly Conflict[];

  constructor(
    before: Snapshot,
    after: Snapshot | null,
    issues: readonly string[],
    conflicts: readonly Conflict[],
  ) {
    this.before = before;
    this.after = after;
    this.diff = after ? new SnapshotDiff(before, after) : null;
    this.issues = Object.freeze([...issues]);
    this.conflicts = Object.freeze([...conflicts]);
    Object.freeze(this);
  }

  get snapshot(): Snapshot | null {
    return this.after;
  }

  get success(): boolean {
    return this.after !== null && this.issues.length === 0 && this.conflicts.length === 0;
  }

  explain(): string {
    if (this.success) {
      if (!this.diff || this.diff.empty) return "推論結果に変化はありません。";
      return `変更された個体: ${this.diff.changedIds.join(", ")}`;
    }
    const lines: string[] = [...this.issues];
    for (const c of this.conflicts) lines.push(c.message);
    return lines.join("\n");
  }
}

export function runWhatIf(
  source: World | Snapshot,
  edit: (copy: World) => void,
  options: { readonly strictMethods?: boolean } = {},
): Preview {
  const before = "reason" in source ? source.reason() : source;
  const copy = "clone" in source ? source.clone() : source.toWorld();
  edit(copy);
  try {
    const after = copy.reason({ previous: before, strictMethods: options.strictMethods ?? false });
    return new Preview(before, after, [], []);
  } catch (err) {
    if (err instanceof InconsistencyError) {
      return new Preview(before, null, [], err.conflicts);
    }
    return new Preview(before, null, [err instanceof Error ? err.message : String(err)], []);
  }
}
