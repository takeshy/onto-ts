# Development & Testing

## Requirements

- Node.js 22.18.0+ (uses native TypeScript execution for tests)
- TypeScript 5.8 (`strict: true`, `erasableSyntaxOnly: true`, `verbatimModuleSyntax: true`, `exactOptionalPropertyTypes: true`)
- The engine in `onto-ts-core` has zero runtime dependencies

## npm workspaces

Run `npm ci` in the repository root. This builds Core, then Studio, then the root package, each with its own `dist/`.

| Directory | Package | Responsibilities |
| --- | --- | --- |
| `packages/core/` | `onto-ts-core` | Inference, validation, data formats, decision tables and tests |
| `packages/studio/` | `onto-ts-studio` | Browser UI, local server, AI and MCP plugins, Storybook |
| Repository root | `onto-ts` | Core re-exports, CLI, HermiT and the existing AI entry point |

Core has no Studio dependency. Studio imports the engine from `onto-ts-core` and `onto-ts-core/integration`. Use package entry points across workspaces. Build just the engine with `npm run build -w onto-ts-core`. Start the standalone editor with `npm start -w onto-ts-studio -- --port 4400`.

## Releasing one package

Version and publish only the packages that changed. For a Studio patch, run these commands from the repository root. Use `minor` for a new feature. Skip the first command if the intended version is already set.

```bash
npm version patch -w onto-ts-studio --no-git-tag-version
npm run typecheck
npm test
npm run test:package
npm publish -w onto-ts-studio --dry-run
```

`npm run test:package` packs each package at its own version and installs the tarballs offline in an isolated project. It verifies dependency resolution, types, public APIs and both launch commands. Review and commit the changes, including `packages/studio/package.json` and `package-lock.json`, then run `npm publish -w onto-ts-studio` to publish Studio alone. If you tag the release, include the package name, as in `onto-ts-studio@1.2.0`.

Use `-w onto-ts-core` for Core or omit `-w` for the root package. When a package requires a newer dependency API, raise the minimum version in its dependency range and publish the dependency first. Compatible updates within the range do not require republishing dependents.

## Commands

```bash
npm run editor                # Build and start onto-ts Studio (local web editor)
npm run storybook             # Start the Studio Storybook
npm run build-storybook       # Generate static files in storybook-static/
npm run typecheck             # Type-check all packages, tests and examples
npm run build                 # Emit dist/ in each package with declarations and source maps
npm test                      # Run all tests
npm run test:package          # Pack and install into an isolated consumer
npm run example:latte         # Run the latte example
npm run test:hermit           # Run HermiT verification tests (requires JDK 17 + Maven)
npm run test:hermit:generated # Run generated HermiT differential tests
```

## Studio Storybook

Run `npm ci` once in the repository root, then `npm run storybook`. Open the URL printed in the terminal (default `http://127.0.0.1:6007`). The preview works without a Studio server or API keys.

- Edit the diagram in **Editor → Diagram**. Switch languages and sample policies in **Controls**.
- **Workspace** exercises files with matching names in different directories, tabs, linked modules, history and AI/MCP access. Toggle **missing** under **Validate Folder** to simulate a missing dependency.
- In **AI → Review Proposal**, adjust the minimum order amount and click **Apply** to run the checks again. **History → Restored After AI Edit** applies and restores a change automatically. See the assertions under **Interactions**.
- Use **AI → Live Call** to switch voice providers and mute the call. Try enabling plugins and starting or stopping sharing under **Plugins** and **MCP**.

Stories use Studio's HTML, CSS, editor and rule engine. In-browser simulations handle AI replies, CLI commands, voice and MCP sharing. They never use the microphone or contact a provider. The sharing URL is a placeholder. Changing stories or controls resets edits and preferences.

Stories and simulated services live in `packages/studio/stories/`. After editing a package's `src/`, run `npm run build` to refresh `dist/`. Storybook stays out of the published packages.

## W3C OWL 2 Conformance & JSON-LD Tests

[test/w3c.test.ts](../test/w3c.test.ts) runs all 98 W3C OWL 2 Conformance cases ([test/w3c/cases.json](../test/w3c/cases.json)).
[test/jsonld.test.ts](../test/jsonld.test.ts) verifies JSON-LD round-tripping and Turtle datatype restriction interoperability using `jsonld` and `n3` (devDependencies only).

```bash
node --test test/w3c.test.ts
node --test test/jsonld.test.ts
```

## Local Documentation Preview

The documentation site uses Docsify (English by default at `/`, Japanese at `/ja/`) and deploys automatically to GitHub Pages via [.github/workflows/docs.yml](https://github.com/takeshy/onto-ts/blob/main/.github/workflows/docs.yml).

```bash
# Assemble _site locally and preview
mkdir -p _site/ja
cp -r docs/. _site/
cp CHANGELOG.md COMPATIBILITY.md _site/
cp -r MANUAL.md API.md CHANGELOG.md COMPATIBILITY.md guides _site/ja/
cp README.ja.md _site/ja/README.md
npx --yes serve _site
```
