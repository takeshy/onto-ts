import type { PropertyScalar } from "./property.ts";
import type { Schema } from "./schema.ts";
import { Snapshot } from "./snapshot.ts";
import { conceptName, type ConceptRef } from "./types.ts";
import type { World } from "./world.ts";

export interface ValidationViolation {
  readonly subject: string;
  readonly concept: string;
  readonly property: string;
  readonly rule: string;
  readonly message: string;
}

export type ValidationRule =
  | { readonly kind: "required"; readonly prop: string }
  | {
      readonly kind: "required_if";
      readonly prop: string;
      readonly whenProp: string;
      readonly whenValue: PropertyScalar;
    }
  | { readonly kind: "min_value"; readonly prop: string; readonly min: number }
  | { readonly kind: "max_value"; readonly prop: string; readonly max: number }
  | { readonly kind: "min_length"; readonly prop: string; readonly min: number }
  | { readonly kind: "max_length"; readonly prop: string; readonly max: number }
  | { readonly kind: "pattern"; readonly prop: string; readonly pattern: RegExp }
  | { readonly kind: "min_count"; readonly prop: string; readonly min: number }
  | { readonly kind: "max_count"; readonly prop: string; readonly max: number }
  | { readonly kind: "closed"; readonly prop: string }
  | { readonly kind: "registered"; readonly prop: string }
  | { readonly kind: "current_terms"; readonly prop: string }
  | {
      readonly kind: "allowed_terms";
      readonly prop: string;
      readonly terms: readonly string[];
      readonly includeNarrower: boolean;
    };

export interface ConceptRuleBuilder {
  required(prop: string): void;
  requiredIf(prop: string, condition: { readonly prop: string; readonly value: PropertyScalar }): void;
  minValue(prop: string, min: number): void;
  maxValue(prop: string, max: number): void;
  minLength(prop: string, min: number): void;
  maxLength(prop: string, max: number): void;
  pattern(prop: string, regex: RegExp | string): void;
  minCount(prop: string, min: number): void;
  maxCount(prop: string, max: number): void;
  closed(prop: string): void;
  registered(prop: string): void;
  currentTerms(prop: string): void;
  allowedTerms(
    prop: string,
    terms: readonly string[],
    options?: { readonly includeNarrower?: boolean },
  ): void;
}

export interface ProfileBuilder {
  concept(ref: ConceptRef, setup: (r: ConceptRuleBuilder) => void): void;
}

export class ValidationProfile {
  readonly schema: Schema;
  readonly rules: ReadonlyMap<string, readonly ValidationRule[]>;

  constructor(schema: Schema, setup: (p: ProfileBuilder) => void) {
    this.schema = schema;
    const ruleMap = new Map<string, ValidationRule[]>();

    const builder: ProfileBuilder = {
      concept: (ref, conceptSetup) => {
        const name = conceptName(ref);
        schema.conceptMeta(name);
        let list = ruleMap.get(name);
        if (!list) {
          list = [];
          ruleMap.set(name, list);
        }
        const rb: ConceptRuleBuilder = {
          required: (prop) => {
            schema.property(prop);
            list!.push(Object.freeze({ kind: "required", prop }));
          },
          requiredIf: (prop, cond) => {
            schema.property(prop);
            schema.property(cond.prop).normalizeOne(cond.value);
            list!.push(
              Object.freeze({
                kind: "required_if",
                prop,
                whenProp: cond.prop,
                whenValue: cond.value,
              }),
            );
          },
          minValue: (prop, min) => {
            const spec = schema.property(prop);
            if (spec.type !== "integer") throw new TypeError(`:${prop} には integer 型が必要です`);
            list!.push(Object.freeze({ kind: "min_value", prop, min }));
          },
          maxValue: (prop, max) => {
            const spec = schema.property(prop);
            if (spec.type !== "integer") throw new TypeError(`:${prop} には integer 型が必要です`);
            list!.push(Object.freeze({ kind: "max_value", prop, max }));
          },
          minLength: (prop, min) => {
            const spec = schema.property(prop);
            if (spec.type !== "string") throw new TypeError(`:${prop} には string 型が必要です`);
            list!.push(Object.freeze({ kind: "min_length", prop, min }));
          },
          maxLength: (prop, max) => {
            const spec = schema.property(prop);
            if (spec.type !== "string") throw new TypeError(`:${prop} には string 型が必要です`);
            list!.push(Object.freeze({ kind: "max_length", prop, max }));
          },
          pattern: (prop, regex) => {
            const spec = schema.property(prop);
            if (spec.type !== "string") throw new TypeError(`:${prop} には string 型が必要です`);
            const re = typeof regex === "string" ? new RegExp(regex) : regex;
            list!.push(Object.freeze({ kind: "pattern", prop, pattern: re }));
          },
          minCount: (prop, min) => {
            schema.property(prop);
            list!.push(Object.freeze({ kind: "min_count", prop, min }));
          },
          maxCount: (prop, max) => {
            schema.property(prop);
            list!.push(Object.freeze({ kind: "max_count", prop, max }));
          },
          closed: (prop) => {
            schema.objectProperty(prop);
            list!.push(Object.freeze({ kind: "closed", prop }));
          },
          registered: (prop) => {
            schema.objectProperty(prop);
            list!.push(Object.freeze({ kind: "registered", prop }));
          },
          currentTerms: (prop) => {
            const spec = schema.property(prop);
            if (!spec.vocabulary) throw new TypeError(`:${prop} には語彙プロパティが必要です`);
            list!.push(Object.freeze({ kind: "current_terms", prop }));
          },
          allowedTerms: (prop, terms, opts) => {
            const spec = schema.property(prop);
            if (!spec.vocabulary) throw new TypeError(`:${prop} には語彙プロパティが必要です`);
            const vocab = schema.vocabulary(spec.vocabulary);
            for (const t of terms) vocab.get(t);
            list!.push(
              Object.freeze({
                kind: "allowed_terms",
                prop,
                terms: Object.freeze([...terms]),
                includeNarrower: opts?.includeNarrower ?? false,
              }),
            );
          },
        };
        conceptSetup(rb);
      },
    };

    setup(builder);
    const frozen = new Map<string, readonly ValidationRule[]>();
    for (const [k, v] of ruleMap) {
      frozen.set(k, Object.freeze(v));
    }
    this.rules = frozen;
    Object.freeze(this);
  }

