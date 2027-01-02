import test from "node:test";
import assert from "node:assert/strict";
import { calibrateInventoryPolicy } from "../../simulation/strategic/inventory-calibration.js";

const policy = {
  cycleServiceLevelByCriticality: {
    critical: 0.99,
    essential: 0.97,
    routine: 0.95
  },
  validationMonths: 3,
  minimumTrainingMonths: 12,
  minimumLeadTimeEvents: 5,
  maxValidationWape: 0.5,
  reviewPeriodDays: 30
};

function monthAt(offset) {
  const year = 2025 + Math.floor(offset / 12);
  const month = offset % 12 + 1;
  return year + "-" + String(month).padStart(2, "0");
}

function makeInput({
  demandBasis = "unconstrained_demand",
  stockoutMonths = [],
  leadTimesDays = [30, 35, 25, 40, 28],
  maxStorageUnits = 1000
} = {}) {
  const config = {
    supplies: [{
      code: "TEST-SKU",
      label: "Synthetic test consumable",
      criticality: "critical",
      maxStorageUnits,
      baseMonthlyDemandUnits: 100,
      reorderPointUnits: 150,
      averageLeadTimeMonths: 1,
      leadTimeStdDevMonths: 0.2,
      supplierReliability: 0.9,
      unitCostMxn: 10
    }]
  };
  const demandObservations = Array.from({ length: 18 }, (_, index) => ({
    itemCode: "TEST-SKU",
    period: monthAt(index),
    demandUnits: index < 15 ? 100 + ((index % 4) - 1.5) * 8 : [110, 95, 105][index - 15],
    stockoutObserved: stockoutMonths.includes(index)
  }));
  const procurementEvents = leadTimesDays.map((days, index) => {
    const ordered = Date.UTC(2025, index, 1);
    const received = ordered + days * 86400000;
    return {
      itemCode: "TEST-SKU",
      orderedAt: new Date(ordered).toISOString().slice(0, 10),
      receivedAt: new Date(received).toISOString().slice(0, 10),
      status: "fulfilled",
      orderedUnits: 100,
      receivedUnits: 100,
      unitCostMxn: 10 + index
    };
  });
  return {
    config,
    dataset: {
      metadata: {
        datasetId: "synthetic-inventory-calibration-test-v1",
        sourceIds: ["synthetic-test-fixture"],
        dataClassification: "synthetic_fixture",
        demandBasis,
        periodStart: "2025-01",
        periodEnd: "2026-06"
      },
      demandObservations,
      procurementEvents
    },
    policy: structuredClone(policy)
  };
}

test("calibrates monthly demand, variable lead time, full-delivery reliability and weighted unit cost without mutating config", () => {
  const input = makeInput();
  const originalConfig = structuredClone(input.config);
  const report = calibrateInventoryPolicy(input);
  const item = report.items[0];

  assert.equal(report.metadata.status, "proposed_not_applied");
  assert.equal(report.metadata.evidenceBoundary, "synthetic_method_test_only");
  assert.deepEqual(report.summary, {
    configuredItems: 1,
    readyForHumanReview: 1,
    blocked: 0,
    noAutomaticConfigChanges: true,
    noProcurementOrInventoryActions: true
  });
  assert.equal(item.status, "ready_for_human_review");
  assert.equal(item.demand.meanMonthlyDemandUnits, 99.2);
  assert.equal(item.demand.trainingMonths, 15);
  assert.equal(item.demand.validationMonths, 3);
  assert.ok(item.demand.holdoutWape < 0.1);
  assert.ok(item.procurement.standardDeviationLeadTimeMonths > 0);
  assert.equal(item.procurement.fullDeliveryReliability, 1);
  assert.ok(item.procurement.weightedMeanUnitCostMxn > 10);
  assert.ok(item.recommendation.safetyStockUnits > 0);
  assert.ok(item.recommendation.reorderPointUnits > item.recommendation.safetyStockUnits);
  assert.ok(item.recommendation.feasibleWithinStorage);
  assert.equal(item.recommendation.proposedConfigPatch.baseMonthlyDemandUnits, 99.2);
  const empirical = item.diagnostics.empiricalProtectionDemand;
  assert.equal(empirical.status, "available_low_tail_resolution");
  assert.equal(empirical.sourceTailSupportAdequate, false);
  assert.equal(empirical.diagnosticOnly, true);
  assert.equal(empirical.demandTrainingObservationCount, 15);
  assert.equal(empirical.completedOrderLeadTimeObservationCount, 5);
  assert.equal(empirical.parametricReorderPointUnits, item.recommendation.reorderPointUnits);
  assert.equal(Object.hasOwn(item.demand, "trainingDemandUnits"), false);
  assert.equal(Object.hasOwn(item.demand, "trainingDemandByPeriod"), false);
  assert.equal(Object.hasOwn(item.procurement, "leadTimeSamplesDays"), false);
  assert.equal(Object.hasOwn(item.procurement, "trainingLeadTimeSamplesDays"), false);
  assert.equal(Object.hasOwn(item.procurement, "completedLeadTimeByOrderMonth"), false);
  assert.ok(empirical.parametricEmpiricalCycleServiceLevel >= 0);
  assert.deepEqual(
    empirical,
    calibrateInventoryPolicy(input).items[0].diagnostics.empiricalProtectionDemand
  );
  assert.deepEqual(input.config, originalConfig);
});

