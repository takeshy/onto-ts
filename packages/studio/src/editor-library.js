import { maxAttachmentBytes, readSkill } from "./editor-resources.js";
import ontoSkill from "./onto-skill.js";

export const builtinSkill = { ...readSkill("onto-ts/SKILL.md", ontoSkill), id: "builtin/onto-ts" };
export const textFiles = ".txt,.md,.mdx,.markdown,.json,.jsonl,.jsonld,.csv,.tsv,.yml,.yaml,.xml,.ttl,.rdf,.owl,.nt,.html,.js,.ts,.py,.sql,.log,.pdf";
export const imageFiles = "image/png,image/jpeg,image/webp,image/gif";
export const accepts = file => textFiles.split(",").some(ext => file.name.toLowerCase().endsWith(ext));

export function localLibrary() {
  let connection;
  async function run(operation) {
    const db = await (connection ??= new Promise((resolve, reject) => {
      const req = indexedDB.open("onto-ts-studio-materials", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("items", { keyPath: "id" });
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    }));
    return new Promise((resolve, reject) => {
      const tx = db.transaction("items", "readwrite");
      const result = operation(tx.objectStore("items"));
      tx.oncomplete = () => resolve(result?.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  return {
    list: () => run(s => s.getAll()),
    save: items => run(s => { for (const item of items) s.put(item); }),
    remove: id => run(s => s.delete(id)),
    close: () => connection?.then(db => db.close(), () => {}),
  };
}

async function pdfText(file, max) {
  const { getDocument } = await import("./pdfjs.js");
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false,
    disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, useWasm: false });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 500) throw new RangeError();
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map(item => (item.str ?? "") + (item.hasEOL ? "\n" : " ")).join("") + "\n";
      page.cleanup();
      if (text.length > max) throw new RangeError();
    }
    return text.trim();
  } finally { await task.destroy(); }
}

export async function loadFile(file, ja, library = false) {
  const name = file.webkitRelativePath || file.name;
  const fail = reason => new Error(name + " · " + reason);
  const tooLarge = fail(ja ? "サイズが上限を超えています。" : "File too large.");
  if (!file.size || file.size > maxAttachmentBytes) throw tooLarge;
  if (!library && imageFiles.split(",").includes(file.type)) {
    const image = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return { name, image };
  }
  if (!accepts(file)) throw fail(ja ? "非対応の形式です。" : "Unsupported format.");
  const max = library ? 1000000 : 120000;
  let text;
  try {
    text = /\.pdf$/i.test(name) ? await pdfText(file, max)
      : new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch (error) {
    if (error instanceof RangeError) throw tooLarge;
    throw fail(ja ? "テキストを読み取れません。" : "Could not extract text.");
  }
  if (!text.trim() || text.includes("\0")) throw fail(ja ? "読み取れる文字がありません。" : "No readable text.");
  if (text.length > max) throw tooLarge;
  return { name, text };
}

export async function loadMaterials(files, kind, ja) {
  const chosen = [...files].filter(file => !file.webkitRelativePath || !file.webkitRelativePath.split("/").some(part =>
    part.startsWith(".") || part === "node_modules")).filter(file =>
    kind === "skill" ? /^skill\.md$/i.test(file.name) || (!file.webkitRelativePath && /\.md$/i.test(file.name)) : accepts(file));
  if (!chosen.length || chosen.length > 100 || chosen.reduce((n, f) => n + f.size, 0) > 24 * 1024 * 1024) {
    throw new Error(ja ? "対応ファイルを1〜100件、合計24 MB以内で選んでください。" : "Select 1–100 supported files, up to 24 MB total.");
  }
  const items = [];
  for (const file of chosen) {
    const { name, text } = await loadFile(file, ja, true);
    items.push(kind === "skill" ? readSkill(name, text) : { id: "knowledge/" + name, kind, name, text });
  }
  return items;
}
