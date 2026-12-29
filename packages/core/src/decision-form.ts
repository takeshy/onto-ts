import { displayLabel, type LanguageOptions } from "./language.ts";
import { assertName } from "./name.ts";
import { worldFromFacts, type FactsJSON, type IndividualFactsJSON } from "./facts-json.ts";
import { questions } from "./questions.ts";
import { axiomToJSON, type FillerJSON } from "./schema-json.ts";
import type { Snapshot } from "./snapshot.ts";
import type { Schema } from "./schema.ts";
import type { PropertyType, PropertyValue } from "./property.ts";

export interface FormOptions extends LanguageOptions {
  readonly individual?: string;
  readonly judgements?: readonly string[];
  /** The type every input is already known to have. The form asserts it instead of asking. */
  readonly subject?: string;
}
export interface FormField {
  readonly key: string;
  readonly property: string;
  readonly label: string;
  readonly group?: string;
  readonly type: PropertyType;
  readonly multiple: boolean;
  readonly choices?: readonly { value: string; label: string }[];
}
export interface FormGroup {
  readonly key: string;
  readonly parent: string;
  readonly property: string;
  readonly label: string;
  readonly individual: string;
  readonly concept: string | null;
  readonly multiple: boolean;
}
export type FieldMapping = Readonly<Record<string, string | { readonly path: string; readonly optional?: boolean }>>;
export type FormAnswers = Readonly<Record<string, PropertyValue | null | undefined>>;

function goals(schema: Schema, name: string) {
  return schema.conceptMeta(name).axioms.length ? [name]
    : schema.descendantsOf(name).filter(n => schema.conceptMeta(n).axioms.length > 0);
}

export function formSubjects(schema: Schema): string[] {
  const roots = [...schema.concepts.keys()].filter(n => !schema.conceptMeta(n).axioms.length && goals(schema, n).length);
  const covered = new Set(roots.flatMap(n => goals(schema, n)));
  return [...roots, ...[...schema.concepts.keys()].filter(n => !covered.has(n) && schema.conceptMeta(n).axioms.length > 0)];
}

// Follow named definitions and boolean operators. Separate properties of the referenced object.
function inputs(schema: Schema, rules: FillerJSON[], memberships = new Set<string>()) {
  const seen = new Set<string>();
  const map = new Map<string, FillerJSON[]>();
  function add(name: string, target?: FillerJSON) {
    const items = map.get(name) ?? [];
    if (target !== undefined) items.push(target);
    map.set(name, items);
  }
  function visit(rule: FillerJSON) {
    if (typeof rule === "string") {
      if (seen.has(rule)) return;
      seen.add(rule);
      const meta = schema.conceptMeta(rule);
      if (!meta.axioms.length) memberships.add(rule);
      meta.properties.forEach(p => add(p));
      meta.parents.forEach(visit);
      meta.requirements.forEach(r => visit(axiomToJSON(r)));
    } else if (rule.op === "not") visit(rule.of);
    else if ("of" in rule) rule.of.forEach(visit);
    else add(rule.property, "isA" in rule ? rule.isA : "notA" in rule ? rule.notA : undefined);
  }
  rules.forEach(visit);
  return map;
}

function path(parent: string, key: string) { return parent ? parent + "/" + key : key; }
const indexPattern = /\[([1-9]\d*)\]/g;

