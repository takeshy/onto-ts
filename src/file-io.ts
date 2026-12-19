// ファイルの保存・読み込み。node:fs は呼び出した時点で取り出し、モジュールの先頭では import しない。
// こうするとブラウザなど Node.js 以外でもライブラリ全体を読み込める。保存・読み込みだけが使えない。

interface FileSystem {
  readFileSync(path: string, encoding: "utf8"): string;
  writeFileSync(path: string, data: string, encoding: "utf8"): void;
}

interface BuiltinLoader {
  readonly process?: { getBuiltinModule?(id: string): unknown };
}

function fileSystem(): FileSystem {
  const fs = (globalThis as BuiltinLoader).process?.getBuiltinModule?.("node:fs");
  if (!fs) {
    throw new Error(
      "ファイルの保存・読み込みは Node.js でのみ使えます。toJSON() と fromJSON() で JSON を受け渡してください。",
    );
  }
  return fs as FileSystem;
}

export function writeJSONFile(path: string, value: unknown): void {
  fileSystem().writeFileSync(path, JSON.stringify(value, null, 2), "utf8");
}

export function readJSONFile(path: string): Record<string, unknown> {
  return JSON.parse(fileSystem().readFileSync(path, "utf8")) as Record<string, unknown>;
}
