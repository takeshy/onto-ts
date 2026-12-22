import { validateOntology } from "./okf.ts";
import { SCHEMA_JSON_FORMAT, schemaToJSON, type SchemaJSON } from "./schema-json.ts";
import type { OntologyJSONLD } from "./jsonld.ts";

export interface OntologyModule {
  readonly definition: string | SchemaJSON | OntologyJSONLD;
  /** Map local module IDs to exact versions, or "*" for any version. */
  readonly requires?: Readonly<Record<string, string>>;
}

function draft(source: OntologyModule["definition"]): SchemaJSON {
  const raw = typeof source === "string" && /^\s*\{/.test(source) ? JSON.parse(source) : source;
  // Compact fragments may use terms defined in their dependencies. Validate after linking.
  if (raw?.format === SCHEMA_JSON_FORMAT) {
    if (!raw.concepts || typeof raw.concepts !== "object" || Array.isArray(raw.concepts)) throw new TypeError("Expected a concept map.");
    return raw;
  }
  const parsed = validateOntology(raw);
  if (!parsed.ok) throw new TypeError(parsed.issues.map(i => i.path + " " + i.message).join("\n"));
  return schemaToJSON(parsed.schema);
}

/** Resolve only explicitly supplied modules. No network or filesystem access.
 * Each name has one owner. Diamond imports are linked only once. */
export function composeOntologies(entry: string, modules: Readonly<Record<string, OntologyModule>>) {
  const stack = new Set<string>();
  const resolved = new Map<string, SchemaJSON>();
  function visit(id: string, version: string) {
    if (stack.has(id)) throw new TypeError("Circular import: " + [...stack, id].join(" -> "));
    if (!Object.hasOwn(modules, id)) throw new TypeError("Missing module: " + id);
    const module = modules[id]!;
    const part = resolved.get(id) ?? draft(module.definition);
    if (version !== "*" && version !== part.version) throw new TypeError("Version mismatch for " + id + ", expected " + version);
    if (resolved.has(id)) return;
    stack.add(id);
    if (module.requires !== undefined && (!module.requires || typeof module.requires !== "object" || Array.isArray(module.requires))) {
      throw new TypeError("Expected dependency map in " + id);
    }
    for (const [dependency, required] of Object.entries(module.requires ?? {})) visit(dependency, required);
    stack.delete(id);
    resolved.set(id, part);
  }
  visit(entry, "*");
  const root = resolved.get(entry)!;
  const merged: Record<string, unknown> = { ...root };
  for (const [id, part] of resolved) {
    if (part.prefix !== root.prefix) throw new TypeError("Different namespace in " + id);
  }
  for (const section of ["properties", "vocabularies", "sources", "concepts"] as const) {
    const entries = new Map<string, unknown>();
    for (const [id, part] of resolved) {
      const data = part[section];
      if (data === undefined) continue;
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Invalid " + section + " in " + id);
      for (const [name, value] of Object.entries(data)) {
        if (entries.has(name)) throw new TypeError("Duplicate " + section + "." + name + " in " + id);
        entries.set(name, value);
      }
    }
    if (entries.size) merged[section] = Object.fromEntries(entries);
  }
  for (const section of ["propertyChains", "disjointProperties", "calculations"] as const) {
    const entries: unknown[] = [];
    for (const [id, part] of resolved) {
      const data = part[section];
      if (data === undefined) continue;
      if (!Array.isArray(data)) throw new TypeError("Invalid " + section + " in " + id);
      entries.push(...data);
    }
    if (entries.length) merged[section] = entries;
  }
  const linked = validateOntology(merged, { draft: true });
  if (!linked.ok) throw new TypeError(linked.issues.map(i => i.path + " " + i.message).join("\n"));
  return { schema: linked.schema, lint: linked.lint,
    modules: [...resolved].map(([id, part]) => ({ id, version: part.version ?? null })) };
}