// Keep the old readable IDs when separators cannot occur in a property name.
// A double underscore after the root is reserved for escaped paths.
function groupId(root: string, key: string): string {
  if (!key.includes("_") && !/\/\d+(?=\/|\[|$)/.test(key)) {
    return root + "_" + key.replaceAll("/", "_").replace(indexPattern, "_$1");
  }
  return root + "__" + key.replaceAll("_", "_u").replaceAll("/", "_s").replaceAll("[", "_l").replaceAll("]", "_r");
}

export class DecisionForm {
  readonly schema: Schema;
  readonly concept: string;
  readonly label: string;
  readonly individual: string;
  readonly judgements: readonly string[];
  readonly fields: readonly FormField[];
  readonly groups: readonly FormGroup[];
  readonly lang: string;
  private readonly additional: readonly FormField[];
  readonly subject: string | null;

  constructor(schema: Schema, concept: string, options: FormOptions = {}) {
    this.schema = schema;
    this.concept = concept;
    this.lang = options.lang ?? "en";
    this.label = displayLabel(schema.conceptMeta(concept), this.lang) || concept;
    this.individual = assertName(options.individual ?? "item");
    this.judgements = Object.freeze([...new Set(options.judgements ?? goals(schema, concept))]);
    this.subject = options.subject === undefined ? null : schema.conceptMeta(options.subject).name;
    const known = this.subject ? new Set([this.subject, ...schema.ancestorsOf(this.subject)]) : new Set<string>();
    const fields: FormField[] = [];
    const groups: FormGroup[] = [], additional: FormField[] = [];
    const addField = (property: string, group?: string) => {
      const spec = schema.property(property);
      const choices = spec.vocabulary ? [...schema.vocabulary(spec.vocabulary).terms].map(([value, term]) =>
        ({ value, label: displayLabel(term, this.lang) || value }))
        : schema.valueChoices(property)?.map(value => ({ value, label: value }));
      fields.push(Object.freeze({ key: group ? group + "/" + property : property, property,
        label: spec.label ?? property, type: spec.type, multiple: !spec.functional && spec.multiple !== false,
        ...(group ? { group } : {}), ...(choices ? { choices } : {}) }));
    };
    const expand = (rules: FillerJSON[], parent: string, ancestors: string[]) => {
      const memberships = new Set<string>();
      const children = inputs(schema, rules, memberships);
      const special = (key: string, label: string) => additional.push(Object.freeze({
        key: path(parent, key), property: key, label, ...(parent ? { group: parent } : {}),
        type: "boolean" as const, multiple: false,
      }));
      for (const name of memberships) {
        if (!parent && (name === concept || this.judgements.includes(name) || known.has(name))) continue;
        special("@type/" + name, displayLabel(schema.conceptMeta(name), this.lang) || name);
      }
      for (const [property, targets] of children) {
        const prop = schema.property(property);
        const multiple = !prop.functional && prop.multiple !== false;
        const key = path(parent, property);
        if (multiple) special("@closed/" + property, (prop.label ?? property) + (/^ja/.test(this.lang) ? " はこれですべて" : " complete"));
        if (prop.isObject() && !ancestors.includes(property) && ancestors.length < 8) {
          if (prop.range) targets.unshift(prop.range);
          if (inputs(schema, targets).size) {
            groups.push(Object.freeze({ key, parent, property, individual: groupId(this.individual, key),
              label: prop.label ?? property, concept: prop.range, multiple }));
            expand(targets, key, [...ancestors, property]);
            continue;
          }
        }
        addField(property, parent || undefined);
      }
    };
    expand([concept, ...this.judgements], "", []);
    this.groups = Object.freeze(groups);
    this.fields = Object.freeze(fields);
    this.additional = Object.freeze(additional);
    Object.freeze(this);
  }

  toJSON() {
    const { concept, label, individual, fields, groups, judgements, lang } = this;
    return { concept, label, individual, fields, groups, judgements, lang, additional: this.additional,
      ...(this.subject ? { subject: this.subject } : {}) };
  }

  /** The first row keeps its original key. Further rows use [1], [2], ... on each repeated relation. */
  layout(answers: FormAnswers = {}, emptyRows: readonly string[] = []) {
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) throw new TypeError("Expected form answers.");
    const groups: FormGroup[] = [], fields: FormField[] = [];
    const instances = new Map<string, string[]>();
    instances.set("", [""]);
    const paths = [...Object.keys(answers), ...emptyRows];
    const ids = new Set([this.individual]);
    for (const group of this.groups) {
      const expanded: string[] = [];
      for (const parent of instances.get(group.parent)!) {
        const base = path(parent, group.property);
        const indices = new Set([0]);
        if (group.multiple) for (const candidate of paths) {
          if (!candidate.startsWith(base + "[")) continue;
          const match = /^\[([1-9]\d*)\](?:\/|$)/.exec(candidate.slice(base.length));
          if (match && Number.isSafeInteger(Number(match[1]))) indices.add(Number(match[1]));
        }
        for (const index of [...indices].sort((a, b) => a - b)) {
          const key = index ? base + "[" + index + "]" : base;
          const individual = groupId(this.individual, key);
          if (ids.has(individual)) throw new TypeError("Duplicate group ID: " + individual);
          ids.add(individual);
          expanded.push(key);
          groups.push({ ...group, key, parent, individual });
        }
      }
      instances.set(group.key, expanded);
    }
    for (const f of [...this.fields, ...this.additional]) {
      for (const group of instances.get(f.group ?? "")!) {
        fields.push({ ...f, key: path(group, f.property), ...(group ? { group } : {}) });
      }
    }
    const byKey = new Map(fields.map(f => [f.key, f]));
    for (const key of Object.keys(answers)) if (!byKey.has(key)) throw new TypeError("Unknown form field: " + key);
    return { fields, groups, byKey };
  }

  facts(answers: FormAnswers = {}): FactsJSON {
    const { groups, byKey } = this.layout(answers);
    function node() {
      return { values: new Map<string, PropertyValue>(), types: new Set<string>(), notTypes: new Set<string>(), closed: new Set<string>() };
    }
    const data = new Map<string, ReturnType<typeof node>>();
    const main = node();
    data.set("", main);
    if (!this.schema.conceptMeta(this.concept).axioms.length) main.types.add(this.concept);
    if (this.subject) main.types.add(this.subject);
    for (const [key, value] of Object.entries(answers)) {
      const field = byKey.get(key)!;
      if (value == null) continue;
      const group = field.group ?? "";
      const row = data.get(group) ?? node();
      data.set(group, row);
      if (field.property.startsWith("@")) {
        if (typeof value !== "boolean") throw new TypeError("Expected boolean for " + key);
        const [kind, name] = field.property.split("/");
        if (kind === "@type") (value ? row.types : row.notTypes).add(name!);
        else if (value) row.closed.add(name!);
        continue;
      }
      const items = Array.isArray(value) ? value : [value];
      if (items.some(v => !["number", "string", "boolean"].includes(typeof v) ||
          (typeof v === "number" && !Number.isSafeInteger(v)))) throw new TypeError("Invalid form input for " + key);
      const normalized = this.schema.property(field.property).normalize(value);
      if (normalized == null) continue;
      if (!field.multiple && Array.isArray(normalized) && normalized.length > 1) throw new TypeError("Expected one value for " + key);
      row.values.set(field.property, normalized);
    }
    const individuals: Record<string, IndividualFactsJSON> = Object.create(null);
    const different: [string, string][] = [];
    const asFacts = (row: ReturnType<typeof node>): IndividualFactsJSON => ({
      values: Object.fromEntries(row.values), ...(row.types.size ? { types: [...row.types] } : {}),
      ...(row.notTypes.size ? { notTypes: [...row.notTypes] } : {}), ...(row.closed.size ? { closed: [...row.closed] } : {}),
    });
    for (const group of groups.slice().reverse()) {
      const row = data.get(group.key);
      if (!row) continue;
      const parent = data.get(group.parent) ?? node();
      data.set(group.parent, parent);
      if (group.concept) row.types.add(group.concept);
      individuals[group.individual] = asFacts(row);
      if (group.multiple) {
        const others = (parent.values.get(group.property) ?? []) as string[];
        for (const id of others) different.push([group.individual, id]);
        parent.values.set(group.property, [group.individual, ...others]);
      } else parent.values.set(group.property, group.individual);
    }
    individuals[this.individual] = asFacts(main);
    return { individuals: { ...individuals }, ...(different.length ? { different } : {}) };
  }

  evaluate(answers: FormAnswers = {}) {
    const facts = this.facts(answers);
    const snap = worldFromFacts(this.schema, facts).reason();
    const options = { lang: this.lang, concepts: this.judgements, recursive: true };
    const report = snap.report(this.individual, options);
    return { ...report, facts, ...formQuestions(this, answers, facts, snap, this.judgements) };
  }

  session(initial: FormAnswers = {}) { return new DecisionSession(this, initial); }

  resume(saved: SessionData) {
    if (saved?.format !== "onto/session/1" || saved.fingerprint !== this.schema.fingerprint ||
        saved.concept !== this.concept || saved.individual !== this.individual || (saved.subject ?? null) !== this.subject ||
        JSON.stringify(saved.judgements) !== JSON.stringify(this.judgements) ||
        !Array.isArray(saved.history) || !Number.isInteger(saved.index) ||
        saved.index < 0 || saved.index >= saved.history.length) throw new TypeError("Incompatible decision session.");
    if (saved.history.some(a => !a || typeof a !== "object" || Array.isArray(a))) throw new TypeError("Invalid answer history.");
    const session = this.session(saved.history[0]);
    for (const answers of saved.history.slice(1)) session.replace(answers);
    session.seek(saved.index);
    return session;
  }
}

