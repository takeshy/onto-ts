# Export an interactive decision form

Choose the output that fits the user's workflow. A standalone `.html` opens offline. A Web Component `.js` embeds the form in an existing site with isolated styles. Each file includes its runtime. For a fixed record of one decision, use `report --format html`. For an app with its own controls, see [TypeScript integration](typescript.md).

## Generate from tested rules

Check the local CLI help for `file.html` or `--element`. Older releases may only generate TypeScript. Use the project's actual inputs and paths. The following examples use [the discount definition](../assets/discount.schema.json) and [its tests](../assets/discount.tests.json). Resolve both relative to the skill directory. For Markdown with embedded tests, omit the second file.

```sh
npx --no-install onto-ts generate discount.schema.json discount.tests.json --concept MemberDiscount --subject Order -o discount.html
npx --no-install onto-ts generate discount.schema.json discount.tests.json --concept MemberDiscount --subject Order -o discount.js --element onto-discount
```

- `--concept` selects the judgement. `--subject` asserts the known input type. Choose it only when every input belongs to that type.
- For independent decisions that may hold together, repeat `--concept` with a shared input subject or pass `concepts` to Core. A component reports `status: "multiple"` with each judgement's status and missing fields in `detail.results`.
- Use `--rule-version` and `--revision-date YYYY-MM-DD` when supplied by the policy owner. Leave unknown dates unset so the form labels its export date accurately. These options require a CLI that lists them.
- For a decision table, keep the original Markdown with its embedded table or supply `--table table.json` alongside the base definition. Omit `--concept` and let the table supply the subject. Selecting an individual row as a concept bypasses priority and exclusion.
- For Japanese output, add `--lang ja`. Use `--title`, `--description` and `--theme "#11685e"` to customize the view. In Studio, choose **Web page → Export format** or **Webページ → 出力形式**. Start from **Decision table → Web page** to export the current table.
- For programmatic exports, import `generateHTML` or `generateWebComponent` from `onto-ts-core`. Both return strings. Pass a validated schema and options such as `{ concept: "MemberDiscount", subject: "Order", tests, lang: "ja" }`. Add `element: "onto-discount"` for JS. For a separate table, use the parsed `table` object in place of `concept` and `subject`.

## Connect a Web Component

Load the script once per page. Reuse its tag for independent instances. Give distinct definitions different lowercase, hyphenated tag names. Match the script URL to the host's asset path.

```html
<script src="./discount.js"></script>
<onto-discount></onto-discount>
<script>
  const discount = document.querySelector("onto-discount");
  discount.addEventListener("decision", ({ detail }) => {
    console.log(detail.status, detail.outcome, detail.missing);
  });
  discount.value = { subtotal: 5000 };
</script>
```

The event bubbles on connection, input, assignment and reset. Read `.value` for the answers. Assignment replaces the whole set. Preserve false and zero. An invalid assignment can throw and leave the previous answers intact. Call `.reset()` to clear all answers and added rows. For repeated groups use form keys such as `lines/quantity` and `lines[1]/quantity`. Set `@closed/lines` only for a complete list.

## Verify and deliver

- Run the same generation command with `--check` to detect stale output without writing. Inspect warnings and failed tests. Change the source and regenerate. Keep handwritten host code separate.
- Open the HTML or test the component in its host. For the discount example, 5000 alone gives `unknown` with `missing: ["member"]`. Adding `member: true` gives `entailed`. An explicit `member: false` or a member at 4999 gives `refuted`. Check reset and the host's event handling.
- For tables, compare with `onto-ts table` on representative facts. Check `selected`, `pending` and `conflict` row IDs. Use `outcome` only for `decided`. Distinguish `unknown`, `notApplicable`, `noMatch` and `conflict`. Treat `invalid` and `inconsistent` as errors in both modes.
- Return the generated file and, for JS, the matching embed code. Report what was verified. Both formats expose all definitions and sources even if hidden visually. Test records stay out of the export. The host can read answers. Re-evaluate consequential actions on a trusted server.
