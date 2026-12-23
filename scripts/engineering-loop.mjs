import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_BACKLOG = resolve(ROOT, "docs/roadmap/closed-loop-engineering-backlog.json");
const STATES = new Set(["queued", "in_progress", "blocked_internal", "blocked_external", "evidence_pending", "done"]);
const PRIORITIES = new Map([["P0", 0], ["P1", 1], ["P2", 2]]);
const EXECUTION_CLASSES = new Set(["engineering", "human", "institution", "clinical", "legal"]);

const nonEmpty = value => typeof value === "string" && value.trim().length > 0;

export function validateBacklog(backlog) {
  const errors = [];
  if (!backlog || typeof backlog !== "object" || Array.isArray(backlog)) return ["Backlog root must be an object."];
  if (backlog.schemaVersion !== "1.0.0") errors.push("Unsupported or missing schemaVersion.");
  if (!Array.isArray(backlog.tasks) || backlog.tasks.length === 0) return [...errors, "Backlog tasks must be a non-empty array."];

  const byId = new Map();
  for (const task of backlog.tasks) {
    if (!task || typeof task !== "object" || Array.isArray(task)) {
      errors.push("Every task must be an object.");
      continue;
    }
    if (!nonEmpty(task.id)) {
      errors.push("Every task must have an id.");
      continue;
    }
    if (byId.has(task.id)) errors.push("Duplicate task id: " + task.id + ".");
    else byId.set(task.id, task);

    if (!nonEmpty(task.title)) errors.push(task.id + " is missing title.");
    if (!nonEmpty(task.workstream)) errors.push(task.id + " is missing workstream.");
    if (!PRIORITIES.has(task.priority)) errors.push(task.id + " has invalid priority.");
    if (!STATES.has(task.state)) errors.push(task.id + " has invalid state.");
    if (!EXECUTION_CLASSES.has(task.executionClass)) errors.push(task.id + " has invalid executionClass.");
    if (!Array.isArray(task.dependsOn)) errors.push(task.id + " dependsOn must be an array.");
    if (!Array.isArray(task.acceptance) || task.acceptance.length === 0 ||
        task.acceptance.some(item => !nonEmpty(item))) errors.push(task.id + " needs acceptance criteria.");
    if (!Array.isArray(task.requiredEvidence) || task.requiredEvidence.length === 0 ||
        task.requiredEvidence.some(item => !nonEmpty(item))) errors.push(task.id + " needs requiredEvidence.");
    if (!Array.isArray(task.evidence)) errors.push(task.id + " evidence must be an array.");
    if (typeof task.humanApprovalRequired !== "boolean") errors.push(task.id + " must declare humanApprovalRequired.");

    if (task.state === "done") {
      const evidence = Array.isArray(task.evidence) ? task.evidence : [];
      const kinds = new Set();
      for (const item of evidence) {
        if (item && nonEmpty(item.kind)) kinds.add(item.kind);
        if (!item || !nonEmpty(item.ref) || !nonEmpty(item.summary)) {
          errors.push(task.id + " has evidence without a stable ref or result summary.");
        }
      }
      for (const required of task.requiredEvidence ?? []) {
        if (!kinds.has(required)) errors.push(task.id + " cannot be done: missing evidence kind " + required + ".");
      }
      if (task.humanApprovalRequired && !nonEmpty(task.acceptedBy)) {
        errors.push(task.id + " cannot be done without acceptedBy.");
      }
    }
  }

  for (const task of backlog.tasks) {
    if (!task || !nonEmpty(task.id) || !Array.isArray(task.dependsOn)) continue;
    for (const dependency of task.dependsOn) {
      if (!byId.has(dependency)) errors.push(task.id + " references unknown dependency " + dependency + ".");
      else if (dependency === task.id) errors.push(task.id + " cannot depend on itself.");
    }
  }

  const visitState = new Map();
  function visit(id, stack) {
    const current = visitState.get(id);
    if (current === "done") return;
    if (current === "visiting") {
      errors.push("Dependency cycle detected: " + [...stack, id].join(" -> ") + ".");
      return;
    }
    visitState.set(id, "visiting");
    for (const dependency of byId.get(id)?.dependsOn ?? []) {
      if (byId.has(dependency)) visit(dependency, [...stack, id]);
    }
    visitState.set(id, "done");
  }
  for (const id of byId.keys()) visit(id, []);

  for (const task of backlog.tasks) {
    if (task?.state !== "done") continue;
    for (const dependency of task.dependsOn ?? []) {
      if (byId.get(dependency)?.state !== "done") {
        errors.push(task.id + " cannot be done while dependency " + dependency + " is not done.");
      }
    }
  }
  return [...new Set(errors)];
}

