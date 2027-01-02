import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { AGENT_PROFILES, validateAgentProfile } from "./agent-profile-policy.mjs";

const root = process.cwd();
const errors = [];
const notices = [];

function requireFile(relativePath) {
  const absolutePath = path.resolve(root, relativePath);
  if (!absolutePath.startsWith(root + path.sep) || !existsSync(absolutePath)) {
    errors.push(`Required governance file is missing or escapes the repository: ${relativePath}`);
    return null;
  }
  return readFileSync(absolutePath, "utf8");
}

const instructions = requireFile("AGENTS.md");
const copilotInstructions = requireFile(".github/copilot-instructions.md");
const architectureBoundary = requireFile("docs/architecture/hpsie-development-agent-governance.md");
const profileNames = new Set();

for (const expected of AGENT_PROFILES) {
  const source = requireFile(expected.path);
  if (source === null) continue;

  const { parsed, errors: profileErrors } = validateAgentProfile(source, expected);
  for (const message of profileErrors) errors.push(message);

  if (parsed.name) {
    if (profileNames.has(parsed.name)) errors.push(`Duplicate custom-agent name: ${parsed.name}`);
    profileNames.add(parsed.name);
  }

  if (!/PHI/.test(parsed.body)) {
    errors.push(`${expected.id}: must explicitly prohibit access to PHI`);
  }
}

const promptPaths = [
  ".github/prompts/hpsie-literature-review.prompt.md",
  ".github/prompts/hpsie-bug-investigation.prompt.md",
  ".github/prompts/hpsie-independent-review.prompt.md"
];

for (const promptPath of promptPaths) {
  const source = requireFile(promptPath);
  if (source !== null && !/^---\r?\n[\s\S]*?\r?\n---/m.test(source)) {
    errors.push(`${promptPath}: missing prompt metadata frontmatter`);
  }
}

if (instructions && !/No agent may merge its own work/.test(instructions)) {
  errors.push("AGENTS.md must prohibit self-merge");
}
if (instructions && !/MEDFLOW Workflow/.test(instructions)) {
  errors.push("AGENTS.md must keep runtime workers within MEDFLOW Workflow");
}
if (copilotInstructions && !/No self-merge/.test(copilotInstructions)) {
  errors.push(".github/copilot-instructions.md must prohibit self-merge");
}
if (architectureBoundary && !/existing durable Workflow|MEDFLOW Workflow/.test(architectureBoundary)) {
  errors.push("Development-agent architecture document must distinguish runtime workers in MEDFLOW Workflow");
}

const workflowPath = ".github/workflows/hpsie-agent-governance.yml";
const workflow = requireFile(workflowPath);

if (workflow !== null) {
  if (/pull_request_target/i.test(workflow)) {
    errors.push(`${workflowPath}: pull_request_target is prohibited`);
  }
  if (!/^permissions:\s*\r?\n\s+contents:\s*read\s*$/m.test(workflow)) {
    errors.push(`${workflowPath}: workflow must use only top-level contents: read permission`);
  }
  if (/\b(contents|actions|checks|issues|pull-requests|packages|id-token):\s*write\b/i.test(workflow)) {
    errors.push(`${workflowPath}: write permissions are not approved`);
  }
  if (/\$\{\{\s*secrets\./i.test(workflow)) {
    errors.push(`${workflowPath}: secrets must not be exposed to the governance workflow`);
  }
  if (/huggingface-cli\s+download|hf\s+download|ollama\s+pull|whisper\s+transcribe|qwen.*asr.*infer/i.test(workflow)) {
    errors.push(`${workflowPath}: model acquisition/inference is prohibited in PR CI`);
  }
  if (/\b(pip|npm|pnpm|yarn)\s+install\b|\bcurl\s+|\bwget\s+/i.test(workflow)) {
    errors.push(`${workflowPath}: dependency installation or unbounded network download is not approved`);
  }

  const actionRefs = [...workflow.matchAll(/^\s+uses:\s+([^\s#]+)(?:\s+#.*)?$/gm)].map((match) => match[1]);
  if (actionRefs.length === 0) errors.push(`${workflowPath}: no pinned actions found`);
  for (const actionRef of actionRefs) {
    if (!/@[0-9a-f]{40}$/i.test(actionRef)) {
      errors.push(`${workflowPath}: action is not pinned to a full commit SHA: ${actionRef}`);
    }
  }

  if (!/pull_request:\s*\r?\n\s+branches:\s*\r?\n\s+-\s+integration\/clinical-contract-mobile-first-20261225/m.test(workflow)) {
    errors.push(`${workflowPath}: pull_request base must be the current clinical integration branch`);
  }
}

notices.push(`Validated ${AGENT_PROFILES.length} registered specialist profiles.`);
notices.push(`Read-only agents: ${AGENT_PROFILES.filter((profile) => profile.readOnly).map((profile) => profile.id).join(", ")}.`);
notices.push("Governance workflow is restricted to deterministic checks and contents: read.");

for (const notice of notices) console.log(`HPSIE AGENT GOVERNANCE: ${notice}`);

if (errors.length > 0) {
  for (const error of errors) console.error(`HPSIE AGENT GOVERNANCE ERROR: ${error}`);
  process.exitCode = 1;
} else {
  console.log("HPSIE AGENT GOVERNANCE: PASS");
}
