import { createHash } from "node:crypto";

export const JOINT_DEMAND_LEAD_TIME_DIAGNOSTIC_VERSION = "0.1.0";
const DAYS_PER_MONTH = 30.4375;
const MIN_UPPER_TAIL_SAMPLES = 30;
const MIN_SOURCE_TAIL_REGIMES = 5;

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function seededRandom(seedMaterial) {
  const seedSha256 = createHash("sha256").update(JSON.stringify(seedMaterial)).digest("hex");
  let state = Number.parseInt(seedSha256.slice(0, 8), 16) >>> 0;
  if (state === 0) state = 0x9e3779b9;
  return {
    seedSha256,
    next() {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    }
  };
}

function pearsonCorrelation(rows) {
  const meanDemand = rows.reduce((sum, row) => sum + row.demandUnits, 0) / rows.length;
  const meanLead = rows.reduce((sum, row) => sum + row.meanCompletedLeadTimeDays, 0) / rows.length;
  let covariance = 0;
  let demandVariance = 0;
  let leadVariance = 0;
  for (const row of rows) {
    const demandDelta = row.demandUnits - meanDemand;
    const leadDelta = row.meanCompletedLeadTimeDays - meanLead;
    covariance += demandDelta * leadDelta;
    demandVariance += demandDelta ** 2;
    leadVariance += leadDelta ** 2;
  }
  if (demandVariance === 0 || leadVariance === 0) return null;
  return round(covariance / Math.sqrt(demandVariance * leadVariance), 6);
}

function nearestRank(sortedValues, probability) {
  return sortedValues[Math.max(0, Math.ceil(probability * sortedValues.length) - 1)];
}

