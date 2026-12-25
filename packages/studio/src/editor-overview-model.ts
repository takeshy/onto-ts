import { describeRule, groupLabelsFor, sectionLabelsFor } from "./editor-model.ts";
import type { EditorLang } from "./editor-i18n.ts";
import type { ClassificationStatus, PropertyScalar, SchemaJSON, Snapshot } from "onto-ts-core";

type Rule = Parameters<typeof describeRule>[1];
interface Line { readonly text: string; readonly property?: string }
/** `path` leads from the individual being judged to the one the reference is about, through object properties. */
interface Reference { readonly to: string; readonly path: readonly string[]; readonly required: boolean }
export interface OverviewNode { readonly name: string; readonly label: string; readonly lines: readonly Line[]; readonly refs: readonly Reference[] }
export interface Overview {
  readonly nodes: ReadonlyMap<string, OverviewNode>;
  /** From the concepts nothing refers to, on the left, to the ones they rest on. */
  readonly columns: readonly (readonly string[])[];
  /** Concepts that take no part in any rule. */
  readonly others: readonly string[];
}

/** Every concept that takes part in a rule, and which concept refers to which. */
export function overview(model: SchemaJSON, lang: EditorLang = "ja"): Overview {
  const ja = lang === "ja";
  const label = (name: string) => model.concepts[name]?.label || name;
  const text = (rule: Rule): string => {
    const node = describeRule(model, rule, lang);
    if (typeof rule === "object" && "of" in rule) {
      const parts = node.children.map(child => text(child.rule)).join(ja ? "、" : ", ");
      return `${groupLabelsFor(lang)[rule.op]}: ${parts}`;
    }
    const nested = node.children.map(child => text(child.rule)).join(" ");
    return [node.label, node.qualifier, node.value, node.reference && (node.label ? "→ " : "") + label(node.reference), nested && `(${nested})`]
      .filter(Boolean).join(" ");
  };
  const all = new Map<string, OverviewNode>();
  for (const [name, concept] of Object.entries(model.concepts)) {
    const lines: Line[] = [], refs: Reference[] = [];
    const refer = (to: string, path: readonly string[], required: boolean) => {
      if (!refs.some(r => r.to === to && r.path.join("\0") === path.join("\0"))) refs.push({ to, path, required });
    };
    const walk = (rule: Rule, path: readonly string[], required: boolean) => {
      if (typeof rule === "string") refer(rule, path, required);
      else if ("parent" in rule) refer(rule.parent, path, required);
      else if ("concept" in rule) refer(rule.concept, path, required);
      else if ("of" in rule) for (const part of Array.isArray(rule.of) ? rule.of : [rule.of]) walk(part, path, required);
      else {
        const next = [...path, rule.property];
        if ("notA" in rule) refer(rule.notA, next, required);
        else if ("isA" in rule && rule.isA) walk(rule.isA, next, required);
      }
    };
    if (concept.oneOf) lines.push({ text: (ja ? "次のどれか: " : "One of: ") + concept.oneOf.join(", ") });
    for (const section of ["equivalentTo", "subClassOf"] as const) {
      const required = section === "subClassOf";
      for (const rule of concept[section] ?? []) {
        walk(rule, [], required);
        // A plain reference needs no words: the arrow says it.
        if (typeof rule === "string" || "parent" in rule || "concept" in rule) continue;
        lines.push({ text: (required ? sectionLabelsFor(lang).subClassOf + ": " : "") + text(rule),
          ...("property" in rule ? { property: rule.property } : {}) });
      }
    }
    for (const rule of concept.disjointWith ?? []) lines.push({ text: sectionLabelsFor(lang).disjointWith + ": " + text(rule) });
    all.set(name, { name, label: label(name), lines, refs });
  }

  const used = new Set([...all.values()].flatMap(node => node.refs.map(ref => ref.to)));
  const nodes = new Map([...all].filter(([name, node]) => used.has(name) || node.lines.length || node.refs.length));
  // Set aside the references that close a cycle, then place each concept after everything that refers to it.
  const state = new Map<string, "open" | "done">(), order: string[] = [], forward = new Map<string, string[]>();
  const visit = (name: string) => {
    state.set(name, "open");
    const targets: string[] = [];
    for (const { to } of nodes.get(name)!.refs) {
      if (!nodes.has(to) || state.get(to) === "open") continue;
      targets.push(to);
      if (!state.has(to)) visit(to);
    }
    forward.set(name, targets);
    state.set(name, "done");
    order.unshift(name);
  };
  const reach = (name: string) => {
    const seen = new Set([name]);
    for (const at of seen) for (const { to } of nodes.get(at)?.refs ?? []) seen.add(to);
    return seen.size;
  };
  const roots = [...nodes.keys()].filter(name => !used.has(name)).sort((a, b) => reach(b) - reach(a));
  for (const name of [...roots, ...nodes.keys()]) if (!state.has(name)) visit(name);
  const depth = new Map(order.map(name => [name, 0]));
  for (const name of order) for (const to of forward.get(name)!) depth.set(to, Math.max(depth.get(to)!, depth.get(name)! + 1));
  const columns: string[][] = [], placed = new Set<string>();
  const place = (name: string) => {
    if (placed.has(name)) return;
    placed.add(name);
    (columns[depth.get(name)!] ??= []).push(name);
    for (const to of forward.get(name)!) place(to);
  };
  for (const name of [...roots, ...order]) place(name);
  return { nodes, columns, others: [...all.keys()].filter(name => !nodes.has(name)) };
}

export interface NodeResult {
  /** The individuals this concept was asked about, with the result for each. */
  readonly individuals: readonly { readonly id: string; readonly status: ClassificationStatus }[];
  /** For each line, the values it looked at. `null` when they are not known. */
  readonly values: readonly (readonly PropertyScalar[] | null | undefined)[];
}

/** Follow one result through the overview: which individuals each concept was asked about, and what came out. */
export function traceOverview({ nodes }: Overview, snapshot: Snapshot, individual: string, concept: string): ReadonlyMap<string, NodeResult> {
  const asked = new Map<string, Set<string>>();
  const values = (id: string, property: string) => snapshot.propertyValues(id, property);
  const ask = (name: string, id: string) => {
    if (!nodes.has(name) || asked.get(name)?.has(id)) return;
    if (!asked.has(name)) asked.set(name, new Set());
    asked.get(name)!.add(id);
    for (const { to, path } of nodes.get(name)!.refs) {
      let ids = [id];
      for (const property of path) ids = ids.flatMap(from => values(from, property).map(String)).filter(next => snapshot.hasRecord(next));
      if (!ids.length && !asked.has(to) && nodes.has(to)) asked.set(to, new Set());
      for (const next of ids) ask(to, next);
    }
  };
  ask(concept, individual);
  return new Map([...asked].map(([name, ids]) => [name, {
    individuals: [...ids].map(id => ({ id, status: snapshot.status(id, name) })),
    values: nodes.get(name)!.lines.map(({ property }) => {
      const [id] = ids;
      if (!property || ids.size !== 1 || id === undefined) return undefined;
      const known = values(id, property);
      return known.length || snapshot.closureOwner(id, property) !== null ? known : null;
    }),
  }]));
}