  validate(target: World | Snapshot): readonly ValidationViolation[] {
    const snap = target instanceof Snapshot ? target : target.reason();
    const violations: ValidationViolation[] = [];

    for (const [concept, ruleList] of this.rules) {
      for (const [id, rec] of snap.records) {
        if (!snap.instanceOf(id, concept)) continue;
        for (const rule of ruleList) {
          const vals = [...new Set(snap.propertyValues(id, rule.prop))];
          switch (rule.kind) {
            case "required":
              if (vals.length === 0) {
                violations.push(
                  Object.freeze({
                    subject: id,
                    concept,
                    property: rule.prop,
                    rule: "required",
                    message: `:${id} (:${concept}) の :${rule.prop} は必須です。`,
                  }),
                );
              }
              break;
            case "required_if": {
              const condVals = snap.propertyValues(id, rule.whenProp);
              if (condVals.includes(rule.whenValue) && vals.length === 0) {
                violations.push(
                  Object.freeze({
                    subject: id,
                    concept,
                    property: rule.prop,
                    rule: "required_if",
                    message: `:${id} (:${concept}) は :${rule.whenProp}=${JSON.stringify(rule.whenValue)} のため :${rule.prop} が必須です。`,
                  }),
                );
              }
              break;
            }
            case "min_value":
              for (const v of vals) {
                if (typeof v === "number" && v < rule.min) {
                  violations.push(
                    Object.freeze({
                      subject: id,
                      concept,
                      property: rule.prop,
                      rule: "min_value",
                      message: `:${id} の :${rule.prop} (${v}) は下限 ${rule.min} 未満です。`,
                    }),
                  );
                }
              }
              break;
            case "max_value":
              for (const v of vals) {
                if (typeof v === "number" && v > rule.max) {
                  violations.push(
                    Object.freeze({
                      subject: id,
                      concept,
                      property: rule.prop,
                      rule: "max_value",
                      message: `:${id} の :${rule.prop} (${v}) は上限 ${rule.max} を超えています。`,
                    }),
                  );
                }
              }
              break;
            case "min_length":
              for (const v of vals) {
                if (typeof v === "string" && v.length < rule.min) {
                  violations.push(
                    Object.freeze({
                      subject: id,
                      concept,
                      property: rule.prop,
                      rule: "min_length",
                      message: `:${id} の :${rule.prop} の長さが下限 ${rule.min} 未満です。`,
                    }),
                  );
                }
              }
              break;
            case "max_length":
              for (const v of vals) {
                if (typeof v === "string" && v.length > rule.max) {
                  violations.push(
                    Object.freeze({
                      subject: id,
                      concept,
                      property: rule.prop,
                      rule: "max_length",
                      message: `:${id} の :${rule.prop} の長さが上限 ${rule.max} を超えています。`,
                    }),
                  );
                }
              }
              break;
            case "pattern":
              for (const v of vals) {
                if (typeof v === "string" && !rule.pattern.test(v)) {
                  violations.push(
                    Object.freeze({
                      subject: id,
                      concept,
                      property: rule.prop,
                      rule: "pattern",
                      message: `:${id} の :${rule.prop} (${JSON.stringify(v)}) がパターン ${String(rule.pattern)} に一致しません。`,
                    }),
                  );
                }
              }
              break;
            case "min_count":
              if (vals.length < rule.min) {
                violations.push(
                  Object.freeze({
                    subject: id,
                    concept,
                    property: rule.prop,
                    rule: "min_count",
                    message: `:${id} の :${rule.prop} の件数 (${vals.length}) が下限 ${rule.min} 未満です。`,
                  }),
                );
              }
              break;
            case "max_count":
              if (vals.length > rule.max) {
                violations.push(
                  Object.freeze({
                    subject: id,
                    concept,
                    property: rule.prop,
                    rule: "max_count",
                    message: `:${id} の :${rule.prop} の件数 (${vals.length}) が上限 ${rule.max} を超えています。`,
                  }),
                );
              }
              break;
            case "closed":
              if (!rec.closedProperties.has(rule.prop)) {
                violations.push(
                  Object.freeze({
                    subject: id,
                    concept,
                    property: rule.prop,
                    rule: "closed",
                    message: `:${id} の :${rule.prop} は閉鎖されている必要があります。`,
                  }),
                );
              }
              break;
            case "registered":
              for (const v of vals) {
                if (typeof v === "string" && !snap.hasRecord(v)) {
                  violations.push(
                    Object.freeze({
                      subject: id,
                      concept,
                      property: rule.prop,
                      rule: "registered",
                      message: `:${id} の :${rule.prop} の参照先 :${v} が未登録です。`,
                    }),
                  );
                }
              }
              break;
            case "current_terms": {
              const vocabName = this.schema.property(rule.prop).vocabulary!;
              const vocab = this.schema.vocabulary(vocabName);
              for (const v of vals) {
                if (typeof v === "string" && vocab.has(v) && vocab.get(v).deprecated) {
                  violations.push(
                    Object.freeze({
                      subject: id,
                      concept,
                      property: rule.prop,
                      rule: "current_terms",
                      message: `:${id} の :${rule.prop} に非推奨語 :${v} が使われています。`,
                    }),
                  );
                }
              }
              break;
            }
            case "allowed_terms": {
              const vocabName = this.schema.property(rule.prop).vocabulary!;
              const vocab = this.schema.vocabulary(vocabName);
              const allowed = new Set<string>(rule.terms);
              if (rule.includeNarrower) {
                for (const t of rule.terms) {
                  for (const desc of vocab.get(t).descendants()) {
                    allowed.add(desc.name);
                  }
                }
              }
              for (const v of vals) {
                if (typeof v === "string" && !allowed.has(v)) {
                  violations.push(
                    Object.freeze({
                      subject: id,
                      concept,
                      property: rule.prop,
                      rule: "allowed_terms",
                      message: `:${id} の :${rule.prop} に許可されていない語 :${v} が使われています。`,
                    }),
                  );
                }
              }
              break;
            }
          }
        }
      }
    }

    return Object.freeze(violations);
  }