test("pairs monthly demand with completed orders in the same training month without changing the parametric proposal", () => {
  function pairedInput(reverseLeadTimes = false) {
    const input = makeInput();
    input.dataset.demandObservations = input.dataset.demandObservations.map((row, index) =>
      index < 15 ? { ...row, demandUnits: 100 + index * 5 } : row
    );
    const leadTimes = Array.from({ length: 15 }, (_, index) => 10 + index * 4);
    input.dataset.procurementEvents = leadTimes.map((_, index) => {
      const days = reverseLeadTimes ? leadTimes[leadTimes.length - index - 1] : leadTimes[index];
      const ordered = Date.UTC(2025, index, 1);
      const received = ordered + days * 86400000;
      return {
        itemCode: "TEST-SKU",
        orderedAt: new Date(ordered).toISOString().slice(0, 10),
        receivedAt: new Date(received).toISOString().slice(0, 10),
        status: "fulfilled",
        orderedUnits: 100,
        receivedUnits: 100,
        unitCostMxn: 10 + index
      };
    });
    input.policy.empiricalSimulationCount = 5000;
    return input;
  }

  const positivelyCoupled = calibrateInventoryPolicy(pairedInput(false)).items[0];
  const negativelyCoupled = calibrateInventoryPolicy(pairedInput(true)).items[0];
  const positiveJoint = positivelyCoupled.diagnostics.jointDemandLeadTime;
  const negativeJoint = negativelyCoupled.diagnostics.jointDemandLeadTime;

  assert.equal(positivelyCoupled.status, "ready_for_human_review");
  assert.equal(negativeJoint.status, "available_low_tail_resolution");
  assert.equal(positiveJoint.status, "available_low_tail_resolution");
  assert.equal(positiveJoint.matchedRegimeMonths, 15);
  assert.equal(positiveJoint.monthlyDemandLeadTimePearsonCorrelation, 1);
  assert.equal(negativeJoint.monthlyDemandLeadTimePearsonCorrelation, -1);
  assert.equal(positiveJoint.completedOrdersRepresented, 15);
  assert.ok(positiveJoint.jointEmpiricalReorderPointUnits >
    negativeJoint.jointEmpiricalReorderPointUnits);
  assert.equal(
    positiveJoint.independentEmpiricalReorderPointUnits,
    negativelyCoupled.diagnostics.empiricalProtectionDemand.empiricalReorderPointUnits
  );
  assert.equal(
    positiveJoint.parametricReorderPointUnits,
    positivelyCoupled.recommendation.reorderPointUnits
  );
  assert.equal(
    positiveJoint.parametricReorderPointUnits,
    negativeJoint.parametricReorderPointUnits
  );
  assert.ok(positivelyCoupled.recommendation.proposedConfigPatch);
});

