import { localized, type Localized } from "./language.ts";
import { XSD_FACETS } from "./axioms.ts";
import { checkPrefix, FLAGS, LABELS, NAMESPACES, type Node } from "./jsonld.ts";
import { SCHEMA_JSON_FORMAT, SchemaJSONError, schemaFromJSON } from "./schema-json.ts";
import type { Schema } from "./schema.ts";

function fail(path: string, message: string | Localized<string>): never {
  throw new SchemaJSONError([{ path, message }]);
}
function object(v: unknown, path: string): Node {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail(path, localized("JSON-LD オブジェクトが必要です", "Expected a JSON-LD object."));
  return v as Node;
}
function many(value: unknown): unknown[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}
function one(value: unknown, path: string): unknown {
  const items = many(value);
  if (items.length !== 1) fail(path, localized("値を1つ指定してください", "Provide exactly one value."));
  return items[0];
}
function text(value: unknown, path: string): string {
  return typeof value === "string" ? value : fail(path, localized("文字列が必要です", "Expected a string."));
}
function keys(n: Node, path: string, allowed: string[]) {
  for (const k of Object.keys(n)) if (!allowed.includes(k)) fail(path + "." + k, localized("未対応の JSON-LD 項目です", "Unsupported JSON-LD field."));
}
function id(v: unknown, path: string): string {
  const node = object(one(v, path), path);
  keys(node, path, ["@id"]);
  return text(node["@id"], path);
}
function list(v: unknown, path: string): unknown[] {
  const n = object(one(v, path), path);
  keys(n, path, ["@list"]);
  const entries = n["@list"];
  return Array.isArray(entries) ? entries : fail(path, localized("@list が必要です", "Expected an @list."));
}
function literal(v: unknown, path: string, expected?: string): string | number | boolean {
  let value = one(v, path);
  let type: unknown;
  if (value && typeof value === "object") {
    const n = object(value, path);
    keys(n, path, ["@type", "@value"]);
    type = n["@type"];
    if (expected && type !== undefined && type !== "xsd:" + expected) fail(path, localized("リテラルの型が違います", "The literal has the wrong type."));
    value = n["@value"];
    if (type === "xsd:integer" || type === "xsd:nonNegativeInteger") {
      if (!/^[+-]?\d+$/.test(String(value))) fail(path, localized("整数が必要です", "Expected an integer."));
      value = Number(value);
    } else if (type === "xsd:boolean") {
      if (!["true", "false", "1", "0"].includes(String(value))) fail(path, localized("真偽値が必要です", "Expected a boolean."));
      value = value === true || value === "true" || value === "1";
    } else if (type && type !== "xsd:date" && type !== "xsd:string") fail(path, localized("未対応のリテラル型です", "Unsupported literal type."));
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "boolean" || typeof value === "string") return value;
  return fail(path, localized("整数・真偽値・文字列が必要です", "Expected an integer, a boolean or a string."));
}

