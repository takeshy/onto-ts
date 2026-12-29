# onto-ts-studio

Run the ontology editor locally with Node.js 22.18 or later.

```sh
npx onto-ts-studio
npx onto-ts-studio --port 4400
```

Open the printed loopback URL. Add `?lang=ja` for Japanese. The app opens a free shipping example. Use **Add files** or **Add folder** to edit your own policies.

Use **Diagram → Overview** to view every concept in the rule set as one graph, color concepts by a test result with their underlying values, and click any box to edit it (**← Back** returns to the previous view with its open cards and scroll position). Enumerations (`oneOf`) can be edited directly in **Diagram** and selected from lists in conditions and test data.

Use **Test results → Web page** (or **Decision table → Web page**) to preview and export an interactive offline HTML page (`.html`) or an embeddable Web Component (`.js`) for any decision form or table.

Studio releases independently of `onto-ts` and `onto-ts-core`. Use `npx onto-ts-studio@latest` to try the latest release. npm installs a compatible Core automatically.

Use the save icon beside a file to update it in its original format. Ctrl+S (⌘S on Mac) saves the active file on supported browsers. Studio checks for external edits before writing. Use **▾** beside a file for a copy, or beside **Save all** to copy every file. Markdown includes tests. Turtle and JSON-LD contain rules only, and Studio cannot open Turtle files. Browsers without direct file access download a copy. After restoring a revision, save again to write it to disk.

The first visit opens the **default** project containing `shipping.md`. Choose **Switch project → + New project** at the top of the file tree to name an empty project. It stays in this browser even before you add files. Use **Switch project** to switch, rename or delete projects. **Add files** and **Add folder** add rules to the current project locally. On supported browsers, the save icon then writes to the original files.

The file tree marks unsaved changes with an orange dot. Use the save icon beside a file or **Save all** for the modified files. Files that could not be saved stay marked. Choose **▾ → Delete** to remove a file, its draft and its history from the current project. The original on disk stays intact.

Studio recovers the last project, tabs, drafts and revision history from IndexedDB when you return to the same address and port. Recovery uses the browser copy. Reopen the folder to pick up new files on disk. Choose **Switch project → Recovery settings** to disable and clear it. This leaves your original files and chat history intact.

Choose **AI → Chat → Models** for text models or **AI → Live → Models** for Gemini Live and OpenAI Realtime. Switching to Live keeps your chat draft.

- **Attach** adds UTF-8 text, text-based PDFs or images to one question. Choose a vision model for images. The limit is six files and 6 MB total.
- **Web search** enables search for one question on supported providers. Additional fees may apply.
- **Resources** lets you import Knowledge and Markdown Skills into this browser, then select what to send. For external MCP tools, connect a Streamable HTTP server and review the arguments before each call.
- **AI → History** lists chats and Live transcripts stored in this browser for the current Studio address and port. Select a chat to resume it with the same document and model, or use the trash icon to delete it. **+ New** starts a separate conversation. Reattach files and reselect resources when reopening a chat.
- To share rules with a local client, enable the **MCP server** in **Plugins**. Open **MCP**, check the desired files and click **Start sharing**. Multiple files run independently in one call. Clients can pass `filePath` to target one file. Manifests include their linked definitions. Test data is optional. Use **Update snapshot** after editing and **Stop sharing** to revoke the URL.

Studio uses `onto-ts-core` for inference, validation and tests. The bundled AI and MCP plugins are optional. AI tools can send selected data to a configured provider. MCP shares only explicitly published snapshots. See the [Studio Manual](https://takeshy.github.io/onto-ts/#/STUDIO) ([日本語](https://takeshy.github.io/onto-ts/#/ja/STUDIO)) and [project documentation](https://takeshy.github.io/onto-ts/) for full walkthroughs and setup.

The existing `onto-ts editor` command starts the same server. The model-neutral tools are available from `onto-ts-studio/ai` and `onto-ts/ai`.

To embed the server in a Node.js application, import `editorServer` or `serveEditor` from `onto-ts-studio`. TypeScript applications using these Node.js APIs need `@types/node` in their development dependencies.
