import { NAMESPACES, ontologyGraph, type Node } from "./jsonld.ts";
import type { PropertyScalar, Property } from "./property.ts";
import type { Schema } from "./schema.ts";
import type { Snapshot } from "./snapshot.ts";
import { Taxonomy } from "./taxonomy.ts";
import type { Timeline, TimePoint } from "./timeline.ts";
import { World } from "./world.ts";

function formatLiteral(val: PropertyScalar, spec: Property, prefix: string): string {
  if (spec.vocabulary) return `<${prefix}vocab/${spec.vocabulary}/${val}>`;
  if (spec.isObject()) return `:${val}`;
  if (typeof val === "boolean") return `"${val}"^^xsd:boolean`;
  if (typeof val === "number") return `"${val}"^^xsd:integer`;
  return JSON.stringify(val) + (spec.type === "date" ? "^^xsd:date" : "");
}

function turtlePrefixes(prefix: string): string[] {
  return [
    `@prefix : <${prefix}> .`,
    "@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .",
    ...Object.entries(NAMESPACES).map(([name, iri]) => `@prefix ${name}: <${iri}> .`),
    "",
  ];
}

const LOCAL_NAME = /^[\p{L}_][\p{L}\p{N}_-]*$/u;

/** The same graph as the JSON-LD export. */
export function schemaToTurtle(schema: Schema): string {
  const iri = (id: string): string => {
    const at = id.indexOf(":"), name = id.slice(0, at), local = id.slice(at + 1);
    if (id !== schema.prefix && name === "ex") {
      return LOCAL_NAME.test(local) ? ":" + local : `<${schema.prefix}${local}>`;
    }
    return id !== schema.prefix && Object.hasOwn(NAMESPACES, name) ? id : `<${id}>`;
  };
  const term = (value: unknown): string => {
    if (typeof value === "string") return JSON.stringify(value);
    if (typeof value === "number") return `"${value}"^^xsd:integer`;
    if (typeof value === "boolean") return `"${value}"^^xsd:boolean`;
    const node = value as Node;
    if (node["@type"] === "@json") return JSON.stringify(JSON.stringify(node["@value"])) + "^^rdf:JSON";
    if ("@value" in node) {
      return JSON.stringify(node["@value"]) + (node["@language"] ? `@${node["@language"]}` : `^^${node["@type"]}`);
    }
    if ("@list" in node) return `( ${(node["@list"] as unknown[]).map(term).join(" ")} )`;
    if ("@id" in node) return iri(node["@id"] as string);
    return `[ ${statements(node).join(" ; ")} ]`;
  };
  const statements = (node: Node): string[] => Object.entries(node).flatMap(([key, value]) => {
    if (key === "@id") return [];
    const items = Array.isArray(value) ? value : [value];
    return items.map(v => key === "@type" ? `a ${v}` : `${key} ${term(v)}`);
  });
  const lines = turtlePrefixes(schema.prefix);
  for (const node of ontologyGraph(schema)) {
    if (node["@id"] === undefined) lines.push(term(node) + " .");
    else for (const statement of statements(node)) lines.push(`${iri(node["@id"] as string)} ${statement} .`);
  }
  return lines.join("\n");
}

/** Logical axioms only, for the independent reasoner. Labels, sources and vocabularies are left out. */
export function axiomsToTurtle(schema: Schema): string {
  const lines = turtlePrefixes(schema.prefix);

  for (const prop of schema.properties.values()) {
    lines.push(prop.toTurtle());
    if (prop.domain) lines.push(`:${prop.name} rdfs:domain :${prop.domain} .`);
    if (prop.range) lines.push(`:${prop.name} rdfs:range :${prop.range} .`);
    if (prop.inverseOf) lines.push(`:${prop.name} owl:inverseOf :${prop.inverseOf} .`);
    if (prop.transitive) lines.push(`:${prop.name} a owl:TransitiveProperty .`);
    if (prop.symmetric) lines.push(`:${prop.name} a owl:SymmetricProperty .`);
    if (prop.functional) lines.push(`:${prop.name} a owl:FunctionalProperty .`);
    if (prop.inverseFunctional) lines.push(`:${prop.name} a owl:InverseFunctionalProperty .`);
    if (prop.reflexive) lines.push(`:${prop.name} a owl:ReflexiveProperty .`);
    if (prop.irreflexive) lines.push(`:${prop.name} a owl:IrreflexiveProperty .`);
    if (prop.asymmetric) lines.push(`:${prop.name} a owl:AsymmetricProperty .`);
    for (const sup of prop.superProperties) {
      lines.push(`:${prop.name} rdfs:subPropertyOf :${sup} .`);
    }
  }

  for (const [chain, implies] of schema.propertyChains) {
    lines.push(`:${implies} owl:propertyChainAxiom ( ${chain.map((p) => `:${p}`).join(" ")} ) .`);
  }

  for (const [a, b] of schema.disjointPropertyPairs) {
    lines.push(`:${a} owl:propertyDisjointWith :${b} .`);
  }

  for (const meta of schema.concepts.values()) {
    lines.push(...meta.toTurtle(schema));
  }

  for (const [a, b] of schema.disjointPairs) {
    lines.push(`:${a} owl:disjointWith :${b} .`);
  }

  return lines.join("\n");
}

