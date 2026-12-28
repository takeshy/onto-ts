import { english, Localized, type LanguageOptions } from "./language.ts";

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
  | "data_range_conflict"
  | "exact_witness"
  | "count_step"
  | "required_rule"
  | "requirement_conflict"
  | "nested_requirement"
  | "derived_bound"
  | "required_reference"
  | "value_refutation"
  | "property_partition"
  | "partition_exclusion"
  | "common_value"
  | "empty_class"
  | "empty_scope"
  | "denied_definition"
  | "always_true"
  | "case_split"
  | "case_assumption"
  | "case_branch"
  | "case_impossible"
  | "case_conclusion";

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

  readonly #jaObject: unknown;
  readonly #jaSubject: string;

  constructor(
    kind: EvidenceKind,
    subject: string | Localized<string>,
    predicate: string,
    object: unknown,
    premises: readonly Evidence[] = [],
  ) {
    this.kind = kind;
    this.subject = subject instanceof Localized ? subject.en : subject;
    this.#jaSubject = subject instanceof Localized ? subject.ja : subject;
    this.predicate = predicate;
    this.object = object instanceof Localized ? object.en : object;
    this.#jaObject = object instanceof Localized ? object.ja : object;
    this.premises = Object.freeze([...premises]);
    Object.freeze(this);
  }

  /** Retain both descriptions when deriving another evidence node. */
  localizedObject(): unknown {
    return this.object === this.#jaObject ? this.object : new Localized(this.#jaObject, this.object);
  }

  private englishLabel(): string {
    const s = this.subject;
    const p = this.predicate;
    const o = this.object;
    const list = (separator: string) => Array.isArray(o) ? o.join(separator) : String(o);
    switch (this.kind) {
      case "asserted":
        return `:${s} is explicitly classified as :${String(o)}.`;
      case "inherited":
        return `:${s} belongs to :${String(o)} through a subclass.`;
      case "inferred":
        return `:${s} is inferred to belong to :${String(o)}.`;
      case "negative_type":
        return `:${s} is explicitly excluded from :${String(o)}.`;
      case "excluded":
        return `A universal restriction excludes :${s} from :${String(o)}.`;
      case "disjoint":
        return `:${s} and :${String(o)} are disjoint.`;
      case "refuted":
        return `:${s} does not belong to :${String(o)}.`;
      case "unproven":
        return `The available facts do not establish whether :${s} belongs to :${String(o)}.`;
      case "reason":
      case "conflict":
        return `${String(o)}`;
      case "requirement":
        return `The definition of :${this.premises[0]?.object ?? s} applies to :${s}.`;
      case "requirement_excluded":
        return `:${s} violates ${this.premises[0]?.kind === "impossible_all" ? "a universal restriction" : "a necessary condition"} of :${String(o)}.`;
      case "closed":
        return `All values of :${p} for :${s} are known.`;
      case "value":
        return `:${s} has the value ${JSON.stringify(o)} for :${p}.`;
      case "inverse":
        return `The inverse property gives :${s} the value ${JSON.stringify(o)} for :${p}.`;
      case "symmetric":
        return `Symmetry gives :${s} the value ${JSON.stringify(o)} for :${p}.`;
      case "transitive":
        return `Transitivity gives :${s} the value ${JSON.stringify(o)} for :${p}.`;
      case "sub_property":
        return `A subproperty gives :${s} the value ${JSON.stringify(o)} for :${p}.`;
      case "domain":
      case "range":
        return `The ${this.kind} of :${p} places :${s} in :${String(o)}.`;
      case "functional":
        return `:${p} allows at most one value.`;
      case "identity":
        return `:${s} and :${String(o)} refer to the same individual.`;
      case "different":
        return `:${s} and :${String(o)} are distinct individuals.`;
      case "all_values_from":
        return `Every :${p} value of :${s} belongs to ${termLabel(o)}.`;
      case "all_values_from_not":
        return `No :${p} value of :${s} belongs to ${termLabel(o)}.`;
      case "some_values_from":
        return `At least one :${p} value of :${s} belongs to ${termLabel(o)}.`;
      case "has_value":
        return `:${s} satisfies the requirement that :${p} includes ${JSON.stringify(o)}.`;
      case "universal_type":
        return `A universal restriction places :${s} in ${termLabel(o)}.`;
      case "impossible_all":
        return `A :${p} value of :${s} violates the universal restriction.`;
      case "impossible_some":
        return `No :${p} value of :${s} can satisfy the existential restriction.`;
      case "union_of":
        return `:${s} belongs to the union (${list(" | ")}).`;
      case "not_union":
        return `:${s} is excluded from every alternative in the union.`;
      case "intersection_of":
        return `:${s} belongs to the intersection (${list(" & ")}).`;
      case "not_intersection":
        return `:${s} does not belong to the intersection.`;
      case "complement_of":
        return `:${s} belongs to the complement of ${termLabel(o)}.`;
      case "not_complement":
        return `:${s} belongs to ${termLabel(o)}, which excludes it from the complement.`;
      case "data_some_values_from":
        return `At least one :${p} value of :${s} satisfies the condition ${String(o)}.`;
      case "data_all_values_from":
        return `Every :${p} value of :${s} satisfies the condition ${String(o)}.`;
      case "outside_range":
        return `A :${p} value of :${s} falls outside the range ${String(o)}.`;
      case "min_cardinality":
        return `:${s} meets the minimum of ${String(o)} for :${p}.`;
      case "max_cardinality":
        return `:${s} meets the maximum of ${String(o)} for :${p}.`;
      case "exact_cardinality":
        return `:${s} meets the exact count of ${String(o)} for :${p}.`;
      case "cardinality_excess":
        return `The count of :${p} values for :${s} exceeds the maximum of ${String(o)}.`;
      case "cardinality_shortage":
        return `The count of :${p} values for :${s} is below the minimum of ${String(o)}.`;
      case "method":
        return `:${String(o)} provides ${p} for :${s}.`;
      case "method_conflict":
        return `Conflicting definitions of ${p} (${list(" → ")}).`;
      case "required_value":
        return `A necessary condition gives :${s} the value ${JSON.stringify(o)} for :${p}.`;
      case "property_chain":
        return `A property chain gives :${s} the value ${JSON.stringify(o)} for :${p}.`;
      case "reflexive":
        return `Reflexivity gives :${s} the value ${JSON.stringify(o)} for :${p}.`;
      case "irreflexive":
        return `Irreflexivity prevents :${s} from referring to itself through :${p}.`;
      case "asymmetric":
        return `Asymmetry excludes ${JSON.stringify(o)} from the :${p} values of :${s}.`;
      case "disjoint_property":
        return `A disjoint property excludes ${JSON.stringify(o)} from the :${p} values of :${s}.`;
      case "empty_property":
        return `:${s} cannot have values because its superproperties${Array.isArray(o) ? " " + o.map(x => ":" + String(x)).join(" and ") : ""} are disjoint.`;
      case "negative_property":
      case "negative_assertion":
        return `${JSON.stringify(o)} is explicitly excluded from the :${p} values of :${s}.`;
      case "negative_inverse":
        return `The inverse property excludes ${JSON.stringify(o)} from the :${p} values of :${s}.`;
      case "range_refutation":
        return `The range of :${p} excludes ${JSON.stringify(o)} for :${s}.`;
      case "reference_limit":
        return `The cardinality limit on :${p} excludes ${JSON.stringify(o)} for :${s}.`;
      case "property_range":
        return `The range of :${s} is :${String(o)}.`;
      case "inverse_functional":
        return `Inverse functionality of :${p} identifies :${s} and :${String(o)} as the same individual.`;
      case "has_key":
        return `The key (${list(", ")}) identifies the same individual in :${s}.`;
      case "inverse_difference":
        return `Inverse functionality distinguishes :${s} from :${String(o)}.`;
      case "union_member":
        return `${termLabel(o)} is the only remaining alternative for :${s} in the union.`;
      case "union_ancestor":
        return `Every alternative in the union places :${s} in :${String(o)}.`;
      case "double_negation":
        return `Double negation places :${s} in :${String(o)}.`;
      case "intersection_member":
        return `:${s} belongs to :${String(o)} through an intersection.`;
      case "intersection_branch_excluded":
        return `Exclusion from an intersection rules out :${String(o)} for :${s}.`;
      case "data_min_cardinality":
        return `:${s} meets the minimum literal count of ${String(o)} for :${p}.`;
      case "data_max_cardinality":
        return `:${s} meets the maximum literal count of ${String(o)} for :${p}.`;
      case "data_exact_cardinality":
        return `:${s} meets the exact literal count of ${String(o)} for :${p}.`;
      case "range_value":
        return `The remaining range of :${p} forces the value ${JSON.stringify(o)} for :${s}.`;
      case "count_identity":
        return `An upper bound identifies :${s} and :${String(o)} as the same individual.`;
      case "count_difference":
        return `A lower bound distinguishes :${s} from :${String(o)}.`;
      case "count_type":
        return `A cardinality restriction places :${s} in ${termLabel(o)}.`;
      case "count_exclusion":
        return `A cardinality restriction excludes :${s} from ${termLabel(o)}.`;
      case "limit_member":
        return `An upper bound places :${s} in ${termLabel(o)}.`;
      case "limit_exclusion":
        return `An upper bound excludes :${s} from ${termLabel(o)}.`;
      case "source":
        return `Source :${String(o)}`;
      case "broader":
        return `:${s} is a narrower term than :${String(o)}.`;
      case "required_minimum":
        return `The type of :${s} requires at least ${String(o)} values for :${p}.`;
      case "required_maximum":
        return `The type of :${s} allows at most ${String(o)} values for :${p}.`;
      case "functional_difference":
        return `Different values of the functional property :${p} distinguish :${s} from :${String(o)}.`;
      case "exact_witness":
        return `Some :${p} of :${s} has exactly ${String(o)} qualifying values.`;
      case "count_step":
        return `:${String(o)} has at most one more :${p} value than :${s}.`;
      case "required_rule":
        return `The requirements for :${s} imply ${String(o)}.`;
      case "requirement_conflict":
        return `The requirements for :${s} conflict with ${String(o)}.`;
      case "nested_requirement":
        return `:${s} must satisfy ${String(o)}.`;
      case "empty_class":
        return `${p === "not_a" ? `:${s} cannot belong to :${String(o)} because the class is empty.` : `No individual can belong to :${s}.`}`;
      case "case_split":
        return `The union holds whether or not :${s} belongs to :${String(o)}.`;
      case "case_assumption":
        return `Assume that :${s} belongs to ${termLabel(o)}.`;
      case "case_branch":
        return `If :${s} belongs to ${termLabel(o)}:`;
      case "case_impossible":
        return `:${s} cannot belong to ${termLabel(o)}, because that case is contradictory.`;
      case "case_conclusion":
        if (p === "type") return `Every possible case places :${s} in :${String(o)}.`;
        if (p === "not_a") return `Every possible case excludes :${s} from :${String(o)}.`;
        if (p === "different_from") return `Every possible case distinguishes :${s} from :${String(o)}.`;
        return `Every possible case gives :${s} the value ${JSON.stringify(o)} for :${p}.`;
      case "denied_definition":
        return `Exclusion from a defined class rules out ${termLabel(o)} for :${s}.`;
      case "empty_scope":
        return `No individual can satisfy ${termLabel(s)}.`;
      case "always_true":
        return `Every individual satisfies ${termLabel(s)}.`;
      case "common_value":
        return `Every remaining alternative requires :${s} to satisfy ${termLabel(o)}.`;
      case "property_partition":
        return `The parent limit and the required counts of disjoint subproperties give :${s} the value :${String(o)} for :${p}.`;
      case "partition_exclusion":
        return `The available places for this type are filled, excluding :${s} from :${String(o)}.`;
      case "value_refutation":
        return `The requirements for :${s} exclude :${String(o)} from :${p}.`;
      case "required_reference":
        return `The required count and the closed set of candidates give :${s} the value :${String(o)} for :${p}.`;
      case "derived_bound":
        return `For :${s}, ${String(o)}`;
      case "data_range_conflict":
        return `No :${p} value of :${s} can satisfy the range ${String(o)}.`;
    }
  }

  label(options: LanguageOptions = {}): string {
    if (english(options.lang)) return this.englishLabel();
    const s = this.#jaSubject;
    const p = this.predicate;
    const o = this.#jaObject;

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
        return Array.isArray(o)
          ? `:${s} は排他な上位プロパティ ${(o as unknown[]).map((x) => `:${String(x)}`).join(" と ")} を継承しているため値を持てません。`
          : `:${s} は排他な上位プロパティを継承しているため値を持てません。`;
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
        return `和集合の候補絞り込みにより :${s} は ${termLabel(o)} に属します。`;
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
      case "exact_witness":
        return `:${s} の :${p} に、条件を満たす値がちょうど ${String(o)} 個の候補があります。`;
      case "count_step":
        return `:${s} から :${String(o)} への :${p} の増分は高々 1 個です。`;
      case "required_rule":
        return `:${s} の必要条件から ${String(o)} が成り立ちます。`;
      case "requirement_conflict":
        return `反例: :${s} の必要条件は ${String(o)} と両立しません。`;
      case "nested_requirement":
        return `:${s} は ${String(o)} を満たす必要があります。`;
      case "empty_class":
        return p === "not_a"
          ? `:${String(o)} は所属不能なので、:${s} は :${String(o)} に属しません。`
          : `:${s} に属する個体は存在し得ません。`;
      case "case_split":
        return `:${s} が :${String(o)} に属する場合も属さない場合も、和集合のいずれかが成り立ちます（場合分け）。`;
      case "case_assumption":
        return `:${s} は ${termLabel(o)} に属すると仮定します。`;
      case "case_branch":
        return `:${s} が ${termLabel(o)} に属する場合:`;
      case "case_impossible":
        return `:${s} が ${termLabel(o)} に属する場合は矛盾するため、あり得ません。`;
      case "case_conclusion":
        if (p === "type") return `あり得るどの場合でも :${s} は :${String(o)} に属します（場合分け）。`;
        if (p === "not_a") return `あり得るどの場合でも :${s} は :${String(o)} に属しません（場合分け）。`;
        if (p === "different_from") return `あり得るどの場合でも :${s} と :${String(o)} は別個体です（場合分け）。`;
        return `あり得るどの場合でも :${s} の :${p} に ${JSON.stringify(o)} があります（場合分け）。`;
      case "denied_definition":
        return `定義された概念に属さないため、:${s} は ${termLabel(o)} を満たしません。`;
      case "empty_scope":
        return `${termLabel(s)} を満たす個体は存在し得ません。`;
      case "always_true":
        return `${termLabel(s)} は、どの個体でも必ず成り立ちます。`;
      case "common_value":
        return `残る全候補に共通する値なので :${s} は ${termLabel(o)} の条件を受けます。`;
      case "property_partition":
        return `上位の枠と排他的な下位プロパティの必要数から :${s} の :${p} に :${String(o)} があります。`;
      case "partition_exclusion":
        return `型付きの枠が埋まっているため :${s} は :${String(o)} に属しません。`;
      case "value_refutation":
        return `必要条件により :${s} の :${p} に :${String(o)} は含まれません。`;
      case "required_reference":
        return `必要数と閉鎖した候補から :${s} の :${p} に :${String(o)} があります。`;
      case "derived_bound":
        return `:${s} について、${String(o)}`;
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

  toMermaid(options: LanguageOptions = {}): string {
    const lines: string[] = ["graph TD"];
    const ids = new Map<Evidence, string>();
    let seq = 0;
    const escapeLabel = (text: string): string => text.replace(/"/g, "'");
    const visit = (node: Evidence): string => {
      const existing = ids.get(node);
      if (existing) return existing;
      const id = `n${++seq}`;
      ids.set(node, id);
      lines.push(`  ${id}["${escapeLabel(node.label(options))}"]`);
      for (const premise of node.premises) {
        const pid = visit(premise);
        lines.push(`  ${pid} --> ${id}`);
      }
      return id;
    };
    visit(this);
    return lines.join("\n");
  }

  /** Render reasons for an unknown classification as a numbered list. */
  explainNot(options: LanguageOptions = {}): string {
    if (this.kind === "refuted") return this.toText(options);
    if (this.kind !== "unproven") return this.label(options);
    const reasons = this.premises.map((r, i) => `${i + 1}. ${r.toText(options)}`);
    return [this.label(options), ...reasons].join("\n");
  }

  toText(options: LanguageOptions = {}): string {
    const lines: string[] = [];
    const seen = new Set<Evidence>();
    const visit = (node: Evidence, depth: number): void => {
      const repeated = seen.has(node);
      lines.push(`${"  ".repeat(depth)}${node.label(options)}${repeated ? (english(options.lang) ? " (see above)" : "（前掲）") : ""}`);
      if (repeated) return;
      seen.add(node);
      for (const premise of node.premises) {
        visit(premise, depth + 1);
      }
    };
    visit(this, 0);
    return lines.join("\n");
  }

  toJSON(options: LanguageOptions = {}): EvidenceJSON {
    const en = english(options.lang);
    return {
      kind: this.kind,
      subject: en ? this.subject : this.#jaSubject,
      predicate: this.predicate,
      object: en ? this.object : this.#jaObject,
      premises: this.premises.map((p) => p.toJSON(options)),
    };
  }
}
