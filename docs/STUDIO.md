# onto-ts Studio User Manual

**onto-ts Studio** (`onto-ts-studio`) is a local web editor for authoring, testing, and reviewing ontology rules without writing TypeScript.  
It runs locally on Node.js (`127.0.0.1`), keeps your files in your browser, and supports visual rule diagrams, test cards, decision forms, decision tables, folder workspaces, revision history, an optional AI assistant, and read-only MCP sharing.

---

## 1. Quick Start

Requires **Node.js 22.18.0 or later**.

```bash
# Run directly with npx
npx onto-ts-studio

# Specify a custom port
npx onto-ts-studio --port 4400

# Or via the onto-ts meta package / repository checkout
npx onto-ts editor
npm run editor
```

Open the printed loopback URL (for example `http://127.0.0.1:4317/`) in your browser.

- **Language switcher**: Studio defaults to English. Use the **EN / 日本語** toggle in the top bar (or append `?lang=ja` to the URL) to switch languages at any time.
- **Sample ontology**: The first visit opens the **default** project containing the free shipping example (`shipping.md`).

---

## 2. Screen Layout

![onto-ts Studio diagram view](images/studio-diagram.png)

Studio is organized into three panes plus a top header:

| Area | What you can do |
| --- | --- |
| **Header** | Switch language (**EN / 日本語**), enable/disable **Plugins** (AI & MCP), and open the **AI** or **MCP** drawers. |
| **Left sidebar (Files)** | Switch projects (**Switch project**), add local files or folders (**Add files** / **Add folder**), save individual files or **Save all**, and run **Validate folder**. Collapse with **Hide files**. |
| **Center pane (Editor)** | Switch between **Diagram**, **Rules JSON**, and **Test data**. Access per-file **History** above the pane. |
| **Right pane (Test results)** | View pass counts, **Rule coverage**, **Concept coverage**, **Condition coverage**, **MC/DC**, explanations, **Decision table**, **Try form**, **+ Add boundary tests**, **+ Combinations**, and **Save types .ts**. |

---

## 3. Editing Rules Visually (`Diagram` & `Rules JSON`)

1. In the **Diagram** tab, expand any concept to inspect its **Conditions** (equivalent definitions), **Required** (necessary conditions), **Disjoint** classes, and **Properties**.
2. Click a condition branch (e.g., `Order total ≥ 5000`) to edit thresholds, comparison operators, values, or target references, then click **Apply**.
3. Click the pencil icon beside a concept to edit its label and comment, or **+ Add** to add conditions and properties. Click **+ Concept** to create a new concept.
4. Click an individual under **One of** to change its ID or delete it, and **＋** to add one. A new ID also applies to conditions and test data that name the individual.
5. Follow arrow links to jump to referenced concepts; use the top concept dropdown to filter or return to **All concepts**. **← Back** returns to the view you were on before, keeping the same open cards and scroll position.
6. Use the undo/redo arrows in the toolbar (up to 50 diagram edits). Switching to **Rules JSON** lets you edit the raw schema directly and click **Format** to pretty-print it.
7. **Overview** shows how all the rules connect in one picture. Choose a test result to color the concepts it went through and see the values they used, so you can tell what decided it. Click a box to edit that concept.

![onto-ts Studio Overview dialog](images/studio-overview.png)

> **Tip**: Editing a shared property updates every concept that uses it. Removing a property branch only detaches it from that concept.

---

## 4. Test Data, Coverage & Generated Types

![onto-ts Studio test data view](images/studio-tests.png)

Open the **Test data** tab to manage test cases alongside your rules:

- **Cards vs. JSON**: Each individual is shown as a card displaying asserted types, input values (distinguishing `0`, `false`, and `Missing`), saved expectations, and actual outcomes. **Mismatch** highlights any discrepancy. Click **JSON** in the toolbar for raw JSON editing (needed for negative assertions, list closure, identity pairs, and fact source citations) and **Cards** to return.
- **Editing & managing cases**:
  - Click **Edit** on a card to change types, values, or expectations, then **Apply**. Listed individuals from enumerations (`oneOf`) can be picked from a list, and references to other individuals can be chosen from the case or entered as another ID.
  - Use **+ Add individual** to add another individual to the current case.
  - Use **+ Case** to create an independent world, or the copy button to duplicate a case before experimenting.
