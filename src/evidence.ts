export type EvidenceKind =
  | "asserted"
  | "inherited"
  | "inferred"
  | "negative_type"
  | "excluded"
  | "disjoint"
  | "refuted"
  | "unproven"
  | "reason"
  | "conflict"
  | "requirement"
  | "requirement_excluded"
  | "closed"
  | "value"
  | "required_value"
  | "inverse"
  | "symmetric"
  | "transitive"
  | "sub_property"
  | "property_chain"
  | "reflexive"
  | "irreflexive"
  | "asymmetric"
  | "disjoint_property"
  | "empty_property"
  | "negative_property"
  | "negative_assertion"
  | "negative_inverse"
  | "range_refutation"
  | "reference_limit"
  | "property_range"
  | "domain"
  | "range"
  | "functional"
  | "inverse_functional"
  | "has_key"
  | "inverse_difference"
  | "identity"
  | "different"
  | "all_values_from"
  | "all_values_from_not"
  | "some_values_from"
  | "has_value"
  | "universal_type"
  | "impossible_all"
  | "impossible_some"
  | "union_of"
  | "union_member"
  | "union_ancestor"
  | "not_union"
  | "intersection_of"
  | "intersection_member"
  | "intersection_branch_excluded"
  | "not_intersection"
  | "complement_of"
  | "double_negation"
  | "not_complement"
  | "data_some_values_from"
  | "data_all_values_from"
  | "data_min_cardinality"
  | "data_max_cardinality"
  | "data_exact_cardinality"
  | "outside_range"
  | "range_value"
  | "min_cardinality"
  | "max_cardinality"
  | "exact_cardinality"
  | "cardinality_excess"
  | "cardinality_shortage"
  | "count_identity"
  | "count_difference"
  | "count_type"
  | "count_exclusion"
  | "limit_member"
  | "limit_exclusion"
  | "method"
  | "method_conflict"
  | "source"
  | "broader"
  | "required_minimum"
  | "required_maximum"
  | "functional_difference"
  | "data_range_conflict";

// 概念名なら :Name、入れ子の式などはそのままの文で表示する。
function termLabel(o: unknown): string {
  const text = String(o);
  return /^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(text) ? `:${text}` : text;
}

export interface EvidenceJSON {
  readonly kind: EvidenceKind;
  readonly subject: string;
  readonly predicate: string;
  readonly object: unknown;
  readonly premises: readonly EvidenceJSON[];
}

export class Evidence {
  readonly kind: EvidenceKind;
  readonly subject: string;
  readonly predicate: string;
  readonly object: unknown;
  readonly premises: readonly Evidence[];

  constructor(
    kind: EvidenceKind,
    subject: string,
    predicate: string,
    object: unknown,
    premises: readonly Evidence[] = [],
  ) {
    this.kind = kind;
    this.subject = subject;
    this.predicate = predicate;
    this.object = object;
    this.premises = Object.freeze([...premises]);
    Object.freeze(this);
  }

