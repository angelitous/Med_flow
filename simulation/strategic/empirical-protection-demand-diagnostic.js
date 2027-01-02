import { createHash } from "node:crypto";

export const EMPIRICAL_PROTECTION_DIAGNOSTIC_VERSION = "0.1.0";
const DAYS_PER_MONTH = 30.4375;
const MAX_PROTECTION_MONTHS = 24;
const MIN_UPPER_TAIL_SAMPLES = 30;
const MIN_SOURCE_TAIL_OBSERVATIONS = 5;

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function requireSamples(values, path) {
  if (!Array.isArray(values) || values.length === 0 ||
      values.some(value => typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
    throw new TypeError(path + " must be a non-empty array of finite non-negative numbers");
  }
}

function createSeededRandom(seedMaterial) {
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

function nearestRank(sortedValues, probability) {
  const rank = Math.max(1, Math.ceil(probability * sortedValues.length));
  return sortedValues[rank - 1];
}

/**
 * Empirically resamples uncensored monthly demand and completed-order lead times.
 * It assumes demand and lead time are independent, monthly demand is exchangeable,
 * and partial months accrue demand proportionally to their duration.
 */
export function diagnoseEmpiricalProtectionDemand({
  demandSamples,
  leadTimeSamplesDays,
  reviewPeriodDays,
  cycleServiceLevel,
  parametricReorderPointUnits = null,
  simulationCount = 20000,
  seedKey
}) {
  requireSamples(demandSamples, "demandSamples");
  requireSamples(leadTimeSamplesDays, "leadTimeSamplesDays");
  if (typeof reviewPeriodDays !== "number" || !Number.isFinite(reviewPeriodDays) ||
      reviewPeriodDays < 1 || reviewPeriodDays > 366) {
    throw new TypeError("reviewPeriodDays must be between 1 and 366");
  }
  if (typeof cycleServiceLevel !== "number" || cycleServiceLevel <= 0.5 || cycleServiceLevel > 0.9999) {
    throw new TypeError("cycleServiceLevel must be greater than 0.5 and at most 0.9999");
  }
  if (!Number.isInteger(simulationCount) || simulationCount < 1000 || simulationCount > 100000) {
    throw new TypeError("simulationCount must be an integer between 1000 and 100000");
  }
  if (typeof seedKey !== "string" || !seedKey.trim() || seedKey.length > 512) {
    throw new TypeError("seedKey must be a non-empty string of at most 512 characters");
  }
  if (parametricReorderPointUnits !== null &&
      (typeof parametricReorderPointUnits !== "number" ||
       !Number.isFinite(parametricReorderPointUnits) || parametricReorderPointUnits < 0)) {
    throw new TypeError("parametricReorderPointUnits must be null or a finite non-negative number");
  }

  const sortedDemandSamples = [...demandSamples].sort((left, right) => left - right);
  const sortedLeadTimeSamples = [...leadTimeSamplesDays].sort((left, right) => left - right);
  const maximumProtectionMonths = (sortedLeadTimeSamples.at(-1) + reviewPeriodDays) / DAYS_PER_MONTH;
  const seedMaterial = {
    version: EMPIRICAL_PROTECTION_DIAGNOSTIC_VERSION,
    seedKey,
    demandSamples: sortedDemandSamples,
    leadTimeSamplesDays: sortedLeadTimeSamples,
    reviewPeriodDays,
    cycleServiceLevel,
    simulationCount
  };
  const seeded = createSeededRandom(seedMaterial);

  if (maximumProtectionMonths > MAX_PROTECTION_MONTHS) {
    return {
      version: EMPIRICAL_PROTECTION_DIAGNOSTIC_VERSION,
      status: "unavailable",
      reason: "maximum_observed_protection_period_exceeds_diagnostic_limit",
      maximumProtectionMonths: round(maximumProtectionMonths),
      diagnosticLimitMonths: MAX_PROTECTION_MONTHS,
      seedSha256: seeded.seedSha256,
      demandTrainingObservationCount: sortedDemandSamples.length,
      completedOrderLeadTimeObservationCount: sortedLeadTimeSamples.length,
      reviewPeriodDays,
      targetCycleServiceLevel: cycleServiceLevel,
      simulationCount,
      diagnosticOnly: true
    };
  }

  const protectionDemand = new Float64Array(simulationCount);
  for (let simulation = 0; simulation < simulationCount; simulation++) {
    const leadTimeDays = sortedLeadTimeSamples[
      Math.floor(seeded.next() * sortedLeadTimeSamples.length)
    ];
    const protectionMonths = (leadTimeDays + reviewPeriodDays) / DAYS_PER_MONTH;
    const completeMonths = Math.floor(protectionMonths);
    const fractionalMonth = protectionMonths - completeMonths;
    let demandUnits = 0;
    for (let month = 0; month < completeMonths; month++) {
      const index = Math.floor(seeded.next() * sortedDemandSamples.length);
      demandUnits += sortedDemandSamples[index];
    }
    if (fractionalMonth > 0) {
      const index = Math.floor(seeded.next() * sortedDemandSamples.length);
      demandUnits += sortedDemandSamples[index] * fractionalMonth;
    }
    protectionDemand[simulation] = demandUnits;
  }

  const sortedProtectionDemand = Array.from(protectionDemand).sort((left, right) => left - right);
  const empiricalReorderPointUnits = Math.ceil(nearestRank(sortedProtectionDemand, cycleServiceLevel));
  const expectedUpperTailSamples = (1 - cycleServiceLevel) * simulationCount;
  const expectedSourceUpperTailObservations =
    (1 - cycleServiceLevel) * Math.min(sortedDemandSamples.length, sortedLeadTimeSamples.length);
  const monteCarloTailResolutionAdequate = expectedUpperTailSamples >= MIN_UPPER_TAIL_SAMPLES;
  const sourceTailSupportAdequate =
    expectedSourceUpperTailObservations >= MIN_SOURCE_TAIL_OBSERVATIONS;
  const tailResolutionAdequate = monteCarloTailResolutionAdequate && sourceTailSupportAdequate;
  const warnings = [];
  if (!monteCarloTailResolutionAdequate) {
    warnings.push("empirical_monte_carlo_tail_resolution_below_minimum");
  }
  if (!sourceTailSupportAdequate) {
    warnings.push("empirical_source_tail_support_below_minimum");
  }
  let parametricEmpiricalCycleServiceLevel = null;
  let parametricGapUnits = null;
  let assessment = "empirical_quantile_only";
  if (parametricReorderPointUnits !== null) {
    let covered = 0;
    for (const value of sortedProtectionDemand) {
      if (value <= parametricReorderPointUnits) covered++;
    }
    parametricEmpiricalCycleServiceLevel = covered / simulationCount;
    parametricGapUnits = Math.ceil(parametricReorderPointUnits) - empiricalReorderPointUnits;
    if (tailResolutionAdequate && parametricGapUnits < 0) {
      assessment = "parametric_reorder_point_below_empirical_quantile";
      warnings.push("parametric_reorder_point_below_empirical_quantile");
    } else if (!tailResolutionAdequate) {
      assessment = "insufficient_tail_resolution";
    } else {
      assessment = "parametric_reorder_point_at_or_above_empirical_quantile";
    }
  } else if (!tailResolutionAdequate) {
    assessment = "insufficient_tail_resolution";
  }

  return {
    version: EMPIRICAL_PROTECTION_DIAGNOSTIC_VERSION,
    status: tailResolutionAdequate ? "available" : "available_low_tail_resolution",
    method: "independent_empirical_bootstrap_of_monthly_demand_and_completed_order_lead_time",
    assessment,
    simulationCount,
    seedSha256: seeded.seedSha256,
    demandTrainingObservationCount: sortedDemandSamples.length,
    completedOrderLeadTimeObservationCount: sortedLeadTimeSamples.length,
    reviewPeriodDays,
    targetCycleServiceLevel: cycleServiceLevel,
    maximumProtectionMonths: round(maximumProtectionMonths),
    minimumUpperTailSamples: MIN_UPPER_TAIL_SAMPLES,
    expectedUpperTailSamples: round(expectedUpperTailSamples, 4),
    minimumSourceUpperTailObservations: MIN_SOURCE_TAIL_OBSERVATIONS,
    expectedSourceUpperTailObservations: round(expectedSourceUpperTailObservations, 4),
    monteCarloTailResolutionAdequate,
    sourceTailSupportAdequate,
    tailResolutionAdequate,
    protectionDemandP50Units: Math.ceil(nearestRank(sortedProtectionDemand, 0.5)),
    protectionDemandP90Units: Math.ceil(nearestRank(sortedProtectionDemand, 0.9)),
    protectionDemandP95Units: Math.ceil(nearestRank(sortedProtectionDemand, 0.95)),
    protectionDemandP99Units: Math.ceil(nearestRank(sortedProtectionDemand, 0.99)),
    empiricalReorderPointUnits,
    parametricReorderPointUnits,
    parametricEmpiricalCycleServiceLevel: parametricEmpiricalCycleServiceLevel === null
      ? null
      : round(parametricEmpiricalCycleServiceLevel, 6),
    parametricMinusEmpiricalRopUnits: parametricGapUnits,
    warnings,
    assumptions: [
      "Monthly demand observations are resampled as exchangeable periods from the uncensored training window.",
      "Demand and completed-order lead time are resampled independently because the dataset does not establish order-specific demand/lead-time dependence.",
      "Each complete month uses one sampled monthly demand total; a fractional month is scaled proportionally and assumes uniform within-month demand.",
      "Only fully fulfilled purchase orders define the replenishment lead-time sample; partial receipt events remain diagnostic and do not become extra orders.",
      "This is a diagnostic distribution check, not a replacement forecast, confidence interval, or automatic policy change."
    ],
    diagnosticOnly: true
  };
}
