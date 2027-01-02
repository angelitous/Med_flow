import { createHash } from "node:crypto";
import { diagnoseEmpiricalProtectionDemand } from "./empirical-protection-demand-diagnostic.js";
import { diagnoseJointDemandLeadTimeRegimes } from "./joint-demand-lead-time-regime-diagnostic.js";

export const INVENTORY_CALIBRATION_VERSION = "0.4.0";
const DAYS_PER_MONTH = 30.4375;
const CLASSIFICATIONS = new Set([
  "synthetic_fixture",
  "public_aggregate",
  "institution_authorized"
]);
const DEMAND_BASES = new Set([
  "unconstrained_demand",
  "issued_units",
  "issued_plus_estimated_unmet"
]);
const EVENT_STATUSES = new Set(["fulfilled", "partial", "failed", "cancelled"]);
const CRITICALITIES = ["critical", "essential", "routine"];

function fail(path, message) {
  throw new TypeError(path + ": " + message);
}

function requireObject(value, path) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(path, "must be an object");
}

function requireText(value, path, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    fail(path, "must be a non-empty string of at most " + max + " characters");
  }
}

function requireFinite(value, path, { min = 0, max = Number.POSITIVE_INFINITY, exclusiveMin = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) ||
      (exclusiveMin ? value <= min : value < min) || value > max) {
    fail(path, "must be a finite number in the permitted range");
  }
}

function parseMonth(value, path) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    fail(path, "must use YYYY-MM format");
  }
  const [year, month] = value.split("-").map(Number);
  return year * 12 + month - 1;
}

function parseDate(value, path) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    fail(path, "must use YYYY-MM-DD format");
  }
  const timestamp = Date.parse(value + "T00:00:00.000Z");
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    fail(path, "must be a valid calendar date");
  }
  return timestamp;
}

function monthLabel(index) {
  const year = Math.floor(index / 12);
  const month = index % 12 + 1;
  return year + "-" + String(month).padStart(2, "0");
}

