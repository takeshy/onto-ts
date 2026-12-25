import { localized } from "./language.ts";
/** A synchronous, offline JSON-LD 1.1 profile for the OWL expressions supported by onto-ts. */
import { DataRange, XSD_FACETS, type DataRangeOptions } from "./axioms.ts";
import type { Schema } from "./schema.ts";
import {
  schemaToJSON, SchemaJSONError, type ConceptJSON, type FillerJSON, type PropertyJSON, type TermJSON,
} from "./schema-json.ts";

export const NAMESPACES = {
  owl: "http://www.w3.org/2002/07/owl#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
  skos: "http://www.w3.org/2004/02/skos/core#",
  dct: "http://purl.org/dc/terms/",
  onto: "https://github.com/takeshy/onto-ts#",
};

export const FLAGS = {
  functional: "owl:FunctionalProperty", inverseFunctional: "owl:InverseFunctionalProperty",
  transitive: "owl:TransitiveProperty", symmetric: "owl:SymmetricProperty",
  asymmetric: "owl:AsymmetricProperty", reflexive: "owl:ReflexiveProperty", irreflexive: "owl:IrreflexiveProperty",
} as const;

export const LABELS = { pref_label: "skos:prefLabel", alt_label: "skos:altLabel", definition: "skos:definition" } as const;
export type Node = Record<string, unknown>;
export interface OntologyJSONLD {
  "@context": Node;
  "@graph": Node[];
}

