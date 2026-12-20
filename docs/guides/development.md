# Development & Testing

## Requirements

- Node.js 22.18.0+ (uses native TypeScript execution for tests)
- TypeScript 5.8 (`strict: true`, `erasableSyntaxOnly: true`, `verbatimModuleSyntax: true`, `exactOptionalPropertyTypes: true`)
- Zero runtime dependencies

## Commands

```bash
npm run editor                # Build and start onto-ts Studio (local web editor)
npm run typecheck             # Type-check src, test, and examples
npm run build                 # Emit dist/ with declaration files and source maps
npm test                      # Run all tests
npm run test:package          # Pack and install into an isolated consumer
npm run example:latte         # Run the latte example
npm run test:hermit           # Run HermiT verification tests (requires JDK 17 + Maven)
npm run test:hermit:generated # Run generated HermiT differential tests
```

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