/** Map unanswered questions to controls for the judgements still relevant to a decision. */
export function formQuestions(form: DecisionForm, answers: FormAnswers, facts: FactsJSON, snap: Snapshot, concepts: readonly string[]) {
  const pending = questions(snap, form.individual, { lang: form.lang, concepts, recursive: true }, true);
  const { groups, fields } = form.layout(answers);
  const owners = new Map(groups.map(g => [g.individual, g.key]));
  owners.set(form.individual, "");
  const needed = new Map<string, string>();
  for (const q of pending) {
    const parent = owners.get(q.individual);
    if (parent === undefined) continue;
    const key = path(parent, q.kind === "membership" ? "@type/" + q.concept :
      q.kind === "closure" ? "@closed/" + q.property : q.property!);
    const related = groups.filter(g => g.parent === parent && g.property === q.property);
    if (q.kind === "value" && related.length) {
      for (const g of related) if (!Object.hasOwn(facts.individuals, g.individual)) {
        for (const f of fields) if (!f.property.startsWith("@") && f.key.startsWith(g.key + "/")) needed.set(f.key, f.label);
      }
      if (related[0]!.multiple && related.some(g => Object.hasOwn(facts.individuals, g.individual)) &&
          !snap.closureOwner(q.individual, q.property!)) {
        const closure = path(parent, "@closed/" + q.property);
        const field = fields.find(f => f.key === closure);
        if (field) needed.set(closure, field.label);
      }
    } else needed.set(key, q.question);
  }
  const missing = fields.filter(f => needed.has(f.key)).map(f => f.key);
  const visible = fields.filter(f => needed.has(f.key) || (Object.hasOwn(answers, f.key) && answers[f.key] != null))
    .map(f => f.property.startsWith("@") && needed.has(f.key) ? { ...f, label: needed.get(f.key)! } : f);
  return { questions: pending, missing, visible, groups };
}