test("excludes holdout-month purchase orders and orders completed after the training cut-off from empirical pairing", () => {
  const input = makeInput();
  input.dataset.procurementEvents.push(
    {
      itemCode: "TEST-SKU",
      orderedAt: "2026-04-01",
      receivedAt: "2026-04-20",
      status: "fulfilled",
      orderedUnits: 100,
      receivedUnits: 100,
      unitCostMxn: 15
    },
    {
      itemCode: "TEST-SKU",
      orderedAt: "2026-02-01",
      receivedAt: "2026-04-01",
      status: "fulfilled",
      orderedUnits: 100,
      receivedUnits: 100,
      unitCostMxn: 16
    }
  );
  const item = calibrateInventoryPolicy(input).items[0];

  assert.equal(item.procurement.leadTimeEventCount, 5);
  assert.equal(item.procurement.allCompletedLeadTimeEventCount, 7);
  assert.equal(item.procurement.meanLeadTimeDays, 31.6);
  assert.equal(item.diagnostics.empiricalProtectionDemand.completedOrderLeadTimeObservationCount, 5);
  assert.equal(item.procurement.leadTimeFitWindowEnd, "2026-03-31");
  assert.equal(item.procurement.supplierReliabilityObservationScope,
    "all_supplied_order_summaries_in_dataset_period");
  assert.equal(item.procurement.weightedUnitCostObservationScope,
    "all_received_units_in_dataset_period");
  assert.equal(item.diagnostics.jointDemandLeadTime.matchedRegimeMonths, 5);
  assert.equal(item.diagnostics.jointDemandLeadTime.status, "unavailable");
  assert.equal(
    item.diagnostics.jointDemandLeadTime.reason,
    "insufficient_matched_monthly_demand_and_completed_order_lead_time_regimes"
  );
});

test("excludes stockout-censored issue data instead of treating constrained issues as true demand", () => {
  const input = makeInput({
    demandBasis: "issued_units",
    stockoutMonths: [0, 1, 2, 3, 4, 5]
  });
  const report = calibrateInventoryPolicy(input);
  const item = report.items[0];

  assert.equal(item.status, "blocked");
  assert.ok(item.problems.includes("training_periods_missing_or_stockout_censored"));
  assert.deepEqual(item.demand.censoredPeriods, [
    "2025-01", "2025-02", "2025-03", "2025-04", "2025-05", "2025-06"
  ]);
  assert.equal(item.recommendation, null);

  const sufficientEvidence = makeInput();
  sufficientEvidence.dataset.procurementEvents.push({
    itemCode: "TEST-SKU",
    orderedAt: "2025-06-01",
    promisedAt: "2025-06-20",
    receivedAt: "2025-06-30",
    status: "partial",
    orderedUnits: 100,
    receivedUnits: 50,
    unitCostMxn: 20
  });
  const sufficientItem = calibrateInventoryPolicy(sufficientEvidence).items[0];
  assert.equal(sufficientItem.status, "ready_for_human_review");
  assert.equal(sufficientItem.procurement.leadTimeEventCount, 5);
  assert.equal(sufficientItem.procurement.receivedEvents, 6);
  assert.equal(sufficientItem.procurement.meanLeadTimeDays, 31.6);
  assert.equal(sufficientItem.procurement.fullDeliveryReliability, 0.833333);
  assert.equal(sufficientItem.procurement.weightedMeanUnitCostMxn, 12.7273);
});

test("uses explicitly supplied unmet-demand estimates for stockout-censored issue data", () => {
  const input = makeInput({
    demandBasis: "issued_plus_estimated_unmet",
    stockoutMonths: [0, 1]
  });
  input.dataset.demandObservations = input.dataset.demandObservations.map(row => ({
    ...row,
    ...(row.stockoutObserved ? { estimatedUnmetDemandUnits: 20 } : {})
  }));
  const report = calibrateInventoryPolicy(input);
  const item = report.items[0];

  assert.equal(item.status, "ready_for_human_review");
  assert.equal(item.demand.censoredPeriods.length, 0);
  assert.ok(item.demand.meanMonthlyDemandUnits > 100);
});

test("blocks recommendations when temporal validation exceeds the explicit WAPE policy", () => {
  const input = makeInput();
  input.dataset.demandObservations = input.dataset.demandObservations.map(row =>
    row.period >= "2026-04"
      ? { ...row, demandUnits: 250 }
      : row
  );
  input.policy = { ...policy, maxValidationWape: 0.1 };
  const item = calibrateInventoryPolicy(input).items[0];
  assert.equal(item.status, "blocked");
  assert.ok(item.problems.includes("holdout_wape_exceeds_policy_limit"));
  assert.equal(item.recommendation.proposedConfigPatch, null);
});

