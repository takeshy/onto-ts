# Integrate onto-ts in an application

## Validate inputs and return evidence

Use the public ESM exports. Check the installed version's declarations for optional features. The following function takes a Markdown note or standalone definition, the facts object and the requested classification.

```ts
import { evaluateFacts, validateOntology } from "onto-ts";

export function classify(definition: string, facts: unknown, id: string, concept: string, lang = "en") {
  const checked = validateOntology(definition, { draft: true, lang });
  if (!checked.ok) return { status: "invalid_definition" as const, issues: checked.issues };
  return evaluateFacts(checked.schema, facts, {
    individuals: [id], concepts: [concept], recursive: true, lang,
  });
}
```

Pass the facts without `expected`. For `status === "ok"`, read each entry in `individuals[].concepts[]`. Show its `status`, `explanation`, `citations`, and any `missing` facts. Handle `invalid_facts` via `issues` and `inconsistent` via `conflicts`. Inspect `checked.lint` separately when reviewing rule quality.

When you need a reusable snapshot, use `worldFromFacts(schema, facts).reason()` and call `snapshot.report(id, { concepts: [concept], lang })` or `snapshot.nextQuestion(id, { concepts: [concept], lang })`. The lower-level API can throw on invalid or inconsistent input. Reason again after editing the world. Existing snapshots keep their original conclusions.

## Drive an app's own form

For [the discount example](../assets/discount.schema.json), pass the validated schema to this function.

```ts
import type { Schema } from "onto-ts";

export function startOrder(schema: Schema, input: { total: number; member?: boolean }) {
  const form = schema.form("Order", { lang: "ja" });
  const mapping = schema.mapping("Order", {
    subtotal: "total",
    member: { path: "member", optional: true },
  });
  return form.session(mapping.answers(input));
}
```

- Use `schema.formSubjects()` to discover subjects. The app renders its own controls using `session.result.visible` and `session.result.missing`. Use `form.layout(session.answers, emptyRows)` for repeated groups and optional fields.
- `startOrder(schema, { total: 5000 })` needs `member`. Call `session.answer("member", true)` to qualify, `false` to refute and `null` to clear. Mappings read own data properties without coercing strings to numbers.
- Use field keys as returned, including nested paths such as `lines[1]/product/price`, membership keys like `@type/Order` and closure keys like `@closed/lines`. Only confirm closure when the list is complete.
- `session.undo()` and `session.redo()` return updated results. Persist `JSON.stringify(session)` and restore with `form.resume(JSON.parse(saved))` on a matching form. Handle incompatible saved data explicitly.

## Evaluate a decision table

For a separate table and a base schema without generated row concepts, use `const policy = compileDecisionTable(schema, table)`. Check `policy.diagnose()` for issues and truncation. Call `policy.evaluate(facts, id, { lang })`. Inspect `status`, `outcome`, `selected`, `pending` and `trace`. An undecided higher-priority rule can block an otherwise matching result. A winning row with a null outcome is an exclusion.

For a note with an embedded table, the CLI can evaluate the saved policy directly. This also works when the note already includes generated row concepts.

```sh
npx --no-install onto-ts table policy.md facts.json --id order
npx --no-install onto-ts report policy.md facts.json --id order --format markdown
```

Use `--table table.json` for an external table. For computed inputs, `calculate` returns values and evidence. `derive` with `--formulas formulas.json --bind bindings.json` applies results to a separate world and reruns reasoning. Review which facts and source details the report includes before sharing.