// Local prefix definitions only. Do not fetch contexts or guess how to expand arbitrary JSON-LD.
function graph(input: unknown) {
  const root = Array.isArray(input) ? { "@graph": input } : object(input, "$");
  keys(root, "$", ["@context", "@graph"]);
  const context = object(root["@context"] ?? {}, "$.@context");
  const prefixes = new Map<string, string>();
  for (const [key, value] of Object.entries(context)) {
    if (key === "@version" && value === 1.1) continue;
    const path = "$.@context." + key;
    if (key.startsWith("@") && key !== "@vocab") fail(path, localized("接頭辞または @vocab が必要です", "Expected a prefix or @vocab."));
    if (typeof value === "string") prefixes.set(key, value);
    else {
      const p = object(value, path);
      keys(p, path, ["@id", "@prefix"]);
      if (p["@prefix"] !== true) fail(path, localized("ローカル接頭辞が必要です", "Expected a local prefix."));
      prefixes.set(key, text(p["@id"], path));
    }
  }
  function expand(name: string): string {
    if (name.startsWith("@")) return name;
    const sep = name.indexOf(":");
    const ns = prefixes.get(sep < 0 ? "@vocab" : name.slice(0, sep));
    const full = ns ? ns + name.slice(sep + 1) : name;
    for (const [k, iri] of Object.entries(NAMESPACES)) {
      if (full.startsWith(iri)) return k + ":" + full.slice(iri.length);
      if (name.startsWith(k + ":") && !ns) fail("$.@context." + k, localized("接頭辞が未定義です", "The prefix is undefined."));
    }
    return full;
  }
  const normalize = (v: unknown, path: string, predicate = ""): unknown => {
    if (Array.isArray(v)) return v.map((item, i) => normalize(item, path + "[" + i + "]", predicate));
    if (typeof v === "string" && (predicate === "@type" || predicate === "@id")) return expand(v);
    if (!v || typeof v !== "object") return v;
    const out: Node = Object.create(null);
    for (const [key, item] of Object.entries(v)) {
      const k = expand(key);
      if (Object.hasOwn(out, k)) fail(path, localized("重複したキーです", "Duplicate key."));
      out[k] = normalize(item, path + "." + key, k);
    }
    return out;
  };
  const nodes = many(root["@graph"]).map((n, i) => {
    const path = "$.@graph[" + i + "]";
    const node = object(normalize(n, path), path);
    const types = many(node["@type"]).map(t => text(t, path));
    return { node, types, path };
  });
  const headers = nodes.filter(n => n.types.includes("owl:Ontology"));
  if (headers.length > 1) fail("$.@graph", localized("オントロジーは1つだけ指定してください", "Provide exactly one ontology."));
  const prefix = prefixes.get("ex") ?? prefixes.get("@vocab") ?? headers[0]?.node["@id"];
  checkPrefix(prefix);
  return { nodes, prefix };
}

function readRange(n: Node, path: string, type: unknown) {
  keys(n, path, ["@type", "owl:onDatatype", "owl:withRestrictions"]);
  if (n["@type"] && one(n["@type"], path) !== "rdfs:Datatype") fail(path, localized("rdfs:Datatype が必要です", "Expected rdfs:Datatype."));
  if (id(n["owl:onDatatype"], path) !== "xsd:" + type) fail(path, localized("プロパティと範囲の型が違います", "The property and range types differ."));
  const range: Node = {};
  for (const entry of list(n["owl:withRestrictions"], path)) {
    const item = object(entry, path);
    const facet = text(one(Object.keys(item), path), path);
    const op = Object.entries(XSD_FACETS).find(([, name]) => "xsd:" + name === facet)?.[0];
    if (!op || Object.hasOwn(range, op)) fail(path + "." + facet, localized("未対応または重複した範囲条件です", "Unsupported or duplicate range restriction."));
    range[op] = literal(item[facet], path, type === "date" ? "date" : "integer");
  }
  return range;
}

function annotations(n: Node, path: string): Node {
  const annotations = [];
  for (const [kind, key] of Object.entries(LABELS)) {
    for (const entry of many(n[key])) {
      if (typeof entry === "string") annotations.push({ kind, text: entry });
      else {
        const a = object(entry, path);
        keys(a, path, ["@language", "@value"]);
        annotations.push({ kind, text: text(a["@value"], path), ...(a["@language"] ? { lang: a["@language"] } : {}) });
      }
    }
  }
  return annotations.length ? { annotations } : {};
}

