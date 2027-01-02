import test from "node:test";
import assert from "node:assert/strict";
import { diagnoseEmpiricalProtectionDemand } from "../../simulation/strategic/empirical-protection-demand-diagnostic.js";

test("empirical protection-demand diagnostic is deterministic and returns ordered empirical quantiles", () => {
  const input = {
    demandSamples: [90, 100, 110, 120, 130, 95, 105, 115, 125, 135, 98, 102],
    leadTimeSamplesDays: [25, 28, 30, 32, 35],
    reviewPeriodDays: 30,
    cycleServiceLevel: 0.99,
    parametricReorderPointUnits: 300,
    simulationCount: 5000,
    seedKey: "synthetic-dataset::TEST-SKU"
  };
  const first = diagnoseEmpiricalProtectionDemand(input);
  const second = diagnoseEmpiricalProtectionDemand(input);

  assert.deepEqual(first, second);
  assert.equal(first.status, "available_low_tail_resolution");
  assert.equal(first.diagnosticOnly, true);
  assert.equal(first.sourceTailSupportAdequate, false);
  assert.equal(first.expectedSourceUpperTailObservations, 0.05);
  assert.ok(first.warnings.includes("empirical_source_tail_support_below_minimum"));
  assert.equal(first.simulationCount, 5000);
  assert.equal(first.demandTrainingObservationCount, 12);
  assert.equal(first.completedOrderLeadTimeObservationCount, 5);
  assert.match(first.seedSha256, /^[a-f0-9]{64}$/);
  assert.ok(first.protectionDemandP50Units <= first.protectionDemandP90Units);
  assert.ok(first.protectionDemandP90Units <= first.protectionDemandP95Units);
  assert.ok(first.protectionDemandP95Units <= first.protectionDemandP99Units);
  assert.ok(first.protectionDemandP99Units <= first.empiricalReorderPointUnits);
  assert.equal(first.parametricReorderPointUnits, 300);
  assert.ok(first.parametricEmpiricalCycleServiceLevel >= 0);
  assert.equal(first.assumptions.length, 5);
});

test("constant demand and lead time produce the deterministic protection-period quantity", () => {
  const result = diagnoseEmpiricalProtectionDemand({
    demandSamples: Array(12).fill(100),
    leadTimeSamplesDays: Array(5).fill(30),
    reviewPeriodDays: 30,
    cycleServiceLevel: 0.95,
    simulationCount: 1000,
    seedKey: "constant-demand-and-lead-time"
  });

  assert.equal(result.status, "available_low_tail_resolution");
  assert.equal(result.sourceTailSupportAdequate, false);
  assert.ok(result.expectedSourceUpperTailObservations < result.minimumSourceUpperTailObservations);
  assert.equal(result.protectionDemandP50Units, 198);
  assert.equal(result.protectionDemandP90Units, 198);
  assert.equal(result.protectionDemandP95Units, 198);
  assert.equal(result.protectionDemandP99Units, 198);
  assert.equal(result.empiricalReorderPointUnits, 198);
});

test("low sample resolution in the upper tail is disclosed instead of treated as adequate", () => {
  const result = diagnoseEmpiricalProtectionDemand({
    demandSamples: Array.from({ length: 12 }, (_, index) => 80 + index * 2),
    leadTimeSamplesDays: [25, 30, 35, 40, 45],
    reviewPeriodDays: 30,
    cycleServiceLevel: 0.9999,
    simulationCount: 1000,
    seedKey: "synthetic-high-service-level"
  });

  assert.equal(result.status, "available_low_tail_resolution");
  assert.equal(result.tailResolutionAdequate, false);
  assert.ok(result.expectedUpperTailSamples < result.minimumUpperTailSamples);
  assert.ok(result.warnings.includes("empirical_monte_carlo_tail_resolution_below_minimum"));
  assert.ok(result.warnings.includes("empirical_source_tail_support_below_minimum"));
  assert.equal(result.assessment, "insufficient_tail_resolution");
});

test("diagnostic declines very long protection horizons rather than silently truncating them", () => {
  const result = diagnoseEmpiricalProtectionDemand({
    demandSamples: Array(12).fill(100),
    leadTimeSamplesDays: [800, 810, 820, 830, 840],
    reviewPeriodDays: 366,
    cycleServiceLevel: 0.99,
    simulationCount: 2000,
    seedKey: "synthetic-long-horizon"
  });

  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "maximum_observed_protection_period_exceeds_diagnostic_limit");
  assert.ok(result.maximumProtectionMonths > result.diagnosticLimitMonths);
  assert.equal(result.diagnosticOnly, true);
});

test("invalid empirical diagnostic inputs fail closed", () => {
  const valid = {
    demandSamples: Array(12).fill(100),
    leadTimeSamplesDays: [20, 25, 30, 35, 40],
    reviewPeriodDays: 30,
    cycleServiceLevel: 0.99,
    simulationCount: 2000,
    seedKey: "fixture"
  };
  assert.throws(() => diagnoseEmpiricalProtectionDemand({ ...valid, demandSamples: [] }), /demandSamples/);
  assert.throws(() => diagnoseEmpiricalProtectionDemand({ ...valid, leadTimeSamplesDays: [1, -1] }), /leadTimeSamplesDays/);
  assert.throws(() => diagnoseEmpiricalProtectionDemand({ ...valid, simulationCount: 999 }), /simulationCount/);
  assert.throws(() => diagnoseEmpiricalProtectionDemand({ ...valid, cycleServiceLevel: 1 }), /cycleServiceLevel/);
});
