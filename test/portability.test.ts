import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";
import { define } from "../src/index.ts";
import { sha256Hex } from "../packages/core/src/sha256.ts";

const srcDir = new URL("../packages/core/src/", import.meta.url);

function cafeSchema() {
  return define({ prefix: "https://example.org/cafe#" }, (s) => {
    s.concept("Drink", (c) => c.property("ingredients", { multiple: true }));
    s.concept("Plant", (c) => c.disjointWith("Dairy"));
    s.concept("Dairy");
  });
}

function withoutBuiltinModules(run: () => void): void {
  const original = process.getBuiltinModule;
  (process as { getBuiltinModule?: unknown }).getBuiltinModule = undefined;
  try {
    run();
  } finally {
    process.getBuiltinModule = original;
  }
}

describe("portability", () => {
  it("keeps the Core dependency graph inside its workspace", () => {
    for (const file of readdirSync(srcDir, { recursive: true, encoding: "utf8" }).filter(f => f.endsWith(".ts"))) {
      const url = new URL(file.replaceAll("\\", "/"), srcDir);
      const imports = ts.preProcessFile(readFileSync(url, "utf8")).importedFiles;
      for (const { fileName } of imports) {
        assert.ok(fileName.startsWith(".") && new URL(fileName, url).href.startsWith(srcDir.href),
          file + " imports " + fileName);
      }
    }
  });

  it("does not statically import Node.js built-in modules from the library", () => {
    for (const file of readdirSync(srcDir).filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(new URL(file, srcDir), "utf8");
      assert.doesNotMatch(text, /from\s+["']node:|import\(\s*["']node:|require\(/, file);
    }
  });

  it("computes the same SHA-256 as node:crypto", () => {
    const inputs = ["", "abc", "日本語のスキーマ 🌿", "\u0000￿"];
    // パディングの境界（55・56・63・64・65 バイトなど）と複数ブロックを含める。
    for (const n of [1, 55, 56, 57, 63, 64, 65, 119, 120, 1000]) inputs.push("x".repeat(n));
    for (let i = 0; i < 20; i++) inputs.push(randomBytes(i * 37).toString("latin1"));
    for (const input of inputs) {
      assert.equal(sha256Hex(input), createHash("sha256").update(input).digest("hex"));
    }
  });

  it("keeps schema fingerprints compatible with files saved before the change", () => {
    const schema = cafeSchema();
    const world = schema.newWorld();
    world.individual("latte", { type: "Drink" }).set("ingredients", ["oats"]);
    world.individual("oats", { type: "Plant" });
    const dir = mkdtempSync(join(tmpdir(), "onto-ts-"));
    try {
      const path = join(dir, "world.json");
      world.save(path);
      const saved = JSON.parse(readFileSync(path, "utf8")) as { schemaFingerprint: string };
      assert.equal(saved.schemaFingerprint, schema.fingerprint);
      assert.ok(schema.loadWorld(path).sameFacts(world));
      // 同じ定義から作り直したスキーマでも指紋の照合を通る。
      assert.equal(cafeSchema().loadWorld(path).factsSignature(), world.factsSignature());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("works without Node.js built-ins except for file I/O", () => {
    withoutBuiltinModules(() => {
      const schema = cafeSchema();
      const world = schema.newWorld();
      world.individual("milk", { type: "Dairy" });
      assert.equal(schema.fingerprint.length, 64);
      assert.equal(world.reason().status("milk", "Plant"), "refuted");

      const restored = schema.worldFromJSON(
        JSON.parse(JSON.stringify(world.toJSON())) as Record<string, unknown>,
      );
      assert.ok(restored.sameFacts(world));
      assert.throws(() => world.save("world.json"), /Node\.js でのみ使えます/);
      assert.throws(() => schema.loadWorld("world.json"), /toJSON\(\) と fromJSON\(\)/);
      assert.throws(() => world.timeline().save("timeline.json"), /Node\.js でのみ使えます/);
    });
  });
});
