import assert from "node:assert/strict";
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("test CLI");
} else {
  let prompt = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) prompt += chunk;
  assert.match(prompt, /user message/);
  assert.ok(!args.join(" ").includes("user message"));
  if (args[0] === "exec") {
    assert.ok(args.includes("read-only") && args.includes("--ephemeral") && args.includes("shell_tool"));
    console.log(JSON.stringify({ tool: "run_tests", arguments: "{}", text: "" }));
  } else {
    assert.equal(args[args.indexOf("--tools") + 1], "");
    assert.ok(args.includes("--no-session-persistence") && args.includes("--strict-mcp-config"));
    console.log(JSON.stringify({ structured_output: { tool: "answer", arguments: "{}", text: "done" } }));
  }
}
