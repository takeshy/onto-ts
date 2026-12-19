import type { PropertyScalar } from "./property.ts";
import type { Snapshot } from "./snapshot.ts";

export interface RdfTriple {
  readonly subject: string;
  readonly predicate: string;
  readonly object: PropertyScalar;
}

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const OWL_SAME_AS = "http://www.w3.org/2002/07/owl#sameAs";

export function snapshotToRdfGraph(snapshot: Snapshot): readonly RdfTriple[] {
  const prefix = snapshot.schema.prefix;
  const triples: RdfTriple[] = [];

  for (const [id, ind] of snapshot.individuals) {
    const subj = `${prefix}${id}`;
    for (const t of ind.allTypes) {
      triples.push(Object.freeze({ subject: subj, predicate: RDF_TYPE, object: `${prefix}${t}` }));
    }
    for (const prop of snapshot.schema.properties.values()) {
      const pred = `${prefix}${prop.name}`;
      const isRef = prop.isObject() || prop.isTerm();
      for (const val of snapshot.propertyValues(id, prop.name)) {
        const obj = isRef && typeof val === "string" ? `${prefix}${val}` : val;
        triples.push(Object.freeze({ subject: subj, predicate: pred, object: obj }));
      }
    }
  }

  for (const [a, b] of snapshot.identityPairs()) {
    triples.push(Object.freeze({ subject: `${prefix}${a}`, predicate: OWL_SAME_AS, object: `${prefix}${b}` }));
    triples.push(Object.freeze({ subject: `${prefix}${b}`, predicate: OWL_SAME_AS, object: `${prefix}${a}` }));
  }

  return Object.freeze(triples);
}

export type SparqlBinding = Readonly<Record<string, PropertyScalar>>;

