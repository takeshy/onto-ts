export type Material = { id: string; name: string; kind: "skill" | "knowledge"; text: string };
type Attachment = { name: string; text?: string; image?: string };
export const maxAttachmentBytes = 6 * 1024 * 1024;

export function readSkill(file: string, markdown: string): Material {
  const source = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  const header = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(source);
  const name = /^name:\s*["']?([^\n"']+)/m.exec(header?.[1] ?? "")?.[1]?.trim() ||
    file.split("/").slice(-2, -1)[0] || file;
  const text = source.slice(header?.[0].length ?? 0).trim();
  if (!text || text.length > 32000 || !name || name.length > 128) throw new Error("Invalid Skill · " + file);
  return { id: "skill/" + name, kind: "skill", name, text };
}

function terms(text: string) {
  const words = text.normalize("NFKC").toLowerCase().match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+|[\p{L}\p{N}_]+/gu) ?? [];
  const result = new Set<string>();
  for (const word of words) {
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) {
      for (let i = 0; i < word.length - 1; i++) result.add(word.slice(i, i + 2));
      if (word.length === 1) result.add(word);
    } else result.add(word);
    if (result.size >= 64) break;
  }
  return [...result].slice(0, 64);
}

/** Local lexical retrieval. A passage carries its source and position, never the entire file tree. */
export function knowledgePassages(items: Material[], query: string) {
  const keys = terms(query);
  const passages: { source: string; part: number; text: string; score: number }[] = [];
  for (const item of items) {
    if (item.kind !== "knowledge") continue;
    for (let offset = 0; offset < item.text.length; offset += 1350) {
      const text = item.text.slice(offset, offset + 1500);
      const haystack = (item.name + "\n" + text).normalize("NFKC").toLowerCase();
      const score = keys.reduce((n, key) => n + Number(haystack.includes(key)), 0);
      passages.push({ source: item.name, part: offset / 1350 + 1, text, score });
      if (offset + 1500 >= item.text.length) break;
    }
  }
  return passages.sort((a, b) => b.score - a.score || a.part - b.part)
    .filter((p, i) => p.score || !i || p.part === 1).slice(0, 8)
    .map(({ source, part, text }) => ({ source, part, text }));
}

export function turnResources(selected: Material[], files: Attachment[], prompt: string) {
  const skills = selected.filter(item => item.kind === "skill").map(({ name, text }) => ({ name, text }));
  const attachments = files.filter(file => file.text !== undefined).map(({ name, text }) => ({ name, text }));
  const images = files.flatMap(f => f.image ? [f.image] : []);
  return { skills, knowledge: knowledgePassages(selected, prompt), attachments, images };
}

export function searchAvailable(name: string, model: string) {
  if (name === "Codex CLI" || name === "Claude CLI" || name === "OpenRouter") return true;
  if (name === "Gemini") return /^gemini-(?:2\.5|3)(?:[.-]|$)/i.test(model) && !/audio|image|tts|live|embedding/i.test(model);
  if (name === "Anthropic") return /^claude-(?:(?:opus|sonnet|haiku)-[4-9]|[4-9])/i.test(model);
  return name === "OpenAI" && /^(?:gpt-(?:4o|4\.1|[56])|o[34])(?:[.-]|$)/i.test(model) &&
    !/nano|audio|realtime|search|transcribe|image|codex|deep-research/i.test(model);
}