- **Test generators & exports** (bottom of **Test results**):
  - **+ Add boundary tests**: Generates cases immediately below, on, and above integer and date thresholds (e.g., `4999`, `5000`, `5001`).
  - **+ Combinations**: Generates combined boundary, boolean, vocabulary, and missing-value cases (up to 128 attempts) to exercise **Condition coverage** and **MC/DC**.
  - **Save types .ts**: Downloads standalone TypeScript type definitions for your ontology's facts and tests.

> **Important**: Generated tests use the current rules to fill in expectations. Always review them against your specification before saving.

---

## 5. Interactive Decision Form, Decision Table & Web Page Export

### Decision Form (`Try form`)

![onto-ts Studio decision form](images/studio-form.png)

Click **Try form** in the **Test results** toolbar to test rules interactively like an end-user form:

- Choose a **Subject** concept, enter only the facts you know, and click **Evaluate**. Unanswered fields stay `unknown`.
- Toggle **Show all fields** to reveal hidden fields (including list closure controls for nested repeated rows such as order lines).
- Expand a verdict row to inspect its explanation, or download **Report MD** / **Report HTML**.
- Use **Save answers** / **Resume** to save and reload `onto/session/1` JSON sessions (including undo/redo history), or click **Add as test** to turn the current scenario into a test case.

### Decision Table (`Decision table`)

![onto-ts Studio decision table](images/studio-table.png)

Click **Decision table** in the **Test results** toolbar to author prioritized policy rows and exclusions on top of functional data properties:

- Enter a **Rule ID**, **Priority** (higher numbers win), condition cells (`true`, `5000`, `>=5000 <8000`, or blank for any), **Exclude** (`outcome: null`), **Outcome**, and optional **Source IDs**. Conditions, rows, and sources of a table embedded in the document can also be edited directly, and edits persist across language switches and other changes.
- Select a test individual under **Test data** to see which row wins (highlighted in green) and inspect **Diagnostics** for overlaps, conflicts, gaps, or shadowed rows.
- Click **Open table** / **Save table JSON** to load or keep outcomes and priorities in JSON, **Export ontology** to save Markdown with OWL row predicates and an embedded `decision-table` block, or **Report MD** / **Report HTML** and **Web page** to export reports or interactive pages.

### Exporting Web Pages & Web Components (`Web page`)

![onto-ts Studio Web page export preview](images/studio-webpage.png)

Choose **Decision → Multiple decisions** to show two or more judgements with the same answers. Missing inputs appear by label. Both HTML and Web Components show the rule version and revision date near the title. Leave the revision date blank to display the export date.

Click **Web page** in **Test results** (or **Decision table → Web page**) to preview and export a standalone offline HTML page or an embeddable Web Component (`.js`):

- **Standalone HTML (`.html`)**: Pick the decision target, input type, page title, description, accent color, and visible sections (reasoning & suggestions, sources, rule diagram, Print / PDF). Try the interactive preview on the right, then click **Download HTML**. Failing tests block export. Preview answers are excluded, but the file includes all rules and sources — review them before sharing.
- **Exporting decision tables**: Use **Decision table → Web page** to export the table you are editing. If the Markdown contains an embedded decision table, **Web page** selects it by default (you can still switch to an individual concept). The exported page highlights selected rows, pending checks, and conflicts.

![Exported offline HTML decision table page](images/exported-table.png)

- **Web Component (`.js`)**: To embed a form or table in an existing site, choose **Export format → Web Component (.js)**, enter a custom element tag name (e.g., `onto-shipping`), and click **Download JS**. Place the script next to your HTML and paste the embed snippet (`<script>` and custom tag). The header, footer, and print button are omitted, and each instance exposes `.value`, `.reset()`, and a `decision` event.