export function diagnoseJointDemandLeadTimeRegimes({
  monthlyRegimes,
  minimumMatchedRegimeMonths = 12,
  reviewPeriodDays,
  cycleServiceLevel,
  simulationCount = 20000,
  parametricReorderPointUnits = null,
  independentEmpiricalReorderPointUnits = null,
  seedKey
}) {
  if (!Array.isArray(monthlyRegimes) ||
      monthlyRegimes.some(row => !row || typeof row !== "object" ||
        typeof row.period !== "string" ||
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.period) ||
        typeof row.demandUnits !== "number" || !Number.isFinite(row.demandUnits) || row.demandUnits < 0 ||
        typeof row.meanCompletedLeadTimeDays !== "number" ||
        !Number.isFinite(row.meanCompletedLeadTimeDays) || row.meanCompletedLeadTimeDays < 0 ||
        !Number.isInteger(row.completedOrderCount) || row.completedOrderCount < 1)) {
    throw new TypeError("monthlyRegimes must contain valid paired monthly demand and completed-order lead-time observations");
  }
  if (new Set(monthlyRegimes.map(row => row.period)).size !== monthlyRegimes.length) {
    throw new TypeError("monthlyRegimes must contain at most one row per calendar month");
  }
  if (!Number.isInteger(minimumMatchedRegimeMonths) ||
      minimumMatchedRegimeMonths < 6 || minimumMatchedRegimeMonths > 120) {
    throw new TypeError("minimumMatchedRegimeMonths must be an integer between 6 and 120");
  }
  if (typeof reviewPeriodDays !== "number" || !Number.isFinite(reviewPeriodDays) ||
      reviewPeriodDays < 1 || reviewPeriodDays > 366) {
    throw new TypeError("reviewPeriodDays must be between 1 and 366");
  }
  if (typeof cycleServiceLevel !== "number" ||
      cycleServiceLevel <= 0.5 || cycleServiceLevel > 0.9999) {
    throw new TypeError("cycleServiceLevel must be greater than 0.5 and at most 0.9999");
  }
  if (!Number.isInteger(simulationCount) || simulationCount < 1000 || simulationCount > 100000) {
    throw new TypeError("simulationCount must be an integer between 1000 and 100000");
  }
  if (typeof seedKey !== "string" || !seedKey.trim() || seedKey.length > 512) {
    throw new TypeError("seedKey must be a non-empty string of at most 512 characters");
  }
  for (const [key, value] of [
    ["parametricReorderPointUnits", parametricReorderPointUnits],
    ["independentEmpiricalReorderPointUnits", independentEmpiricalReorderPointUnits]
  ]) {
    if (value !== null && value !== undefined &&
        (typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
      throw new TypeError(key + " must be null or a finite non-negative number");
    }
  }

  const sortedRegimes = [...monthlyRegimes].sort((left, right) => left.period.localeCompare(right.period));
  const seedMaterial = {
    version: JOINT_DEMAND_LEAD_TIME_DIAGNOSTIC_VERSION,
    seedKey,
    monthlyRegimes: sortedRegimes,
    minimumMatchedRegimeMonths,
    reviewPeriodDays,
    cycleServiceLevel,
    simulationCount
  };
  const random = seededRandom(seedMaterial);
  const observedPeriods = sortedRegimes.map(row => row.period);
  const tailSamples = (1 - cycleServiceLevel) * simulationCount;
  const expectedObservedUpperTailRegimes = (1 - cycleServiceLevel) * sortedRegimes.length;
  const maximumProtectionMonths = sortedRegimes.length > 0
    ? (Math.max(...sortedRegimes.map(row => row.meanCompletedLeadTimeDays)) + reviewPeriodDays) / DAYS_PER_MONTH
    : null;
  if (maximumProtectionMonths !== null && maximumProtectionMonths > 24) {
    return {
      version: JOINT_DEMAND_LEAD_TIME_DIAGNOSTIC_VERSION,
      status: "unavailable",
      reason: "maximum_observed_protection_period_exceeds_diagnostic_limit",
      maximumProtectionMonths: round(maximumProtectionMonths),
      diagnosticLimitMonths: 24,
      matchedRegimeMonths: sortedRegimes.length,
      minimumMatchedRegimeMonths,
      observedPeriods,
      reviewPeriodDays,
      targetCycleServiceLevel: cycleServiceLevel,
      simulationCount,
      seedSha256: random.seedSha256,
      diagnosticOnly: true
    };
  }

  if (sortedRegimes.length < minimumMatchedRegimeMonths) {
    return {
      version: JOINT_DEMAND_LEAD_TIME_DIAGNOSTIC_VERSION,
      status: "unavailable",
      reason: "insufficient_matched_monthly_demand_and_completed_order_lead_time_regimes",
      matchedRegimeMonths: sortedRegimes.length,
      minimumMatchedRegimeMonths,
      observedPeriods,
      reviewPeriodDays,
      targetCycleServiceLevel: cycleServiceLevel,
      simulationCount,
      seedSha256: random.seedSha256,
      diagnosticOnly: true
    };
  }

  const protectionDemand = new Float64Array(simulationCount);
  for (let index = 0; index < simulationCount; index++) {
    const regime = sortedRegimes[Math.floor(random.next() * sortedRegimes.length)];
    const protectionMonths = (regime.meanCompletedLeadTimeDays + reviewPeriodDays) / DAYS_PER_MONTH;
    protectionDemand[index] = regime.demandUnits * protectionMonths;
  }
  const sortedProtectionDemand = Array.from(protectionDemand).sort((left, right) => left - right);
  const empiricalReorderPointUnits = Math.ceil(nearestRank(sortedProtectionDemand, cycleServiceLevel));
  const monteCarloTailResolutionAdequate = tailSamples >= MIN_UPPER_TAIL_SAMPLES;
  const sourceTailSupportAdequate = expectedObservedUpperTailRegimes >= MIN_SOURCE_TAIL_REGIMES;
  const tailResolutionAdequate = monteCarloTailResolutionAdequate && sourceTailSupportAdequate;
  const warnings = [];
  if (!monteCarloTailResolutionAdequate) {
    warnings.push("joint_empirical_monte_carlo_tail_resolution_below_minimum");
  }
  if (!sourceTailSupportAdequate) {
    warnings.push("joint_empirical_source_tail_support_below_minimum");
  }
  let parametricCoverage = null;
  if (parametricReorderPointUnits !== null && parametricReorderPointUnits !== undefined) {
    let covered = 0;
    for (const value of sortedProtectionDemand) {
      if (value <= parametricReorderPointUnits) covered++;
    }
    parametricCoverage = round(covered / simulationCount, 6);
    if (tailResolutionAdequate && parametricCoverage < cycleServiceLevel) {
      warnings.push("parametric_rop_below_joint_empirical_service_target");
    }
  }
  const jointMinusIndependent = independentEmpiricalReorderPointUnits === null ||
      independentEmpiricalReorderPointUnits === undefined
    ? null
    : empiricalReorderPointUnits - Math.ceil(independentEmpiricalReorderPointUnits);

  return {
    version: JOINT_DEMAND_LEAD_TIME_DIAGNOSTIC_VERSION,
    status: tailResolutionAdequate ? "available" : "available_low_tail_resolution",
    method: "paired_calendar_month_bootstrap_of_demand_and_completed_order_lead_time",
    matchedRegimeMonths: sortedRegimes.length,
    minimumMatchedRegimeMonths,
    observedPeriods,
    completedOrdersRepresented: sortedRegimes.reduce((sum, row) => sum + row.completedOrderCount, 0),
    monthlyDemandLeadTimePearsonCorrelation: pearsonCorrelation(sortedRegimes),
    simulationCount,
    seedSha256: random.seedSha256,
    reviewPeriodDays,
    targetCycleServiceLevel: cycleServiceLevel,
    minimumUpperTailSamples: MIN_UPPER_TAIL_SAMPLES,
    expectedUpperTailSamples: round(tailSamples, 4),
    minimumSourceUpperTailRegimes: MIN_SOURCE_TAIL_REGIMES,
    expectedSourceUpperTailRegimes: round(expectedObservedUpperTailRegimes, 4),
    monteCarloTailResolutionAdequate,
    sourceTailSupportAdequate,
    tailResolutionAdequate,
    protectionDemandP50Units: Math.ceil(nearestRank(sortedProtectionDemand, 0.5)),
    protectionDemandP90Units: Math.ceil(nearestRank(sortedProtectionDemand, 0.9)),
    protectionDemandP95Units: Math.ceil(nearestRank(sortedProtectionDemand, 0.95)),
    protectionDemandP99Units: Math.ceil(nearestRank(sortedProtectionDemand, 0.99)),
    jointEmpiricalReorderPointUnits: empiricalReorderPointUnits,
    independentEmpiricalReorderPointUnits: independentEmpiricalReorderPointUnits ?? null,
    jointMinusIndependentReorderPointUnits: jointMinusIndependent,
    parametricReorderPointUnits: parametricReorderPointUnits ?? null,
    parametricJointEmpiricalCycleServiceLevel: parametricCoverage,
    warnings,
    assumptions: [
      "Only uncensored training-month demand is paired with fully completed purchase orders placed in the same calendar month.",
      "Multiple completed orders in a month are summarized to their arithmetic mean lead time; the month remains one regime, not multiple independent months.",
      "The paired-month resampling preserves observed contemporaneous demand/lead-time co-movement but does not estimate causality or within-month order-level dependence.",
      "The monthly demand rate is treated as constant across the sampled protection interval; within-month timing and serial persistence are not represented.",
      "Months without a completed order are not imputed and do not enter the paired regime sample.",
      "This is a historical dependence diagnostic, not a causal forecast, counterfactual emergency scenario, confidence interval, or automatic policy change."
    ],
    diagnosticOnly: true
  };
}