test("blocks a reorder point that cannot fit within configured storage instead of silently clipping it", () => {
  const input = makeInput({ maxStorageUnits: 100 });
  const item = calibrateInventoryPolicy(input).items[0];
  assert.equal(item.status, "blocked");
  assert.ok(item.problems.includes("recommended_reorder_point_exceeds_storage_capacity"));
  assert.equal(item.recommendation.feasibleWithinStorage, false);
  assert.equal(item.recommendation.proposedConfigPatch, null);
});

test("blocks sparse procurement evidence and never infers lead-time variance from fewer than the policy minimum", () => {
  const input = makeInput({ leadTimesDays: [30, 35, 25, 40] });
  const item = calibrateInventoryPolicy(input).items[0];
  assert.equal(item.status, "blocked");
  assert.ok(item.problems.includes("insufficient_completed_procurement_events_for_lead_time"));
});

test("partial receipts affect received cost and delivery reliability but never completed-order lead time", () => {
  const input = makeInput({ leadTimesDays: [30, 35, 25, 40] });
  input.dataset.procurementEvents.push({
    itemCode: "TEST-SKU",
    orderedAt: "2025-05-01",
    promisedAt: "2025-05-20",
    receivedAt: "2025-05-26",
    status: "partial",
    orderedUnits: 100,
    receivedUnits: 50,
    unitCostMxn: 20
  });

  const item = calibrateInventoryPolicy(input).items[0];
  assert.equal(item.procurement.fullDeliveryEvents, 4);
  assert.equal(item.procurement.partialDeliveryEvents, 1);
  assert.equal(item.procurement.receivedEvents, 5);
  assert.equal(item.procurement.leadTimeEventCount, 4);
  assert.equal(item.procurement.fullDeliveryReliability, 0.8);
  assert.equal(item.procurement.weightedReceivedUnits, 450);
  assert.equal(item.procurement.weightedMeanUnitCostMxn, 12.4444);
  assert.equal(item.status, "blocked");
  assert.ok(item.problems.includes("insufficient_completed_procurement_events_for_lead_time"));
  assert.equal(item.recommendation, null);
});

test("low empirical tail resolution warns without silently blocking or changing the parametric proposal", () => {
  const input = makeInput();
  input.policy.empiricalSimulationCount = 1000;
  input.policy.cycleServiceLevelByCriticality.critical = 0.9999;
  const item = calibrateInventoryPolicy(input).items[0];
  const diagnostic = item.diagnostics.empiricalProtectionDemand;

  assert.equal(item.status, "ready_for_human_review");
  assert.ok(item.recommendation.proposedConfigPatch);
  assert.equal(diagnostic.status, "available_low_tail_resolution");
  assert.equal(diagnostic.tailResolutionAdequate, false);
  assert.ok(diagnostic.warnings.includes("empirical_monte_carlo_tail_resolution_below_minimum"));
  assert.ok(diagnostic.warnings.includes("empirical_source_tail_support_below_minimum"));
  assert.equal(item.recommendation.reorderPointUnits, diagnostic.parametricReorderPointUnits);
});

test("requires explicit service-level targets and auditable source metadata", () => {
  const input = makeInput();
  delete input.policy.cycleServiceLevelByCriticality.routine;
  assert.throws(() => calibrateInventoryPolicy(input), /cycleServiceLevelByCriticality.routine/);

  const noSources = makeInput();
  noSources.dataset.metadata.sourceIds = [];
  assert.throws(() => calibrateInventoryPolicy(noSources), /sourceIds/);

  const unauthorized = makeInput();
  unauthorized.dataset.metadata.dataClassification = "institution_authorized";
  assert.throws(() => calibrateInventoryPolicy(unauthorized), /authorizationReference/);
});

test("rejects duplicate monthly observations and inconsistent procurement event states", () => {
  const duplicate = makeInput();
  duplicate.dataset.demandObservations.push({ ...duplicate.dataset.demandObservations[0] });
  assert.throws(() => calibrateInventoryPolicy(duplicate), /duplicates an item\/month/);

  const inconsistent = makeInput();
  inconsistent.dataset.procurementEvents[0].status = "fulfilled";
  inconsistent.dataset.procurementEvents[0].receivedUnits = 90;
  assert.throws(() => calibrateInventoryPolicy(inconsistent), /fulfilled events must be received in full/);
});
