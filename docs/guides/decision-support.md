# CLI and decision support

The [shipping example](https://github.com/takeshy/onto-ts/blob/main/examples/shipping.md) contains three tests. An order at 4,200 falls below the threshold, one at 5,000 qualifies, and an order without a total stays unknown.

## CLI

Run `npm run build` first when using a checkout. Only `verify` requires JDK 17 and Maven.

```bash
npx onto-ts validate examples/shipping.md
npx onto-ts lint examples/shipping.md
npx onto-ts test examples/shipping.md --coverage
npx onto-ts boundaries examples/shipping.md --concept FreeShipping > cases.json
npx onto-ts test examples/shipping.md cases.json
npx onto-ts types examples/shipping.md > shipping-types.ts
npx onto-ts generate examples/shipping.md -o shipping.ts
npx onto-ts question examples/shipping.md --id pending --concept FreeShipping --lang ja
npx onto-ts audit examples/shipping.md --id exact --concept FreeShipping > audit.json
npx onto-ts aggregate examples/shipping.md --id exact --op sum --property total --range '{"gte":5000}'
npx onto-ts editor --port 4317
npx onto-ts reason examples/shipping.md --id pending --concept FreeShipping --recursive --lang ja
npx onto-ts facts-schema examples/shipping.md --concept Order
npx onto-ts counterfactuals examples/shipping.md --id order --concept FreeShipping
npx onto-ts diff before.md after.md facts.json
npx onto-ts verify examples/shipping.md --id pending --concept FreeShipping
```

- Use Markdown, JSON-LD or an `onto-schema/1` draft as the definition. A file name of `-` reads stdin.
- `test` runs every json block containing `individuals` in its own world. A separate JSON file can contain one case or an array. Each case needs at least one `expected` entry. Expectations are excluded from reasoning.
- Commands operating on a single world use a separate facts JSON file or the first embedded test block. `diff` previews the given facts or the first document's embedded facts under both schemas. Without facts it compares definitions alone.
- `types`, and `generate` without `-o`, print TypeScript. `editor` prints its local URL. All other commands print JSON. Exit status 0 means success, 1 indicates failed checks, validation errors or inconsistency, and 2 indicates a usage, input or execution error. Lint warnings alone succeed.

## Use a rule in an app as a typed function

`generate` turns one ontology file into a TypeScript module with the definition, the input type and one function. The app needs `npm install onto-ts-core` and no knowledge of ontologies.

```bash
npx onto-ts generate examples/shipping.md -o src/rules/shipping.ts
npx onto-ts generate examples/shipping.md -o src/rules/shipping.ts --check   # in CI
```

```ts
import { checkFreeShipping } from "./rules/shipping.ts";

const result = checkFreeShipping({ total: 4200 });
switch (result.status) {
  case "entailed": applyFreeShipping(); break;
  case "refuted": chargeShipping(); break;
  case "unknown": askFor(result.missing); break; // e.g. ["total"]
  case "invalid":
  case "inconsistent": throw new Error(result.explanation);
}
```

- Every result has `status`, `explanation`, `missing` and `citations`. Bad input returns `invalid` with `issues`, and contradictions return `inconsistent`. Neither throws. `missing` can be empty for `unknown` when no input settles the result.
- `FreeShipping` becomes `checkFreeShipping`, and its closest parent without rules (`Order`) becomes the type of the input. Use `--function`, `--concept` and `--subject` to choose others. `--concept` is required when several concepts have rules.
- The tests in the file, or in a separate `[tests]` file, run first. Nothing is written if one fails. `shipping.test.ts` repeats them with `node:test` and **the original expectations**. A test that needs facts outside the function is written as skipped and listed under `skipped`. Use `--no-tests` to leave the test file out.
- Choose a `.ts` or `.mts` output file. Generation creates missing directories and preserves files without the generated header.
- `--check` writes nothing and exits with 1 when the files differ from the source. It also detects an obsolete generated test file when the last test for the judgement disappears. Regenerating removes that file and lists it under `removed`. Use `--no-tests` to leave test files out of both checks and updates.
- The judgement needs rules. The subject cannot already imply the judgement or require a named individual from a `oneOf` enumeration. Use `worldFromFacts()` when identity matters.
- Inputs are flat. Rules about related objects, such as order lines, are rejected. Use `schema.form()` for them. Decision tables are not included either, and a warning says so.
- A list of references or vocabulary terms has an extra `"@closed/<name>"` input. Set it to `true` only when the list is complete. `"@type/<name>"` asks whether the input belongs to another concept.
- The test file imports the module with its `.ts` extension, which Node.js 22.18 or later runs directly. To type-check it with `tsc`, enable `allowImportingTsExtensions`.
- From TypeScript, use `generateModule(schema, { tests, source })`. `createChecker(definition, { concept, subject })` returns the same function without generating code.

## Export an offline decision form

```bash
npx onto-ts generate examples/shipping.md -o shipping.html
npx onto-ts generate examples/order-lines.md --concept Pair -o pair.html
npx onto-ts generate examples/purchase-policy.md --table examples/purchase-table.json -o purchase.html
```

Open `pair.html`, enter a quantity, choose **+ Add row**, then enter another quantity. Confirm the list is complete only when every line is present. The result can now confirm exactly two lines. Empty rows do not count. Flat forms show answered fields and the inputs still needed. Choose **Show all fields** to see other inputs.

Open `purchase.html` and set `special` to Yes. The higher-priority `personal` field still needs an answer. No selects `Special` with outcome `manager`. Yes selects the exclusion row `Personal`. The page also distinguishes conflicting outcomes at the highest priority from a gap where no row matches.

- The page uses an embedded Markdown decision table by default. For a separate table use `--table` or pass the parsed object to `generateHTML(schema, { table })`. The table supplies its own `subject`. With `--no-diagram` the grid stays hidden and priorities and exclusions still apply.
- Use `--concept` for an individual judgement and `--subject` to specify its input type. Choose either `--concept` or `--table`.
- Set `--title`, `--description` and `--theme "#11685e"` to customize the page. Use `--no-explanation`, `--no-citations`, `--no-diagram` and `--no-print` to hide reasoning and suggestions, sources, the diagram or the print button.
- Failing tests block export. Add `--check` with the same options to compare the page without writing. Differences exit with code 1.

```ts
import { generateHTML } from "onto-ts-core";

const html = generateHTML(schema, {
  concept: "FreeShipping", subject: "Order", title: "Free shipping",
  description: "Enter your order total.", theme: "#11685e",
  explanation: true, citations: true, diagram: true, print: true,
});
```

Pass optional `tests` to check expectations before export. The file includes the engine, all definitions and sources, even when hidden. Test inputs and expectations stay out of the HTML. Answers stay in the browser. Following a source link opens an external site. Recheck decisions on a trusted server before approving requests or processing payments.

### Check several decisions with the same answers

For options that can hold together, choose **Web page → Decision → Multiple decisions** in Studio and select at least two. On the CLI, repeat `--concept`. The following example uses sample data.

```sh
npx onto-ts generate test/fixtures/shori-kubun.json --subject Asset \
  --concept ShogakuAsset --concept IkkatsuOption --concept ChushoTokureiOption \
  --rule-version "Demo 1.0" --revision-date 2026-12-01 -o pc.html
```

Each decision has its own status, explanation and missing fields. Use a decision table separately for priority-based outcomes. If automatic selection is ambiguous, specify a shared `--subject`.

HTML pages and Web Components show the rule version and revision date near the title. The version defaults to the schema's `version` or a short ID derived from the definition and table. Omit an unknown revision date to show the export date instead. Only the automatic export date is ignored by `--check`. Distributed copies do not update themselves or check for newer rules.

Both `generateHTML` and `generateWebComponent` accept `concepts: ["IkkatsuOption", "ChushoTokureiOption"]`, `ruleVersion` and `revisionDate`. For multiple decisions, the component emits `detail.status === "multiple"` and a `detail.results` array with `concept`, `label`, `status` and `missing` per judgement. Input errors and contradictions still return top-level `invalid` and `inconsistent` statuses.

## Embed a Web Component

In Studio, open **Web page → Export format → Web Component (.js)**, choose a tag name and select **Download JS**. You can also generate the script from the CLI.

```bash
npx onto-ts generate examples/shipping.md -o shipping.js --element onto-shipping
npx onto-ts generate examples/purchase-policy.md --table examples/purchase-table.json -o purchase.js --element onto-purchase
```

```html
<script src="./shipping.js"></script>
<onto-shipping></onto-shipping>
<script>
  const shipping = document.querySelector("onto-shipping");
  shipping.addEventListener("decision", ({ detail }) => {
    console.log(detail.status, detail.outcome, detail.missing);
  });
  shipping.value = { total: 5000 };
</script>
```

Load each script once and repeat the tag wherever needed. Use different names for different definitions. Each form runs in a separate shadow root and has its own answers and reset control. Embed it on a trusted page because the host can read answers. The script includes all definitions and sources.

- Read or replace all answers with `.value`. Omitted and null fields are unanswered. Assigning unknown keys or mistyped values throws and preserves the previous answers. Reading leaves out fields whose current input is invalid. Call `.reset()` to clear answers and additional rows.
- A bubbling `decision` event fires on connection, input, assignment and reset. Its `detail` has type `DecisionDetail`. Concept statuses are `entailed`, `refuted` and `unknown`. Table statuses are `decided`, `unknown`, `notApplicable`, `conflict` and `noMatch`. Both support `invalid` and `inconsistent`.
- `missing` lists unanswered field keys. `outcome` is the decided table result or `null`. The arrays `selected`, `pending` and `conflict` contain selected, pending and conflicting row IDs.
- In Core, `generateWebComponent(schema, { element: "onto-shipping" })` returns a script string. The table options and CLI `--check` work as for HTML.

## Input fields and proposed changes

Use the schema and world from the shipping example.

```ts
import { factsJSONSchema } from "onto-ts";

const form = factsJSONSchema(schema, { concept: "Order" });
const before = world.reason();
const questions = before.missingFacts("pending", "FreeShipping", { recursive: true, lang: "ja" });
const report = before.counterfactuals("order", "FreeShipping", { target: "entailed" });
console.log(report.candidates[0]?.changes);
// [{ individual: "order", property: "total", current: 4200, suggested: 5000, difference: 800 }]

world.get("order").set("total", 5000);
const after = world.reason({ previous: before });
console.log(before.diff(after).explain({ lang: "ja" }));
```

`factsJSONSchema(schema)` returns JSON Schema 2020-12 for `worldFromFacts`, including labels, vocabulary choices, arrays, negative assertions, closure and identity pairs. `concept` limits the properties on every record to those of the selected concept and its ancestors. Omit it for mixed records. Unknown fields may be left out. Run `evaluateFacts` to check consistency.

With `recursive: true`, `missingFacts`, `report` and `evaluateFacts` follow registered references. A missing employee count on an asset owner might yield `individual: "me"` and `path: ["owner", "employees"]`. Alternative witnesses appear under `choice.options`. The traversal detects cycles. Recursive mode defaults to `maxDepth: 8` and accepts depths from 1 to 64. Treat these suggestions as questions. An unknown classification may also reflect a limit of the inference rules.

`counterfactuals` tests single-valued assignments on copies and returns combinations that reach the requested `target` (default `entailed`, also `refuted`). It tries integer and date boundaries, booleans, `hasValue`, vocabulary terms and known reference targets. Supply extra values with `inputs: [{ individual, property, suggested }]`. The numeric `difference` is in integer units or days. The search does not replace arrays or create individuals. Defaults are `maxChanges: 2`, `maxTrials: 100` and `limit: 10`. `truncated` signals a trial or result limit. An empty list cannot establish impossibility.

## Incremental reasoning and impact

Pass a snapshot of the same schema to `world.reason({ previous })`. The engine follows old and new edges, negative assertions and differences, and reuses unaffected types and proofs. It checks relations and consistency globally. Keys, identity, fixed object references or changed source registrations can trigger full reasoning. Inspect `incremental` and `recomputedIds` to see which individuals were reclassified.

`before.diff(after).get(id)` provides `changedProperties`, `changedInferredProperties`, `changedFactSources`, `changedTypeSources`, `changedMethodSources`, `addedMethods`, `removedMethods` and `changedMethodOwners`. For a migration use `schema.diff(next).preview(before).diff`.

With `world.repairs({ baseline: before })`, candidates report `affectedIds` and gains and losses of types and methods. `protectSources` covers sources of list closure. `repairsFor` accepts a `retract` allowlist. Use `retract: []` to permit additions only. `diagnostics.inferenceCounts` counts full, incremental and failed trials.

## Independent HermiT checks

```ts
import { verifyUnknown } from "onto-ts/hermit";

const verdict = verifyUnknown(snapshot, "pending", "FreeShipping");
// "both_possible" | "entailed" | "refuted" | "inconsistent"
```

The Node-only verifier runs synchronously. Put `java` and `mvn` on PATH. Maven downloads dependencies on first use. Normal reasoning runs without Java. `verifyUnknown` accepts undecided queries. Use `checkWithHermit([{ world, individual, concept }])` for batches including known results.

The verifier exports OWL definitions, explicit facts and closures, then checks both membership hypotheses. `both_possible` means both remain consistent. `entailed` or `refuted` gives the OWL conclusion. `inconsistent` means the ontology itself is inconsistent. The verifier rejects schemas containing date or SKOS vocabulary properties. Execution failures throw.

For development, generate cases with a reproducible seed. On mismatch `--shrink` reduces facts and expressions while preserving the disagreement and prints replayable JSON to stdout.

```bash
npm run test:hermit
npm run test:hermit:generated -- --seed 1729 --count 64
npm run test:hermit:generated -- --unions --seed 1 --count 200
npm run test:hermit:generated -- --seed 1775 --count 1 --shrink
npm run test:hermit:generated -- --replay case.json
```

## Editor and test suites

Run `npm run editor` from a checkout to build and start the loopback server. Open the printed URL. The interface defaults to English and can be switched to Japanese from the **EN / 日本語** toggle in the header (or `?lang=ja`). The shipping example opens in **Diagram**. Click **Order total ≥ 5000**, change the lower bound to 4000 and click **Apply**. The 4,200 order now fails its check. Select the undecided row to try a value without changing the test.

![onto-ts Studio diagram view](../images/studio-diagram.png)

- Expand a concept to see definitions, necessary conditions, disjoint classes and properties. Follow arrows to referenced concepts. Use the filter to return to the full diagram.
- The pencil beside a concept edits its label and notes. Use **+ Add** to add conditions or properties. Click a branch to edit comparisons, values or references. Editing a shared property affects every concept that uses it. Removing a property branch only detaches it from that concept.
- Applying a change validates the schema, updates the definition JSON and runs the tests. Diagram undo and redo keep up to 50 edits. Opening another file or changing the definition JSON directly resets this history.

### Test data

The **Test data** tab groups types, inputs, expectations and actual outcomes by individual. Cards distinguish zero, false and missing values. **Mismatch** marks a mismatch. Select a comparison for its explanation, or select a result to jump to the corresponding case and individual.

![onto-ts Studio test data view](../images/studio-tests.png)

- Click **Edit** to edit types, values or expectations and **Apply** to apply. Set the total on `pending` to 5000 to see the actual result change to entailed. Its expectation stays unknown until explicitly edited. Review expectations against the specification.
- **+ Add individual** adds an individual to the current case. **+ Case** starts an independent case. Use the copy button to compare variants. The arrows at the bottom undo and redo card edits.
- Switch to **JSON** for text editing and **Cards** for cards. Use JSON to edit negative assertions, closure, identity pairs and source references. Replacing a value or removing an asserted type in a card detaches citations for that fact.

### Opening and saving files

The editor opens Markdown, JSON-LD and draft JSON locally in the browser. Writing to disk is always manual.

- Use the save icon beside a file to update it in its original format. Ctrl+S (⌘S on Mac) saves the active file. The browser may request write access. Choose a destination for the sample or a new document. Browsers without direct file access download a copy.
- Use **▾** next to the save icon to save a copy. Markdown includes tests and retains prose, frontmatter and unrelated examples. Turtle and JSON-LD include rules only. Turtle is export only and cannot be opened in Studio. A module that requires other files for validation can be saved as JSON.
- If Studio detects an external edit, it stops the overwrite. Save a separate copy, then add the original to a new project. After restoring a previous version from **History**, use the save icon to write it back. Recovery includes revision history.

### Projects and drafts

The first visit opens the **default** project with one file, `shipping.md`. Later visits resume your last project.

Choose **Hide files** above the file tree to close it, and **Show files** on the bar left in its place to bring it back. **Collapse all folders** and **Expand all folders** apply to every folder. An orange dot marks unsaved files, their tabs and their parent folders.

The save icon beside a file saves it without switching tabs. **Save all** writes only modified files. Files with a save location update in place. For a batch with unbound files, choose a folder to write those files with their relative paths intact. Name conflicts, external edits and invalid input leave the affected files marked as unsaved.

Choose a format from **▾** beside **Save all** to export copies of every file, modified or not, with their relative paths intact. Saving a copy leaves the original marked as modified.

Choose **Switch project → + New project** at the top of the file tree, enter a name and select **Create**. The empty project survives a reload even before you add files.

Use **Switch project** to resume, rename or delete individual projects from browser storage.

**Add files** and **Add folder** add rules to the current project and skip existing paths. No files are sent to the server when adding them. On supported browsers, the save icon writes to the original file. Other browsers read a copy and download it on save.

Return to the same hostname and port in the same browser to recover the last file or folder from IndexedDB. Studio restores rules, tests, unsaved JSON (including incomplete input), open tabs, the active document and view, and revision history. Finish changes in diagram and form editors before leaving.

- Drafts save automatically. A status appears above the title only when recovery is off or cannot save. Open the settings from **Switch project → Recovery settings**. Recovery does not reread the disk. Save a separate copy of any drafts before adding the folder to a new project to pick up external edits. Supported browsers can retain file handles and may request write access again.
- When another browser tab updates the saved workspace, the older tab pauses recovery. Click the status above the title to choose which work to keep. Recovery never enables AI folder access or MCP sharing.
- Choose **Disable recovery and delete all projects** in **Recovery settings** to remove the local workspace copy. Original files, chat history and Knowledge remain intact. Clearing site data removes local recovery data. Use the save icon for changes that should persist on disk.

### Working with folders

1. Use **Add folder** to select a directory such as `examples`. Studio reads local Markdown, JSON-LD, draft JSON and text rule files recursively. It skips dotfiles, hidden directories, `node_modules` and unrelated documents.
2. Open a file from the tree. Each tab keeps its own edits and **History**, even if you close it and reopen the file in the tree. A dot marks changes pending in the original file. Ctrl+S saves the active file. To keep rules apart, create a project with **+ New project** before adding them.
3. **Validate folder** checks current edits, tests and duplicate names in each namespace. Declare dependencies with the CLI `compose` manifest fields `entry`, `modules`, `path` and `requires`. Only relative paths within the folder resolve. Inspect load order, missing dependencies, cycles and version mismatches. Successful compositions can be downloaded as JSON.
4. Grant folder access in the assistant panel to let AI tools consult relative paths, valid definitions, test results and linked schemas. Proposals apply to the active file. Switching files starts a new chat. Earlier conversations remain in **AI → History**.
5. Select files in **MCP** independently of AI folder access. Test data needs separate permission. Clients can query all selected files in one call. To target one file, call `list_workspace_files`, then pass an exact `filePath` to `get_current_schema`, `describe_ontology` or `classify_with_ontology`.

### AI assistant

![onto-ts Studio AI assistant proposing a rule change](../images/studio-ai.png)

Use **Plugins** to toggle AI and the MCP server independently. The browser remembers your switches. Open **AI → Models**, pick a provider, click **Fetch models** or enter an ID, then click **Add and select**. Switch between models at the bottom of the panel. For text APIs, choose a model supporting Chat Completions tool calls.

Profiles and keys entered here live in server memory, shared between tabs using this Studio instance, until removed or the server stops. Alternatively, configure models at startup using these environment variables. Separate multiple model IDs with commas.

| Model name | API key |
| --- | --- |
| `ONTO_TS_AI_OPENAI_MODEL` | `OPENAI_API_KEY` |
| `ONTO_TS_AI_GEMINI_MODEL` | `GEMINI_API_KEY` |
| `ONTO_TS_AI_ANTHROPIC_MODEL` | `ANTHROPIC_API_KEY` |
| `ONTO_TS_AI_OLLAMA_MODEL` | — |
| `ONTO_TS_AI_LM_STUDIO_MODEL` | — |
| `ONTO_TS_AI_OPENROUTER_MODEL` | `OPENROUTER_API_KEY` |
| `ONTO_TS_AI_OPENCODE_GO_MODEL` | `OPENCODE_GO_API_KEY` |
| `ONTO_TS_AI_CODEX_MODEL` / `ONTO_TS_AI_CLAUDE_MODEL` | CLI |
| `ONTO_TS_AI_GEMINI_LIVE_MODEL` | `GEMINI_API_KEY` |
| `ONTO_TS_AI_OPENAI_REALTIME_MODEL` | `OPENAI_API_KEY` |
| `ONTO_TS_AI_MODEL` + `ONTO_TS_AI_BASE_URL` | `ONTO_TS_AI_API_KEY` (optional) |

Ollama uses `http://127.0.0.1:11434/v1`. For a custom provider, set an HTTPS or loopback HTTP base URL such as `http://127.0.0.1:8080/v1`. Studio appends `/chat/completions`. Keys stay on the Node.js server.

```powershell
$env:ONTO_TS_AI_OLLAMA_MODEL = "llama3.2"
npx onto-ts editor
```

- **Send** shares up to eight earlier exchanges and requested tool results with the displayed provider. These can include the full definition, individual values and citations. Replies appear as they arrive. Studio formats Markdown headings, lists, tables and code when each reply finishes.
- **AI → History** lists completed exchanges and Live transcripts saved automatically in IndexedDB for this browser, hostname and port. Any information in your messages and replies remains in history. Audio, connection keys, tool results and proposal controls are excluded.
- **+ New**, switching files or models, and reloading start a fresh conversation. Reopen a chat with the same file name (including the root folder and relative path in folder mode), provider endpoint, model and folder access to continue it. Other chats and Live transcripts open for reading only. Use the trash icon and confirm to delete a conversation from this browser.
- Ask “Explain the selected decision” or “Find gaps in test coverage.” Expand a tool name to inspect its result.
- Request rule edits and new tests separately. Review the diff and test results before clicking **Apply**. Existing expectations stay fixed. After manual edits, ask for a fresh proposal. Undo rule changes in the diagram and test additions in the test cards. Save your work before opening a new draft.

### Attachments, web search and resources

Enter your question in **AI → Chat**. Selected material, attachments and tool results go to the answering model.

- Choose **+ Attach**, drop files on the prompt or paste them. Each question can include up to six files and 6 MB total. Studio extracts up to 120,000 characters per UTF-8 text file or searchable PDF in the browser. Scanned PDFs require separate OCR. PNG, JPEG, WebP and GIF need an image-capable model. Claude CLI accepts text and PDFs.
- Enable **Web search** for one question. For supported OpenAI, Gemini, Anthropic and OpenRouter models, Studio sends the question to search and includes the cited findings in the chat request. If search returns no sources, retry with search off. Codex CLI and Claude CLI choose their own queries and citations. Consider sensitive content and extra fees. Availability also depends on the account, model and CLI version.
- Use **Resources → Knowledge** to import files or folders. The browser selects up to eight passages from checked files using query terms and opening passages. Attach a short file directly when the entire text matters.
- Under **Resources → Skill**, select the bundled `onto-ts` skill or import Markdown files or folders containing `SKILL.md`. The model receives the selected instructions. Studio does not execute skill scripts or resolve references automatically. Add needed references under Knowledge.
- Knowledge and Skills use IndexedDB in this browser. Import up to 100 files and 24 MB at a time. Direct file imports are selected immediately. Choose items after a folder import. Click × to deselect an item or the trash icon to delete it. History retains resource names and conversation text. Select resources and attachments again when reopening a saved chat.
- Under **Resources → MCP**, enter a trusted Streamable HTTP URL and optional bearer token. Use HTTPS or loopback HTTP. Select the tools the model may see. The model receives tool descriptions and input schemas. Studio keeps endpoint credentials out of the catalog. Review the destination and arguments for each proposed call and click **Run tool** or **Decline**. Idle connections expire after 30 minutes.

### Codex CLI and Claude CLI

Install and sign in to the CLI, select it under **AI → Models** and click **Verify CLI** to check its version. Use `default` for the CLI's default model. Select reasoning effort in the assistant. Set `ONTO_TS_CODEX_PATH` or `ONTO_TS_CLAUDE_PATH` before startup to specify an executable or Node.js script if automatic detection fails.

Studio runs the CLI in a temporary directory, sends the conversation and tool results over stdin and handles structured requests for Studio tools. Codex runs read-only with shell tools disabled. Claude runs in restricted mode. Built-in web search requires explicit selection. The CLI's service terms and costs apply.

### Voice

**AI → Live → Models** offers only Gemini Live and OpenAI Realtime. **AI → Chat → Models** excludes both. Switching tabs preserves the chat model and draft. Attachments, web search and resources are available in Chat.

The voice picker offers `gemini-live-1`, `gpt-realtime-2.1` and `gpt-realtime-2.1-mini`. Spoken replies follow the Studio language. OpenAI Realtime updates the language during a call. Changing the language ends a Gemini Live call. Select **Start Live** again to use the new language.

Add a Gemini Live model supporting BidiGenerateContent or an OpenAI Realtime voice model. Select a voice and click **Start Live**. Allow microphone access to send audio and tool results to the selected provider. Transcripts appear in the panel. Use **Mute** to pause input and **End** or close the panel to disconnect. Gemini uses WebSocket with an ephemeral token. OpenAI uses WebRTC with a server-side SDP exchange. Voice proposals still require **Apply**.

### MCP server

1. Enable the MCP server in **Plugins**. In **MCP**, select files. Use **Add files** to include other rules without replacing the current document. Choose **Start sharing** to publish a snapshot on the loopback address.
2. Add the displayed Streamable HTTP URL to a trusted client on the same computer. Keep it private. Any local app with this URL can read the shared snapshot.
3. Clients can call `describe_ontology`, `get_current_schema`, `classify_with_ontology` and `validate_ontology`. Selecting **Include test data** also enables `run_tests` and `analyze_coverage`. The server exposes no editing tools.
4. Editing or switching files within a folder keeps the published snapshot unchanged. **Update snapshot** replaces the data for everyone with the same URL. Choose **Stop sharing** to revoke it before sharing with a different audience. Closing the browser tab or switching projects ends sharing. The snapshot expires after five minutes without renewal.

Selecting one file uses that file. Selecting several automatically runs the request on all of them when the client omits `filePath`.

In all-files mode, `list_workspace_files` returns `active: null`. Schema reads, descriptions, classifications, tests and coverage return a `results` array with `filePath`, `result` and `isError` for each file. Classification applies the same input to each file independently. An input error in one file leaves other results available. Names are local to each file. For reasoning across linked definitions, select a manifest to share its combined schema including the listed dependencies. `validate_ontology` checks only the supplied draft.

### History

Choose two revisions in **History**. **Diagram** compares the trees for edited concepts and tests. Red highlights removals and previous values, green highlights additions and new values. Use **Changes only** to hide unchanged branches. Check the pass counts and the cases whose verdicts or evidence changed. Switch to **Text** for the exact paths and values.

**Restore this revision** restores the selected rules and tests and records the restoration. Studio keeps the opening version and latest 30 revisions of each file. Modules that only validate after linking can be edited and saved as individual JSON files. Save any revisions you need before opening a new folder or single file.

### Using the shared tools in an app

Here `markdown` contains the [shipping example](../examples/shipping.md). Offer `tools` to the model, then pass the requested name and parsed arguments to `runOntologyTool`. Your app handles all model requests.

```ts
import { ONTOLOGY_TOOLS, runOntologyTool } from "onto-ts/ai";
import { validateOntology } from "onto-ts";

const checked = validateOntology(markdown);
if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
const tools = ONTOLOGY_TOOLS.map(tool => ({ type: "function", function: tool }));
const result = await runOntologyTool("classify_with_ontology", {
  facts: JSON.stringify({ individuals: { order: { types: ["Order"], values: { total: 4200 } } } }),
  concepts: ["FreeShipping"],
}, { schema: checked.schema, lang: "en" });
```

`describe_ontology` returns concepts and typed properties. `classify_with_ontology` returns verdicts and missing facts. `validate_ontology` accepts an `ontology` string and optional test `facts`. Check schema validity and test outcomes separately before saving the returned Markdown. For multiple documents, use `loadSelectedFile` to resolve only explicitly selected IDs. For OKF, provide `activeBundleIds` and `loadOntology`. Never treat a model-supplied ID as a file path.

### Generating tests and measuring coverage

- `evaluateOntologySuite(schema, markdown, { coverage: true })` attaches a case number to each check and error. Coverage counts explicitly checked concepts and their top-level requirements established or refuted by the inputs. Inspect `untested` and `ruleOutcomes` to find gaps.
- `generateBoundaryTests(schema, { concept: "FreeShipping" })` proposes values immediately before, on and after integer and date bounds. For shipping these are 4999, 5000 and 5001. Review the generated expectations against your specification. They reflect current behavior. Supply `facts` and `individual` for other required inputs. Inconsistent variants are skipped.
- `generateTypes(schema)` returns standalone TypeScript code for `Facts`, `IndividualFacts`, `Values`, `OntologyTest` and related types. Scope fields with `--concept` or `{ concept }`. Validate integers and calendar dates at runtime.

## Input sources, questions and audits

Use the shipping definition as `schema`.

```ts
import { answerQuestion, replayAudit, worldFromFacts } from "onto-ts";

const facts = {
  sources: { receipt: { name: "Receipt 123" } },
  individuals: {
    exact: { types: ["Order"], values: { total: 5000 }, valueSources: { total: ["receipt"] } },
    pending: { types: ["Order"] }
  }
};
const snap = worldFromFacts(schema, facts).reason();
const opts = { concepts: ["FreeShipping"], lang: "ja" };
const q = snap.nextQuestion("pending", opts);
if (q) {
  const answered = answerQuestion(snap, q, 5000, "receipt");
  console.log(answered.status("pending", "FreeShipping")); // entailed
  console.log(answered.nextQuestion("pending", opts)); // null
}
const record = snap.audit({ ...opts, at: "2026-03-01", individuals: ["exact"] });
console.log(record.reports[0]?.concepts[0]?.factSources);
console.log(replayAudit(schema, record).matched); // true
```

Register IDs under `sources`. Reference them with `typeSources`, `notTypeSources`, `valueSources`, `notValueSources` and `closedSources`. References on a field apply to all its values. Use the Record API for individual values. Reports show input sources in `factSources` and rule sources in `citations`.

`snap.questions(id, opts)` prioritizes inputs shared by multiple undecided goals and follows registered references. Inspect `rules` for thresholds and use `skip: [q]` to defer a question. `nextQuestion` returns `null` when there are no further suggestions. Some unknowns reflect limits of inference and can remain unresolved.

Audit records include the entire input world and sources even when you restrict the reports. Consider this before storing or sharing them. `replayAudit` checks outcomes, evidence trees and rule and fact citations with the original schema fingerprint. Even a source title change makes `matched` false. It does not authenticate the document.

## Effective dates

Use revisions with the same namespace. Each period includes its start and excludes its end. Without `validUntil`, a revision applies until the next one. Periods cannot overlap. Dates outside all periods throw. Date-only inputs use UTC. Date-time strings need `Z` or an offset.

```ts
import { schemaTimeline } from "onto-ts";

const revisions = schemaTimeline()
  .register(schema2025, { validFrom: "2025-01-01" })
  .register(schema2026, { validFrom: "2026-01-01" });
const result = revisions.evaluate(facts, { at: "2025-06-01" });
const review = revisions.diff(facts, { from: "2025-12-31", to: "2026-01-01" });
if (review.success) console.log(review.diff?.changedDecisionIds);
else console.log(review.issues, review.conflicts);
```

`changedDecisionIds` lists individuals whose classification changed for a shared concept. `changedIds` includes changes to evidence as well. Use `schemaAt(at)` to retrieve a definition or `audit(facts, { at })` to record decisions for that revision.

## Aggregates

Here `items` links to order lines with a single integer `price` each. Aggregates are application checks and leave OWL classifications untouched.

```ts
const result = snapshot.aggregate("cart", {
  via: "items", property: "price", op: "sum", range: { gte: 5000 }
});
console.log(result.status, result.value, result.inputs, result.missing);
```

Choose `sum`, `average`, `min` or `max`. Omit `via` for direct values. Each known identity is counted once. Values are distinct within an individual, so represent repeated charges as separate lines. Close a complete list with `closed: ["items"]` and use single-valued prices. Use `complete: true` only when all lists and multi-valued fields are exhaustive. Missing prices still yield `unknown`. A closed empty list sums to zero. Other operations on it are undecided.

## Decision forms and input mapping in 1.0

Open the [purchase example](../examples/purchase.md) in Studio. The fictional policy requires a purchase below 30,000 and confirmation that it is within budget. Click **Try form**, enter 29800, and choose **Evaluate**. The decision stays unknown until you answer the budget question. A total of 30000 rules out simplified approval regardless of budget. **Show all fields** reveals hidden inputs.

![onto-ts Studio decision form](../images/studio-form.png)

Expand the result for its explanation. **Save answers** downloads the session, including undone answers. Use **Resume** with the same definition. **Add as test** saves a separate case in the editor. Check its expectation against the requirements before saving as Markdown.

```ts
import { readFileSync } from "node:fs";
import { validateOntology } from "onto-ts";

const note = readFileSync("examples/purchase.md", "utf8");
const validated = validateOntology(note);
if (!validated.ok) throw new Error(JSON.stringify(validated.issues));
const { schema } = validated;
const form = schema.form("PurchaseRequest", { lang: "en" });
const mapping = schema.mapping("PurchaseRequest", {
  amount: "transaction.amount", within_budget: { path: "approval.budget", optional: true }
});
const input = { transaction: { amount: 29800 } };
const session = form.session(mapping.answers(input));
console.log(session.result.missing); // ["within_budget"]
session.answer("within_budget", true);
const saved = JSON.stringify(session);
const reopened = form.resume(JSON.parse(saved));
console.log(reopened.result.concepts[0]?.status); // entailed
reopened.undo();
reopened.redo();
```

- `schema.formSubjects()` lists candidate subjects. A form provides `fields`, related `groups`, and `judgements`. Selecting a parent targets its defined descendants. Selecting a standalone definition leaves its conclusion unasserted.
- `form.evaluate(answers)` returns a report with explanations and citations, plus `facts`, `questions`, `visible` (answered or currently needed fields), and `missing` (field keys). Use `/` for nested links and `[1]`, `[2]` for subsequent rows. When deciding `FastTrack` directly, answer the parent membership key `@type/PurchaseRequest` in `missing` with a boolean.
- Mappings follow dot-separated own data properties. They never evaluate code or convert strings to numbers. A missing path throws unless explicitly optional, as in `{ path: "approval.budget", optional: true }`. Null is unanswered. Zero and false are retained. Use `mapping.apply(data)` for facts and `mapping.evaluate(data)` for results. The default individual is `item`.
- Clear an answer with `session.answer(key, null)`. Use `replace` for a full set of answers and `seek` to move to a history index. A new answer after undo discards subsequent history. Resuming an `onto/session/1` document checks the schema fingerprint, subject, individual, judgements and stored answers.

## Combined cases and revision impact

```bash
npx onto-ts form examples/purchase.md --concept PurchaseRequest
npx onto-ts form examples/purchase.md input.json --map mapping.json --concept PurchaseRequest
npx onto-ts combinations examples/purchase.md --concept FastTrack --limit 128 > cases.json
npx onto-ts test examples/purchase.md cases.json --coverage
npx onto-ts compare examples/purchase.md revised.md cases.json --coverage
```

`generateCombinationTests(schema, options)` combines integer and date boundaries, booleans, exact values, vocabulary terms and missing inputs. The example has four amount choices and three budget choices, yielding 12 cases. Set `facts` to hold seed values fixed. Supply `values: { amount: [0, 29999, null] }` to override candidates, or `includeMissing: false` to omit automatic missing values. The default attempt limit is 256, or 128 for Studio's **+ Combinations** button. The result includes `tests`, `trials`, the number of inconsistent combinations `skipped`, and a `truncated` flag. The CLI writes the test array to stdout and reports skips or truncation on stderr. Review the generated expectations independently.

`coverage.conditions` counts conditions observed both true and false. `coverage.mcdc` reports unique-cause modified condition/decision coverage. Each witness pair must change the decision while flipping just one condition. Numbering starts at zero and follows the leaves of the equivalent definition through AND, OR and NOT. Named concepts and relation predicates count as single conditions. Rows with unknown conditions, unestablished parent membership or directly asserted conclusions cannot witness independence. `witnesses` lists case numbers and individual IDs. Coverage only describes the checks you ran.

`compareOntologySuites(before, after, cases)` evaluates fixed inputs and expectations on both revisions. It reports changes, new failures and fixes by case, individual and concept. Unavailable results are null with diagnostics in the corresponding suite's `errors`. Without a test file the CLI uses all tests from the old Markdown. It exits with code 1 for regressions or errors on either side. Studio compares the current tests under the original and edited rules.

For repeated checks, use `const run = createSuiteRunner(schema, { coverage: true })`, then `run(extractOntologyTests(note))` with serialized JSON blocks. The runner reuses up to 128 successfully evaluated blocks totalling at most 524,288 characters from its last run. It recomputes case numbers and coverage and reports the reuse count under `reused`.

## Calculations and sources

`snap.calculate(id, formulas)` evaluates named integer expressions without changing facts. Save the following as `formulas.json` and run `npx onto-ts calculate examples/purchase.md --id approved --formulas formulas.json` to get 14900 for each result.

```json
{
  "share": { "op": "divide", "left": { "field": "amount" }, "right": 2, "rounding": "floor" },
  "rest": { "op": "subtract", "left": { "field": "amount" }, "right": { "ref": "share" } }
}
```

`field` reads a single integer. `ref` reads another result. Binary operations are `add`, `subtract`, `multiply`, `min`, `max` and `divide`. Division requires `floor`, `ceil`, `trunc` or `nearest` (ties away from zero). Calculations use BigInt intermediates and return safe integers. Use `{ op: "daysBetween", start: "start", end: "end" }` for date differences and `{ op: "aggregate", via: "items", property: "price", method: "sum" }` for related amounts. Aggregates also support `min` and `max`.

`values` contains known results. Each entry in `results` has `value`, `sources`, and `missing`. Missing inputs yield a null result. Cycles, zero divisors, invalid types and unsafe results raise errors. `before.factDiff(after).citationChanges(id)` shows added and removed citations per fact. Omit the ID for all individuals. `sourceChanges` tracks edits to the source catalog.

## Local dependencies and compatibility

`composeOntologies(entry, modules)` accepts modules with a `definition` (Markdown, JSON-LD or draft JSON) and optional `requires` (module IDs mapped to exact versions or `*`). It returns the linked `schema`, `lint` and dependency-ordered `modules`. Shared dependencies load once. Use `onto-schema/1` fragments for references across files. Each Markdown or JSON-LD definition must be valid on its own. The linker rejects namespace mismatches, duplicate definitions, missing dependencies, version conflicts and cycles.

Run `npx onto-ts compose manifest.json > combined.json`. The CLI accepts paths relative to the manifest instead of inline definitions. The library does not fetch files or URLs.

```json
{
  "entry": "shop",
  "modules": {
    "base": { "path": "base.json" },
    "shop": { "path": "shop.json", "requires": { "base": "1" } }
  }
}
```

Version 1.0 preserves existing public entry points, stored world and diff formats and Markdown tests. Session data uses its own versioned format. Restore older worlds using the same schema they were saved with.

## Nested forms with repeated rows

Open [Order lines](../examples/order-lines.md) in Studio, try the form and enter a product price. Use **＋ lines** for a second item. Confirm that the list is complete to let the reasoner establish an exact count. **Show all fields** also exposes the closure control. With the same schema, use the following keys.

```ts
const order = schema.form("Order");
const result = order.evaluate({
  "lines/product/price": 99,
  "lines/quantity": 1,
  "lines[1]/product/price": 5000,
  "lines[1]/quantity": 2,
  "@closed/lines": true
});
```

Only populated rows create individuals. The form asserts that sibling rows are distinct using `different`. An exact count requires `@closed/lines` set to true. Use `form.layout(answers)` for expanded fields and groups. Expansion stops after eight levels or at a repeated relation, where an individual ID is accepted instead. Use `worldFromFacts` for graphs with shared individuals.

## Decision tables, exceptions and diagnostics

Open [the purchase policy](../examples/purchase-policy.md) in Studio, choose **Decision table** and load [the table](../examples/purchase-table.json) with **Open table**. The fictional policy excludes personal purchases, requires manager approval for special items and standard approval for new vendors, and permits simplified approval for purchases below 30,000 within budget. Standard approval is the fallback. For `specialItem`, the special-item row at priority 30 wins over the new-vendor row. For `pending`, the special-item answer is missing and the decision remains unknown.

![onto-ts Studio decision table](../images/studio-table.png)

- `subject` is the concept in scope. Each row's `id` names a new concept. Conditions in `when` are conjunctive. An empty object matches every subject. Use bounds such as `{"gte": 1000, "lt": 30000}` for integers and dates, or equality for any supported column including strings and booleans. Columns must be functional data properties.
- The highest `priority` wins. Use `outcome: null` for exclusions. Tied winners with different outcomes cause `conflict`. An unresolved higher priority gives `unknown`. If all rows are refuted the result is `noMatch`. Inspect `trace`, `selected` and `pending` for row decisions.
- **Export ontology** writes a Markdown file with OWL row predicates and an embedded `decision-table` block. Apply priority and exclusions after reasoning. For editing, keep the original schema and use **Save table JSON**. The CLI's `--compile` exports the augmented schema JSON.
- `diagnose()` combines representatives on either side of boundaries, both booleans, literal strings and an unmatched string. It finds duplicates, same-priority overlaps and conflicts, uncovered combinations and shadowed rows. It checks typed columns independently of other OWL constraints. After 4,096 combinations by default, a partial scan reports `truncated` and skips unreachable-row claims.

```bash
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json --id specialItem
npx onto-ts table examples/purchase-policy.md --table examples/purchase-table.json --compile > rules.json
npx onto-ts derive examples/purchase-policy.md --id approved --formulas examples/purchase-formulas.json --bind examples/purchase-bindings.json
npx onto-ts report examples/purchase-policy.md --id approved --table examples/purchase-table.json --formulas examples/purchase-formulas.json --bind examples/purchase-bindings.json --format html > decision.html
npx onto-ts ci examples/purchase-policy.md revised.md --strict-basis
```

```ts
import { readFileSync } from "node:fs";
import {
  compileDecisionTable, extractOntologyTests, renderDecisionReport,
  validateOntology, worldFromFacts,
} from "onto-ts";

const read = (path: string) => readFileSync("examples/" + path, "utf8");
const note = read("purchase-policy.md");
const validation = validateOntology(note);
if (!validation.ok) throw new Error(JSON.stringify(validation.issues));
const { schema } = validation;
const { expected, ...facts } = JSON.parse(extractOntologyTests(note)[0]!);
const policy = compileDecisionTable(schema, JSON.parse(read("purchase-table.json")));
const decision = policy.evaluate(facts, "specialItem");
console.log(decision.status, decision.outcome, decision.selected); // decided manager ["Special"]
console.log(policy.diagnose()); // { examined: 48, truncated: false, issues: [] }
const snap = worldFromFacts(schema, facts).reason();
const next = snap.derive("approved", JSON.parse(read("purchase-formulas.json")),
  JSON.parse(read("purchase-bindings.json")));
console.log(next.snapshot.status("approved", "LowNet")); // entailed
const markdown = renderDecisionReport(next.snapshot.report("approved"), {
  facts, calculations: next.calculations, applied: next.applied,
});
```

## Derived facts, reports and CI

`calculate` preserves the input facts and records the operation, arguments and result of each step in `steps`. Every operator validates its keys. Mixing `field` and `op` throws. Pass property-to-formula bindings such as `{ "net": "half" }` to `derive`. It copies known values and their sources into single integer fields on a separate world and reasons again. Half of 29,800 is 14,900, which establishes `LowNet`. Missing inputs go into `skipped`. Writing to known or closed properties throws.

`renderDecisionReport` and `report` default to Markdown. Use `format: "html"` for standalone HTML. Studio offers both formats in test results, forms and tables. The inputs section shows the selected record and its cited sources. Check for related IDs, supporting evidence and calculation values before sharing. Use `--all-facts` or `{ scope: "all" }` to include every input, identity pair and source in the block.

`compareOntologySuites` counts `basisChanges` separately from classification changes. An unavailable side increments `uncomparable` and counts as neither a regression nor a fix. Use `checkOntologyRevision(before, after, tests, { candidateTests, failOnBasisChange: true })` or `ci` to check for regressions on the original tests, unavailable checks, failing new tests, incompatible storage or tightened multiplicity, and lower coverage for concepts, rules, outcomes, conditions and MC/DC. Providing a third file to the CLI fixes the tests for both revisions. Otherwise the candidate Markdown supplies its own coverage tests. Use `--strict-basis` to fail on evidence-only changes. Failed checks exit with code 1 and invalid arguments with 2.

### Checking changes to a decision table

```bash
npx onto-ts ci before.md after.md --before-table old.json --after-table new.json
npx onto-ts compare before.md after.md --table common.json
npx onto-ts report examples/purchase-policy.md --id approved --format markdown
```

Both `ci` and `compare` read the `decision-table` block in Studio Markdown. Supply two files for separate tables or `--table` for a shared one. In TypeScript pass `beforeTable` and `afterTable` objects, or use the schemas returned by `compileDecisionTable` or `validateOntology`.

Each original block is replayed for every individual. Lowering the priority of `Special` from 30 to 15 changes `specialItem` from `manager` to `standard`. CI fails with `decision_change` even though the OWL checks still match. Inspect `comparison.decisions` for the count, original and new selected rows, outcomes and errors. A missing table on one side also fails. Removed vocabulary terms appear in `compatibility.removedTerms` even when no test uses them.

Form keys stay the same. To distinguish literal underscores from path separators, look up generated IDs using `key` and `individual` in `form.layout(answers).groups`. Avoid persisting generated IDs as external keys.
