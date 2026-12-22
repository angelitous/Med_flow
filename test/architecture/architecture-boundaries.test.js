import test from "node:test";
import assert from "node:assert/strict";
import { collectSqlWriteTargets, inspectModuleImportBoundary, inspectSourceAndSqlOwnership, runBoundaryConformance } from "../../scripts/architecture-boundaries.mjs";

const tables = [
  { name: "clinical.records", owner_context: "clinical_record_evidence" },
  { name: "platform.outbox", owner_context: "platform_shared", shared_write_surface: true }
];


test("rejects a domain importing an outbound adapter implementation", () => {
  const result = inspectModuleImportBoundary({
    sourcePath: "src/clinical/service.js",
    targetPath: "src/adapters/clinical-adapter.js",
    sourceModule: { id: "clinical", kind: "domain", context: "clinical_record_evidence" },
    targetModule: { id: "clinical_adapter", kind: "outbound_adapter", context: "clinical_record_evidence" },
    contextIndex: new Map(),
    importExceptions: []
  });
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /ports\/contracts, not adapter implementation/);
});

test("allows an outbound adapter to depend on a port in its owning context only", () => {
  const contextIndex = new Map();
  const sameContext = inspectModuleImportBoundary({
    sourcePath: "src/adapters/media.js",
    targetPath: "src/capture/port.js",
    sourceModule: { id: "media_adapter", kind: "outbound_adapter", context: "capture_intake" },
    targetModule: { id: "capture_ports", kind: "domain", context: "capture_intake" },
    contextIndex,
    importExceptions: []
  });
  assert.deepEqual(sameContext.errors, []);

  const otherContext = inspectModuleImportBoundary({
    sourcePath: "src/adapters/media.js",
    targetPath: "src/workflow/engine.js",
    sourceModule: { id: "media_adapter", kind: "outbound_adapter", context: "capture_intake" },
    targetModule: { id: "workflow", kind: "domain", context: "workflow_task" },
    contextIndex,
    importExceptions: []
  });
  assert.equal(otherContext.errors.length, 1);
  assert.match(otherContext.errors[0], /owning domain's ports/);
});

test("allows a domain module to write its own table and declared shared surfaces", () => {
  const result = inspectSourceAndSqlOwnership({
    sourcePath: "src/clinical/repository.js",
    sourceModule: { kind: "domain", context: "clinical_record_evidence" },
    source: [
      "await tx.query('INSERT INTO clinical.records (id) VALUES ($1)', [id]);",
      "await tx.query('INSERT INTO platform.outbox (id) VALUES ($1)', [id]);"
    ].join("\n"),
    tables,
    sqlExceptions: []
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.writes, 2);
});

test("rejects an unregistered cross-context SQL write", () => {
  const result = inspectSourceAndSqlOwnership({
    sourcePath: "src/clinical/repository.js",
    sourceModule: { kind: "domain", context: "clinical_record_evidence" },
    source: "await tx.query('UPDATE patient.identity SET name=$1 WHERE id=$2');",
    tables: [...tables, { name: "patient.identity", owner_context: "patient_identity" }],
    sqlExceptions: []
  });
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /violates table ownership/);
});

test("permits only an exact, visible transitional SQL ownership exception", () => {
  const exception = {
    source_path: "src/clinical/repository.js",
    operation: "UPDATE",
    table: "patient.identity",
    from_context: "clinical_record_evidence",
    to_context: "patient_identity",
    reason: "Temporary migration to an owner command."
  };
  const result = inspectSourceAndSqlOwnership({
    sourcePath: exception.source_path,
    sourceModule: { kind: "domain", context: exception.from_context },
    source: "await tx.query('UPDATE patient.identity SET name=$1 WHERE id=$2');",
    tables: [...tables, { name: exception.table, owner_context: "patient_identity" }],
    sqlExceptions: [exception]
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /TRANSITIONAL SQL WRITE/);
});


test("SQL scanner ignores row-lock clauses and only recognizes SQL literals", () => {
  const source = [
    "// UPDATE fake.comment_table SET value = 1",
    'const note = "FOR UPDATE OF task, instance";',
    'const query = `SELECT * FROM workflow.tasks FOR UPDATE SKIP LOCKED`;',
    'const update = `UPDATE workflow.tasks SET status=$1 WHERE id=$2`;',
    'const insert = "INSERT INTO workflow.task_transitions (id) VALUES ($1)";'
  ].join("\n");
  assert.deepEqual(collectSqlWriteTargets(source).map(item => [item.operation, item.table]), [
    ["UPDATE", "workflow.tasks"],
    ["INSERT", "workflow.task_transitions"]
  ]);
});

test("rejects a platform module writing directly to a domain-owned table", () => {
  const result = inspectSourceAndSqlOwnership({
    sourcePath: "src/platform/repository.js",
    sourceModule: { kind: "platform" },
    source: "await tx.query('UPDATE clinical.records SET status=$1 WHERE id=$2');",
    tables,
    sqlExceptions: []
  });
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /violates table ownership/);
});

test("rejects inbound adapters writing directly to shared database surfaces", () => {
  const result = inspectSourceAndSqlOwnership({
    sourcePath: "src/http/router.js",
    sourceModule: { kind: "inbound_adapter" },
    source: "await tx.query('INSERT INTO platform.outbox (id) VALUES ($1)', [id]);",
    tables,
    sqlExceptions: []
  });
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /must use an owning application port/);
});

test("allows an outbound adapter to write only within its owner context", () => {
  const own = inspectSourceAndSqlOwnership({
    sourcePath: "src/adapters/storage.js",
    sourceModule: { kind: "outbound_adapter", context: "clinical_record_evidence" },
    source: "await tx.query('INSERT INTO clinical.records (id) VALUES ($1)', [id]);",
    tables,
    sqlExceptions: []
  });
  assert.deepEqual(own.errors, []);

  const cross = inspectSourceAndSqlOwnership({
    sourcePath: "src/adapters/storage.js",
    sourceModule: { kind: "outbound_adapter", context: "clinical_record_evidence" },
    source: "await tx.query('UPDATE platform.outbox SET sent=true WHERE id=$1');",
    tables,
    sqlExceptions: []
  });
  assert.equal(cross.errors.length, 1);
});

test("the current repository has complete module, table and migration ownership coverage", async () => {
  const result = await runBoundaryConformance();
  assert.deepEqual(result.errors, []);
  assert.ok(result.counts.sourceFiles >= 40);
  assert.ok(result.counts.databaseTables >= 40);
  assert.ok(result.counts.migrationFiles >= 20);
  assert.equal(result.warnings.length, 0, "all transitional ownership exceptions must be removed");
});
