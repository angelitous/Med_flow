import test from "node:test";
import assert from "node:assert/strict";
import { diagnoseJointDemandLeadTimeRegimes } from "../../simulation/strategic/joint-demand-lead-time-regime-diagnostic.js";

function regimes({ demand = Array.from({ length: 12 }, (_, index) => 100 + index * 10),
  lead = Array.from({ length: 12 }, (_, index) => 10 + index * 5) } = {}) {
  return demand.map((demandUnits, index) => ({
    period: "2025-" + String(index + 1).padStart(2, "0"),
    demandUnits,
    meanCompletedLeadTimeDays: lead[index],
    completedOrderCount: index % 3 + 1
  }));
}

const base = {
  minimumMatchedRegimeMonths: 12,
  reviewPeriodDays: 30,
  cycleServiceLevel: 0.95,
  simulationCount: 5000,
  parametricReorderPointUnits: 400,
  independentEmpiricalReorderPointUnits: 350,
  seedKey: "synthetic-joint-regime-fixture"
};

test("paired monthly bootstrap is deterministic and captures positive demand/lead-time co-movement", () => {
  const monthlyRegimes = regimes();
  const first = diagnoseJointDemandLeadTimeRegimes({ ...base, monthlyRegimes });
  const second = diagnoseJointDemandLeadTimeRegimes({ ...base, monthlyRegimes });

  assert.deepEqual(first, second);
  assert.equal(first.status, "available");
  assert.equal(first.diagnosticOnly, true);
  assert.equal(first.method, "paired_calendar_month_bootstrap_of_demand_and_completed_order_lead_time");
  assert.equal(first.matchedRegimeMonths, 12);
  assert.equal(first.completedOrdersRepresented, 24);
  assert.equal(first.monthlyDemandLeadTimePearsonCorrelation, 1);
  assert.ok(first.jointEmpiricalReorderPointUnits > first.independentEmpiricalReorderPointUnits);
  assert.ok(first.jointMinusIndependentReorderPointUnits > 0);
  assert.ok(first.parametricJointEmpiricalCycleServiceLevel < base.cycleServiceLevel);
  assert.match(first.seedSha256, /^[a-f0-9]{64}$/);
});

test("negative month-level dependence is preserved rather than destroyed by independent resampling", () => {
  const positive = diagnoseJointDemandLeadTimeRegimes({
    ...base,
    monthlyRegimes: regimes()
  });
  const negative = diagnoseJointDemandLeadTimeRegimes({
    ...base,
    monthlyRegimes: regimes({ lead: Array.from({ length: 12 }, (_, index) => 65 - index * 5) })
  });

  assert.equal(negative.monthlyDemandLeadTimePearsonCorrelation, -1);
  assert.ok(positive.jointEmpiricalReorderPointUnits > negative.jointEmpiricalReorderPointUnits);
});

test("insufficient paired months are unavailable and are not imputed", () => {
  const result = diagnoseJointDemandLeadTimeRegimes({
    ...base,
    monthlyRegimes: regimes().slice(0, 11)
  });

  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "insufficient_matched_monthly_demand_and_completed_order_lead_time_regimes");
  assert.equal(result.matchedRegimeMonths, 11);
  assert.equal(result.minimumMatchedRegimeMonths, 12);
  assert.equal(result.diagnosticOnly, true);
});

test("protection periods beyond 24 months are unavailable rather than clipped", () => {
  const monthlyRegimes = regimes().map(row => ({
    ...row,
    meanCompletedLeadTimeDays: 800
  }));
  const result = diagnoseJointDemandLeadTimeRegimes({
    ...base,
    monthlyRegimes
  });

  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "maximum_observed_protection_period_exceeds_diagnostic_limit");
  assert.ok(result.maximumProtectionMonths > result.diagnosticLimitMonths);
});

test("duplicate paired calendar months and invalid inputs fail closed", () => {
  const monthlyRegimes = regimes();
  assert.throws(() => diagnoseJointDemandLeadTimeRegimes({
    ...base,
    monthlyRegimes: [...monthlyRegimes, monthlyRegimes[0]]
  }), /at most one row per calendar month/);
  assert.throws(() => diagnoseJointDemandLeadTimeRegimes({
    ...base,
    monthlyRegimes: [{ ...monthlyRegimes[0], meanCompletedLeadTimeDays: -1 }]
  }), /valid paired monthly demand/);
  assert.throws(() => diagnoseJointDemandLeadTimeRegimes({
    ...base,
    monthlyRegimes,
    minimumMatchedRegimeMonths: 5
  }), /minimumMatchedRegimeMonths/);
});