---

## 6. Projects, Folders, Saving & Revision History

### Projects & Browser Recovery

- **Projects**: Choose **Switch project → + New project** to separate unrelated rule sets. Use **Switch project** to switch, rename, or delete projects stored in your browser.
- **Automatic draft recovery**: Studio automatically saves drafts, open tabs, and revision history in IndexedDB for the current hostname and port. Use **Switch project → Recovery settings** to disable or clear browser recovery data (original files on disk and chat history are left untouched).

### Files, Folders & Saving

- **Add files**: Load local Markdown (`.md`), JSON-LD (`.jsonld`), or `onto-schema/1` draft JSON (`.json`) into the current project.
- **Add folder**: Recursively loads rule files from a local directory into the file tree (skipping dotfiles and `node_modules`). Each tab keeps its own edits and revision history.
- Choose **▾ → Delete** beside a file and confirm to remove it, its unsaved changes and its revision history from the current project. Files on disk stay intact. Deleting the last file leaves the project available for new files.
- **Validate folder**: Checks all definitions, tests, duplicate names per namespace, and `compose` manifest dependencies (`entry`, `modules`, `path`, `requires`) across the folder.
- **Saving**: Writing to disk is always manual. An orange dot marks unsaved changes.
  - Click the save icon beside a file or press **Ctrl+S** (**⌘S** on Mac) to overwrite the original file on supported browsers (other browsers download a copy). If Studio detects an external edit on disk, it prevents accidental overwrite.
  - Click **Save all** to save all modified files at once.
  - Click **▾** beside a file or **Save all** to export copies as **Markdown** (rules + tests), **JSON-LD** (rules only), or **Turtle** (rules only; export-only).

### Revision History (`History`)

Click **History** above the editor pane to compare any two local revisions (up to the opening version + latest 30 revisions per file):

- **Diagram diff**: Shows added/updated branches in green and removed/previous values in red. Toggle **Changes only** to hide unchanged branches.
- **Text diff**: Shows exact JSON paths and values alongside test pass/verdict changes.
- **Restore this revision**: Restores the selected rules and tests and records the restoration as a new revision. Save afterward to write it to disk.

---

## 7. AI Assistant (`Plugins` → `AI`)

![onto-ts Studio AI assistant proposing a rule change](images/studio-ai.png)

Open **Plugins** in the top bar to enable or disable **AI assistant & Live** (and **MCP server**) independently. Studio works completely offline with both plugins disabled.

### Configuring Models

Open **AI → Models** (under **Chat** for text models, or **Live** for voice models), choose a provider, click **Fetch models** or enter a model ID, and click **Add and select**. Keys entered in the UI live only in the local Node.js server's memory until removed or the server stops.

You can also pre-configure models via environment variables before starting Studio:

| Provider | Model Environment Variable | API Key / Auth |
| --- | --- | --- |
| OpenAI | `ONTO_TS_AI_OPENAI_MODEL` | `OPENAI_API_KEY` |
| Gemini | `ONTO_TS_AI_GEMINI_MODEL` | `GEMINI_API_KEY` |
| Anthropic | `ONTO_TS_AI_ANTHROPIC_MODEL` | `ANTHROPIC_API_KEY` |
| Ollama (local) | `ONTO_TS_AI_OLLAMA_MODEL` | — (`http://127.0.0.1:11434/v1`) |
| LM Studio (local) | `ONTO_TS_AI_LM_STUDIO_MODEL` | — (`http://127.0.0.1:1234/v1`) |
| OpenRouter | `ONTO_TS_AI_OPENROUTER_MODEL` | `OPENROUTER_API_KEY` |
| OpenCode Go | `ONTO_TS_AI_OPENCODE_GO_MODEL` | `OPENCODE_GO_API_KEY` |
| Codex CLI / Claude CLI | `ONTO_TS_AI_CODEX_MODEL` / `ONTO_TS_AI_CLAUDE_MODEL` | Local CLI sign-in |
| Gemini Live (voice) | `ONTO_TS_AI_GEMINI_LIVE_MODEL` | `GEMINI_API_KEY` |
| OpenAI Realtime (voice) | `ONTO_TS_AI_OPENAI_REALTIME_MODEL` | `OPENAI_API_KEY` |
| OpenAI-compatible | `ONTO_TS_AI_MODEL` + `ONTO_TS_AI_BASE_URL` | `ONTO_TS_AI_API_KEY` (optional) |

