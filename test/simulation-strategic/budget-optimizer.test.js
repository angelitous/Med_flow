import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { runStrategicBudgetAllocationOptimization } from "../../simulation/strategic/budget-optimizer.js";

const execFileAsync = promisify(execFile);
const fixtureUrl = new URL("../../simulation/strategic/fixtures/synthetic-hospital.json", import.meta.url);
const fixture = JSON.parse(await readFile(fixtureUrl, "utf8"));
const runnerPath = fileURLToPath(new URL(
  "../../simulation/strategic/government/run-queretaro-budget-optimization.js",
  import.meta.url
));

test("budget optimizer conserves the incremental envelope, isolates payroll and is deterministic", () => {
  const config = structuredClone(fixture);
  config.horizonYears = 2;
  const before = JSON.stringify(config);
  const options = {
    incrementalAnnualBudgetMxn: 1_000_000,
    allocationStep: 0.5,
    seed: 991,
    replications: 2,
    scenarioIds: ["supplier_disruption", "combined_stress"],
    checkpointYearOffsets: [1, 2]
  };
  const first = runStrategicBudgetAllocationOptimization(config, options);
  const second = runStrategicBudgetAllocationOptimization(config, options);
  assert.equal(JSON.stringify(config), before, "optimizer must not mutate caller configuration");
  assert.equal(first.metadata.candidateCount, 6);
  assert.equal(first.ranking.length, 6);
  assert.deepEqual(first.ranking.map(item => item.id), second.ranking.map(item => item.id));
  assert.deepEqual(first.ranking.map(item => item.worstCaseScore), second.ranking.map(item => item.worstCaseScore));
  assert.equal(first.selectedCandidate.rank, 1);
  for (const candidate of first.ranking) {
    const allocated = candidate.maintenanceIncrementMxn +
      candidate.capitalReplacementIncrementMxn +
      candidate.maintenanceSpareProcurementIncrementMxn;
    assert.equal(allocated, 1_000_000);
    assert.equal(candidate.totalIncrementMxn, 1_000_000);
    assert.equal(candidate.budgetsAfterAllocation.annualPayrollBudgetMxn, fixture.workforce.annualPayrollBudgetMxn);
    assert.ok(candidate.budgetsAfterAllocation.annualMaintenanceSpareProcurementBudgetMxn === null ||
      candidate.budgetsAfterAllocation.annualMaintenanceSpareProcurementBudgetMxn <=
        candidate.budgetsAfterAllocation.annualProcurementBudgetMxn);
    assert.equal(candidate.evaluations.length, 4);
  }
});

test("budget optimizer rejects invalid increments, grid steps, duplicate scenarios and checkpoints", () => {
  const config = structuredClone(fixture);
  config.horizonYears = 2;
  assert.throws(() => runStrategicBudgetAllocationOptimization(config, {
    incrementalAnnualBudgetMxn: 0
  }), /incrementalAnnualBudgetMxn/);
  assert.throws(() => runStrategicBudgetAllocationOptimization(config, {
    incrementalAnnualBudgetMxn: 100_000, allocationStep: 0.3
  }), /reciprocal integer/);
  assert.throws(() => runStrategicBudgetAllocationOptimization(config, {
    incrementalAnnualBudgetMxn: 100_000, scenarioIds: ["baseline", "baseline"]
  }), /unique values/);
  assert.throws(() => runStrategicBudgetAllocationOptimization(config, {
    incrementalAnnualBudgetMxn: 100_000, checkpointYearOffsets: [3]
  }), /within the configured horizon/);
});

test("Querétaro optimizer CLI writes ranking and hash-verifiable reproduction evidence", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "medflow-budget-optimization-"));
  try {
    await execFileAsync(process.execPath, [
      runnerPath, "--budget=100000", "--years=1", "--step=0.5",
      "--replications=1", "--seed=707", "--scenarios=baseline",
      "--checkpoints=1", "--out=" + outputDir
    ], { timeout: 60000 });
    const [resultText, rankingCsv, manifestText] = await Promise.all([
      readFile(join(outputDir, "budget-optimization.json"), "utf8"),
      readFile(join(outputDir, "budget-allocation-ranking.csv"), "utf8"),
      readFile(join(outputDir, "reproduction-manifest.json"), "utf8")
    ]);
    const result = JSON.parse(resultText);
    const manifest = JSON.parse(manifestText);
    assert.equal(result.metadata.dataClassification, "public_data_seeded_synthetic");
    assert.equal(result.ranking.length, 6);
    assert.equal(result.selectedCandidate.id, result.ranking[0].id);
    assert.equal(rankingCsv.trim().split(/\r?\n/).length, 7);
    assert.equal(manifest.evidenceBoundary.institutionalValidation, "not_assessed");
    assert.equal(manifest.evidenceBoundary.purchasesOrWorkOrdersExecuted, false);
    for (const [name, expectedHash] of Object.entries(manifest.outputSha256)) {
      const content = await readFile(join(outputDir, name), "utf8");
      assert.equal(createHash("sha256").update(content).digest("hex"), expectedHash, name + " hash mismatch");
    }
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
