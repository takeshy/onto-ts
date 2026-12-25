import type { Property } from "./property.ts";
import { axiomToJSON, type FillerJSON } from "./schema-json.ts";
import type { Schema } from "./schema.ts";
import type { ConceptRef } from "./types.ts";

const id = { type: "string", pattern: "^[A-Za-z0-9_][A-Za-z0-9_-]*$" } as const;
const list = (items: object | boolean) => ({ type: "array", items } as const);
const pair = { ...list(id), minItems: 2, maxItems: 2 };
const choices = (values: string[]) => values.length ? { type: "string", enum: values } : false;

function field(schema: Schema, prop: Property, negative: boolean) {
  const allowed = schema.valueChoices(prop.name);
  const scalar = allowed ? choices([...allowed])
    : prop.type === "object" ? id
    : prop.type === "date" ? { type: "string", format: "date", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }
    : { type: prop.type };
  const title = prop.label ? { title: prop.label } : {};
  if (negative || prop.multiple !== false) {
    return { ...title, anyOf: [scalar, list(scalar)] };
  }
  return scalar === false ? false : { ...title, ...scalar };
}

export function factFields(schema: Schema, options: { readonly concept?: ConceptRef } = {}) {
  const fields = new Set<string>();
  if (options.concept !== undefined) {
    const meta = schema.conceptMeta(options.concept);
    const names = new Set([meta.name, ...schema.ancestorsOf(meta.name)]);
    const include = (rule: FillerJSON): void => {
      if (typeof rule === "string") return;
      if ("property" in rule) fields.add(rule.property);
      else if (rule.op === "not") include(rule.of);
      else rule.of.forEach(include);
    };
    for (const name of names) {
      const concept = schema.conceptMeta(name);
      for (const prop of concept.properties) fields.add(prop);
      for (const rule of concept.requirements) include(axiomToJSON(rule));
    }
    for (const p of schema.properties.values()) if (p.domain && names.has(p.domain)) fields.add(p.name);
  } else {
    for (const key of schema.properties.keys()) fields.add(key);
  }
  return fields;
}

/** JSON Schema 2020-12 for worldFromFacts. A concept scopes the fields of each input record. */
export function factsJSONSchema(schema: Schema, options: { readonly concept?: ConceptRef } = {}) {
  const fields = factFields(schema, options);
  const values = (negative: boolean) => ({
    type: "object",
    properties: Object.fromEntries([...fields].map(name => [name, field(schema, schema.property(name), negative)])),
    additionalProperties: false,
  });
  const closable = [...fields].filter(name => schema.property(name).isObject() || schema.property(name).vocabulary);
  const concepts = [...schema.concepts.keys()];
  const types = list(choices(concepts));
  const refs = (names: string[]) => ({ type: "object", propertyNames: choices(names), additionalProperties: list(id) });
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    required: ["individuals"],
    additionalProperties: false,
    properties: {
      sources: {
        type: "object", propertyNames: id,
        additionalProperties: {
          type: "object", required: ["name"], additionalProperties: false,
          properties: { name: { type: "string", pattern: "\\S" }, url: { type: ["string", "null"] } },
        },
      },
      individuals: {
        type: "object", propertyNames: id,
        additionalProperties: {
          type: "object", additionalProperties: false,
          properties: {
            typeSources: refs(concepts), notTypeSources: refs(concepts),
            valueSources: refs([...fields]), notValueSources: refs([...fields]), closedSources: refs(closable),
            types, notTypes: types, values: values(false), notValues: values(true), closed: list(choices(closable)),
          },
        },
      },
      same: list(pair), different: list(pair),
    },
  } as const;
}