  label(): string {
    const s = this.subject;
    const p = this.predicate;
    const o = this.object;

    switch (this.kind) {
      case "asserted":
        return `:${s} は :${String(o)} と明示されています。`;
      case "inherited":
        return `:${s} は下位概念を通じて :${String(o)} に属します。`;
      case "inferred":
        return `:${s} は :${String(o)} と推論されました。`;
      case "negative_type":
        return `:${s} は :${String(o)} に属さないと明示されています。`;
      case "excluded":
        return `全称制約により :${s} は :${String(o)} に属しません。`;
      case "disjoint":
        return `:${s} と :${String(o)} は排他的です。`;
      case "refuted":
        return `:${s} は :${String(o)} に属しません。`;
      case "unproven":
        return `:${s} の :${String(o)} への所属・非所属は、Onto の推論規則ではどちらも証明できませんでした。`;
      case "reason":
      case "conflict":
        return String(o);
      case "requirement":
        return `:${this.premises[0]?.object ?? s} の定義を :${s} に適用します。`;
      case "requirement_excluded": {
        const reason =
          this.premises[0]?.kind === "impossible_all"
            ? "全称制約との矛盾"
            : "必要条件への反例";
        return `:${s} で :${String(o)} の${reason}が見つかりました。`;
      }
      case "closed":
        return `:${s} の :${p} は閉鎖済みです。`;
      case "value":
        return `:${s} の :${p} に ${JSON.stringify(o)} が含まれます。`;
      case "inverse":
        return `逆関係により :${s} の :${p} に ${JSON.stringify(o)} が含まれます。`;
      case "symmetric":
        return `対称性により :${s} の :${p} に ${JSON.stringify(o)} が含まれます。`;
      case "transitive":
        return `推移関係により :${s} の :${p} に ${JSON.stringify(o)} が含まれます。`;
      case "sub_property":
        return `下位プロパティにより :${s} の :${p} に ${JSON.stringify(o)} が含まれます。`;
      case "domain":
      case "range":
        return `:${s} は :${p} の ${this.kind} により :${String(o)} に属します。`;
      case "functional":
        return `:${p} は functional（単一値）です。`;
      case "identity":
        return `:${s} と :${String(o)} は同一個体です。`;
      case "different":
        return `:${s} と :${String(o)} は別個体です。`;
      case "all_values_from":
        return `:${s} の :${p} の全値が :${String(o)} に属します。`;
      case "all_values_from_not":
        return `:${s} の :${p} の全値が :${String(o)} に属しません。`;
      case "some_values_from":
        return `:${s} の :${p} に ${termLabel(o)} の値が存在します。`;
      case "has_value":
        return `:${s} は :${p} に ${JSON.stringify(o)} を持つ条件を満たします。`;
      case "universal_type":
        return `全称制約により :${s} は :${String(o)} に属します。`;
      case "impossible_all":
        return `反例: :${s} の :${p} に全称制約を満たさない値があります。`;
      case "impossible_some":
        return `反例: :${s} の :${p} に存在条件を満たす値がありません。`;
      case "union_of":
        return `:${s} は和集合 (${Array.isArray(o) ? o.join(" | ") : String(o)}) に属します。`;
      case "not_union":
        return `:${s} は和集合のどの候補にも属しません。`;
      case "intersection_of":
        return `:${s} は積集合 (${Array.isArray(o) ? o.join(" & ") : String(o)}) に属します。`;
      case "not_intersection":
        return `反例: :${s} は積集合に属しません。`;
      case "complement_of":
        return `:${s} は :${String(o)} の補集合に属します。`;
      case "not_complement":
        return `反例: :${s} は :${String(o)} に属するため補集合に属しません。`;
      case "data_some_values_from":
        return `:${s} の :${p} に範囲条件（${String(o)}）を満たす値が存在します。`;
      case "data_all_values_from":
        return `:${s} の :${p} の全値が範囲条件（${String(o)}）を満たします。`;
      case "outside_range":
        return `反例: :${p} の値が範囲条件（${String(o)}）の範囲外です。`;
      case "min_cardinality":
        return `:${s} の :${p} は下限 ${String(o)} 個を満たします。`;
      case "max_cardinality":
        return `:${s} の :${p} は上限 ${String(o)} 個を満たします。`;
      case "exact_cardinality":
        return `:${s} の :${p} はちょうど ${String(o)} 個を満たします。`;
      case "cardinality_excess":
        return `反例: :${s} の :${p} が上限 ${String(o)} 個を超えます。`;
      case "cardinality_shortage":
        return `反例: :${s} の :${p} が下限 ${String(o)} 個に達しません。`;
      case "method":
        return `:${s} の ${p} は :${String(o)} が提供します。`;
      case "method_conflict":
        return `${p} の競合: ${Array.isArray(o) ? o.join(" → ") : String(o)}`;
      case "required_value":
        return `必要条件により :${s} の :${p} に ${JSON.stringify(o)} が導かれます。`;
      case "property_chain":
        return `プロパティ連鎖により :${s} の :${p} に ${JSON.stringify(o)} が含まれます。`;
      case "reflexive":
        return `反射性により :${s} の :${p} に ${JSON.stringify(o)} が含まれます。`;
      case "irreflexive":
        return `非反射性により :${s} の :${p} に自身を含められません。`;
      case "asymmetric":
        return `非対称性により :${s} の :${p} に ${JSON.stringify(o)} は含まれません。`;
      case "disjoint_property":
        return `排他プロパティにより :${s} の :${p} に ${JSON.stringify(o)} は含まれません。`;
      case "empty_property":
        return `:${s} は排他な上位プロパティを継承しているため値を持てません。`;
      case "negative_property":
      case "negative_assertion":
        return `:${s} の :${p} に ${JSON.stringify(o)} は含まれないと明示されています。`;
      case "negative_inverse":
        return `逆関係により :${s} の :${p} に ${JSON.stringify(o)} は含まれません。`;
      case "range_refutation":
        return `値域の制約により :${s} の :${p} に ${JSON.stringify(o)} は含まれません。`;
      case "reference_limit":
        return `個数上限により :${s} の :${p} に ${JSON.stringify(o)} は含まれません。`;
      case "property_range":
        return `:${s} の値域は :${String(o)} です。`;
      case "inverse_functional":
        return `逆機能性 :${p} により :${s} と :${String(o)} は同一個体です。`;
      case "has_key":
        return `:${s} のキー (${Array.isArray(o) ? o.join(", ") : String(o)}) により同一個体です。`;
      case "inverse_difference":
        return `逆機能性により :${s} と :${String(o)} は別個体です。`;
      case "union_member":
        return `和集合の候補絞り込みにより :${s} は :${String(o)} に属します。`;
      case "union_ancestor":
        return `和集合の共通祖先により :${s} は :${String(o)} に属します。`;
      case "double_negation":
        return `二重否定により :${s} は :${String(o)} に属します。`;
      case "intersection_member":
        return `積集合の成分により :${s} は :${String(o)} に属します。`;
      case "intersection_branch_excluded":
        return `積集合の否定により :${s} は :${String(o)} に属しません。`;
      case "data_min_cardinality":
        return `:${s} の :${p} はリテラル下限 ${String(o)} 個を満たします。`;
      case "data_max_cardinality":
        return `:${s} の :${p} はリテラル上限 ${String(o)} 個を満たします。`;
      case "data_exact_cardinality":
        return `:${s} の :${p} はリテラル個数 ${String(o)} 個を満たします。`;
      case "range_value":
        return `有限値域の絞り込みにより :${s} の :${p} に ${JSON.stringify(o)} が導かれます。`;
      case "count_identity":
        return `個数上限により :${s} と :${String(o)} は同一個体です。`;
      case "count_difference":
        return `個数下限により :${s} と :${String(o)} は別個体です。`;
      case "count_type":
        return `個数制約により :${s} は :${String(o)} に属します。`;
      case "count_exclusion":
        return `個数制約により :${s} は :${String(o)} に属しません。`;
      case "limit_member":
        return `個数上限により :${s} は :${String(o)} に属します。`;
      case "limit_exclusion":
        return `個数上限により :${s} は :${String(o)} に属しません。`;
      case "source":
        return `出典 :${String(o)}`;
      case "broader":
        return `語 :${s} は :${String(o)} の下位語です。`;
      case "required_minimum":
        return `型の必要条件により :${s} の :${p} には ${String(o)} 個以上の値があります。`;
      case "required_maximum":
        return `型の必要条件により :${s} の :${p} の値は ${String(o)} 個以下です。`;
      case "functional_difference":
        return `機能性 :${p} の値が異なるため :${s} と :${String(o)} は別個体です。`;
      case "data_range_conflict":
        return `反例: :${s} の :${p} に範囲条件（${String(o)}）を満たす値は存在できません。`;
    }
  }