/** Import a compact or expanded graph with inline OWL expressions. Reuse all schema checks. */
export function schemaFromJSONLD(input: unknown): Schema {
  let json = input;
  if (typeof input === "string") {
    try { json = JSON.parse(input); } catch { fail("$", localized("JSON-LD を読み取れません", "Cannot parse the JSON-LD input.")); }
  }
  const { nodes, prefix } = graph(json);
  const sources: Node = Object.create(null);
  const properties: Record<string, Node> = Object.create(null);
  const concepts: Node = Object.create(null);
  const vocabularies: Record<string, { terms: Node; title?: string; distinct?: boolean }> = Object.create(null);
  const propertyChains: Node[] = [];
  const model: Node = { format: SCHEMA_JSON_FORMAT, prefix, sources, properties, concepts, vocabularies, propertyChains };
  const edges = new Map<string, Node>();
  const individuals = new Map<string, string>();
  const different: { names: string[]; path: string }[] = [];
  const local = (iri: unknown, path: string) => {
    const name = text(iri, path);
    return name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : fail(path, localized("名前空間外の IRI です", "The IRI is outside the ontology namespace."));
  };
  const ref = (v: unknown, path: string) => local(id(v, path), path);
  const refs = (v: unknown, path: string) => many(v).map(x => ref(x, path));
  const cite = (node: Node, path: string) => {
    const ids = refs(node["dct:source"], path).map(name => {
      if (!name.startsWith("source/")) fail(path, localized("出典参照が必要です", "Expected a source reference."));
      try { return decodeURIComponent(name.slice(7)); } catch { return fail(path, localized("出典 ID が不正です", "Invalid source ID.")); }
    });
    return ids.length ? { sources: ids } : {};
  };
  const assign = (target: Node, name: string, value: unknown, path: string) => {
    if (Object.hasOwn(target, name)) fail(path, localized("定義が重複しています", "Duplicate definition."));
    target[name] = value;
  };
  const term = (name: string, path: string, vocab?: string) => {
    const m = /^vocab\/([^/]+)\/([^/]+)$/.exec(name);
    if (!m || (vocab && m[1] !== vocab)) fail(path, localized("語彙の参照が不正です", "Invalid vocabulary reference."));
    return { vocabulary: m[1]!, term: m[2]! };
  };
  const meta = ["@id", "@type"];
  const seen = new Set<Node>();
  // All declarations are collected before resolving class expressions and vocabulary links.
  for (const { node: n, types, path } of nodes) {
    const val = (k: string) => literal(n[k], path + "." + k);
    if (types.length === 1 && types[0] === "owl:Ontology") {
      keys(n, path, [...meta, "dct:title", "owl:versionInfo", "rdfs:comment"]);
      if (n["rdfs:comment"] !== undefined) model.comment = val("rdfs:comment");
      if (n["dct:title"] !== undefined) model.title = val("dct:title");
      if (n["owl:versionInfo"] !== undefined) model.version = val("owl:versionInfo");
    } else if (types.length === 1 && types[0] === "dct:BibliographicResource") {
      keys(n, path, [...meta, "dct:identifier", "dct:title", "dct:references", "owl:versionInfo", "rdfs:comment"]);
      const name = text(val("dct:identifier"), path);
      if (local(n["@id"], path) !== "source/" + encodeURIComponent(name)) fail(path, localized("出典 ID が一致しません", "Source IDs do not match."));
      const s: Node = {};
      for (const [field, key] of Object.entries({ title: "dct:title", resource: "dct:references", revision: "owl:versionInfo", note: "rdfs:comment" })) {
        if (n[key] !== undefined) s[field] = val(key);
      }
      assign(sources, name, s, path);
    } else if (types.length === 1 && types[0] === "owl:Axiom") {
      keys(n, path, ["@type", "owl:annotatedSource", "owl:annotatedProperty", "owl:annotatedTarget", "dct:source"]);
      const edge = [ref(n["owl:annotatedSource"], path), id(n["owl:annotatedProperty"], path), ref(n["owl:annotatedTarget"], path)].join("|");
      if (edges.has(edge)) fail(path, localized("公理が重複しています", "Duplicate axiom."));
      edges.set(edge, cite(n, path));
    } else if (types.length === 1 && types[0] === "owl:NamedIndividual") {
      keys(n, path, meta);
      individuals.set(local(n["@id"], path), path);
    } else if (types.length === 1 && types[0] === "owl:AllDifferent") {
      keys(n, path, ["@type", "owl:distinctMembers"]);
      different.push({ names: refs(list(n["owl:distinctMembers"], path), path), path });
    } else if (types.length === 1 && types[0] === "skos:ConceptScheme") {
      keys(n, path, [...meta, "dct:title"]);
      const name = local(n["@id"], path);
      if (!/^vocab\/[^/]+$/.test(name)) fail(path, localized("語彙 ID が不正です", "Invalid vocabulary ID."));
      assign(vocabularies, name.slice(6), { terms: Object.create(null), ...(n["dct:title"] ? { title: val("dct:title") } : {}) }, path);
    } else if (types.includes("owl:DatatypeProperty") || types.includes("owl:ObjectProperty")) {
      const name = local(n["@id"], path);
      const data = types.includes("owl:DatatypeProperty");
      keys(n, path, [...meta, "dct:source", "rdfs:label", "rdfs:domain", "rdfs:range", "owl:inverseOf", "onto:multiple",
        "onto:vocabulary", "rdfs:subPropertyOf", "owl:propertyDisjointWith", "owl:propertyChainAxiom"]);
      const p: Node = { ...cite(n, path) };
      for (const type of types) {
        if (type === (data ? "owl:DatatypeProperty" : "owl:ObjectProperty")) continue;
        const key = Object.entries(FLAGS).find(([, value]) => value === type)?.[0];
        if (!key) fail(path, localized("未対応のプロパティ型です " + type, "Unsupported property type " + type));
        p[key] = true;
      }
      if (data) {
        const iri = id(n["rdfs:range"], path);
        if (!/^xsd:(integer|string|date|boolean)$/.test(iri)) fail(path, localized("未対応のデータ型です " + iri, "Unsupported datatype " + iri));
        p.type = iri.slice(4);
      } else if (n["rdfs:range"]) p.range = ref(n["rdfs:range"], path);
      if (n["onto:vocabulary"]) {
        const name = ref(n["onto:vocabulary"], path);
        if (!name.startsWith("vocab/") || data) fail(path, localized("語彙 ID が不正です", "Invalid vocabulary ID."));
        p.vocabulary = name.slice(6);
      }
      if (n["rdfs:label"] !== undefined) p.label = val("rdfs:label");
      if (n["onto:multiple"] !== undefined) p.multiple = val("onto:multiple");
      if (n["rdfs:domain"]) p.domain = ref(n["rdfs:domain"], path);
      if (n["owl:inverseOf"]) p.inverseOf = ref(n["owl:inverseOf"], path);
      if (n["rdfs:subPropertyOf"]) p.subPropertyOf = refs(n["rdfs:subPropertyOf"], path);
      if (n["owl:propertyDisjointWith"]) p.disjointWith = refs(n["owl:propertyDisjointWith"], path);
      for (const chain of many(n["owl:propertyChainAxiom"])) {
        propertyChains.push({ path: refs(list(chain, path), path), implies: name });
      }
      assign(properties, name, p, path);
    } else continue;
    seen.add(n);
  }

  function expression(v: unknown, path: string): string | Node {
    const n = object(one(v, path), path);
    if (n["@id"] !== undefined) return ref(n, path);
    const common = ["@type", "dct:source"];
    const type = n["@type"] === undefined ? null : one(n["@type"], path);
    const annotation = cite(n, path);
    if (type === "owl:Class" || (type === null && !n["owl:onProperty"])) {
      const key = text(one(Object.keys(n).filter(k => !common.includes(k)), path), path);
      if (key === "owl:complementOf") return { op: "not", of: expression(n[key], path + "." + key), ...annotation };
      if (key !== "owl:unionOf" && key !== "owl:intersectionOf") fail(path, localized("未対応のクラス式です " + key, "Unsupported class expression " + key));
      const of = list(n[key], path).map((x, i) => expression(x, path + "." + key + "[" + i + "]"));
      return { op: key === "owl:unionOf" ? "union" : "intersection", of, ...annotation };
    }
    if (type && type !== "owl:Restriction") fail(path, localized("owl:Restriction が必要です", "Expected owl:Restriction."));
    const property = ref(n["owl:onProperty"], path);
    const p = properties[property];
    if (!p) fail(path, localized("未定義のプロパティ " + property, "Undefined property " + property));
    const base = { property, ...annotation };
    const prop = [...common, "owl:onProperty"];
    if (n["owl:hasValue"] !== undefined) {
      keys(n, path, [...prop, "owl:hasValue", "onto:includeNarrower"]);
      const raw = n["owl:hasValue"];
      const value = p.vocabulary ? term(ref(raw, path), path, String(p.vocabulary)).term
        : p.type ? literal(raw, path, String(p.type)) : ref(raw, path);
      return { ...base, op: "hasValue", value, ...(n["onto:includeNarrower"] !== undefined
        ? { includeNarrower: literal(n["onto:includeNarrower"], path) } : {}) };
    }
    for (const key of ["owl:someValuesFrom", "owl:allValuesFrom"]) {
      if (n[key] === undefined) continue;
      keys(n, path, [...prop, key]);
      const some = key === "owl:someValuesFrom";
      if (p.type) return { ...base, op: some ? "dataSome" : "dataAll", range: readRange(object(one(n[key], path), path), path, p.type) };
      const isA = expression(n[key], path + "." + key);
      if (!some && typeof isA !== "string" && isA.op === "not" && typeof isA.of === "string") return { ...base, op: "all", notA: isA.of };
      return { ...base, op: some ? "some" : "all", isA };
    }
    const key = text(one(Object.keys(n).filter(k => !prop.includes(k) && k !== "owl:onClass"), path), path);
    const match = /^owl:(?:(min|max)(Qualified)?Cardinality|(qualifiedCardinality|cardinality))$/.exec(key);
    const qualified = match?.[2] || match?.[3] === "qualifiedCardinality";
    if (!match || (qualified && p.type)) fail(path, localized("未対応の制約です " + key, "Unsupported restriction " + key));
    const op = match[1] ?? "exact";
    const count = literal(n[key], path, "nonNegativeInteger");
    if (qualified) return { ...base, op, count, isA: expression(n["owl:onClass"], path + ".owl:onClass") };
    keys(n, path, [...prop, key]);
    return { ...base, op: p.type ? "data" + op[0]!.toUpperCase() + op.slice(1) : op, count };
  }

  /** The members of a class given by a list, which must also be declared different from each other. */
  function enumerated(v: unknown, path: string): string[] | null {
    if (!v || typeof v !== "object" || Array.isArray(v) || !Object.hasOwn(v, "owl:oneOf")) return null;
    const n = object(v, path);
    keys(n, path, ["@type", "owl:oneOf"]);
    if (n["@type"] !== undefined && one(n["@type"], path) !== "owl:Class") fail(path, localized("owl:Class が必要です", "Expected owl:Class."));
    const names = refs(list(n["owl:oneOf"], path + ".owl:oneOf"), path);
    if (names.length > 1 && !names.every(a => names.every(b => a === b || different.some(d => d.names.includes(a) && d.names.includes(b))))) {
      fail(path, localized("owl:oneOf の個体が互いに別であることを owl:AllDifferent で宣言してください", "Declare the individuals of owl:oneOf different with owl:AllDifferent."));
    }
    names.forEach(name => members.add(name));
    return names;
  }

  const members = new Set<string>();
  for (const { node: n, types, path } of nodes) {
    if (seen.has(n)) continue;
    const name = local(n["@id"], path);
    if (types.length === 1 && types[0] === "skos:Concept") {
      keys(n, path, [...meta, ...Object.values(LABELS), "skos:inScheme", "skos:notation", "owl:deprecated", "dct:isReplacedBy",
        "skos:broader", "skos:narrower", "skos:related", "skos:exactMatch", "skos:closeMatch"]);
      const { vocabulary, term: key } = term(name, path);
      const vocab = vocabularies[vocabulary];
      if (!vocab || ref(n["skos:inScheme"], path) !== "vocab/" + vocabulary) fail(path, localized("語彙が一致しません", "Vocabulary mismatch."));
      const t = annotations(n, path);
      if (n["skos:notation"] !== undefined) t.code = literal(n["skos:notation"], path);
      if (n["owl:deprecated"] !== undefined) t.deprecated = literal(n["owl:deprecated"], path);
      if (n["dct:isReplacedBy"]) t.replacedBy = term(ref(n["dct:isReplacedBy"], path), path, vocabulary).term;
      for (const rel of ["broader", "narrower", "related", "exactMatch", "closeMatch"]) {
        const links = refs(n["skos:" + rel], path);
        if (links.length) t[rel] = links.map(r => rel.endsWith("Match") ? term(r, path) : term(r, path, vocabulary).term);
      }
      assign(vocab.terms, key, t, path);
      continue;
    }
    if (types.length !== 1 || types[0] !== "owl:Class") fail(path, localized("未対応のノード型です " + types.join(", "), "Unsupported node type " + types.join(", ")));
    keys(n, path, [...meta, ...Object.values(LABELS), "dct:source", "rdfs:label", "rdfs:comment", "rdfs:subClassOf",
      "owl:equivalentClass", "owl:disjointWith", "owl:hasKey", "onto:property"]);
    const c: Node = { ...annotations(n, path), ...cite(n, path) };
    if (n["rdfs:comment"] !== undefined) c.comment = literal(n["rdfs:comment"], path + ".rdfs:comment");
    if (n["rdfs:label"] !== undefined) c.label = literal(n["rdfs:label"], path);
    const edge = (predicate: string, target: string, field: string) => {
      const key = [name, predicate, target].join("|");
      const metadata = edges.get(key);
      edges.delete(key);
      return metadata ? { [field]: target, ...metadata } : target;
    };
    if (n["rdfs:subClassOf"]) c.subClassOf = many(n["rdfs:subClassOf"]).map((v, i) => {
      const r = expression(v, path + ".rdfs:subClassOf[" + i + "]");
      return typeof r === "string" ? edge("rdfs:subClassOf", r, "parent") : r;
    });
    if (n["owl:disjointWith"]) c.disjointWith = refs(n["owl:disjointWith"], path).map(x => edge("owl:disjointWith", x, "concept"));
    if (n["owl:hasKey"]) c.keys = many(n["owl:hasKey"]).map(v => refs(list(v, path), path));
    if (n["onto:property"]) c.properties = refs(n["onto:property"], path);
    const enumeration = enumerated(n["owl:equivalentClass"], path + ".owl:equivalentClass");
    if (enumeration) c.oneOf = enumeration;
    else if (n["owl:equivalentClass"] !== undefined) {
      const expr = expression(n["owl:equivalentClass"], path + ".owl:equivalentClass");
      let parts = typeof expr !== "string" && expr.op === "intersection" && !expr.sources ? expr.of as unknown[] : [expr];
      // Current exports list the parents first. Earlier ones list only the other conditions.
      const parents = new Set(many(c.subClassOf).flatMap(p => typeof p === "string" ? [p]
        : p && typeof p === "object" && "parent" in p ? [p.parent] : []));
      const leading = new Set(parts.slice(0, parents.size));
      if (parts.length > parents.size && leading.size === parents.size && [...parents].every(p => leading.has(p))) {
        parts = parts.slice(parents.size);
      }
      c.equivalentTo = parts;
    }
    assign(concepts, name, c, path);
  }
  for (const { names, path } of different) {
    const [first = ""] = names;
    const vocab = vocabularies[/^vocab\/([^/]+)\//.exec(first)?.[1] ?? ""];
    if (vocab) {
      const listed = new Set(names.map(name => term(name, path, first.split("/")[1]).term));
      const current = Object.entries(vocab.terms).filter(([, t]) => !(t as Node).deprecated).map(([name]) => name);
      if (listed.size !== current.length || !current.every(name => listed.has(name))) {
        fail(path, localized("語彙の非推奨でない語をすべて、それだけを並べてください", "List every term of the vocabulary that is not deprecated, and no others."));
      }
      vocab.distinct = true;
    } else if (!Object.values(concepts).some(c => {
      const { oneOf } = c as { oneOf?: string[] };
      return oneOf?.length === new Set(names).size && oneOf.every(name => names.includes(name));
    })) fail(path, localized("owl:AllDifferent は owl:oneOf の個体か語彙の語に使えます", "Use owl:AllDifferent for the individuals of an owl:oneOf or the terms of a vocabulary."));
  }
  for (const [name, path] of individuals) {
    if (!members.has(name)) fail(path, localized("owl:oneOf にない個体です。事実は JSON のブロックに書いてください", "This individual is in no owl:oneOf. Put facts in a JSON block."));
  }
  if (!nodes.length || edges.size) fail("$.@graph", localized("空のグラフまたは対応する定義のない公理です", "The graph is empty or an axiom has no matching definition."));
  return schemaFromJSON(model);
}
