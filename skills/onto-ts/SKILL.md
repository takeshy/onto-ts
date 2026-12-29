---
name: onto-ts
description: "Use onto-ts to model policies, test revisions, validate OKF Markdown or onto-schema/1 drafts, explain unknown results, integrate TypeScript or export decision forms and tables as offline HTML or Web Components. onto-ts や Studio での規程のルール化、境界値テスト、未確定の調査、判定フォームや決定表の単一 HTML 出力・既存サイトへの埋め込みに使用。"
license: Apache-2.0
---

# onto-ts

Use the project's version of the engine to check the actual rules and facts. Report results in the user's language. Pass `--lang ja` to the CLI or `{ lang: "ja" }` to the API for Japanese explanations.

## Choose the task

- **Write or revise rules from prose, OKF or other sources.** Read [Modeling and testing](references/modeling.md) for the draft format, citations, Markdown round trips, and regression checks.
- **Add reasoning to an app with its own UI.** Read [TypeScript integration](references/typescript.md) for generated functions, validation, guided input, saved sessions and decision tables.
- **Deliver an interactive form or decision table.** Read [Web exports](references/web.md) for a standalone HTML file or a Web Component embedded in an existing page. For a policy-to-UI request, model and test the policy first, then generate and verify the requested artifact.
- **Investigate an existing decision.** Start with the commands below. Identify the actual individual ID and target concept from the data. Keep display labels separate from IDs.

## Run in the target project

The examples use onto-ts 1.x with Node.js 22.18 or later. Check the lockfile and local CLI help when working with another version. The runtime is installed separately.

- In a consuming project with onto-ts installed, use `npx --no-install onto-ts --help`. When adding the dependency, use the project's package manager (e.g. `npm install onto-ts`).
- In the onto-ts checkout, run `npm run build` if needed and replace `npx --no-install onto-ts` with `node dist/node/cli.js`.
- For visual editing, start Studio with `npx --no-install onto-ts editor`. Open the printed local URL and try a case. **Save file** updates the selected file on supported browsers. Use **▾ → Markdown** for a copy with tests. Studio can recover drafts and revisions from IndexedDB in the same browser. Only an explicit save writes to disk.
- For a small reproducible case, use [discount.schema.json](assets/discount.schema.json) and [discount.tests.json](assets/discount.tests.json). Resolve both relative to this skill directory. Run commands from the project, passing the resolved paths.

For the example below, substitute the two asset paths or the user's own files and IDs.

```sh
npx --no-install onto-ts validate discount.schema.json
npx --no-install onto-ts test discount.schema.json discount.tests.json --coverage
npx --no-install onto-ts reason discount.schema.json discount.tests.json --id pending --concept MemberDiscount
npx --no-install onto-ts question discount.schema.json discount.tests.json --id pending --concept MemberDiscount
```

The example has four passing checks. At the threshold, `exact` qualifies. `pending` has the same subtotal and lacks `member`. Ask about membership before deciding.

## Interpret the answer

- `entailed` means the facts imply membership. `refuted` requires evidence against it. `unknown` leaves both unresolved. Preserve false, zero and missing as distinct inputs.
- On `unknown`, inspect missing facts and the next question. A missing value, an unconfirmed class membership and an incomplete list require different answers. If no question is available, explain what remains unresolved.
- Surface validation issues with their paths and inconsistencies with their conflicting assertions. Neither is a classification. Exit code 1 can indicate a failed check, invalid definition or inconsistent facts. For exit code 2, inspect the input and error on stderr.
- Give the individual's status, decisive evidence and actual citations when available. Distinguish hypothetical changes from asserted facts. If the engine could not run, say what remains unverified.
