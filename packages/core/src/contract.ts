import type { Schema } from "./schema.ts";
import type { ClassificationStatus, Snapshot } from "./snapshot.ts";
import { conceptName, type ConceptRef } from "./types.ts";

export interface ContractViolation {
  readonly subject: string;
  readonly kind: string;
  readonly message: string;
}

export type ContractCheck =
  | {
      readonly kind: "type_status";
      readonly id: string;
      readonly concept: string;
      readonly expected: ClassificationStatus;
    }
  | {
      readonly kind: "responds_to";
      readonly id: string;
      readonly method: string;
      readonly providedBy: string | null;
    }
  | {
      readonly kind: "value_status";
      readonly id: string;
      readonly prop: string;
      readonly value: unknown;
      readonly expected: ClassificationStatus;
    }
  | {
      readonly kind: "each_instance";
      readonly concept: string;
      readonly baselineIds: readonly string[] | null;
      readonly check: (id: string, snap: Snapshot) => readonly ContractViolation[];
    };

export interface ContractBuilder {
  entails(id: string, concept: ConceptRef): void;
  refutes(id: string, concept: ConceptRef): void;
  unknown(id: string, concept: ConceptRef): void;
  respondsTo(id: string, method: string, options?: { readonly providedBy?: ConceptRef | null }): void;
  entailsValue(id: string, prop: string, value: unknown): void;
  refutesValue(id: string, prop: string, value: unknown): void;
  unknownValue(id: string, prop: string, value: unknown): void;
  eachInstanceOf(
    concept: ConceptRef,
    optionsOrSetup:
      | { readonly baseline?: Snapshot | null }
      | ((item: ContractItemBuilder) => void),
    setup?: (item: ContractItemBuilder) => void,
  ): void;
}

export interface ContractItemBuilder {
  entails(concept: ConceptRef): void;
  refutes(concept: ConceptRef): void;
  unknown(concept: ConceptRef): void;
  respondsTo(method: string, options?: { readonly providedBy?: ConceptRef | null }): void;
  entailsValue(prop: string, value: unknown): void;
  refutesValue(prop: string, value: unknown): void;
  unknownValue(prop: string, value: unknown): void;
}

export class Contract {
  readonly schema: Schema;
  readonly checks: readonly ContractCheck[];
  private readonly setupFn: (c: ContractBuilder) => void;

  constructor(schema: Schema, setup: (c: ContractBuilder) => void) {
    this.schema = schema;
    this.setupFn = setup;
    const checks: ContractCheck[] = [];

    const builder: ContractBuilder = {
      entails: (id, ref) => {
        const name = conceptName(ref);
        schema.conceptMeta(name);
        checks.push(Object.freeze({ kind: "type_status", id, concept: name, expected: "entailed" }));
      },
      refutes: (id, ref) => {
        const name = conceptName(ref);
        schema.conceptMeta(name);
        checks.push(Object.freeze({ kind: "type_status", id, concept: name, expected: "refuted" }));
      },
      unknown: (id, ref) => {
        const name = conceptName(ref);
        schema.conceptMeta(name);
        checks.push(Object.freeze({ kind: "type_status", id, concept: name, expected: "unknown" }));
      },
      respondsTo: (id, method, opts) => {
        const providedBy = opts?.providedBy ? conceptName(opts.providedBy) : null;
        if (providedBy) schema.conceptMeta(providedBy);
        checks.push(Object.freeze({ kind: "responds_to", id, method, providedBy }));
      },
      entailsValue: (id, prop, value) => {
        schema.property(prop);
        checks.push(Object.freeze({ kind: "value_status", id, prop, value, expected: "entailed" }));
      },
      refutesValue: (id, prop, value) => {
        schema.property(prop);
        checks.push(Object.freeze({ kind: "value_status", id, prop, value, expected: "refuted" }));
      },
      unknownValue: (id, prop, value) => {
        schema.property(prop);
        checks.push(Object.freeze({ kind: "value_status", id, prop, value, expected: "unknown" }));
      },
      eachInstanceOf: (ref, optionsOrSetup, maybeSetup) => {
        const name = conceptName(ref);
        schema.conceptMeta(name);
        const fn = typeof optionsOrSetup === "function" ? optionsOrSetup : maybeSetup!;
        const baseline = typeof optionsOrSetup === "function" ? null : (optionsOrSetup.baseline ?? null);
        const baselineIds = baseline
          ? Object.freeze(baseline.instancesOf(name).map((i) => i.id))
          : null;

        const itemCheck = (id: string, snap: Snapshot): readonly ContractViolation[] => {
          const itemChecks: ContractCheck[] = [];
          const ib: ContractItemBuilder = {
            entails: (c) =>
              itemChecks.push({ kind: "type_status", id, concept: conceptName(c), expected: "entailed" }),
            refutes: (c) =>
              itemChecks.push({ kind: "type_status", id, concept: conceptName(c), expected: "refuted" }),
            unknown: (c) =>
              itemChecks.push({ kind: "type_status", id, concept: conceptName(c), expected: "unknown" }),
            respondsTo: (m, opts) =>
              itemChecks.push({
                kind: "responds_to",
                id,
                method: m,
                providedBy: opts?.providedBy ? conceptName(opts.providedBy) : null,
              }),
            entailsValue: (p, v) =>
              itemChecks.push({ kind: "value_status", id, prop: p, value: v, expected: "entailed" }),
            refutesValue: (p, v) =>
              itemChecks.push({ kind: "value_status", id, prop: p, value: v, expected: "refuted" }),
            unknownValue: (p, v) =>
              itemChecks.push({ kind: "value_status", id, prop: p, value: v, expected: "unknown" }),
          };
          fn(ib);
          return evaluateChecks(snap, itemChecks);
        };

        checks.push(
          Object.freeze({
            kind: "each_instance",
            concept: name,
            baselineIds,
            check: itemCheck,
          }),
        );
      },
    };

    setup(builder);
    this.checks = Object.freeze(checks);
    Object.freeze(this);
  }

