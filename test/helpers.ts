// Ruby 版のテストを移植するための補助関数。
import assert from "node:assert/strict";
import { InconsistencyError, type Evidence, type Snapshot, type World } from "../src/index.ts";

/** Ruby の assert_kind_of に当たる。分類が entailed か。 */
export function isA(snap: Snapshot, id: string, concept: string): boolean {
  return snap.status(id, concept) === "entailed";
}

/** Ruby の respond_to? に当たる。投影した個体がメソッドを持つか。 */
export function responds(snap: Snapshot, id: string, method: string): boolean {
  return typeof (snap.get(id) as unknown as Record<string, unknown>)[method] === "function";
}

export function call(snap: Snapshot, id: string, method: string): unknown {
  const fn = (snap.get(id) as unknown as Record<string, () => unknown>)[method];
  assert.equal(typeof fn, "function", `:${id} has no method ${method}`);
  return fn!.call(snap.get(id));
}

/** Ruby の Array(snapshot.property_value(id, prop)) に当たる。 */
export function values(snap: Snapshot, id: string, prop: string): readonly unknown[] {
  return snap.hasRecord(id) ? [...snap.propertyValues(id, prop)].sort() : [];
}

export function inconsistent(world: World): InconsistencyError {
  try {
    world.reason();
  } catch (error) {
    if (error instanceof InconsistencyError) return error;
    throw error;
  }
  assert.fail("expected InconsistencyError");
}

export function conflictText(error: InconsistencyError): string {
  return error.conflicts.map((c) => c.toText()).join("\n");
}

export function text(evidence: Evidence | null | undefined): string {
  assert.ok(evidence, "expected evidence");
  return evidence.toText();
}
