import { formIndividual } from "./checker.ts";
import { formQuestions, type FormAnswers } from "./decision-form.ts";
import { policyFor, type DecisionTable } from "./decision-table.ts";
import type { Schema } from "./schema.ts";

/** Use row predicates for inputs and the policy engine for the final outcome. */
export function tableForm(schema: Schema, table: DecisionTable, lang: string) {
  const policy = policyFor(schema, table)!;
  const { subject, rows } = table;
  const form = policy.schema.form(subject, {
    lang, individual: formIndividual(policy.schema), judgements: rows.map(row => row.id),
  });
  function evaluate(answers: FormAnswers) {
    const facts = form.facts(answers);
    const { decision, snapshot } = policy.evaluateWithSnapshot(facts, form.individual, { lang });
    const goals = decision.status === "unknown" ? [subject, ...decision.pending] : [];
    const missing = goals.length ? formQuestions(form, answers, facts, snapshot, goals).missing : [];
    const top = Math.max(...decision.trace.filter(r => r.status === "entailed").map(r => r.priority));
    const conflict = decision.status === "conflict" ? decision.trace
      .filter(r => r.status === "entailed" && r.priority === top).map(r => r.id) : [];
    return { decision, missing, conflict };
  }
  return { form, evaluate };
}

export type TableEvaluation = ReturnType<ReturnType<typeof tableForm>["evaluate"]>;
