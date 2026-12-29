# onto-ts-core

TypeScript ontology engine for Node.js and browsers. This ESM package has no runtime dependencies. It includes inference, enumerations (`oneOf`) and closed vocabularies (`v.distinct()`), schema and fact validation, JSON-LD, Mermaid diagrams (`schemaToMermaid` / `snapshotToMermaid`), typed checker generation (`generateModule` / `createChecker`), offline HTML pages and Web Components (`generateHTML` / `generateWebComponent`), rule composition, test suites and decision tables.

```ts
import { define } from "onto-ts-core";

const schema = define({ prefix: "https://example.org/shop#" }, s => {
  s.concept("Order");
});
const world = schema.newWorld();
world.individual("sample", { type: "Order" });
console.log(world.reason().status("sample", "Order")); // entailed
```

The main export of `onto-ts` re-exports the same API and classes. Use JSON serialization in browsers. File path helpers need Node.js. For the local editor, use `onto-ts-studio`.

See the [project documentation](https://takeshy.github.io/onto-ts/) for examples and the [source repository](https://github.com/takeshy/onto-ts) for development instructions.