function monthEndTimestamp(index) {
  const year = Math.floor(index / 12);
  const month = index % 12 + 1;
  return Date.UTC(year, month, 0, 23, 59, 59, 999);
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sampleStandardDeviation(values) {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
}

// Acklam's inverse-normal approximation; input is a probability, not a fill-rate target.
function inverseStandardNormal(probability) {
  if (!(probability > 0 && probability < 1)) throw new RangeError("probability must be between zero and one");
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.383577518672690e2, -3.066479806614716e1, 2.506628277459239
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1,
    2.445134137142996, 3.754408661907416
  ];
  const low = 0.02425;
  const high = 1 - low;
  if (probability < low) {
    const q = Math.sqrt(-2 * Math.log(probability));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (probability > high) {
    const q = Math.sqrt(-2 * Math.log(1 - probability));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = probability - 0.5;
  const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

function validatePolicy(policy) {
  requireObject(policy, "policy");
  requireObject(policy.cycleServiceLevelByCriticality, "policy.cycleServiceLevelByCriticality");
  for (const criticality of CRITICALITIES) {
    requireFinite(
      policy.cycleServiceLevelByCriticality[criticality],
      "policy.cycleServiceLevelByCriticality." + criticality,
      { min: 0.5, max: 0.9999, exclusiveMin: true }
    );
  }
  const validationMonths = policy.validationMonths ?? 3;
  const minimumTrainingMonths = policy.minimumTrainingMonths ?? 12;
  const minimumLeadTimeEvents = policy.minimumLeadTimeEvents ?? 5;
  const maxValidationWape = policy.maxValidationWape ?? 0.5;
  const reviewPeriodDays = policy.reviewPeriodDays ?? 30;
  const empiricalSimulationCount = policy.empiricalSimulationCount ?? 20000;
  const minimumJointRegimeMonths = policy.minimumJointRegimeMonths ?? 12;
  requireFinite(validationMonths, "policy.validationMonths", { min: 1, max: 12 });
  requireFinite(minimumTrainingMonths, "policy.minimumTrainingMonths", { min: 6, max: 120 });
  requireFinite(minimumLeadTimeEvents, "policy.minimumLeadTimeEvents", { min: 3, max: 10000 });
  requireFinite(maxValidationWape, "policy.maxValidationWape", { min: 0, max: 5 });
  requireFinite(reviewPeriodDays, "policy.reviewPeriodDays", { min: 1, max: 366 });
  requireFinite(empiricalSimulationCount, "policy.empiricalSimulationCount", { min: 1000, max: 100000 });
  requireFinite(minimumJointRegimeMonths, "policy.minimumJointRegimeMonths", { min: 6, max: 120 });
  for (const [key, value] of Object.entries({
    validationMonths,
    minimumTrainingMonths,
    minimumLeadTimeEvents,
    empiricalSimulationCount,
    minimumJointRegimeMonths
  })) {
    if (!Number.isInteger(value)) fail("policy." + key, "must be an integer");
  }
  return {
    validationMonths,
    minimumTrainingMonths,
    minimumLeadTimeEvents,
    maxValidationWape,
    reviewPeriodDays,
    empiricalSimulationCount,
    minimumJointRegimeMonths,
    cycleServiceLevelByCriticality: { ...policy.cycleServiceLevelByCriticality }
  };
}

function validateDataset(dataset, config) {
  requireObject(dataset, "dataset");
  requireObject(dataset.metadata, "dataset.metadata");
  const metadata = dataset.metadata;
  requireText(metadata.datasetId, "dataset.metadata.datasetId");
  if (!CLASSIFICATIONS.has(metadata.dataClassification)) {
    fail("dataset.metadata.dataClassification", "must be synthetic_fixture, public_aggregate or institution_authorized");
  }
  if (metadata.dataClassification === "institution_authorized") {
    requireText(metadata.authorizationReference, "dataset.metadata.authorizationReference");
  }
  if (!Array.isArray(metadata.sourceIds) || metadata.sourceIds.length === 0 ||
      metadata.sourceIds.some(value => typeof value !== "string" || !value.trim())) {
    fail("dataset.metadata.sourceIds", "must contain at least one non-empty source identifier");
  }
  if (!DEMAND_BASES.has(metadata.demandBasis)) {
    fail("dataset.metadata.demandBasis", "must be unconstrained_demand, issued_units or issued_plus_estimated_unmet");
  }
  const start = parseMonth(metadata.periodStart, "dataset.metadata.periodStart");
  const end = parseMonth(metadata.periodEnd, "dataset.metadata.periodEnd");
  if (end < start || end - start + 1 > 120) fail("dataset.metadata.periodEnd", "period must span 1 to 120 months");
  if (!Array.isArray(config?.supplies) || config.supplies.length === 0) {
    fail("config.supplies", "must contain at least one supply item");
  }
  for (const [index, item] of config.supplies.entries()) {
    const path = "config.supplies[" + index + "]";
    requireObject(item, path);
    requireText(item.code, path + ".code");
    requireText(item.label, path + ".label");
    if (!CRITICALITIES.includes(item.criticality)) {
      fail(path + ".criticality", "must be critical, essential or routine");
    }
    requireFinite(item.maxStorageUnits, path + ".maxStorageUnits", { min: 0, exclusiveMin: true });
  }
  const configByCode = new Map(config.supplies.map(item => [item.code, item]));
  if (configByCode.size !== config.supplies.length) fail("config.supplies", "contains duplicate supply codes");
  if (!Array.isArray(dataset.demandObservations) || dataset.demandObservations.length === 0 ||
      dataset.demandObservations.length > 100000) {
    fail("dataset.demandObservations", "must contain between 1 and 100000 monthly observations");
  }
  if (!Array.isArray(dataset.procurementEvents) || dataset.procurementEvents.length > 100000) {
    fail("dataset.procurementEvents", "must be an array with at most 100000 events");
  }
  const hasDetailedReceiptEvents = Object.hasOwn(dataset, "receiptEvents");
  if (hasDetailedReceiptEvents &&
      (!Array.isArray(dataset.receiptEvents) || dataset.receiptEvents.length > 250000)) {
    fail("dataset.receiptEvents", "must be an array with at most 250000 detailed receipt events");
  }

  const observationsByCode = new Map();
  for (const [index, row] of dataset.demandObservations.entries()) {
    const path = "dataset.demandObservations[" + index + "]";
    requireObject(row, path);
    requireText(row.itemCode, path + ".itemCode");
    if (!configByCode.has(row.itemCode)) fail(path + ".itemCode", "does not match a configured supply code");
    const periodIndex = parseMonth(row.period, path + ".period");
    if (periodIndex < start || periodIndex > end) fail(path + ".period", "is outside the declared dataset period");
    requireFinite(row.demandUnits, path + ".demandUnits");
    if (row.stockoutObserved !== undefined && typeof row.stockoutObserved !== "boolean") {
      fail(path + ".stockoutObserved", "must be boolean when supplied");
    }
    if (row.estimatedUnmetDemandUnits !== undefined) {
      requireFinite(row.estimatedUnmetDemandUnits, path + ".estimatedUnmetDemandUnits");
    }
    if (metadata.demandBasis === "issued_plus_estimated_unmet" &&
        row.stockoutObserved === true && row.estimatedUnmetDemandUnits === undefined) {
      fail(path + ".estimatedUnmetDemandUnits", "is required for stockout-censored issued units");
    }
    let rows = observationsByCode.get(row.itemCode);
    if (!rows) {
      rows = new Map();
      observationsByCode.set(row.itemCode, rows);
    }
    if (rows.has(periodIndex)) fail(path + ".period", "duplicates an item/month observation");
    rows.set(periodIndex, row);
  }

  const eventsByCode = new Map();
  const ordersByRef = new Map();
  for (const [index, event] of dataset.procurementEvents.entries()) {
    const path = "dataset.procurementEvents[" + index + "]";
    requireObject(event, path);
    requireText(event.itemCode, path + ".itemCode");
    if (!configByCode.has(event.itemCode)) fail(path + ".itemCode", "does not match a configured supply code");
    if (!EVENT_STATUSES.has(event.status)) fail(path + ".status", "must be fulfilled, partial, failed or cancelled");
    if (hasDetailedReceiptEvents) {
      requireText(event.orderRef, path + ".orderRef", 128);
      if (ordersByRef.has(event.orderRef)) fail(path + ".orderRef", "duplicates a purchase-order reference");
    }
    const orderedAt = parseDate(event.orderedAt, path + ".orderedAt");
    const promisedAt = event.promisedAt === undefined
      ? null
      : parseDate(event.promisedAt, path + ".promisedAt");
    const receivedAt = event.receivedAt === undefined || event.receivedAt === null
      ? null
      : parseDate(event.receivedAt, path + ".receivedAt");
    if (promisedAt !== null && promisedAt < orderedAt) fail(path + ".promisedAt", "cannot precede orderedAt");
    if (receivedAt !== null && receivedAt < orderedAt) fail(path + ".receivedAt", "cannot precede orderedAt");
    requireFinite(event.orderedUnits, path + ".orderedUnits", { min: 0, exclusiveMin: true });
    requireFinite(event.receivedUnits, path + ".receivedUnits");
    if (event.receivedUnits > event.orderedUnits) fail(path + ".receivedUnits", "cannot exceed orderedUnits");
    if (event.status === "fulfilled" &&
        (event.receivedUnits < event.orderedUnits || receivedAt === null)) {
      fail(path + ".status", "fulfilled events must be received in full with a receipt date");
    }
    if (event.status === "partial" &&
        !(event.receivedUnits > 0 && event.receivedUnits < event.orderedUnits && receivedAt !== null)) {
      fail(path + ".status", "partial events must have a dated positive receipt smaller than the ordered quantity");
    }
    if ((event.status === "failed" || event.status === "cancelled") &&
        (event.receivedUnits !== 0 || receivedAt !== null)) {
      fail(path + ".status", "failed/cancelled events cannot record received units or a receipt date");
    }
    if (event.receivedUnits > 0 && !hasDetailedReceiptEvents) {
      requireFinite(event.unitCostMxn, path + ".unitCostMxn", { min: 0, exclusiveMin: true });
    }
    const firstDay = Date.UTC(Number(metadata.periodStart.slice(0, 4)), Number(metadata.periodStart.slice(5, 7)) - 1, 1);
    const lastDay = Date.UTC(Number(metadata.periodEnd.slice(0, 4)), Number(metadata.periodEnd.slice(5, 7)), 0);
    if (orderedAt < firstDay || orderedAt > lastDay) fail(path + ".orderedAt", "is outside the declared dataset period");
    if (receivedAt !== null && receivedAt > lastDay) {
      fail(path + ".receivedAt", "is outside the declared dataset period");
    }
    let rows = eventsByCode.get(event.itemCode);
    if (!rows) {
      rows = [];
      eventsByCode.set(event.itemCode, rows);
    }
    const normalizedEvent = {
      ...event,
      _orderedAt: orderedAt,
      _receivedAt: receivedAt,
      _promisedAt: promisedAt
    };
    rows.push(normalizedEvent);
    if (hasDetailedReceiptEvents) ordersByRef.set(event.orderRef, normalizedEvent);
  }

  const receiptEventsByCode = new Map();
  if (hasDetailedReceiptEvents) {
    const receiptRefs = new Set();
    const receiptsByOrder = new Map();
    const firstDay = Date.UTC(Number(metadata.periodStart.slice(0, 4)), Number(metadata.periodStart.slice(5, 7)) - 1, 1);
    const lastDay = Date.UTC(Number(metadata.periodEnd.slice(0, 4)), Number(metadata.periodEnd.slice(5, 7)), 0);
    for (const [index, receipt] of dataset.receiptEvents.entries()) {
      const path = "dataset.receiptEvents[" + index + "]";
      requireObject(receipt, path);
      requireText(receipt.itemCode, path + ".itemCode");
      if (!configByCode.has(receipt.itemCode)) fail(path + ".itemCode", "does not match a configured supply code");
      requireText(receipt.orderRef, path + ".orderRef", 128);
      requireText(receipt.receiptRef, path + ".receiptRef", 128);
      if (receiptRefs.has(receipt.receiptRef)) fail(path + ".receiptRef", "duplicates a receipt reference");
      receiptRefs.add(receipt.receiptRef);
      const order = ordersByRef.get(receipt.orderRef);
      if (!order) fail(path + ".orderRef", "does not match a procurement order");
      if (order.itemCode !== receipt.itemCode) fail(path + ".itemCode", "does not match the referenced procurement order");
      if (order.status === "failed" || order.status === "cancelled") {
        fail(path + ".orderRef", "failed or cancelled orders cannot contain receipts");
      }
      const receivedAt = parseDate(receipt.receivedAt, path + ".receivedAt");
      if (receivedAt < order._orderedAt) fail(path + ".receivedAt", "cannot precede the purchase-order date");
      if (receivedAt < firstDay || receivedAt > lastDay) {
        fail(path + ".receivedAt", "is outside the declared dataset period");
      }
      requireFinite(receipt.receivedUnits, path + ".receivedUnits", { min: 0, exclusiveMin: true });
      requireFinite(receipt.unitCostMxn, path + ".unitCostMxn", { min: 0, exclusiveMin: true });
      const normalizedReceipt = {
        ...receipt,
        _receivedAt: receivedAt,
        _orderedAt: order._orderedAt
      };
      if (!receiptsByOrder.has(receipt.orderRef)) receiptsByOrder.set(receipt.orderRef, []);
      receiptsByOrder.get(receipt.orderRef).push(normalizedReceipt);
      let rows = receiptEventsByCode.get(receipt.itemCode);
      if (!rows) {
        rows = [];
        receiptEventsByCode.set(receipt.itemCode, rows);
      }
      rows.push(normalizedReceipt);
    }

    for (const [orderRef, order] of ordersByRef.entries()) {
      const receipts = (receiptsByOrder.get(orderRef) ?? [])
        .sort((left, right) => left._receivedAt - right._receivedAt ||
          left.receiptRef.localeCompare(right.receiptRef));
      const totalReceivedUnits = receipts.reduce((sum, receipt) => sum + receipt.receivedUnits, 0);
      const tolerance = Math.max(1e-8, order.receivedUnits * 1e-9);
      if (Math.abs(totalReceivedUnits - order.receivedUnits) > tolerance) {
        fail("dataset.receiptEvents", "receipt quantities do not reconcile to procurementEvents.receivedUnits");
      }
      if (order.receivedUnits === 0 && receipts.length > 0) {
        fail("dataset.receiptEvents", "zero-receipt orders cannot contain receipt events");
      }
      if (order.receivedUnits > 0 && receipts.length === 0) {
        fail("dataset.receiptEvents", "every order with received units requires detailed receipt events");
      }
      if (receipts.length > 0 && receipts.at(-1)._receivedAt !== order._receivedAt) {
        fail("dataset.receiptEvents", "latest receipt date does not reconcile to procurementEvents.receivedAt");
      }
    }
  }
  return {
    metadata,
    start,
    end,
    configByCode,
    observationsByCode,
    eventsByCode,
    receiptEventsByCode,
    hasDetailedReceiptEvents
  };
}

function observedDemand(row, demandBasis) {
  if (demandBasis === "issued_units" && row.stockoutObserved === true) return null;
  if (demandBasis === "issued_plus_estimated_unmet") {
    return row.demandUnits + (row.stockoutObserved === true
      ? (row.estimatedUnmetDemandUnits ?? 0)
      : 0);
  }
  return row.demandUnits;
}

function calculateDemandProfile(code, rows, datasetInfo, policy) {
  const periods = Array.from(
    { length: datasetInfo.end - datasetInfo.start + 1 },
    (_, offset) => datasetInfo.start + offset
  );
  const trainingPeriods = periods.slice(0, -policy.validationMonths);
  const validationPeriods = periods.slice(-policy.validationMonths);
  const itemRows = rows ?? new Map();
  const missingPeriods = [];
  const censoredPeriods = [];
  const demandByPeriod = new Map();
  for (const period of periods) {
    const row = itemRows.get(period);
    if (!row) {
      missingPeriods.push(monthLabel(period));
      continue;
    }
    const demand = observedDemand(row, datasetInfo.metadata.demandBasis);
    if (demand === null) {
      censoredPeriods.push(monthLabel(period));
      continue;
    }
    demandByPeriod.set(period, demand);
  }
  const trainingDemand = trainingPeriods
    .map(period => demandByPeriod.get(period))
    .filter(value => value !== undefined);
  const validationDemand = validationPeriods
    .map(period => demandByPeriod.get(period))
    .filter(value => value !== undefined);
  const problems = [];
  if (trainingPeriods.length < policy.minimumTrainingMonths) {
    problems.push("training_window_below_minimum");
  }
  if (trainingDemand.length !== trainingPeriods.length) {
    problems.push("training_periods_missing_or_stockout_censored");
  }
  if (validationDemand.length !== validationPeriods.length) {
    problems.push("validation_periods_missing_or_stockout_censored");
  }
  if (trainingDemand.length < policy.minimumTrainingMonths) {
    problems.push("insufficient_uncensored_training_observations");
  }
  if (validationDemand.length < policy.validationMonths) {
    problems.push("insufficient_uncensored_validation_observations");
  }
  if (problems.length > 0) {
    return {
      ready: false,
      problems: [...new Set(problems)],
      trainingMonths: trainingDemand.length,
      validationMonths: validationDemand.length,
      expectedTrainingMonths: trainingPeriods.length,
      expectedValidationMonths: validationPeriods.length,
      missingPeriods,
      censoredPeriods
    };
  }
  const average = mean(trainingDemand);
  const standardDeviation = sampleStandardDeviation(trainingDemand);
  const validationErrors = validationDemand.map(actual => Math.abs(actual - average));
  const validationActualTotal = validationDemand.reduce((sum, value) => sum + value, 0);
  const wape = validationActualTotal > 0
    ? validationErrors.reduce((sum, value) => sum + value, 0) / validationActualTotal
    : null;
  const bias = validationDemand.reduce((sum, actual) => sum + (average - actual), 0) /
    validationDemand.length;
  return {
    ready: true,
    trainingMonths: trainingDemand.length,
    validationMonths: validationDemand.length,
    trainingPeriodStart: monthLabel(trainingPeriods[0]),
    trainingPeriodEnd: monthLabel(trainingPeriods.at(-1)),
    validationPeriodStart: monthLabel(validationPeriods[0]),
    validationPeriodEnd: monthLabel(validationPeriods.at(-1)),
    meanMonthlyDemandUnits: round(average),
    standardDeviationMonthlyDemandUnits: round(standardDeviation),
    coefficientOfVariation: average > 0 ? round(standardDeviation / average) : null,
    holdoutMeanAbsoluteErrorUnits: round(mean(validationErrors)),
    holdoutWape: wape === null ? null : round(wape),
    holdoutForecastBiasUnits: round(bias),
    missingPeriods,
    censoredPeriods,
    trainingDemandUnits: [...trainingDemand],
    trainingDemandByPeriod: trainingPeriods.map(period => ({
      period: monthLabel(period),
      demandUnits: demandByPeriod.get(period)
    }))
  };
}

function calculateProcurementProfile(
  events,
  policy,
  detailedReceiptEvents = [],
  hasDetailedReceiptEvents = false,
  trainingWindowEndTimestamp
) {
  const rows = events ?? [];
  const nonCancelled = rows.filter(event => event.status !== "cancelled");
  const fullDeliveries = nonCancelled.filter(event =>
    event.status === "fulfilled" && event.receivedUnits >= event.orderedUnits
  );
  const orderReceiptEvents = rows.filter(event => event._receivedAt !== null && event.receivedUnits > 0);
  const leadTimeEvents = fullDeliveries.filter(event => event._receivedAt !== null);
  const leadTimesDays = leadTimeEvents.map(event => (event._receivedAt - event._orderedAt) / 86400000);
  const trainingLeadTimeEvents = leadTimeEvents.filter(event =>
    event._orderedAt <= trainingWindowEndTimestamp &&
    event._receivedAt <= trainingWindowEndTimestamp
  );
  const trainingLeadTimeSamplesDays = trainingLeadTimeEvents.map(event =>
    (event._receivedAt - event._orderedAt) / 86400000
  );
  const leadTimesByOrderMonth = new Map();
  for (const event of trainingLeadTimeEvents) {
    const period = new Date(event._orderedAt).toISOString().slice(0, 7);
    const leadTimeDays = (event._receivedAt - event._orderedAt) / 86400000;
    const values = leadTimesByOrderMonth.get(period) ?? [];
    values.push(leadTimeDays);
    leadTimesByOrderMonth.set(period, values);
  }
  const completedLeadTimeByOrderMonth = [...leadTimesByOrderMonth.entries()]
    .map(([period, values]) => ({
      period,
      meanCompletedLeadTimeDays: mean(values),
      completedOrderCount: values.length
    }))
    .sort((left, right) => left.period.localeCompare(right.period));
  const receiptRows = hasDetailedReceiptEvents ? detailedReceiptEvents : orderReceiptEvents;
  const weightedReceivedUnits = receiptRows.reduce((sum, event) => sum + event.receivedUnits, 0);
  const weightedSpend = receiptRows.reduce((sum, event) => sum + event.receivedUnits * event.unitCostMxn, 0);
  const receiptsByOrder = new Map();
  for (const receipt of detailedReceiptEvents) {
    if (!receiptsByOrder.has(receipt.orderRef)) receiptsByOrder.set(receipt.orderRef, []);
    receiptsByOrder.get(receipt.orderRef).push(receipt);
  }
  const firstReceiptLatenciesDays = [];
  const interReceiptGapsDays = [];
  if (hasDetailedReceiptEvents) {
    for (const order of nonCancelled) {
      const receipts = (receiptsByOrder.get(order.orderRef) ?? [])
        .sort((left, right) => left._receivedAt - right._receivedAt ||
          left.receiptRef.localeCompare(right.receiptRef));
      if (receipts.length === 0) continue;
      firstReceiptLatenciesDays.push((receipts[0]._receivedAt - order._orderedAt) / 86400000);
      for (let index = 1; index < receipts.length; index++) {
        interReceiptGapsDays.push((receipts[index]._receivedAt - receipts[index - 1]._receivedAt) / 86400000);
      }
    }
  } else {
    for (const event of orderReceiptEvents) {
      firstReceiptLatenciesDays.push((event._receivedAt - event._orderedAt) / 86400000);
    }
  }
  const avgLeadDays = trainingLeadTimeSamplesDays.length > 0
    ? mean(trainingLeadTimeSamplesDays)
    : null;
  const leadTimeStdDays = trainingLeadTimeSamplesDays.length > 1
    ? sampleStandardDeviation(trainingLeadTimeSamplesDays)
    : null;
  const avgFirstReceiptDays = firstReceiptLatenciesDays.length > 0
    ? mean(firstReceiptLatenciesDays)
    : null;
  const firstReceiptStdDays = firstReceiptLatenciesDays.length > 1
    ? sampleStandardDeviation(firstReceiptLatenciesDays)
    : null;
  return {
    ready: trainingLeadTimeEvents.length >= policy.minimumLeadTimeEvents &&
      nonCancelled.length >= policy.minimumLeadTimeEvents,
    totalEvents: rows.length,
    nonCancelledEvents: nonCancelled.length,
    fullDeliveryEvents: fullDeliveries.length,
    allCompletedLeadTimeEventCount: leadTimeEvents.length,
    partialDeliveryEvents: nonCancelled.filter(event => event.status === "partial").length,
    failedEvents: nonCancelled.filter(event => event.status === "failed").length,
    receivedEvents: receiptRows.length,
    leadTimeMetric: "order_to_full_receipt_completion",
    leadTimeFitWindowEnd: new Date(trainingWindowEndTimestamp).toISOString().slice(0, 10),
    leadTimeEventCount: trainingLeadTimeEvents.length,
    allCompletedLeadTimeEventCount: leadTimeEvents.length,
    supplierReliabilityObservationScope: "all_supplied_order_summaries_in_dataset_period",
    weightedUnitCostObservationScope: "all_received_units_in_dataset_period",
    meanLeadTimeDays: avgLeadDays === null ? null : round(avgLeadDays),
    standardDeviationLeadTimeDays: leadTimeStdDays === null ? null : round(leadTimeStdDays),
    meanLeadTimeMonths: avgLeadDays === null ? null : round(avgLeadDays / DAYS_PER_MONTH),
    standardDeviationLeadTimeMonths: leadTimeStdDays === null ? null : round(leadTimeStdDays / DAYS_PER_MONTH),
    firstReceiptEvidenceBasis: hasDetailedReceiptEvents ? "individual_receipt_events" : "order_summary_proxy",
    firstReceiptEventCount: firstReceiptLatenciesDays.length,
    meanFirstReceiptLatencyDays: avgFirstReceiptDays === null ? null : round(avgFirstReceiptDays),
    standardDeviationFirstReceiptLatencyDays: firstReceiptStdDays === null ? null : round(firstReceiptStdDays),
    interReceiptGapCount: interReceiptGapsDays.length,
    meanInterReceiptGapDays: interReceiptGapsDays.length > 0 ? round(mean(interReceiptGapsDays)) : null,
    standardDeviationInterReceiptGapDays: interReceiptGapsDays.length > 1
      ? round(sampleStandardDeviation(interReceiptGapsDays))
      : null,
    detailedReceiptEvents: hasDetailedReceiptEvents,
    fullDeliveryReliability: nonCancelled.length > 0
      ? round(fullDeliveries.length / nonCancelled.length, 6) : null,
    weightedMeanUnitCostMxn: weightedReceivedUnits > 0
      ? round(weightedSpend / weightedReceivedUnits, 4) : null,
    weightedReceivedUnits: round(weightedReceivedUnits, 4),
    onTimeEvents: leadTimeEvents.filter(event =>
      event._promisedAt !== null && event._receivedAt <= event._promisedAt
    ).length,
    eventsWithPromisedDate: leadTimeEvents.filter(event => event._promisedAt !== null).length,
    leadTimeSamplesDays: [...leadTimesDays],
    trainingLeadTimeSamplesDays,
    completedLeadTimeByOrderMonth
  };
}

function buildItemResult(item, demand, procurement, policy, datasetId) {
  const {
    trainingDemandUnits = [],
    trainingDemandByPeriod = [],
    ...publicDemand
  } = demand;
  const {
    leadTimeSamplesDays = [],
    trainingLeadTimeSamplesDays = [],
    completedLeadTimeByOrderMonth = [],
    ...publicProcurement
  } = procurement;
  const problems = [];
  if (!demand.ready) problems.push(...demand.problems);
  if (!procurement.ready) problems.push("insufficient_completed_procurement_events_for_lead_time");
  if (demand.ready && demand.holdoutWape === null) problems.push("holdout_demand_total_is_zero");
  if (demand.ready && demand.holdoutWape !== null &&
      demand.holdoutWape > policy.maxValidationWape) {
    problems.push("holdout_wape_exceeds_policy_limit");
  }
  if (procurement.meanLeadTimeMonths === null ||
      procurement.standardDeviationLeadTimeMonths === null) {
    problems.push("lead_time_distribution_unavailable");
  }
  if (procurement.fullDeliveryReliability === null) problems.push("supplier_reliability_unavailable");
  if (procurement.weightedMeanUnitCostMxn === null) problems.push("observed_unit_cost_unavailable");

  let recommendation = null;
  if (
    demand.ready &&
    procurement.ready &&
    procurement.meanLeadTimeMonths !== null &&
    procurement.standardDeviationLeadTimeMonths !== null &&
    procurement.fullDeliveryReliability !== null &&
    procurement.weightedMeanUnitCostMxn !== null
  ) {
    const cycleServiceLevel = policy.cycleServiceLevelByCriticality[item.criticality];
    const zScore = inverseStandardNormal(cycleServiceLevel);
    const reviewPeriodMonths = policy.reviewPeriodDays / DAYS_PER_MONTH;
    const protectionPeriodMonths = procurement.meanLeadTimeMonths + reviewPeriodMonths;
    const varianceOfDemandDuringProtection = protectionPeriodMonths *
      demand.standardDeviationMonthlyDemandUnits ** 2 +
      demand.meanMonthlyDemandUnits ** 2 * procurement.standardDeviationLeadTimeMonths ** 2;
    const demandStdDevDuringProtection = Math.sqrt(Math.max(0, varianceOfDemandDuringProtection));
    const safetyStockUnits = zScore * demandStdDevDuringProtection;
    const meanDemandDuringProtection = demand.meanMonthlyDemandUnits * protectionPeriodMonths;
    const reorderPointUnits = Math.ceil(meanDemandDuringProtection + safetyStockUnits);
    const feasibleWithinStorage = reorderPointUnits <= item.maxStorageUnits;
    recommendation = {
      serviceMetric: "cycle_service_level",
      cycleServiceLevelTarget: cycleServiceLevel,
      zScore: round(zScore, 6),
      reviewPeriodDays: policy.reviewPeriodDays,
      protectionPeriodMonths: round(protectionPeriodMonths),
      meanDemandDuringProtectionUnits: round(meanDemandDuringProtection),
      demandStandardDeviationDuringProtectionUnits: round(demandStdDevDuringProtection),
      safetyStockUnits: Math.ceil(safetyStockUnits),
      reorderPointUnits,
      storageCapacityUnits: item.maxStorageUnits,
      feasibleWithinStorage,
      storageCapacityGapUnits: Math.max(0, reorderPointUnits - item.maxStorageUnits),
      proposedConfigPatch: {
        baseMonthlyDemandUnits: demand.meanMonthlyDemandUnits,
        reorderPointUnits,
        averageLeadTimeMonths: procurement.meanLeadTimeMonths,
        leadTimeStdDevMonths: procurement.standardDeviationLeadTimeMonths,
        supplierReliability: procurement.fullDeliveryReliability,
        unitCostMxn: procurement.weightedMeanUnitCostMxn
      }
    };
    if (!feasibleWithinStorage) problems.push("recommended_reorder_point_exceeds_storage_capacity");
  }
  let empiricalProtectionDemand = {
    status: "unavailable",
    reason: demand.ready
      ? "insufficient_completed_order_lead_time_evidence"
      : "demand_training_window_not_ready",
    diagnosticOnly: true
  };
  if (demand.ready && trainingLeadTimeSamplesDays.length >= policy.minimumLeadTimeEvents) {
    empiricalProtectionDemand = diagnoseEmpiricalProtectionDemand({
      demandSamples: trainingDemandUnits,
      leadTimeSamplesDays: trainingLeadTimeSamplesDays,
      reviewPeriodDays: policy.reviewPeriodDays,
      cycleServiceLevel: policy.cycleServiceLevelByCriticality[item.criticality],
      parametricReorderPointUnits: recommendation?.reorderPointUnits ?? null,
      simulationCount: policy.empiricalSimulationCount,
      seedKey: datasetId + "::" + item.code
    });
  }
  const leadTimeByMonth = new Map(completedLeadTimeByOrderMonth.map(row => [row.period, row]));
  const monthlyJointRegimes = trainingDemandByPeriod
    .filter(row => leadTimeByMonth.has(row.period))
    .map(row => ({
      ...row,
      ...leadTimeByMonth.get(row.period)
    }));
  const jointDemandLeadTime = demand.ready
    ? diagnoseJointDemandLeadTimeRegimes({
      monthlyRegimes: monthlyJointRegimes,
      minimumMatchedRegimeMonths: policy.minimumJointRegimeMonths,
      reviewPeriodDays: policy.reviewPeriodDays,
      cycleServiceLevel: policy.cycleServiceLevelByCriticality[item.criticality],
      simulationCount: policy.empiricalSimulationCount,
      parametricReorderPointUnits: recommendation?.reorderPointUnits ?? null,
      independentEmpiricalReorderPointUnits:
        empiricalProtectionDemand.empiricalReorderPointUnits ?? null,
      seedKey: datasetId + "::" + item.code + "::joint-monthly-regimes"
    })
    : {
      status: "unavailable",
      reason: "demand_training_window_not_ready",
      matchedRegimeMonths: monthlyJointRegimes.length,
      minimumMatchedRegimeMonths: policy.minimumJointRegimeMonths,
      diagnosticOnly: true
    };

  const status = problems.length === 0
    ? "ready_for_human_review"
    : "blocked";
  if (recommendation && status !== "ready_for_human_review") {
    recommendation.proposedConfigPatch = null;
  }
  return {
    itemCode: item.code,
    itemLabel: item.label,
    criticality: item.criticality,
    status,
    eligibleForHumanReview: status === "ready_for_human_review",
    problems: [...new Set(problems)],
    demand: publicDemand,
    procurement: publicProcurement,
    diagnostics: {
      empiricalProtectionDemand,
      jointDemandLeadTime
    },
    recommendation
  };
}

export function calibrateInventoryPolicy({ config, dataset, policy }) {
  requireObject(config, "config");
  const normalizedPolicy = validatePolicy(policy);
  const datasetInfo = validateDataset(dataset, config);
  const items = config.supplies.map(item => {
    const demand = calculateDemandProfile(
      item.code,
      datasetInfo.observationsByCode.get(item.code),
      datasetInfo,
      normalizedPolicy
    );
    const procurement = calculateProcurementProfile(
      datasetInfo.eventsByCode.get(item.code),
      normalizedPolicy,
      datasetInfo.receiptEventsByCode.get(item.code) ?? [],
      datasetInfo.hasDetailedReceiptEvents,
      monthEndTimestamp(datasetInfo.end - normalizedPolicy.validationMonths)
    );
    return buildItemResult(
      item,
      demand,
      procurement,
      normalizedPolicy,
      datasetInfo.metadata.datasetId
    );
  });
  const readyItems = items.filter(item => item.eligibleForHumanReview).length;
  return {
    metadata: {
      calibrationVersion: INVENTORY_CALIBRATION_VERSION,
      status: "proposed_not_applied",
      datasetId: datasetInfo.metadata.datasetId,
      dataClassification: datasetInfo.metadata.dataClassification,
      sourceIds: [...datasetInfo.metadata.sourceIds],
      authorizationReference: datasetInfo.metadata.authorizationReference ?? null,
      demandBasis: datasetInfo.metadata.demandBasis,
      unitNormalization: datasetInfo.metadata.unitNormalization ?? null,
      sourceImportVersion: datasetInfo.metadata.sourceImportVersion ?? null,
      skuMappingSha256: datasetInfo.metadata.skuMappingSha256 ?? null,
      periodStart: datasetInfo.metadata.periodStart,
      periodEnd: datasetInfo.metadata.periodEnd,
      monthlyReviewPolicy: "fixed_periodic_review",
      evidenceBoundary: datasetInfo.metadata.dataClassification === "synthetic_fixture"
        ? "synthetic_method_test_only"
        : datasetInfo.metadata.dataClassification === "public_aggregate"
          ? "public_aggregate_not_site_inventory"
          : "authorized_site_data_pending_independent_validation"
    },
    policy: normalizedPolicy,
    summary: {
      configuredItems: items.length,
      readyForHumanReview: readyItems,
      blocked: items.length - readyItems,
      noAutomaticConfigChanges: true,
      noProcurementOrInventoryActions: true
    },
    items,
    limitations: [
      "The parametric safety-stock approximation and independent empirical bootstrap assume independent monthly demand and lead-time variation. The paired-month diagnostic separately checks observed contemporaneous co-movement but does not establish causality, serial persistence or emergency-regime behavior; intermittent, highly skewed or lumpy-demand SKUs need a distribution-specific method.",
      "Issued-unit observations in stockout months are censored and excluded unless the dataset explicitly supplies estimated unmet demand.",
      "A three-month holdout is a minimal temporal diagnostic, not proof of stationarity, forecast validity or clinical service adequacy.",
      "Supplier reliability and weighted unit cost are descriptive over all supplied order summaries/received units because the source contract does not contain auditable status-closure timestamps for every order; they are not temporal-holdout-validated. Lead-time moments used in the ROP are fitted only from orders placed and completed within the demand-training window. The paired-month diagnostic is unavailable unless enough training months have both uncensored demand and completed purchase orders.",
      "The proposed reorder point uses the configured review interval plus mean lead time. It does not optimize order quantity; holding cost, order cost, expiry loss and working-capital constraints are not inferred.",
      "Recommendations exceeding the configured storage capacity are blocked rather than silently capped.",
      "No proposed patch is applied to the strategic simulation configuration, and no purchase, requisition, stock movement or institutional database write is performed.",
      "All service-level targets and validation thresholds are policy inputs, not universal clinical standards or institutional recommendations."
    ]
  };
}

export function inventoryCalibrationInputSha256(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
