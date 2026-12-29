import { valueSlotKey } from "./fact-sources.ts";
import { english } from "./language.ts";
import { missingFacts, type FactNeed, type MissingFactsOptions } from "./report.ts";
import type { Snapshot } from "./snapshot.ts";
import type { PropertyScalar } from "./property.ts";
import type { FillerJSON } from "./schema-json.ts";

export interface QuestionOptions extends MissingFactsOptions {
  readonly concepts?: readonly string[];
  readonly skip?: readonly { individual: string; property?: string; concept?: string }[];
}

export interface Question {
  readonly individual: string;
  readonly property?: string;
  readonly concept?: string;
  readonly path: readonly string[];
  readonly type: string;
  readonly kind: "value" | "membership" | "closure";
  readonly question: string;
  readonly concepts: readonly string[];
  readonly affectedConcepts: number;
  readonly priority: number;
  readonly rules: readonly FillerJSON[];
  readonly choices?: readonly PropertyScalar[];
  readonly multiple?: boolean;
}

/** Prefer a single input shared by many undecided goals. Keep distinct owners separate. */
export function questions(snapshot: Snapshot, id: string, options: QuestionOptions = {}, negations = false): Question[] {
  snapshot.get(id);
  const en = english(options.lang);
  const byField = new Map<string, { item: Omit<Question, "concepts" | "priority" | "affectedConcepts" | "rules">;
    goals: Set<string>; rules: Map<string, FillerJSON> }>();
  const visit = (goal: string, need: FactNeed): void => {
    if (need.refuted) return;
    if (need.options) {
      for (const group of need.options) if (!group.some(n => n.refuted)) group.forEach(n => visit(goal, n));
      return;
    }
    if (need.needs?.length) return need.needs.forEach(n => visit(goal, n));
    const individual = need.individual ?? id;
    const { property, concept } = need;
    if (!property && !concept) return;
    const kind = property ? (need.kind === "closure" ? "closure" : "value") : "membership";
    if (options.skip?.some(s => s.individual === individual && s.property === property && s.concept === concept)) return;
    if (kind === "closure" && snapshot.closureOwner(individual, property!)) return;
    if (kind === "membership" && snapshot.status(individual, concept!) !== "unknown") return;
    const spec = property ? snapshot.schema.property(property) : null;
    if (kind === "value" && (spec!.functional || spec!.multiple === false) && snapshot.propertyValues(individual, property!).length) return;
    const key = JSON.stringify([individual, kind, property ?? concept]);
    let entry = byField.get(key);
    if (!entry) {
      const label = need.propertyLabel ?? property ?? need.conceptLabel ?? concept!;
      const question = kind === "closure"
        ? en ? "Is the list of " + label + " for " + individual + " complete?" : individual + " の「" + label + "」はこれですべてですか？"
        : kind === "membership"
          ? en ? "Is " + individual + " a member of " + label + "?" : individual + " は「" + label + "」に該当しますか？"
          : en ? "What is " + label + " for " + individual + "?" : individual + " の「" + label + "」を教えてください。";
      const type = kind === "value" ? need.propertyType ?? "string" : "boolean";
      const choices = type === "boolean" ? [true, false]
        : spec ? snapshot.schema.valueChoices(spec.name) : null;
      entry = { goals: new Set(), rules: new Map(), item: {
        individual, question, kind, type, path: need.path ?? [],
        ...(property ? { property } : { concept: concept! }),
        ...(choices ? { choices } : {}), ...(spec && kind === "value" ? { multiple: !spec.functional && spec.multiple !== false } : {}),
      } };
      byField.set(key, entry);
    }
    entry.goals.add(goal);
    if (need.rule) entry.rules.set(JSON.stringify(need.rule), need.rule);
  };
  for (const goal of options.concepts ?? snapshot.schema.concepts.keys()) {
    if (snapshot.status(id, goal) !== "unknown") continue;
    const needs = missingFacts(snapshot, id, goal, { ...options, recursive: options.recursive ?? true }, negations);
    needs.forEach(need => visit(goal, need));
  }
  return [...byField.values()].sort((a, b) => b.goals.size - a.goals.size || a.item.path.length - b.item.path.length)
    .map(({ item, goals, rules }, i) => ({ ...item, priority: i + 1, affectedConcepts: goals.size,
      concepts: [...goals], rules: [...rules.values()] }));
}

/** A negative answer to a closure question leaves the list open. */
export function answerQuestion(snapshot: Snapshot, q: Question, answer: unknown, source?: string): Snapshot {
  const world = snapshot.toWorld();
  if (source !== undefined && !world.sources.has(source)) throw new RangeError("Unregistered source " + source);
  const rec = world.get(q.individual);
  const opts = source === undefined ? {} : { source };
  if (q.kind === "value") {
    if (answer == null) throw new TypeError("A value is required.");
    const prop = q.property!;
    const field = snapshot.schema.property(prop);
    if (field.functional || field.multiple === false) {
      rec.set(prop, answer, opts);
    } else {
      const old = rec.get(prop);
      const existing = old == null ? [] : Array.isArray(old) ? old : [old];
      const additions = (Array.isArray(answer) ? answer : [answer]).map(v => field.normalizeOne(v));
      rec.set(prop, [...new Set([...existing, ...additions])]);
      if (source) for (const v of additions) rec.factSources.add(valueSlotKey(prop, v), source);
    }
  } else {
    if (typeof answer !== "boolean") throw new TypeError("Expected a boolean answer.");
    if (q.kind === "membership") {
      if (answer) rec.assertType(q.concept!, opts);
      else rec.assertNotType(q.concept!, opts);
    } else if (answer) rec.closeProperty(q.property!, opts);
    else rec.openProperty(q.property!);
  }
  return world.reason({ previous: snapshot });
}