### Chat, Proposals & Tools

- **Review before applying**: Ask for rule edits (e.g., *"Lower the free shipping threshold to 4,000."*), test additions, or explanations. Studio displays a proposal card with the exact rule diff, test pass/mismatch impact, and **Dismiss** / **Apply** buttons. Existing test expectations remain fixed until you edit them yourself.
- **Folder access**: Check **Allow AI to read folder rules and tests** only when you want the assistant to inspect other files in the open folder.
- **+ Attach**: Attach up to 6 files (6 MB total) — UTF-8 text, searchable PDFs, or images (on vision models).
- **Web search**: Opt-in per question on supported providers (OpenAI, Gemini, Anthropic, OpenRouter, Codex CLI, Claude CLI).
- **Resources**:
  - **Knowledge**: Import reference documents/folders into browser IndexedDB; Studio retrieves relevant passages automatically.
  - **Skill**: Enable the bundled `onto-ts` skill or import custom Markdown skills (`SKILL.md`).
  - **MCP**: Connect a trusted Streamable HTTP MCP server, pick allowed tools, and approve (**Run tool** / **Decline**) every external tool call.
- **AI → History**: Reopen saved chats or read Live voice transcripts stored in this browser, start a separate thread with **+ New**, or delete conversations with the trash icon.
- **Voice (`Live`)**: Supports `gemini-live-1`, `gpt-realtime-2.1`, and `gpt-realtime-2.1-mini`. Voice responses follow the Studio language, and voice-proposed edits still require clicking **Apply**.

---

## 8. Read-Only MCP Sharing (`Plugins` → `MCP`)

Share your open rules as a read-only Streamable HTTP MCP server for trusted local clients (such as Claude Desktop, Cursor, or Codex) on the same machine:

1. Enable **MCP server** in **Plugins**, then open **MCP** in the header.
2. Check the files you want to share (optionally check **Include test data** to also expose `run_tests` and `analyze_coverage`) and click **Start sharing**.
3. Copy the displayed loopback Streamable HTTP URL into your local MCP client.
4. Available read-only tools: `list_workspace_files`, `describe_ontology`, `get_current_schema`, `classify_with_ontology`, `validate_ontology` (plus `run_tests` and `analyze_coverage` when test data is shared). No editing tools are exposed.
5. After editing rules, click **Update snapshot** to publish the new snapshot, or **Stop sharing** to revoke the URL. Closing the tab, switching projects, or 5 minutes without renewal ends sharing automatically.

Deleting a shared file or a dependency of a shared manifest from the project stops sharing for the entire URL.

---

## 9. Privacy, Embedding & Storybook

- **Local-first by design**: Files stay in your browser; nothing is sent to external providers unless you explicitly send an AI prompt or start Live voice. API keys remain on the local Node.js server.
- **Embedding Studio in Node.js**: Import `editorServer` or `serveEditor` from `onto-ts-studio`, or use the model-neutral AI tools from `onto-ts/ai` / `onto-ts-studio/ai`.
- **Storybook (development)**: Run `npm run storybook` from a repository checkout to explore Studio UI states (editor, AI, voice, history, plugins, MCP) with simulated services.

---

## See Also

- [User Manual](MANUAL.md) — Learn `onto-ts` concepts and TypeScript DSL step by step
- [CLI & Decision Support Guide](guides/decision-support.md) — Detailed CLI commands, `onto-ts/ai` code examples, and decision APIs
- [Public API Reference](API.md) — All exports across `onto-ts-core`, `onto-ts-studio`, and `onto-ts`