export function worldToTurtle(world: World): string {
  const lines = turtlePrefixes(world.schema.prefix);

  for (const [id, rec] of world.recordMap) {
    lines.push(`:${id} a owl:NamedIndividual .`);
    for (const t of [...rec.assertedTypes].sort()) {
      lines.push(`:${id} a :${t} .`);
    }
    for (const nt of [...rec.negativeTypes].sort()) {
      lines.push(`:${id} a [ a owl:Class ; owl:complementOf :${nt} ] .`);
    }
    for (const [prop, raw] of rec.props) {
      if (raw == null) continue;
      const spec = world.schema.property(prop);
      const arr = Array.isArray(raw) ? raw : [raw];
      for (const v of arr) {
        lines.push(`:${id} :${prop} ${formatLiteral(v, spec, world.schema.prefix)} .`);
      }
    }
    for (const [prop, vals] of rec.negativeAssertions) {
      const spec = world.schema.property(prop);
      const isRef = spec.isObject() || spec.isTerm();
      const targetPred = isRef ? "owl:targetIndividual" : "owl:targetValue";
      for (const v of vals) {
        lines.push(
          `[ a owl:NegativePropertyAssertion ; owl:sourceIndividual :${id} ; owl:assertionProperty :${prop} ; ${targetPred} ${formatLiteral(v, spec, world.schema.prefix)} ] .`,
        );
      }
    }
  }

  for (const key of [...world.differentPairKeys].sort()) {
    const [a, b] = key.split("\0") as [string, string];
    lines.push(`:${a} owl:differentFrom :${b} .`);
  }
  for (const [a, b] of world.assertedIdentityPairs) {
    lines.push(`:${a} owl:sameAs :${b} .`);
  }

  return lines.join("\n");
}

export function snapshotToTurtle(snapshot: Snapshot): string {
  const lines = turtlePrefixes(snapshot.schema.prefix);

  for (const [id, ind] of snapshot.individuals) {
    lines.push(`:${id} a owl:NamedIndividual .`);
    for (const t of [...ind.allTypes].sort()) {
      lines.push(`:${id} a :${t} .`);
    }
    for (const prop of snapshot.schema.properties.values()) {
      const vals = snapshot.propertyValues(id, prop.name);
      for (const v of vals) {
        lines.push(`:${id} :${prop.name} ${formatLiteral(v, prop, snapshot.schema.prefix)} .`);
      }
    }
  }

  for (const [a, b] of snapshot.identityPairs()) {
    lines.push(`:${a} owl:sameAs :${b} .`);
  }

  return lines.join("\n");
}

export function timelineToTurtle(timeline: Timeline, options: { readonly at?: TimePoint } = {}): string {
  if (options.at !== undefined) {
    return snapshotToTurtle(timeline.reason({ at: options.at }));
  }
  const lines = turtlePrefixes(timeline.schema.prefix);
  lines.push("# Base world");
  lines.push(worldToTurtle(timeline.baseWorld));
  lines.push("# Temporal facts");
  for (const f of timeline.facts) {
    const from = f.validFrom !== null ? new Date(f.validFrom).toISOString() : "";
    const until = f.validUntil !== null ? new Date(f.validUntil).toISOString() : "";
    lines.push(
      `# [${from}..${until}] :${f.id} ${f.kind} :${f.target}${f.value !== undefined ? ` = ${JSON.stringify(f.value)}` : ""}`,
    );
  }
  return lines.join("\n");
}

