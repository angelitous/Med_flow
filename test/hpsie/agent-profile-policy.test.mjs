import test from "node:test";
import assert from "node:assert/strict";
import { validateAgentProfile } from "../../scripts/hpsie/agent-profile-policy.mjs";

const readOnlyPolicy = {
  id: "W10-fixture",
  name: "medflow-hpsie-w10-fixture",
  readOnly: true,
  tools: ["read", "search"]
};

function profile(tools) {
  return `---
name: medflow-hpsie-w10-fixture
description: An independent read-only review profile for MEDFLOW.
tools:
${tools.map((tool) => `  - ${tool}`).join("\n")}
---

## Role
Independent reviewer.

## Scope
MEDFLOW requirements and evidence.

## Inputs
A synthetic PR diff.

## Outputs
Traceability findings.

## Prohibited actions
Do not access PHI or edit source.

## Review and traceability
Verify the complete evidence chain. Runtime processing remains in MEDFLOW Workflow.
`;
}

test("accepts a minimal read-only reviewer profile", () => {
  const result = validateAgentProfile(profile(["read", "search"]), readOnlyPolicy);
  assert.deepEqual(result.errors, []);
});

test("rejects wildcard tool access", () => {
  const result = validateAgentProfile(profile(["read", "search", "*"]), readOnlyPolicy);
  assert.ok(result.errors.some((message) => message.includes("not in the approved allowlist")));
});

test("rejects shell execution", () => {
  const result = validateAgentProfile(profile(["read", "search", "execute"]), readOnlyPolicy);
  assert.ok(result.errors.some((message) => message.includes("execute")));
});

test("rejects editing privileges for an independent auditor", () => {
  const result = validateAgentProfile(profile(["read", "search", "edit"]), readOnlyPolicy);
  assert.ok(result.errors.some((message) => message.includes("read-only profile")));
});

test("rejects a profile without explicit tools", () => {
  const source = profile(["read", "search"]).replace(/tools:\n(?:\s+-\s+[^\n]+\n)+/, "");
  const result = validateAgentProfile(source, readOnlyPolicy);
  assert.ok(result.errors.some((message) => message.includes("tools must be explicitly allowlisted")));
});
