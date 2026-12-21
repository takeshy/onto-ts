import { StaleWorldError } from "./conflict.ts";
import { deserializeWorldRaw, serializeWorldRaw, type SerializedWorldRaw } from "./fact-diff.ts";
import { sha256Hex } from "./sha256.ts";
import type { World } from "./world.ts";

type Row = SerializedWorldRaw["records"][number];
type Slot = [string, string, string?];
type Edit = [Slot] | [Slot, unknown];

function digest(world: World): string {
  return sha256Hex(JSON.stringify([[...world.recordMap.keys()], world.factsSignature()]));
}

// Each key addresses a fact, not an offset in the serialized document. Omission
// removes a slot, so explicit null, an empty array and absence remain distinct.
function slots(data: SerializedWorldRaw): Map<string, unknown> {
  const map = new Map<string, unknown>();
  const set = (slot: Slot, value: unknown) => map.set(JSON.stringify(slot), value);
  data.sources.forEach(s => set(["source", s.id], s));
  for (const type of ["same", "different"] as const) {
    for (const [a, b] of data[type]) set([type, a, b], true);
  }
  data.records.forEach((r, index) => {
    set(["previous", r.id], index === 0 ? null : data.records[index - 1]!.id);
    for (const field of ["types", "negativeTypes", "closed"] as const) {
      if (r[field].length) set([field, r.id], r[field]);
    }
    for (const field of ["props", "negative", "factSources"] as const) {
      for (const [key, value] of Object.entries(r[field])) set([field, r.id, key], value);
    }
  });
  return map;
}

export function compactDiff(before: World, after: World) {
  const a = slots(serializeWorldRaw(before)), b = slots(serializeWorldRaw(after));
  const changes: Edit[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    if (JSON.stringify(a.get(k)) === JSON.stringify(b.get(k))) continue;
    const key: Slot = JSON.parse(k);
    changes.push(b.has(k) ? [key, b.get(k)] : [key]);
  }
  return { format: "onto/fact-diff/3", schemaFingerprint: before.schema.fingerprint,
    beforeHash: digest(before), afterHash: digest(after), changes };
}

export function restoreCompact(base: World, data: Record<string, unknown>): World {
  if (data.schemaFingerprint !== base.schema.fingerprint || data.beforeHash !== digest(base)) throw new StaleWorldError();
  if (!Array.isArray(data.changes)) throw new TypeError("Expected a list of fact changes.");
  const table = slots(serializeWorldRaw(base));
  const seen = new Set<string>();
  for (const change of data.changes) {
    if (!Array.isArray(change) || ![1, 2].includes(change.length) || !Array.isArray(change[0]) ||
        ![2, 3].includes(change[0].length) || !change[0].every(k => typeof k === "string")) {
      throw new TypeError("Invalid fact change.");
    }
    const kind = change[0][0]!;
    const length = ["same", "different", "props", "negative", "factSources"].includes(kind) ? 3 : 2;
    if (change[0].length !== length) throw new TypeError("Invalid fact slot.");
    const key = JSON.stringify(change[0]);
    if (seen.has(key)) throw new TypeError("Duplicate fact change.");
    seen.add(key);
    if (change.length === 1) {
      if (!table.delete(key)) throw new TypeError("Missing fact to remove.");
    } else {
      table.set(key, change[1]);
    }
  }
  const rows = new Map<string, Row>();
  const next = new Map<string | null, string>();
  const sources: SerializedWorldRaw["sources"][number][] = [];
  const same: [string, string][] = [], different: [string, string][] = [];
  for (const [key, value] of table) {
    const [kind, id, field] = JSON.parse(key) as Slot;
    if (kind === "source") {
      if ((value as { id?: string })?.id !== id) throw new TypeError("Invalid source.");
      sources.push(value as SerializedWorldRaw["sources"][number]);
    } else if ((kind === "same" || kind === "different") && field && value === true) {
      (kind === "same" ? same : different).push([id, field]);
    } else {
      const row = rows.get(id) ?? { id, types: [], negativeTypes: [], closed: [], props: {}, negative: {}, factSources: {} };
      rows.set(id, row);
      if (kind === "previous" && (typeof value === "string" || value === null)) {
        if (next.has(value)) throw new TypeError("Duplicate predecessor in registration order.");
        next.set(value, id);
      } else if (["types", "negativeTypes", "closed"].includes(kind) && Array.isArray(value)) {
        Object.assign(row, { [kind]: value });
      } else if ((kind === "props" || kind === "negative" || kind === "factSources") && field) {
        Object.defineProperty(row[kind], field, { value, enumerable: true });
      } else throw new TypeError("Invalid fact slot.");
    }
  }
  const records: Row[] = [];
  for (let id = next.get(null); id !== undefined; id = next.get(id)) {
    if (records.length >= rows.size) throw new TypeError("Cyclic registration order.");
    records.push(rows.get(id)!);
  }
  if (records.length !== rows.size) throw new TypeError("Invalid registration order.");
  const result = deserializeWorldRaw(base.schema, { sources, records, same, different });
  if (digest(result) !== data.afterHash) throw new TypeError("Result does not match the saved fact changes.");
  return result;
}