export function buildExecutionPlan(backlog, limit = 3) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) {
    throw new RangeError("limit must be an integer from 1 to 25.");
  }
  const tasks = backlog.tasks;
  const byId = new Map(tasks.map(task => [task.id, task]));
  const dependenciesDone = task => task.dependsOn.every(id => byId.get(id)?.state === "done");
  const ready = tasks
    .filter(task => task.state === "queued" && dependenciesDone(task))
    .sort((a, b) => PRIORITIES.get(a.priority) - PRIORITIES.get(b.priority) ||
      a.workstream.localeCompare(b.workstream) || a.id.localeCompare(b.id));

  const counts = {};
  for (const state of STATES) counts[state] = tasks.filter(task => task.state === state).length;
  const allDone = tasks.every(task => task.state === "done");
  const stopReason = allDone
    ? "ALL_TASKS_ACCEPTED"
    : ready.length > 0
      ? "ACTIONABLE_WORK_AVAILABLE"
      : counts.in_progress > 0
        ? "RESUME_IN_PROGRESS_TASKS"
        : "WAITING_FOR_EXTERNAL_EVIDENCE_OR_DEPENDENCY";

  return {
    repository: backlog.repository,
    baseline: backlog.baseline,
    totalTasks: tasks.length,
    counts,
    completionRatio: Number((counts.done / tasks.length).toFixed(4)),
    allDone,
    stopReason,
    nextTasks: ready.slice(0, limit).map(task => ({
      id: task.id,
      title: task.title,
      priority: task.priority,
      executionClass: task.executionClass,
      dependsOn: task.dependsOn,
      acceptance: task.acceptance,
      requiredEvidence: task.requiredEvidence,
      humanApprovalRequired: task.humanApprovalRequired
    })),
    inProgress: tasks.filter(task => task.state === "in_progress").map(task => ({ id: task.id, title: task.title })),
    dependencyBlocked: tasks.filter(task => task.state === "queued" && !dependenciesDone(task)).map(task => ({
      id: task.id,
      waitingFor: task.dependsOn.filter(id => byId.get(id)?.state !== "done")
    })),
    externalBlockers: tasks.filter(task => task.state === "blocked_external").map(task => ({
      id: task.id, title: task.title, blockers: task.blockers ?? []
    })),
    internalBlockers: tasks.filter(task => task.state === "blocked_internal").map(task => ({
      id: task.id, title: task.title, blockers: task.blockers ?? []
    }))
  };
}

function parseArgs(argv) {
  const options = { check: false, json: false, limit: 3, backlogPath: DEFAULT_BACKLOG };
  for (const arg of argv) {
    if (arg === "--check") options.check = true;
    else if (arg === "--json") options.json = true;
    else if (arg.startsWith("--limit=")) options.limit = Number(arg.slice(8));
    else if (arg.startsWith("--backlog=")) options.backlogPath = resolve(process.cwd(), arg.slice(10));
    else throw new Error("Unknown argument: " + arg);
  }
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 25) {
    throw new RangeError("--limit must be an integer from 1 to 25.");
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const backlog = JSON.parse(await readFile(options.backlogPath, "utf8"));
  const errors = validateBacklog(backlog);
  if (errors.length) {
    process.stderr.write("MEDFLOW ENGINEERING LOOP: INVALID BACKLOG\n");
    for (const error of errors) process.stderr.write("- " + error + "\n");
    process.exitCode = 1;
    return;
  }
  if (options.check) {
    process.stdout.write("MEDFLOW ENGINEERING LOOP: BACKLOG VALID\nTasks checked: " + backlog.tasks.length + "\n");
    return;
  }

  const plan = buildExecutionPlan(backlog, options.limit);
  if (options.json) {
    process.stdout.write(JSON.stringify(plan, null, 2) + "\n");
    return;
  }
  process.stdout.write("MEDFLOW ENGINEERING LOOP\n");
  process.stdout.write("Repository: " + plan.repository + "\n");
  process.stdout.write("Tasks: " + plan.totalTasks + " | done: " + plan.counts.done +
    " | in progress: " + plan.counts.in_progress + " | queued: " + plan.counts.queued +
    " | external blockers: " + plan.counts.blocked_external +
    " | internal blockers: " + plan.counts.blocked_internal + "\n");
  process.stdout.write("Completion: " + (plan.completionRatio * 100).toFixed(1) + "%\n");
  process.stdout.write("Controller state: " + plan.stopReason + "\n");

  if (plan.nextTasks.length) {
    process.stdout.write("\nNext actionable tasks:\n");
    for (const task of plan.nextTasks) {
      process.stdout.write("- [" + task.priority + "] " + task.id + " — " + task.title +
        " (" + task.executionClass + ")\n");
    }
  } else if (!plan.allDone) {
    process.stdout.write("\nNo dependency-ready task is available. Do not spin or mark blockers complete.\n");
  }
  if (plan.inProgress.length) {
    process.stdout.write("\nResume in-progress tasks:\n");
    for (const task of plan.inProgress) process.stdout.write("- " + task.id + " — " + task.title + "\n");
  }
  if (plan.externalBlockers.length) {
    process.stdout.write("\nExternal gates:\n");
    for (const task of plan.externalBlockers) {
      process.stdout.write("- " + task.id + ": " + task.blockers.join(" ") + "\n");
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    process.stderr.write("MEDFLOW ENGINEERING LOOP: ERROR\n" + (error.stack ?? error.message) + "\n");
    process.exitCode = 1;
  });
}
