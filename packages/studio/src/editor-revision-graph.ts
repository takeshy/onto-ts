import type { SchemaJSON } from "onto-ts-core";
import { describeRule, groupLabelsFor, sectionLabelsFor } from "./editor-model.ts";
import type { EditorLang } from "./editor-i18n.ts";

type Revision = { definition: SchemaJSON; tests: readonly unknown[] };
type Group = "concept" | "property" | "document" | "test";
export type Branch = {
  label: string; value: string; children: Branch[];
  mark: "added" | "removed" | "changed" | "same" | "context";
};
type Diagram = { group: Group; name: string; before: Branch | undefined; after: Branch | undefined };
type Role = Group | "field" | "rules" | "rule" | "individuals" | "individual";

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const get = (value: unknown, key: string): unknown =>
  object(value) && Object.hasOwn(value, key) ? value[key] : undefined;

// Compare JSON by value, independent of the order of object keys.
function signature(value: unknown) {
  return JSON.stringify(value, (_, item) => object(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
}

// Match identical siblings first so inserting a condition does not repaint the following branches.
function counterparts(list: unknown[], other: unknown[]) {
  const matches = new Map<string, number[]>();
  for (let i = other.length - 1; i >= 0; i--) {
    const key = signature(other[i]);
    if (!matches.has(key)) matches.set(key, []);
    matches.get(key)!.push(i);
  }
  const used = new Set<number>();
  function take(key: string) {
    const index = matches.get(key)?.pop();
    if (index !== undefined) used.add(index);
    return index;
  }
  const indices = list.map(item => take(signature(item)));
  // A threshold edit and a new, unrelated condition can arrive in the same revision.
  matches.clear();
  for (let i = other.length - 1; i >= 0; i--) {
    const key = get(other[i], "property");
    if (used.has(i) || typeof key !== "string") continue;
    if (!matches.has(key)) matches.set(key, []);
    matches.get(key)!.push(i);
  }
  list.forEach((item, i) => {
    const key = get(item, "property");
    if (indices[i] === undefined && typeof key === "string") indices[i] = take(key);
  });
  const remaining = other.filter((_, i) => !used.has(i));
  let next = 0;
  return indices.map(index => index === undefined ? remaining[next++] : other[index]);
}

function tree(model: SchemaJSON, lang: EditorLang, missing: "added" | "removed") {
  const sections = sectionLabelsFor(lang);
  const labels: Record<string, string> = lang === "ja"
    ? { individuals: "個体", values: "入力値", types: "型", expected: "期待値", label: "表示名",
      sources: "出典", comment: "コメント", definition: "定義", type: "型", functional: "単一値" }
    : { individuals: "Individuals", values: "Inputs", types: "Types", expected: "Expected", label: "Label",
      sources: "Sources", comment: "Comment", definition: "Definition", type: "Type", functional: "Single value" };

  function branch(label: string, item: unknown, peer: unknown, role: Role): Branch {
    const node: Branch = { label, value: "", children: [], mark: peer === undefined ? missing
      : signature(item) === signature(peer) ? "same" : "changed" };
    if (role === "rule") {
      const rule = describeRule(model, item as Parameters<typeof describeRule>[1], lang);
      node.label = [rule.label, rule.qualifier].filter(Boolean).join(" ");
      node.value = [rule.value, rule.reference].filter(Boolean).join(" → ");
      if (rule.children.length) {
        const other = get(peer, "of") ?? get(peer, "isA");
        const children = rule.children.map(c => c.rule);
        const pairs = counterparts(children, Array.isArray(other) ? other : [other]);
        node.children = children.map((child, i) => branch("", child, pairs[i], "rule"));
        // A change beneath an unchanged group should only highlight the edited child.
        if (node.mark === "changed" && object(item) && object(peer)) {
          const head = (value: Record<string, unknown>) => ({ ...value, of: undefined, isA: undefined });
          if (signature(head(item)) === signature(head(peer))) node.mark = "context";
        }
      }
      const sources = get(item, "sources");
      if (sources) node.children.push(branch(labels.sources!, sources, get(peer, "sources"), "field"));
    } else if (Array.isArray(item)) {
      const peers = Array.isArray(peer) ? peer : [];
      const pairs = counterparts(item, peers);
      const childRole = role === "rules" ? "rule" : "field";
      node.children = item.map((entry, i) => branch("", entry, pairs[i], childRole));
      if (node.mark === "changed" && peers.length === item.length && node.children.every(c => c.mark === "same")) {
        // If only the ordering changed, mark the positions that actually moved.
        node.children.forEach((child, i) => {
          if (signature(item[i]) !== signature(peers[i])) child.mark = "changed";
        });
      }
      if (!item.length) node.value = "[]";
    } else if (object(item)) {
      for (const key of Object.keys(item)) {
        const section = role === "concept" && Object.hasOwn(sections, key);
        let name = role !== "field" && role !== "individuals" && Object.hasOwn(labels, key) ? labels[key]! : key;
        let next: Role = "field";
        if (section) {
          name = sections[key as keyof typeof sections];
          if (key === "equivalentTo" && Array.isArray(item[key]) && item[key].length > 1) name = groupLabelsFor(lang).intersection;
          if (key !== "properties") next = "rules";
        } else if (role === "test" && key === "individuals") next = "individuals";
        else if (role === "individuals") next = "individual";
        node.children.push(branch(name, item[key], get(peer, key), next));
      }
      if (!node.children.length) node.value = "{}";
    } else {
      node.value = typeof item === "string" && item && (peer === undefined || typeof peer === "string")
        ? item : JSON.stringify(item);
    }
    if (role !== "rule" && node.children.length && node.mark === "changed") node.mark = "context";
    return node;
  }
  return branch;
}

/** One pair of read-only trees per edited concept, property, other schema field or test case. */
export function revisionDiagrams(a: Revision, b: Revision, lang: EditorLang) {
  const result: Diagram[] = [];
  const before = tree(a.definition, lang, "removed"), after = tree(b.definition, lang, "added");
  function add(group: Group, name: string, x: unknown, y: unknown) {
    if (signature(x) === signature(y)) return;
    result.push({ group, name, before: x === undefined ? undefined : before(name, x, y, group),
      after: y === undefined ? undefined : after(name, y, x, group) });
  }
  const keys = (x: object = {}, y: object = {}) => new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const key of ["concepts", "properties"] as const) {
    const x = a.definition[key], y = b.definition[key];
    for (const name of keys(x, y)) add(key === "concepts" ? "concept" : "property", name, get(x, name), get(y, name));
  }
  for (const key of keys(a.definition, b.definition)) {
    if (key !== "concepts" && key !== "properties") add("document", key, get(a.definition, key), get(b.definition, key));
  }
  for (let i = 0; i < Math.max(a.tests.length, b.tests.length); i++) add("test", "#" + (i + 1), a.tests[i], b.tests[i]);
  return result;
}