  toShacl(): string {
    const lines: string[] = [
      `@prefix : <${this.schema.prefix}> .`,
      "@prefix sh: <http://www.w3.org/ns/shacl#> .",
      "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .",
      "",
    ];
    for (const [concept, ruleList] of this.rules) {
      lines.push(`:${concept}Shape a sh:NodeShape ;`);
      lines.push(`  sh:targetClass :${concept} ;`);
      const propBlocks: string[] = [];
      for (const rule of ruleList) {
        const parts: string[] = [`sh:path :${rule.prop}`];
        switch (rule.kind) {
          case "required":
            parts.push("sh:minCount 1");
            break;
          case "min_value":
            parts.push(`sh:minInclusive ${rule.min}`);
            break;
          case "max_value":
            parts.push(`sh:maxInclusive ${rule.max}`);
            break;
          case "min_length":
            parts.push(`sh:minLength ${rule.min}`);
            break;
          case "max_length":
            parts.push(`sh:maxLength ${rule.max}`);
            break;
          case "pattern":
            parts.push(`sh:pattern ${JSON.stringify(rule.pattern.source)}`);
            break;
          case "min_count":
            parts.push(`sh:minCount ${rule.min}`);
            break;
          case "max_count":
            parts.push(`sh:maxCount ${rule.max}`);
            break;
          default:
            continue;
        }
        propBlocks.push(`  sh:property [ ${parts.join(" ; ")} ]`);
      }
      if (propBlocks.length > 0) {
        lines.push(`${propBlocks.join(" ;\n")} .`);
      } else {
        lines[lines.length - 1] = lines[lines.length - 1]!.replace(/ ;$/, " .");
      }
      lines.push("");
    }
    return lines.join("\n").trimEnd();
  }
}

export function profile(schema: Schema, setup: (p: ProfileBuilder) => void): ValidationProfile {
  return new ValidationProfile(schema, setup);
}
