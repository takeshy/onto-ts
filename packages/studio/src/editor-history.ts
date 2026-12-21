import { evaluateOntologySuite, validateOntology, updateOntologyDocument, type OntologyTestJSON } from "onto-ts-core";
import { compareResults } from "onto-ts-core/integration";
import { revisionDiagrams } from "./editor-revision-graph.ts";

type Change = { path: string; before: unknown; after: unknown };
export function differences(a: unknown, b: unknown, path = "", out: Change[] = []): Change[] {
  if (a === b) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      differences(Object.hasOwn(a, key) ? Reflect.get(a, key) : undefined,
        Object.hasOwn(b, key) ? Reflect.get(b, key) : undefined, path ? path + "." + key : key, out);
    }
  } else out.push({ path, before: a, after: b });
  return out;
}

export interface Revision {
  definition: string;
  tests: string;
  original: string | null;
  linkedDefinition?: string;
}

function readRevision(state: Revision, lang: string) {
  const definition = JSON.parse(state.definition);
  const blocks = JSON.parse(state.tests);
  const tests: OntologyTestJSON[] = Array.isArray(blocks) ? blocks : [blocks];
  let result = validateOntology(state.linkedDefinition ?? definition, { lang, draft: true });
  if (result.ok && state.original) {
    result = validateOntology(updateOntologyDocument(state.original, result.schema, tests), { lang });
  }
  if (!result.ok) throw new Error(result.issues.map(i => i.path + " " + i.message).join("\n"));
  return { definition, tests, suite: evaluateOntologySuite(result.schema, tests, { basis: true, lang }) };
}

/** Compare each revision against its own tests, including manual changes to input and expectations. */
export function compareRevisions(before: Revision, after: Revision, lang: string) {
  const a = readRevision(before, lang), b = readRevision(after, lang);
  return {
    changes: [...differences(a.definition, b.definition), ...differences(a.tests, b.tests, "tests")],
    diagrams: revisionDiagrams(a, b, lang === "ja" ? "ja" : "en"),
    ...compareResults(a.suite, b.suite),
  };
}

export type Entry<T> = { id: number; time: number; label: string; state: T };

export function revisionLog<T extends Revision>(keep = 30, previous: Entry<T>[] = []) {
  const entries = previous.slice();
  let sequence = entries.at(-1)?.id ?? 0;
  return {
    entries,
    clear() { entries.length = sequence = 0; },
    record(state: T, label = "") {
      const last = entries.at(-1)?.state;
      if (last && last.definition === state.definition && last.tests === state.tests && last.original === state.original) return;
      entries.push({ id: ++sequence, time: Date.now(), label, state: { ...state } });
      if (entries.length > keep + 1) entries.splice(1, 1);
    },
  };
}
