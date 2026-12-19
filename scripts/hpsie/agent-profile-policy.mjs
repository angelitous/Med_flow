export const AGENT_PROFILES = [
  {
    id: "W00",
    path: ".github/agents/W00-medflow-development-orchestrator.agent.md",
    name: "medflow-hpsie-w00-development-orchestrator",
    readOnly: true,
    tools: ["read", "search", "agent"]
  },
  {
    id: "W01",
    path: ".github/agents/W01-scientific-literature-researcher.agent.md",
    name: "medflow-hpsie-w01-scientific-literature-researcher",
    readOnly: true,
    tools: ["read", "search", "web"]
  },
  {
    id: "W02",
    path: ".github/agents/W02-medflow-voice-architect.agent.md",
    name: "medflow-hpsie-w02-voice-architect",
    readOnly: false,
    tools: ["read", "search", "edit"]
  },
  {
    id: "W03",
    path: ".github/agents/W03-asr-engineer.agent.md",
    name: "medflow-hpsie-w03-asr-engineer",
    readOnly: false,
    tools: ["read", "search", "edit"]
  },
  {
    id: "W04",
    path: ".github/agents/W04-acoustic-intelligence-engineer.agent.md",
    name: "medflow-hpsie-w04-acoustic-intelligence-engineer",
    readOnly: false,
    tools: ["read", "search", "edit"]
  },
  {
    id: "W05",
    path: ".github/agents/W05-clinical-language-extraction-engineer.agent.md",
    name: "medflow-hpsie-w05-clinical-language-extraction-engineer",
    readOnly: false,
    tools: ["read", "search", "edit"]
  },
  {
    id: "W06",
    path: ".github/agents/W06-benchmark-and-data-engineer.agent.md",
    name: "medflow-hpsie-w06-benchmark-and-data-engineer",
    readOnly: false,
    tools: ["read", "search", "edit"]
  },
  {
    id: "W07",
    path: ".github/agents/W07-clinical-safety-and-evaluation-engineer.agent.md",
    name: "medflow-hpsie-w07-clinical-safety-evaluation-engineer",
    readOnly: true,
    tools: ["read", "search"]
  },
  {
    id: "W08",
    path: ".github/agents/W08-bug-investigation-engineer.agent.md",
    name: "medflow-hpsie-w08-bug-investigation-engineer",
    readOnly: false,
    tools: ["read", "search", "edit"]
  },
  {
    id: "W09",
    path: ".github/agents/W09-security-and-privacy-engineer.agent.md",
    name: "medflow-hpsie-w09-security-privacy-engineer",
    readOnly: true,
    tools: ["read", "search"]
  },
  {
    id: "W10",
    path: ".github/agents/W10-independent-traceability-auditor.agent.md",
    name: "medflow-hpsie-w10-independent-traceability-auditor",
    readOnly: true,
    tools: ["read", "search"]
  }
];

const ALLOWED_TOOLS = new Set(["read", "search", "edit", "web", "agent"]);
const FORBIDDEN_TOOLS = new Set([
  "*",
  "execute",
  "shell",
  "bash",
  "powershell",
  "terminal",
  "computer",
  "browser",
  "database",
  "sql",
  "filesystem",
  "http",
  "network"
]);

const REQUIRED_SECTIONS = [
  "## Role",
  "## Scope",
  "## Inputs",
  "## Outputs",
  "## Prohibited actions",
  "## Review and traceability"
];

export function parseAgentProfile(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: null, body: "", name: "", description: "", tools: [] };
  }

  const frontmatter = match[1];
  const body = match[2];
  const name = frontmatter.match(/^name:\s*([^\r\n]+)\s*$/m)?.[1]?.trim() ?? "";
  const description =
    frontmatter.match(/^description:\s*([^\r\n]+)\s*$/m)?.[1]?.trim() ?? "";
  const toolsMatch = frontmatter.match(
    /^tools:\s*\r?\n((?:[ \t]+-\s*[^\r\n]+\r?\n?)*)/m
  );
  const tools = toolsMatch
    ? [...toolsMatch[1].matchAll(/^[ \t]+-\s*([^\r\n]+)\s*$/gm)].map((item) =>
        item[1].trim().replace(/^['"]|['"]$/g, "").toLowerCase()
      )
    : [];

  return { frontmatter, body, name, description, tools };
}

export function validateAgentProfile(source, expected) {
  const errors = [];
  const parsed = parseAgentProfile(source);
  const label = expected?.id ?? "agent";

  if (!parsed.frontmatter) errors.push(`${label}: missing YAML frontmatter`);
  if (!parsed.name) errors.push(`${label}: missing name`);
  if (!parsed.description || parsed.description.length < 20) {
    errors.push(`${label}: missing or too-short description`);
  }
  if (expected?.name && parsed.name !== expected.name) {
    errors.push(`${label}: name does not match the registered profile identifier`);
  }

  if (parsed.tools.length === 0) {
    errors.push(`${label}: tools must be explicitly allowlisted`);
  }

  const seenTools = new Set();
  for (const tool of parsed.tools) {
    if (seenTools.has(tool)) errors.push(`${label}: duplicate tool ${tool}`);
    seenTools.add(tool);
    if (!ALLOWED_TOOLS.has(tool) || FORBIDDEN_TOOLS.has(tool)) {
      errors.push(`${label}: tool is not in the approved allowlist: ${tool}`);
    }
  }

  if (!seenTools.has("read") || !seenTools.has("search")) {
    errors.push(`${label}: read and search tools are mandatory`);
  }

  if (expected?.readOnly && seenTools.has("edit")) {
    errors.push(`${label}: read-only profile must not receive edit`);
  }

  if (expected?.tools) {
    const expectedTools = [...expected.tools].sort();
    const actualTools = [...parsed.tools].sort();
    if (JSON.stringify(expectedTools) !== JSON.stringify(actualTools)) {
      errors.push(
        `${label}: tool set differs from the approved policy (expected ${expectedTools.join(", ")})`
      );
    }
  }

  if (parsed.frontmatter?.includes("mcp-servers:")) {
    errors.push(`${label}: MCP servers require a separate security review and are not approved by this stage`);
  }

  for (const section of REQUIRED_SECTIONS) {
    if (!parsed.body.includes(section)) errors.push(`${label}: missing required section ${section}`);
  }

  if (/production patient data|production PHI|real patient audio/i.test(parsed.body)) {
    errors.push(`${label}: profile must explicitly avoid production patient data and PHI`);
  }

  return { parsed, errors };
}
