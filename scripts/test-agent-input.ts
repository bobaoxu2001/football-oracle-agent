import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAgentInput } from "../lib/agent-input";

test("reject malformed input without a model or database call", () => {
  for (const body of [null, [], {}, { query: 9 }, { query: "  " }, { query: {} }]) {
    assert.deepEqual(parseAgentInput(body), { error: "missing" });
  }
  assert.deepEqual(parseAgentInput({ query: "x".repeat(301) }), { error: "too-long" });
});

test("normalize context and discard internal options", () => {
  const input = parseAgentInput({
    query: "  prediction?  ", isFollowUp: "false", language: "a".repeat(80),
    contextTeams: [{}, "", " A ", null, "B".repeat(100), "C"], persist: true, now: "2030",
  });
  assert.deepEqual(input, { input: {
    query: "prediction?", isFollowUp: false, language: "a".repeat(20), contextTeams: ["A", "B".repeat(60)],
  } });
});
