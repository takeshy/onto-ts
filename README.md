# onto-ts

**English** | [日本語](README.ja.md) · [Documentation Site](https://takeshy.github.io/onto-ts/)
  
Classify data with 3-valued logic from ontology rules — and render the rules, verdicts, and proof trees as Mermaid diagrams.

## Packages

| Package | Purpose |
| --- | --- |
| `onto-ts-core` | Inference, validation, JSON-LD, testing and decision tools. Use `npm install onto-ts-core` for just the engine. |
| `onto-ts-studio` | Local editor, AI and MCP plugins. Start it with `npx onto-ts-studio`. |
| `onto-ts` | Existing library imports, the CLI, `onto-ts/ai`, and `onto-ts/hermit`. The command `npx onto-ts editor` starts Studio. |

Each package has its own version. Use `npx onto-ts-studio@latest` to run the latest Studio independently of the version installed in your project.

For `onto-ts editor`, upgrade from `onto-ts@1.1.0` (which pins Studio to 1.1.0) to 1.1.1 or later. Then use `npm update onto-ts-studio` to update Studio within the compatible range in your lockfile.

In a checkout, run `npm ci` at the repository root. The workspaces use local packages. Run `npm run editor` or `npm start -w onto-ts-studio`.

## Features

- **Dependency-free engine** — `onto-ts-core` runs in Node.js and browsers. Use `toJSON()` and `worldFromJSON()` in the browser. File path helpers such as `world.save` require Node.js.
- **Discriminated-union narrowing with `switch / case`**: Entering `case "entailed":` or `case "DairyFree":` on `classify` / `match` automatically narrows the individual type to include the concept's methods and prevents forgetting the `unknown` case.
- **Immutable snapshots**: `Snapshot` returned by `world.reason()` is frozen and unaffected by later edits.
- **Explanations & conflict detection**: `explain` / `explainNot` / `InconsistencyError` / `MethodConflictError`.
- **OWL as JSON-LD & JSON drafts**: Store OWL rules as offline JSON-LD 1.1 (`schemaToJSONLD` / `schemaFromJSONLD`) or load concise `onto-schema/1` drafts from LLMs (`schemaFromJSON` / `SCHEMA_JSON_SCHEMA`) without executing code.
- **Rule citations & missing facts**: Trace which source rules supported a decision (`citations`), and inspect structured missing facts (`missingFacts`) whenever a classification is `unknown`.
- **Mermaid diagrams**: Render rules and dependencies (`schemaToMermaid`), color-coded individual verdicts (`snapshotToMermaid`), and proof trees (`evidence.toMermaid()`) as Mermaid flowcharts in English or Japanese.

Explanations, missing facts and validation messages default to English. For Japanese, pass `{ lang: "ja" }` to each call, for example `validateOntology(note, { lang: "ja" })` and `evaluateOntologyTest(schema, facts, { lang: "ja" })`.

## Try the rules in the web editor

To run **onto-ts Studio** from a checkout, use Node.js 22.18.0 or later. Run `npm ci` once in the repository root, then start the editor.

```bash
npm run editor
```

Open the local URL printed in the terminal. The editor loads the [free shipping example](examples/shipping.md). The interface defaults to English and can be switched between English and Japanese using the **EN / 日本語** toggle in the header (or `?lang=ja`).

![onto-ts Studio diagram view](docs/images/studio-diagram.png)

1. In **Diagram**, click `Order total ≥ 5000`, change the lower bound to `4000`, and click **Apply**.
2. Open **Test data** to see a card for each order. The expectations stay the same, so only the order totaling 4,200 shows **Mismatch**. Click the comparison row to see why.

| Order | Total | Saved expectation | Result after the edit |
| --- | ---: | --- | --- |
| `order` | 4,200 | Refuted | **Entailed (mismatch)** |
| `exact` | 5,000 | Entailed | Entailed |
| `pending` | Missing | Unknown | Unknown |

Switch to **Overview** in **Diagram** to see the whole rule set in one graph, color concepts by a test result with their underlying values, and click any box to edit it (use **← Back** to return to the previous view and scroll position). Enumerations (`oneOf`) can also be edited directly in **Diagram** and picked from lists in conditions and test data.

![onto-ts Studio Overview dialog](docs/images/studio-overview.png)

Use **Edit** on a card to change inputs or expectations. Duplicate the case first to keep the original for comparison. Select **JSON** to edit the underlying data directly.

Click **+ Add boundary tests** to check totals of 3,999, 4,000, and 4,001 around the new threshold. The editor generates expectations from the current rules, so check them against your requirements before saving.

Use **Add files** to load Markdown, JSON-LD, or draft JSON locally. On supported browsers, the save icon in the file tree or Ctrl+S (⌘S on Mac) writes to the original file. Use **▾** beside a file for a copy (or **▾ → Delete** to remove it from the project while keeping the original on disk), or beside **Save all** to copy every file. Markdown includes tests. Turtle and JSON-LD contain rules only, and Studio cannot open Turtle files. Browsers without direct file access download a copy. Writing to disk is always manual.

### Studio plugins and history

- **Add folder** loads nested rules into a file tree with tabs and per-file history. **Validate folder** checks tests and manifest dependencies. AI and MCP folder access are separate opt-ins.
- Toggle the assistant and MCP server independently in **Plugins**. Editing works with both disabled.
- Use **AI → Models** to add Codex CLI, Claude CLI, cloud APIs or a local LLM. Select a separate voice model under **Live**.
- Attach files in **Chat** and enable **Web search** on supported models. Open **Resources** to choose Knowledge, Skills and external MCP tools.
- **AI → History** lists chats and Live transcripts saved in this browser. Select a chat to reopen it, use its trash icon to delete it, or choose **+ New** to start a separate conversation.
- In **MCP**, select rules and choose **Start sharing** to publish a read-only snapshot to local clients. With multiple files, clients get results grouped by file unless they specify a path. Sharing is off by default.
- **History** compares manual edits and applied AI proposals. Studio restores tabs, drafts and revisions for each project from IndexedDB in this browser.
- Studio first opens the sample in **default**. Choose **Switch project → + New project** at the top of the file tree to name an empty project. Use **Add files** or **Add folder** to add rules to it without uploading them.

To configure Ollama at startup, use the name of an installed tool-capable model in PowerShell.

```powershell
$env:ONTO_TS_AI_OLLAMA_MODEL = "llama3.2"
npm run editor
```

Ask “Lower the free shipping threshold to 4,000.” Review the diff and test impact before clicking **Apply**. Existing expectations stay fixed. You can also draft a new document, explain a result or propose additional tests.

![onto-ts Studio AI assistant proposing a rule change](docs/images/studio-ai.png)

Sending a message shares chat and tool results, which may include rules, test data and sources, with the selected provider. Keys stay on the Node.js server. See [provider setup and the `onto-ts/ai` API](docs/guides/decision-support.md).

### Try a purchase approval

Open [examples/purchase.md](examples/purchase.md) in Studio and click **Try form**. Enter 29800 and evaluate it with the budget question unanswered. Then choose **Yes** to see the decision change from unknown to entailed. Save the answers for later or add the result as a test.

**+ Combinations** generates 12 cases around the approval threshold, including missing answers. Expand **Condition coverage** to see which pairs demonstrate the independent effect of each condition. Edit a rule to compare the current cases against the original rules.

Open [the policy example](examples/purchase-policy.md), choose **Decision table** and load [purchase-table.json](examples/purchase-table.json) with **Open table**. Select `specialItem` to see why manager approval takes priority over the new-vendor rule. Edit a threshold to check for gaps, export the row predicates as an ontology, or save a Markdown or HTML report. [Order lines](examples/order-lines.md) demonstrates nested forms with repeated items.

Run `npx onto-ts ci before.md after.md` to check old expectations, compatibility, coverage and embedded decisions. For separate tables add `--before-table old.json --after-table new.json`. Use `--strict-basis` to fail on changed evidence or citations too.

### Real-world example: jp-tax-okf ontologies

For a real-world bundle with statutory citations, [takeshy/jp-tax-okf](https://github.com/takeshy/jp-tax-okf) models Japanese individual business income tax rules (depreciation, expenses, mixed-use allocation, and blue return deductions). Its `ontologies/asset.md` loads directly into Studio, TypeScript, the CLI, and LLMs (16 test cases / 80 checks; unverified sample).

![onto-ts Studio displaying jp-tax-okf/ontologies/asset.md](docs/images/jp-tax-studio-diagram.png)

See [Example: jp-tax-okf Ontologies](docs/guides/jp-tax-okf.md) for Studio, TypeScript, CLI, Function Calling, and Agent Skills walkthroughs.

## Quick Start

Install the library in your TypeScript project with `npm install onto-ts`.

```ts
import { allValuesFrom, define } from "onto-ts";

const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  const Drink = s.concept("Drink", (c) => {
    c.property("ingredients", { multiple: true });
  });
  const Plant = s.concept("Plant", (c) => {
    c.disjointWith("Dairy");
  });
  const Dairy = s.concept("Dairy");

  const DairyFree = s.concept("DairyFree", (c) => {
    c.subClassOf(Drink);
    c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
    return {
      allergyBadge: () => "🌿 Dairy-Free",
    };
  });

  return { Drink, Plant, Dairy, DairyFree };
});

const { Drink, Plant, Dairy, DairyFree } = cafe.tokens;
const world = cafe.newWorld();
world.individual("oats", { type: Plant });
world.individual("milk", { type: Dairy });
const latte = world.individual("latte", { type: Drink }).set("ingredients", ["oats"]);
latte.closeProperty("ingredients");

const snap = world.reason();
const result = snap.classify("latte", DairyFree);

switch (result.status) {
  case "entailed":
    console.log(result.value.allergyBadge()); // 🌿 Dairy-Free
    break;
  case "refuted":
    console.log("Contains dairy");
    break;
  case "unknown":
    console.log(result.explain());
    break;
}
```

## JSON, JSON-LD & LLM Integration

When you cannot write TypeScript code directly, pass schemas and facts as data. Store canonical OWL definitions in JSON-LD (`schemaToJSONLD` / `schemaFromJSONLD`) or accept concise `onto-schema/1` drafts from LLMs (`SCHEMA_JSON_SCHEMA`). See [test/fixtures/shori-kubun.json](test/fixtures/shori-kubun.json) for a full example.

```ts
import { lintSchema, schemaFromJSON, schemaToJSONLD, worldFromFacts } from "onto-ts";

const schema = schemaFromJSON(jsonText); // errors throw SchemaJSONError with JSONPath issues
lintSchema(schema); // flags uncited rules, unused properties, unsatisfiable concepts, etc.
const graph = schemaToJSONLD(schema); // offline JSON-LD 1.1 representation of OWL rules

const world = worldFromFacts(schema, {
  individuals: {
    me: { types: ["Taxpayer"], values: { blue_return: true, employees: 1 } },
    pc: { types: ["Asset"], values: { acquisition_cost: 150000, acquired_on: "2026-06-01", owner: "me" } },
  },
});
const snap = world.reason();
snap.report("pc", { concepts: ["ChushoTokureiOption"] }); // status, explanation, citations, missing facts
snap.missingFacts("pc", "ChushoTokureiOption"); // what values/relations would settle an unknown result
```

- **Restrictions**: `some` / `all` / `hasValue` / `union` / `intersection` / `not` / `min` / `max` / `exact` / `dataSome` / `dataAll` / `dataMin` / `dataMax` / `dataExact`.
- **Enumerations & closed vocabularies**: `oneOf` (`c.oneOf([...])`, `owl:oneOf`) enumerates every individual of a class, and `v.distinct()` (`distinct` in JSON) lets closed vocabulary properties refute missing terms.
- **Datatypes**: `integer` / `string` / `boolean` / `date` (`YYYY-MM-DD`). `dataSome` / `dataAll` ranges accept integer or date bounds (e.g., `{ "gte": "2006-04-01", "lte": "2029-03-31" }`), and Turtle preserves `owl:withRestrictions` and typed values.
- **Citations**: Register sources in `sources` and reference them from concepts, rules, and properties. `report` collects only the sources used in the proof under `citations`.

Use `snap.aggregate()` to compute the sum, average, minimum, or maximum of integer values. Aggregates do not automatically affect OWL reasoning. To use a result in a rule, supply it as a fact.

## Use a rule in your app

Write a rule and its tests in Studio, then generate a typed function. The app only needs `npm install onto-ts-core`.

```bash
npx onto-ts generate examples/shipping.md -o shipping.ts
```

```ts
import { checkFreeShipping } from "./shipping.ts";

checkFreeShipping({ total: 6000 }).status; // "entailed"
checkFreeShipping({}).missing;             // ["total"]
```

This also writes `shipping.test.ts` with the expectations saved in the source. Add `--check` in CI to find outdated files. See [Use a rule in an app as a typed function](docs/guides/decision-support.md#use-a-rule-in-an-app-as-a-typed-function).

## Share a decision form as a web page

In Studio, choose **Test results → Web page**, try the form and select **Download HTML**. You can also run the CLI.

![onto-ts Studio Web page export preview](docs/images/studio-webpage.png)

Choose **Decision table → Web page** to export the table you are editing.

```bash
npx onto-ts generate examples/shipping.md -o shipping.html
npx onto-ts generate examples/purchase-policy.md --table examples/purchase-table.json -o purchase.html
```

![Exported offline HTML decision table page](docs/images/exported-table.png)

Open `shipping.html` in a browser, enter 4200 and select **See possible changes** to see the difference to 5000. The page works offline and includes the entire schema and its sources. Review them before sharing. [Options and repeated rows](docs/guides/decision-support.md#export-an-offline-decision-form)

## Embed a Web Component

In Studio, open **Web page → Export format → Web Component (.js)**, choose a tag name and select **Download JS**. You can also generate the script from the CLI.

```bash
npx onto-ts generate examples/shipping.md -o shipping.js --element onto-shipping
```

Place the script next to your HTML file and add these two lines.

```html
<script src="./shipping.js"></script>
<onto-shipping></onto-shipping>
```

Each instance has its own answers. [Set values and handle decisions](docs/guides/decision-support.md#embed-a-web-component)

## Test an ontology from the command line

From the repository root, run the three checks saved in the sample and inspect rule and concept coverage.

```bash
npm run build
npx onto-ts test examples/shipping.md --coverage
```

To test your edits, replace `examples/shipping.md` with the path to the file you downloaded. The [CLI and decision support guide](docs/guides/decision-support.md) covers boundary tests, generated TypeScript types, guided questions, aggregates, dated rules, audit replay and HermiT verification.

## Agent Skills

The [onto-ts skill](https://github.com/takeshy/onto-ts/tree/main/skills/onto-ts) helps coding agents turn policies into tested rules, investigate unknown results and use the TypeScript API. Install it in a project with the [skills CLI](https://github.com/vercel-labs/skills).

```sh
npx skills add takeshy/onto-ts --skill onto-ts -a codex claude-code gemini-cli
```

Keep the agents you use. Add `-g` to install for your user account. From this checkout, replace `takeshy/onto-ts` with `.`. The skill supplies instructions and examples. Install the runtime separately with `npm install onto-ts` in an app.

| Agent | Example request |
| --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `$onto-ts Test the discount example and explain why pending is unknown.` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/onto-ts Add boundary tests for the rules in policy.md.` |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/) | `Use the onto-ts skill to compare before.md and after.md.` |

## Commands

```bash
npm run editor         # Build and start onto-ts Studio (local web editor)
npm run storybook      # Explore Studio with simulated AI, voice and MCP services
npm run build-storybook # Build a static Storybook in storybook-static/
npm run typecheck
npm run build
npm test
npm run test:package   # Pack and install into an isolated consumer
npm run example:latte
```

## Guides

For the 1.0 upgrade, see the [changelog and migration notes](CHANGELOG.md) and [compatibility policy](COMPATIBILITY.md).

New to `onto-ts`? Start with the [User Manual](docs/MANUAL.md) or the [Studio Manual](docs/STUDIO.md), or look up specific exports in the [Public API Reference](docs/API.md). (Japanese docs: [README.ja.md](README.ja.md) · [MANUAL.md](MANUAL.md) · [STUDIO.md](STUDIO.md) · [API.md](API.md))

| Goal | Guide |
| --- | --- |
| Understand 3-valued results, proofs, missing facts, and conflicts | [Classification & Explanations](docs/guides/classification.md) |
| Build class expressions, data ranges, and cardinality rules | [Conditions & Reasoning Rules](docs/guides/reasoning.md) · [Properties & Identity](docs/guides/properties.md) |
| Use JSON-LD, JSON schemas, LLMs, OKF bundles, and citations | [JSON, JSON-LD, LLM & OKF](docs/guides/json-and-llm.md) |
| Try a real-world OKF ontology bundle (Japanese tax rules) | [Example: jp-tax-okf Ontologies](docs/guides/jp-tax-okf.md) |
| Compose fragments, enumerations (`oneOf`), SKOS vocabularies, and taxonomy analysis | [Concepts, Vocabularies & Taxonomy](docs/guides/schema.md) |
| Query snapshots, validate with profiles/SHACL, Turtle, and SPARQL | [Querying, Validation, SHACL & SPARQL](docs/guides/validation.md) |
| Preview edits, diff, merge, search repairs, and track timelines | [What-If, Diff, Repairs & Timeline](docs/guides/changes.md) |
| Use the CLI, web editor, counterfactuals, questions, audits, aggregates, dated rules, and HermiT | [CLI & Decision Support](docs/guides/decision-support.md) |
| Run tests, W3C OWL 2 conformance checks, and local docs preview | [Development & Testing](docs/guides/development.md) |

## W3C OWL 2 Conformance Tests

`test/w3c.test.ts` runs the same 98 W3C OWL 2 Conformance tests (`test/w3c/cases.json`) as the Ruby version. All 98 cases pass.

## License

Copyright 2026 takeshi morita

Licensed under the Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