  validate(snapshot: Snapshot): readonly ContractViolation[] {
    return Object.freeze(evaluateChecks(snapshot, this.checks));
  }

  forSchema(newSchema: Schema): Contract {
    if (newSchema.prefix !== this.schema.prefix) {
      throw new TypeError("forSchema には同じ prefix のスキーマが必要です");
    }
    return new Contract(newSchema, this.setupFn);
  }
}

function evaluateChecks(snapshot: Snapshot, checks: readonly ContractCheck[]): ContractViolation[] {
  const out: ContractViolation[] = [];
  for (const check of checks) {
    switch (check.kind) {
      case "type_status": {
        if (!snapshot.hasRecord(check.id)) {
          out.push(
            Object.freeze({
              subject: check.id,
              kind: check.expected,
              message: `個体 :${check.id} が存在しません。`,
            }),
          );
          break;
        }
        const actual = snapshot.status(check.id, check.concept);
        if (actual !== check.expected) {
          out.push(
            Object.freeze({
              subject: check.id,
              kind: check.expected,
              message: `:${check.id} の :${check.concept} は ${check.expected} を期待しましたが ${actual} でした。`,
            }),
          );
        }
        break;
      }
      case "responds_to": {
        if (!snapshot.hasRecord(check.id)) {
          out.push(
            Object.freeze({
              subject: check.id,
              kind: "responds_to",
              message: `個体 :${check.id} が存在しません。`,
            }),
          );
          break;
        }
        const providers = snapshot.methodProviders(check.id, check.method);
        if (providers.length === 0) {
          out.push(
            Object.freeze({
              subject: check.id,
              kind: "responds_to",
              message: `:${check.id} はメソッド ${check.method} を持ちません。`,
            }),
          );
        } else if (check.providedBy && providers[0] !== check.providedBy) {
          out.push(
            Object.freeze({
              subject: check.id,
              kind: "responds_to",
              message: `:${check.id} の ${check.method} は :${check.providedBy} ではなく :${providers[0]} が提供しています。`,
            }),
          );
        }
        break;
      }
      case "value_status": {
        if (!snapshot.hasRecord(check.id)) {
          out.push(
            Object.freeze({
              subject: check.id,
              kind: check.expected,
              message: `個体 :${check.id} が存在しません。`,
            }),
          );
          break;
        }
        const actual = snapshot.classifyValue(check.id, check.prop, check.value);
        if (actual !== check.expected) {
          out.push(
            Object.freeze({
              subject: check.id,
              kind: check.expected,
              message: `:${check.id} の :${check.prop}=${JSON.stringify(check.value)} は ${check.expected} を期待しましたが ${actual} でした。`,
            }),
          );
        }
        break;
      }
      case "each_instance": {
        if (check.baselineIds) {
          for (const baseId of check.baselineIds) {
            if (!snapshot.hasRecord(baseId) || !snapshot.instanceOf(baseId, check.concept)) {
              out.push(
                Object.freeze({
                  subject: baseId,
                  kind: "each_instance",
                  message: `基準時の :${check.concept} インスタンス :${baseId} が所属を失いました。`,
                }),
              );
            }
          }
        }
        for (const inst of snapshot.instancesOf(check.concept)) {
          out.push(...check.check(inst.id, snapshot));
        }
        break;
      }
    }
  }
  return out;
}

export function contract(schema: Schema, setup: (c: ContractBuilder) => void): Contract {
  return new Contract(schema, setup);
}