export interface SessionData {
  readonly format: "onto/session/1";
  readonly fingerprint: string;
  readonly concept: string;
  readonly subject?: string;
  readonly individual: string;
  readonly judgements: readonly string[];
  readonly history: readonly FormAnswers[];
  readonly index: number;
}

function copyAnswers(answers: FormAnswers): FormAnswers {
  return Object.freeze(Object.fromEntries(Object.entries(answers).filter(([, value]) => value != null)
    .map(([key, value]) => [key, Array.isArray(value) ? Object.freeze([...value]) : value])));
}

export class DecisionSession {
  readonly form: DecisionForm;
  private readonly history: FormAnswers[] = [];
  private cursor = -1;

  constructor(form: DecisionForm, initial: FormAnswers = {}) {
    this.form = form;
    this.replace(initial);
  }

  get index() { return this.cursor; }
  get answers() { return this.history[this.cursor]!; }
  get canUndo() { return this.cursor > 0; }
  get canRedo() { return this.cursor + 1 < this.history.length; }
  seek(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= this.history.length) throw new RangeError("Invalid history index.");
    this.cursor = index;
    return this.result;
  }
  get result() { return this.form.evaluate(this.answers); }
  answer(key: string, value: PropertyValue | null) { return this.replace({ ...this.answers, [key]: value }); }
  replace(answers: FormAnswers) {
    const result = this.form.evaluate(answers);
    this.history.splice(this.cursor + 1, Infinity, copyAnswers(answers));
    this.cursor++;
    return result;
  }
  undo() {
    if (this.canUndo) this.cursor--;
    return this.result;
  }
  redo() {
    if (this.canRedo) this.cursor++;
    return this.result;
  }
  toJSON(): SessionData {
    const { schema, concept, subject, individual, judgements } = this.form;
    return { format: "onto/session/1", fingerprint: schema.fingerprint, concept, individual, judgements, ...(subject ? { subject } : {}),
      index: this.cursor, history: this.history.slice() };
  }
}

/** Read only own data properties. Never execute expressions or getters in user-provided mappings. */
function readPath(data: unknown, path: string): unknown {
  let current = data;
  for (const part of path.split(".")) {
    if (current == null) return undefined;
    if (typeof current !== "object") throw new TypeError("Expected an object along " + path);
    const descriptor = Object.getOwnPropertyDescriptor(current, part);
    if (!descriptor) return undefined;
    if (!("value" in descriptor)) throw new TypeError("Cannot map an accessor: " + path);
    current = descriptor.value;
  }
  return current;
}

export function createMapping(form: DecisionForm, paths: FieldMapping) {
  if (!paths || typeof paths !== "object" || Array.isArray(paths)) throw new TypeError("Expected a field mapping.");
  const bindings = Object.entries(paths).map(([key, spec]) => {
    const path = typeof spec === "string" ? spec : spec?.path;
    const optional = typeof spec === "string" ? false : spec?.optional ?? false;
    if (typeof path !== "string" || typeof optional !== "boolean" || path.split(".").some(p => !p ||
        ["__proto__", "prototype", "constructor"].includes(p))) throw new TypeError("Invalid mapping for " + key);
    form.layout({ [key]: null });
    return { key, path, optional };
  });
  function answers(data: unknown): FormAnswers {
    const entries = bindings.map(({ key, path, optional }) => {
      const value = readPath(data, path);
      if (value === undefined && !optional) throw new TypeError("Missing mapping path for " + key + ": " + path);
      return [key, value] as const;
    }).filter(([, v]) => v != null);
    const values = Object.fromEntries(entries) as FormAnswers;
    form.facts(values);
    return copyAnswers(values);
  }
  return { form, answers, apply: (data: unknown) => form.facts(answers(data)), evaluate: (data: unknown) => form.evaluate(answers(data)) };
}