export function executeSparql(
  snapshot: Snapshot,
  query: string,
): boolean | readonly SparqlBinding[] {
  const prefixes = new Map<string, string>([
    ["", snapshot.schema.prefix],
    ["rdf", "http://www.w3.org/1999/02/22-rdf-syntax-ns#"],
    ["rdfs", "http://www.w3.org/2000/01/rdf-schema#"],
    ["owl", "http://www.w3.org/2002/07/owl#"],
    ["xsd", "http://www.w3.org/2001/XMLSchema#"],
  ]);

  let body = query.trim();
  const prefixRe = /^PREFIX\s+([A-Za-z0-9_-]*):\s*<([^>]+)>\s*/i;
  let m: RegExpExecArray | null;
  while ((m = prefixRe.exec(body)) !== null) {
    prefixes.set(m[1]!, m[2]!);
    body = body.slice(m[0].length);
  }

  const isAsk = /^ASK\b/i.test(body);
  let selectVars: string[] | "*" = "*";
  let distinct = false;

  if (!isAsk) {
    const selMatch = /^SELECT\s+(DISTINCT\s+)?(\*|(?:[?$][A-Za-z0-9_]+\s*)+)/i.exec(body);
    if (!selMatch) {
      throw new TypeError("SPARQL クエリは SELECT または ASK で開始してください");
    }
    distinct = Boolean(selMatch[1]);
    const varsPart = selMatch[2]!.trim();
    selectVars = varsPart === "*" ? "*" : varsPart.split(/\s+/).map((v) => v.slice(1));
    body = body.slice(selMatch[0].length);
  } else {
    body = body.replace(/^ASK\s*/i, "");
  }

  const whereMatch = /(?:WHERE\s*)?\{([\s\S]*)\}([\s\S]*)$/i.exec(body);
  if (!whereMatch) {
    throw new TypeError("SPARQL クエリに WHERE { ... } ブロックが必要です");
  }
  const whereBody = whereMatch[1]!.trim();
  const tail = whereMatch[2]!.trim();

  const limitMatch = /\bLIMIT\s+(\d+)/i.exec(tail);
  const limit = limitMatch ? Number.parseInt(limitMatch[1]!, 10) : null;

  const filters: string[] = [];
  const cleanedWhere = whereBody.replace(/FILTER\s*\(([^)]+)\)/gi, (_, expr: string) => {
    filters.push(expr.trim());
    return "";
  });

  const patterns: [string, string, string][] = [];
  for (const stmt of cleanedWhere.split(".")) {
    const trimmed = stmt.trim();
    if (!trimmed) continue;
    const tokens = tokenizePattern(trimmed);
    if (tokens.length !== 3) {
      throw new TypeError(`SPARQL トリプルパターンが不正です: ${trimmed}`);
    }
    patterns.push([tokens[0]!, tokens[1]!, tokens[2]!]);
  }

  const triples = snapshotToRdfGraph(snapshot);
  const resolveTerm = (tok: string): { isVar: true; name: string } | { isVar: false; value: PropertyScalar } => {
    if (tok.startsWith("?") || tok.startsWith("$")) {
      return { isVar: true, name: tok.slice(1) };
    }
    if (tok === "a") return { isVar: false, value: RDF_TYPE };
    if (tok.startsWith("<") && tok.endsWith(">")) {
      return { isVar: false, value: tok.slice(1, -1) };
    }
    if (tok.startsWith('"')) {
      const sm = /^"((?:[^"\\]|\\.)*)"/.exec(tok);
      return { isVar: false, value: sm ? (JSON.parse(`"${sm[1]!}"`) as string) : tok };
    }
    if (tok === "true") return { isVar: false, value: true };
    if (tok === "false") return { isVar: false, value: false };
    if (/^-?\d+$/.test(tok)) return { isVar: false, value: Number.parseInt(tok, 10) };
    const colon = tok.indexOf(":");
    if (colon >= 0) {
      const pfx = tok.slice(0, colon);
      const local = tok.slice(colon + 1);
      const base = prefixes.get(pfx);
      if (base !== undefined) return { isVar: false, value: `${base}${local}` };
    }
    return { isVar: false, value: tok };
  };

  let solutions: Map<string, PropertyScalar>[] = [new Map()];
  for (const [sTok, pTok, oTok] of patterns) {
    const sTerm = resolveTerm(sTok);
    const pTerm = resolveTerm(pTok);
    const oTerm = resolveTerm(oTok);
    const nextSolutions: Map<string, PropertyScalar>[] = [];

    for (const env of solutions) {
      for (const triple of triples) {
        const nextEnv = new Map(env);
        if (!matchTerm(sTerm, triple.subject, nextEnv)) continue;
        if (!matchTerm(pTerm, triple.predicate, nextEnv)) continue;
        if (!matchTerm(oTerm, triple.object, nextEnv)) continue;
        nextSolutions.push(nextEnv);
      }
    }
    solutions = nextSolutions;
    if (solutions.length === 0) break;
  }

  // Apply simple filters
  for (const expr of filters) {
    solutions = solutions.filter((env) => evalFilter(expr, env, resolveTerm));
  }

  if (isAsk) {
    return solutions.length > 0;
  }

  const stripPrefix = (val: PropertyScalar): PropertyScalar => {
    if (typeof val === "string" && val.startsWith(snapshot.schema.prefix)) {
      return val.slice(snapshot.schema.prefix.length);
    }
    return val;
  };

  let rows: SparqlBinding[] = solutions.map((env) => {
    const row: Record<string, PropertyScalar> = {};
    const keys = selectVars === "*" ? [...env.keys()] : selectVars;
    for (const k of keys) {
      const v = env.get(k);
      if (v !== undefined) row[k] = stripPrefix(v);
    }
    return Object.freeze(row);
  });

  if (distinct) {
    const seen = new Set<string>();
    rows = rows.filter((r) => {
      const sig = JSON.stringify(r);
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
  }

  if (limit !== null) {
    rows = rows.slice(0, limit);
  }

  return Object.freeze(rows);
}

function tokenizePattern(text: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i]!)) i++;
    if (i >= text.length) break;
    if (text[i] === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') {
        if (text[end] === "\\") end++;
        end++;
      }
      end++;
      while (end < text.length && !/\s/.test(text[end]!)) end++;
      tokens.push(text.slice(i, end));
      i = end;
    } else {
      let end = i;
      while (end < text.length && !/\s/.test(text[end]!)) end++;
      tokens.push(text.slice(i, end));
      i = end;
    }
  }
  return tokens;
}

function matchTerm(
  term: { isVar: true; name: string } | { isVar: false; value: PropertyScalar },
  actual: PropertyScalar,
  env: Map<string, PropertyScalar>,
): boolean {
  if (!term.isVar) return term.value === actual;
  const bound = env.get(term.name);
  if (bound !== undefined) return bound === actual;
  env.set(term.name, actual);
  return true;
}

function evalFilter(
  expr: string,
  env: Map<string, PropertyScalar>,
  resolveTerm: (tok: string) => { isVar: true; name: string } | { isVar: false; value: PropertyScalar },
): boolean {
  const m = /^(\S+)\s*(=|!=|<=|>=|<|>)\s*(\S+)$/.exec(expr.trim());
  if (!m) return true;
  const [, leftTok, op, rightTok] = m;
  const lt = resolveTerm(leftTok!);
  const rt = resolveTerm(rightTok!);
  const lv = lt.isVar ? env.get(lt.name) : lt.value;
  const rv = rt.isVar ? env.get(rt.name) : rt.value;
  if (lv === undefined || rv === undefined) return false;
  switch (op) {
    case "=":
      return lv === rv;
    case "!=":
      return lv !== rv;
    case "<":
      return lv < rv;
    case "<=":
      return lv <= rv;
    case ">":
      return lv > rv;
    case ">=":
      return lv >= rv;
    default:
      return true;
  }
}
