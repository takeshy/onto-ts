/// <reference types="node" />
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { axiomsToTurtle, checkPrefix } from "onto-ts-core/integration";
import { InconsistencyError, type Snapshot, type World } from "onto-ts-core";

export type HermitResult = "entailed" | "refuted" | "both_possible" | "inconsistent";
export interface HermitQuery {
  readonly world: World;
  readonly individual: string;
  readonly concept: string;
}

/** OWL has no arithmetic, so calculated values enter the check as given facts. */
function withCalculations(world: World): World {
  if (!world.schema.calculations.length) return world;
  let snapshot;
  try { snapshot = world.reason(); } catch (error) {
    if (error instanceof InconsistencyError) return world;
    throw error;
  }
  const copy = world.clone();
  for (const [id, record] of copy.recordMap) {
    for (const { property, value } of snapshot.calculations(id)) if (value !== null) record.set(property, value);
  }
  return copy;
}

// Export only assertions. Adding onto-ts conclusions here would bias the independent check.
function ontology(world: World): string {
  const schema = world.schema;
  checkPrefix(schema.prefix);
  for (const spec of schema.properties.values()) {
    if (spec.vocabulary || spec.type === "date") {
      throw new TypeError("HermiT comparison does not support vocabulary or date properties: " + spec.name);
    }
  }
  world = withCalculations(world);
  const lines = [axiomsToTurtle(schema), world.toTurtle()];
  for (const [id, record] of world.recordMap) {
    for (const prop of record.closedProperties) {
      const spec = schema.property(prop);
      const raw = record.get(prop);
      const values = raw == null ? [] : Array.isArray(raw) ? raw : [raw];
      const terms = values.map(value => spec.isObject() ? ":" + value : JSON.stringify(value));
      const kind = spec.isObject() ? "owl:Class" : "rdfs:Datatype";
      const limit = terms.length
        ? "owl:allValuesFrom [ a " + kind + " ; owl:oneOf ( " + terms.join(" ") + " ) ]"
        : 'owl:maxCardinality "0"^^xsd:nonNegativeInteger';
      lines.push(":" + id + " a [ a owl:Restriction ; owl:onProperty :" + prop + " ; " + limit + " ] .");
    }
  }
  return lines.join("\n");
}

/** Optional Node-only batch verifier. Requires JDK 17 and Maven on PATH. */
export function checkWithHermit(queries: readonly HermitQuery[]): readonly HermitResult[] {
  if (!queries.length) return [];
  const cwd = mkdtempSync(join(tmpdir(), "onto-ts-hermit-"));
  try {
    for (const file of ["pom.xml", "src/main/java/HermitCheck.java"]) {
      const dest = join(cwd, file);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(new URL("../../hermit/" + file, import.meta.url), dest);
    }
    const files = queries.map(({ world, individual, concept }, i) => {
      world.get(individual);
      world.schema.conceptMeta(concept);
      const file = join(cwd, i + ".ttl");
      const prefix = world.schema.prefix;
      writeFileSync(file, ontology(world));
      writeFileSync(file + ".query", prefix + individual + "\n" + prefix + concept + "\n");
      return file;
    });
    const args = ["-B", "-ntp", "-q", "-Dexec.daemonThreadJoinTimeout=1000", "compile", "exec:java"];
    const windows = process.platform === "win32";
    // Only constant arguments go to the Windows batch launcher. Data always travels in files.
    const result = spawnSync(windows ? "cmd.exe" : "mvn", windows ? ["/d", "/c", "mvn.cmd", ...args] : args,
      { cwd, windowsHide: true, encoding: "utf8", timeout: 180_000 });
    if (result.error || result.status !== 0) {
      const detail = result.error?.message ?? (result.stderr + "\n" + result.stdout).trim();
      throw new Error("HermiT failed. Check Maven and JDK 17 on PATH. " + detail);
    }
    return files.map(file => {
      const status = readFileSync(file + ".result", "utf8").trim();
      if (status === "entailed" || status === "refuted" || status === "both_possible" || status === "inconsistent") return status;
      throw new Error("Invalid HermiT response: " + status);
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function verifyUnknown(snapshot: Snapshot, individual: string, concept: string): HermitResult {
  if (snapshot.status(individual, concept) !== "unknown") throw new TypeError("Expected an unknown classification.");
  return checkWithHermit([{ world: snapshot.toWorld(), individual, concept }])[0]!;
}