  get sources(): readonly string[] {
    const found = new Set<string>();
    const seen = new Set<Evidence>();
    const visit = (node: Evidence): void => {
      if (seen.has(node)) return;
      seen.add(node);
      if (node.kind === "source" && typeof node.object === "string") {
        found.add(node.object);
      }
      for (const p of node.premises) visit(p);
    };
    visit(this);
    return Object.freeze([...found].sort());
  }

  toMermaid(): string {
    const lines: string[] = ["graph TD"];
    const ids = new Map<Evidence, string>();
    let seq = 0;
    const escapeLabel = (text: string): string => text.replace(/"/g, "'");
    const visit = (node: Evidence): string => {
      const existing = ids.get(node);
      if (existing) return existing;
      const id = `n${++seq}`;
      ids.set(node, id);
      lines.push(`  ${id}["${escapeLabel(node.label())}"]`);
      for (const premise of node.premises) {
        const pid = visit(premise);
        lines.push(`  ${pid} --> ${id}`);
      }
      return id;
    };
    visit(this);
    return lines.join("\n");
  }

  toText(): string {
    const lines: string[] = [];
    const seen = new Set<Evidence>();
    const visit = (node: Evidence, depth: number): void => {
      const repeated = seen.has(node);
      lines.push(`${"  ".repeat(depth)}${node.label()}${repeated ? "（前掲）" : ""}`);
      if (repeated) return;
      seen.add(node);
      for (const premise of node.premises) {
        visit(premise, depth + 1);
      }
    };
    visit(this, 0);
    return lines.join("\n");
  }

  toJSON(): EvidenceJSON {
    return {
      kind: this.kind,
      subject: this.subject,
      predicate: this.predicate,
      object: this.object,
      premises: this.premises.map((p) => p.toJSON()),
    };
  }
}