export function worldFromTurtle(schema: Schema, text: string): World {
  const world = new World(schema);
  const ensureRec = (id: string) => (world.has(id) ? world.get(id) : world.individual(id));

  const parseValue = (token: string, prop: string): PropertyScalar => {
    const spec = schema.property(prop);
    if (spec.isObject() || spec.isTerm()) {
      if (token.startsWith(":")) return token.slice(1);
      const base = `<${schema.prefix}vocab/${spec.vocabulary}/`;
      if (spec.isTerm() && token.startsWith(base) && token.endsWith(">")) return token.slice(base.length, -1);
      throw new TypeError(`:${prop} の参照トークンが不正です: ${token}`);
    }
    if (spec.type === "integer") {
      const m = /^"?(-?\d+)"?(?:\^\^xsd:integer)?$/.exec(token);
      if (!m) throw new TypeError(`:${prop} の整数リテラルが不正です: ${token}`);
      return Number.parseInt(m[1]!, 10);
    }
    if (spec.type === "date") {
      const m = /^"(\d{4}-\d{2}-\d{2})"(?:\^\^xsd:date)?$/.exec(token);
      if (!m) throw new TypeError(`:${prop} の日付リテラルが不正です: ${token}`);
      return m[1]!;
    }
    if (spec.type === "boolean") {
      const m = /^"?(true|false)"?(?:\^\^xsd:boolean)?$/.exec(token);
      if (!m) throw new TypeError(`:${prop} の真偽値リテラルが不正です: ${token}`);
      return m[1] === "true";
    }
    // string literal
    const strMatch = /^"((?:[^"\\]|\\.)*)"(?:@[A-Za-z-]+|\^\^xsd:string)?$/.exec(token);
    if (!strMatch) throw new TypeError(`:${prop} の文字列リテラルが不正です: ${token}`);
    return JSON.parse(`"${strMatch[1]!}"`) as string;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("@prefix")) continue;

    // NegativePropertyAssertion
    const npa =
      /^\[\s*a\s+owl:NegativePropertyAssertion\s*;\s*owl:sourceIndividual\s+:(\S+)\s*;\s*owl:assertionProperty\s+:(\S+)\s*;\s*owl:target(?:Individual|Value)\s+(.+?)\s*\]\s*\.$/.exec(
        line,
      );
    if (npa) {
      const [, id, prop, valTok] = npa;
      ensureRec(id!).assertNot(prop!, parseValue(valTok!.trim(), prop!));
      continue;
    }

    // Negative type: :id a [ a owl:Class ; owl:complementOf :Type ] .
    const negType =
      /^:(\S+)\s+(?:a|rdf:type)\s+\[\s*a\s+owl:Class\s*;\s*owl:complementOf\s+:(\S+)\s*\]\s*\.$/.exec(
        line,
      );
    if (negType) {
      ensureRec(negType[1]!).assertNotType(negType[2]!);
      continue;
    }

    // Standard triple: :s pred obj .
    const triple = /^:(\S+)\s+(\S+)\s+(.+?)\s*\.$/.exec(line);
    if (!triple) continue;
    const [, subj, pred, objRaw] = triple;
    const obj = objRaw!.trim();

    if (pred === "a" || pred === "rdf:type") {
      if (obj === "owl:NamedIndividual") {
        ensureRec(subj!);
      } else if (obj.startsWith(":")) {
        ensureRec(subj!).assertType(obj.slice(1));
      }
    } else if (pred === "owl:sameAs" && obj.startsWith(":")) {
      ensureRec(subj!);
      ensureRec(obj.slice(1));
      world.assertSame(subj!, obj.slice(1));
    } else if (pred === "owl:differentFrom" && obj.startsWith(":")) {
      ensureRec(subj!);
      ensureRec(obj.slice(1));
      world.assertDifferent(subj!, obj.slice(1));
    } else if (pred!.startsWith(":")) {
      const prop = pred!.slice(1);
      const spec = schema.property(prop);
      const val = parseValue(obj, prop);
      const rec = ensureRec(subj!);
      if (spec.multiple) {
        const cur = rec.get(prop);
        const list = Array.isArray(cur) ? [...cur, val] : [val];
        rec.set(prop, list);
      } else {
        rec.set(prop, val);
      }
    }
  }

  return world;
}

export function taxonomyToMermaid(
  schema: Schema,
  options: { readonly inferred?: boolean } = {},
): string {
  const lines: string[] = ["graph BT"];
  const names = [...schema.concepts.keys()].sort();
  for (const name of names) {
    lines.push(`  ${name}["${name}"]`);
  }
  const declaredEdges = new Set<string>();
  for (const name of names) {
    const meta = schema.conceptMeta(name);
    for (const parent of meta.parents) {
      declaredEdges.add(`${name}->${parent}`);
      lines.push(`  ${name} --> ${parent}`);
    }
  }
  if (options.inferred) {
    const tax = new Taxonomy(schema);
    for (const name of names) {
      for (const parent of tax.inferredParentsOf(name)) {
        if (!declaredEdges.has(`${name}->${parent}`)) {
          lines.push(`  ${name} -.-> ${parent}`);
        }
      }
    }
  }
  return lines.join("\n");
}
