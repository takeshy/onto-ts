// Explicit opt-in keeps Java and Maven out of the default test workflow.
process.env.ONTO_HERMIT = "1";
await import("./hermit.test.ts");
