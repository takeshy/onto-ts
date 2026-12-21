import { readJSONFile, writeJSONFile } from "./file-io.ts";
import { deserializeWorldRaw, serializeWorldRaw, type SerializedWorldRaw } from "./fact-diff.ts";
import type { Schema } from "./schema.ts";
import type { World } from "./world.ts";

export interface SerializedWorldDocument {
  readonly format: "onto/world/5";
  readonly schemaFingerprint: string;
  readonly prefix: string;
  readonly data: SerializedWorldRaw;
}

export function worldToJSON(world: World): SerializedWorldDocument {
  return {
    format: "onto/world/5",
    schemaFingerprint: world.schema.fingerprint,
    prefix: world.schema.prefix,
    data: serializeWorldRaw(world),
  };
}

export function saveWorld(world: World, path: string): void {
  writeJSONFile(path, worldToJSON(world));
}

export function worldFromJSON(
  schema: Schema,
  raw: Record<string, unknown>,
  options: { readonly ignoreFingerprint?: boolean } = {},
): World {
  const format = raw["format"];
  if (typeof format !== "string" || !format.startsWith("onto/world/")) {
    throw new TypeError(`未対応の保存形式です: ${String(format)}`);
  }
  if (!options.ignoreFingerprint && raw["schemaFingerprint"] && raw["schemaFingerprint"] !== schema.fingerprint) {
    throw new TypeError("保存時のスキーマ指紋と一致しません。");
  }
  return deserializeWorldRaw(schema, raw["data"] as SerializedWorldRaw);
}

export function loadWorld(
  schema: Schema,
  path: string,
  options: { readonly ignoreFingerprint?: boolean } = {},
): World {
  const raw = readJSONFile(path);
  return worldFromJSON(schema, raw, options);
}
