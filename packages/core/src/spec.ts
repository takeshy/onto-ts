import { InconsistencyError, SpecFailure } from "./conflict.ts";
import type { Schema } from "./schema.ts";
import type { ClassificationStatus } from "./snapshot.ts";
import { conceptName, type ConceptRef } from "./types.ts";
import type { World } from "./world.ts";

export interface SpecResult {
  readonly scenarios: number;
  readonly assertions: number;
}

export interface ScenarioBuilder {
  readonly world: World;
  entails(id: string, concept: ConceptRef): void;
  refutes(id: string, concept: ConceptRef): void;
  unknown(id: string, concept: ConceptRef): void;
  respondsTo(id: string, method: string, options?: { readonly providedBy?: ConceptRef | null }): void;
  inconsistent(): void;
}

export interface SpecBuilder {
  scenario(name: string, run: (s: ScenarioBuilder) => void): void;
}

export function spec(schema: Schema, setup: (s: SpecBuilder) => void): SpecResult {
  let scenarios = 0;
  let assertions = 0;
  const failures: string[] = [];

  const builder: SpecBuilder = {
    scenario: (name, run) => {
      scenarios++;
      const world = schema.newWorld();
      const expectations: (
        | { readonly kind: "type"; readonly id: string; readonly concept: string; readonly expected: ClassificationStatus }
        | { readonly kind: "responds_to"; readonly id: string; readonly method: string; readonly providedBy: string | null }
      )[] = [];
      let expectInconsistent = false;

      const sb: ScenarioBuilder = {
        world,
        entails: (id, ref) => {
          assertions++;
          expectations.push({ kind: "type", id, concept: conceptName(ref), expected: "entailed" });
        },
        refutes: (id, ref) => {
          assertions++;
          expectations.push({ kind: "type", id, concept: conceptName(ref), expected: "refuted" });
        },
        unknown: (id, ref) => {
          assertions++;
          expectations.push({ kind: "type", id, concept: conceptName(ref), expected: "unknown" });
        },
        respondsTo: (id, method, opts) => {
          assertions++;
          expectations.push({
            kind: "responds_to",
            id,
            method,
            providedBy: opts?.providedBy ? conceptName(opts.providedBy) : null,
          });
        },
        inconsistent: () => {
          assertions++;
          expectInconsistent = true;
        },
      };

      run(sb);

      if (expectInconsistent) {
        try {
          world.reason();
          failures.push(`[${name}] 不整合を期待しましたが推論が成功しました。`);
        } catch (err) {
          if (!(err instanceof InconsistencyError)) {
            failures.push(`[${name}] 予期しない例外: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        return;
      }

      try {
        const snap = world.reason();
        for (const exp of expectations) {
          if (exp.kind === "type") {
            const actual = snap.status(exp.id, exp.concept);
            if (actual !== exp.expected) {
              failures.push(
                `[${name}] :${exp.id} の :${exp.concept} は ${exp.expected} を期待しましたが ${actual} でした。`,
              );
            }
          } else {
            const providers = snap.methodProviders(exp.id, exp.method);
            if (providers.length === 0) {
              failures.push(`[${name}] :${exp.id} はメソッド ${exp.method} を持ちません。`);
            } else if (exp.providedBy && providers[0] !== exp.providedBy) {
              failures.push(
                `[${name}] :${exp.id} の ${exp.method} は :${exp.providedBy} ではなく :${providers[0]} が提供しています。`,
              );
            }
          }
        }
      } catch (err) {
        failures.push(`[${name}] 推論が失敗しました: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };

  setup(builder);

  if (failures.length > 0) {
    throw new SpecFailure(failures);
  }

  return Object.freeze({ scenarios, assertions });
}