export function checkPrefix(prefix: unknown): asserts prefix is string {
  if (typeof prefix !== "string" || !/^[a-z][a-z\d+.-]*:/i.test(prefix) || /[\s<>"{}|\\^`]/.test(prefix)) {
    throw new SchemaJSONError([{ path: "$.prefix", message: localized("名前空間には絶対 IRI を指定してください", "Use an absolute IRI for the namespace.") }]);
  }
}

const ref = (name: string) => ({ "@id": "ex:" + name });
const list = (items: unknown[]) => ({ "@list": items });
const typed = (type: string, value: string | number) => ({ "@type": "xsd:" + type, "@value": String(value) });
const sourceRef = (id: string) => ref("source/" + encodeURIComponent(id));
const termRef = (vocab: string, name: string) => ref("vocab/" + vocab + "/" + name);

const different = (members: unknown[]): Node => ({ "@type": "owl:AllDifferent", "owl:distinctMembers": list(members) });

function cite(node: Node, ids?: readonly string[]): Node {
  if (ids?.length) node["dct:source"] = ids.map(sourceRef);
  return node;
}

function labels(node: Node, c: ConceptJSON | TermJSON) {
  const values: Record<string, unknown[]> = {};
  if (c.label) values[LABELS.pref_label] = [c.label];
  if (c.definition) values[LABELS.definition] = [c.definition];
  if (c.altLabels) values[LABELS.alt_label] = [...c.altLabels];
  for (const a of c.annotations ?? []) {
    (values[LABELS[a.kind]] ??= []).push(a.lang ? { "@value": a.text, "@language": a.lang } : a.text);
  }
  for (const [key, items] of Object.entries(values)) node[key] = items.length === 1 ? items[0] : items;
}

function datatype(options: DataRangeOptions): Node {
  const { type } = new DataRange(options);
  return {
    "@type": "rdfs:Datatype", "owl:onDatatype": { "@id": "xsd:" + type },
    "owl:withRestrictions": list(Object.entries(options).map(([k, v]) => ({
      ["xsd:" + XSD_FACETS[k as keyof DataRangeOptions]]: type === "date" ? typed("date", v) : v,
    }))),
  };
}

function expression(rule: FillerJSON, props: Readonly<Record<string, PropertyJSON>>): Node {
  if (typeof rule === "string") return ref(rule);
  const expr = (r: FillerJSON) => expression(r, props);
  if ("of" in rule) {
    const key = rule.op === "not" ? "owl:complementOf" : "owl:" + rule.op + "Of";
    return cite({ "@type": "owl:Class", [key]: rule.op === "not" ? expr(rule.of) : list(rule.of.map(expr)) }, rule.sources);
  }
  const node = cite({ "@type": "owl:Restriction", "owl:onProperty": ref(rule.property) }, rule.sources);
  if ("count" in rule) {
    const qualified = "isA" in rule && rule.isA !== undefined;
    const op = rule.op.replace(/^data/, "").toLowerCase();
    const key = (op === "exact" ? "" : op) + (qualified ? "Qualified" : "") + "Cardinality";
    node["owl:" + key[0]!.toLowerCase() + key.slice(1)] = typed("nonNegativeInteger", rule.count);
    if (qualified) node["owl:onClass"] = expr(rule.isA!);
  } else if (rule.op === "hasValue") {
    const p = props[rule.property]!;
    node["owl:hasValue"] = p.vocabulary ? termRef(p.vocabulary, String(rule.value))
      : !p.type || p.type === "object" ? ref(String(rule.value))
      : p.type === "date" ? typed("date", String(rule.value)) : rule.value;
    if (rule.includeNarrower) node["onto:includeNarrower"] = true;
  } else {
    const some = rule.op === "some" || rule.op === "dataSome";
    node[some ? "owl:someValuesFrom" : "owl:allValuesFrom"] =
      "range" in rule ? datatype(rule.range)
      : "notA" in rule ? expr({ op: "not", of: rule.notA }) : expr(rule.isA);
  }
  return node;
}

/** Only the OWL graph carries rules. There is no hidden copy of the input schema. */
export function schemaToJSONLD(schema: Schema): OntologyJSONLD {
  checkPrefix(schema.prefix);
  return {
    "@context": { ...NAMESPACES, ex: { "@id": schema.prefix, "@prefix": true } },
    "@graph": ontologyGraph(schema),
  };
}

/** Compact nodes shared by the JSON-LD and Turtle writers. */
export function ontologyGraph(schema: Schema): Node[] {
  const model = schemaToJSON(schema);
  const props = model.properties ?? {};
  const header: Node = { "@id": model.prefix, "@type": "owl:Ontology" };
  const graph: Node[] = [header];
  if (model.title) header["dct:title"] = model.title;
  if (model.comment) header["rdfs:comment"] = model.comment;
  if (model.version) header["owl:versionInfo"] = model.version;
  for (const [id, s] of Object.entries(model.sources ?? {})) {
    const source: Node = { ...sourceRef(id), "@type": "dct:BibliographicResource", "dct:identifier": id };
    if (s.title) source["dct:title"] = s.title;
    if (s.resource) source["dct:references"] = s.resource;
    if (s.revision) source["owl:versionInfo"] = s.revision;
    if (s.note) source["rdfs:comment"] = s.note;
    graph.push(source);
  }
  for (const [name, v] of Object.entries(model.vocabularies ?? {})) {
    const scheme = ref("vocab/" + name);
    graph.push({ ...scheme, "@type": "skos:ConceptScheme", ...(v.title ? { "dct:title": v.title } : {}) });
    for (const [id, t] of Object.entries(v.terms)) {
      const node: Node = { ...termRef(name, id), "@type": "skos:Concept", "skos:inScheme": scheme };
      labels(node, t);
      if (t.code != null) node["skos:notation"] = t.code;
      if (t.deprecated) node["owl:deprecated"] = true;
      if (t.replacedBy) node["dct:isReplacedBy"] = termRef(name, t.replacedBy);
      for (const rel of ["broader", "narrower", "related"] as const) {
        if (t[rel]) node["skos:" + rel] = t[rel].map(id => termRef(name, id));
      }
      for (const rel of ["exactMatch", "closeMatch"] as const) {
        if (t[rel]) node["skos:" + rel] = t[rel].map(m => termRef(m.vocabulary, m.term));
      }
      graph.push(node);
    }
    const current = Object.keys(v.terms).filter(id => !v.terms[id]!.deprecated);
    if (v.distinct && current.length) graph.push(different(current.map(id => termRef(name, id))));
  }
  for (const [name, p] of Object.entries(props)) {
    const data = p.type && p.type !== "object";
    const types = [data ? "owl:DatatypeProperty" : "owl:ObjectProperty"];
    for (const [key, iri] of Object.entries(FLAGS)) if (p[key as keyof typeof FLAGS]) types.push(iri);
    const node = cite({ ...ref(name), "@type": types.length === 1 ? types[0] : types }, p.sources);
    if (p.label) node["rdfs:label"] = p.label;
    if (data) node["rdfs:range"] = { "@id": "xsd:" + p.type };
    if (p.range) node["rdfs:range"] = ref(p.range);
    if (p.domain) node["rdfs:domain"] = ref(p.domain);
    if (p.vocabulary) node["onto:vocabulary"] = ref("vocab/" + p.vocabulary);
    if (p.multiple !== undefined) node["onto:multiple"] = p.multiple;
    if (p.inverseOf) node["owl:inverseOf"] = ref(p.inverseOf);
    if (p.subPropertyOf) node["rdfs:subPropertyOf"] = p.subPropertyOf.map(ref);
    const disjoint = [...(p.disjointWith ?? []), ...(model.disjointProperties ?? []).filter(([a]) => a === name).map(([, b]) => b!)];
    if (disjoint.length) node["owl:propertyDisjointWith"] = disjoint.map(ref);
    const chains = model.propertyChains?.filter(c => c.implies === name).map(c => list(c.path.map(ref)));
    if (chains?.length) node["owl:propertyChainAxiom"] = chains;
    graph.push(node);
  }
  const expr = (r: FillerJSON) => expression(r, props);
  const individuals = new Set<string>();
  for (const [name, c] of Object.entries(model.concepts)) {
    const node = cite({ ...ref(name), "@type": "owl:Class" }, c.sources);
    labels(node, c);
    if (c.comment) node["rdfs:comment"] = c.comment;
    if (c.properties) node["onto:property"] = c.properties.map(ref);
    if (c.keys) node["owl:hasKey"] = c.keys.map(key => list(key.map(ref)));
    // Annotate named edges separately so citations do not end up on the target class.
    const edge = (predicate: string, target: string, sources?: readonly string[]) => {
      if (sources?.length) graph.push(cite({
        "@type": "owl:Axiom", "owl:annotatedSource": ref(name),
        "owl:annotatedProperty": { "@id": predicate }, "owl:annotatedTarget": ref(target),
      }, sources));
      return ref(target);
    };
    if (c.subClassOf) node["rdfs:subClassOf"] = c.subClassOf.map(p =>
      typeof p === "object" && "parent" in p ? edge("rdfs:subClassOf", p.parent, p.sources) : expr(p));
    if (c.disjointWith) node["owl:disjointWith"] = c.disjointWith.map(p =>
      typeof p === "string" ? ref(p) : edge("owl:disjointWith", p.concept, p.sources));
    if (c.equivalentTo?.length) {
      // As in the reasoner, a definition requires its parents too. Without them, OWL tools
      // would infer the parent from the remaining conditions alone.
      const parents = (c.subClassOf ?? []).flatMap(p => typeof p === "string" ? [p] : "parent" in p ? [p.parent] : []);
      const parts = [...parents, ...c.equivalentTo].map(expr);
      node["owl:equivalentClass"] = parts.length === 1 ? parts[0]
        : { "@type": "owl:Class", "owl:intersectionOf": list(parts) };
    }
    if (c.oneOf) {
      const members = c.oneOf.map(ref);
      node["owl:equivalentClass"] = { "@type": "owl:Class", "owl:oneOf": list(members) };
      for (const m of members) if (!individuals.has(m["@id"])) {
        individuals.add(m["@id"]);
        graph.push({ ...m, "@type": "owl:NamedIndividual" });
      }
      if (members.length > 1) graph.push(different(members));
    }
    graph.push(node);
  }
  return graph;
}
