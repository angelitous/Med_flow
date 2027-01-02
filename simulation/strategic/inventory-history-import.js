import { createHash } from "node:crypto";

export const INVENTORY_IMPORT_VERSION = "0.2.0";
const MAX_CSV_BYTES = 25 * 1024 * 1024;
const MAX_ROWS = 250000;
const CLASSIFICATIONS = new Set(["synthetic_fixture", "public_aggregate", "institution_authorized"]);
const DEMAND_BASES = new Set(["unconstrained_demand", "issued_units", "issued_plus_estimated_unmet"]);
const PURCHASE_STATUSES = new Set(["fulfilled", "partial", "failed", "cancelled", "open"]);

function fail(path, message) {
  throw new TypeError(path + ": " + message);
}

function text(value, path, max = 200) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    fail(path, "must be a non-empty string of at most " + max + " characters");
  }
  return value.trim();
}

function number(value, path, { min = 0, exclusiveMin = false } = {}) {
  if (typeof value !== "string" || value.trim() === "") fail(path, "is required");
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || (exclusiveMin ? parsed <= min : parsed < min)) {
    fail(path, "must be a finite number in the permitted range");
  }
  return parsed;
}

function date(value, path, optional = false) {
  if (optional && (value === undefined || value === null || value.trim() === "")) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    fail(path, "must use YYYY-MM-DD format");
  }
  const timestamp = Date.parse(value + "T00:00:00.000Z");
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    fail(path, "must be a valid calendar date");
  }
  return value;
}

function monthIndex(value, path) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    fail(path, "must use YYYY-MM format");
  }
  const [year, month] = value.split("-").map(Number);
  return year * 12 + month - 1;
}

function monthLabel(index) {
  return Math.floor(index / 12) + "-" + String(index % 12 + 1).padStart(2, "0");
}

export function parseStrictCsv(source, fileLabel, expectedHeaders, { allowEmpty = false } = {}) {
  if (typeof source !== "string") fail(fileLabel, "must be UTF-8 text");
  const byteLength = Buffer.byteLength(source, "utf8");
  if (byteLength > MAX_CSV_BYTES) fail(fileLabel, "exceeds the 25 MiB import limit");
  const input = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const records = [];
  let row = [];
  let field = "";
  let quoted = false;
  let quoteClosed = false;

  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
          quoteClosed = true;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (quoteClosed && char !== "," && char !== "\r" && char !== "\n") {
      fail(fileLabel, "contains characters after a closing CSV quote");
    }
    if (char === '"' && field.length === 0 && !quoteClosed) {
      quoted = true;
      continue;
    }
    if (char === ",") {
      row.push(field);
      field = "";
      quoteClosed = false;
      continue;
    }
    if (char === "\r" || char === "\n") {
      if (char === "\r" && input[index + 1] === "\n") index++;
      row.push(field);
      field = "";
      quoteClosed = false;
      if (!(row.length === 1 && row[0] === "")) records.push(row);
      row = [];
      if (records.length > MAX_ROWS + 1) fail(fileLabel, "exceeds the 250000 row import limit");
      continue;
    }
    if (char === '"') fail(fileLabel, "contains a quote in an unquoted CSV field");
    field += char;
  }
  if (quoted) fail(fileLabel, "contains an unterminated quoted CSV field");
  if (row.length > 0 || field.length > 0 || quoteClosed) {
    row.push(field);
    if (!(row.length === 1 && row[0] === "")) records.push(row);
  }
  if (records.length < (allowEmpty ? 1 : 2)) {
    fail(fileLabel, allowEmpty ? "must contain a header" : "must contain a header and at least one data row");
  }
  const headers = records[0].map(value => value.trim());
  if (new Set(headers).size !== headers.length) fail(fileLabel, "contains duplicate column headers");
  if (headers.length !== expectedHeaders.length ||
      headers.some((value, index) => value !== expectedHeaders[index])) {
    fail(fileLabel, "headers must exactly match: " + expectedHeaders.join(","));
  }
  return records.slice(1).map((values, index) => {
    if (values.length !== headers.length) {
      fail(fileLabel + " row " + (index + 2), "contains " + values.length + " columns; expected " + headers.length);
    }
    return Object.fromEntries(headers.map((header, column) => [header, values[column].trim()]));
  });
}

function validateProfile(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) fail("profile", "must be an object");
  const metadata = profile.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) fail("profile.metadata", "must be an object");
  text(metadata.datasetId, "profile.metadata.datasetId");
  if (!CLASSIFICATIONS.has(metadata.dataClassification)) {
    fail("profile.metadata.dataClassification", "must be synthetic_fixture, public_aggregate or institution_authorized");
  }
  if (metadata.dataClassification === "institution_authorized") {
    text(metadata.authorizationReference, "profile.metadata.authorizationReference");
  }
  if (!Array.isArray(metadata.sourceIds) || metadata.sourceIds.length === 0) {
    fail("profile.metadata.sourceIds", "must contain at least one source identifier");
  }
  const uniqueSourceIds = new Set();
  for (const [index, sourceId] of metadata.sourceIds.entries()) {
    const normalized = text(sourceId, "profile.metadata.sourceIds[" + index + "]");
    if (uniqueSourceIds.has(normalized)) fail("profile.metadata.sourceIds", "contains duplicate source identifiers");
    uniqueSourceIds.add(normalized);
  }
  if (!DEMAND_BASES.has(metadata.demandBasis)) {
    fail("profile.metadata.demandBasis", "must be unconstrained_demand, issued_units or issued_plus_estimated_unmet");
  }
  const start = monthIndex(metadata.periodStart, "profile.metadata.periodStart");
  const end = monthIndex(metadata.periodEnd, "profile.metadata.periodEnd");
  if (end < start || end - start + 1 > 120) {
    fail("profile.metadata.periodEnd", "period must span 1 to 120 months");
  }
  if (metadata.unitCostBasis !== "per_source_unit") {
    fail("profile.metadata.unitCostBasis", "must explicitly be per_source_unit");
  }
  return { metadata, start, end };
}

function validateConfig(config) {
  if (!config || typeof config !== "object" || Array.isArray(config) ||
      !Array.isArray(config.supplies) || config.supplies.length === 0) {
    fail("config.supplies", "must contain at least one configured supply item");
  }
  const byCode = new Map();
  for (const [index, item] of config.supplies.entries()) {
    text(item.code, "config.supplies[" + index + "].code");
    if (byCode.has(item.code)) fail("config.supplies", "contains duplicate SKU " + item.code);
    byCode.set(item.code, item);
  }
  return byCode;
}

function parseBoolean(value, path) {
  if (value === "true") return true;
  if (value === "false") return false;
  fail(path, "must be the literal true or false");
}

function increment(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function expectedPeriods(start, end) {
  return Array.from({ length: end - start + 1 }, (_, offset) => start + offset);
}

function assertDateWithinPeriod(value, label, start, end, path) {
  const parsed = date(value, path);
  if (parsed === null) return null;
  const month = monthIndex(parsed.slice(0, 7), path);
  if (month < start || month > end) fail(path, label + " is outside the declared dataset period");
  return parsed;
}

export function importInventoryHistory({
  config,
  profile,
  skuMapCsv,
  demandCsv,
  procurementCsv,
  receiptEventsCsv
}) {
  const configByCode = validateConfig(config);
  const profileInfo = validateProfile(profile);
  const { metadata, start, end } = profileInfo;
  const mapRows = parseStrictCsv(skuMapCsv, "sku-map.csv", [
    "source_item_code",
    "canonical_item_code",
    "source_unit",
    "simulation_unit",
    "units_per_source_unit",
    "unit_conversion_basis",
    "unit_mapping_reviewed"
  ]);
  const demandRows = parseStrictCsv(demandCsv, "monthly-demand.csv", [
    "source_item_code",
    "period",
    "demand_units",
    "stockout_observed",
    "estimated_unmet_demand_units"
  ]);
  const procurementRows = parseStrictCsv(procurementCsv, "procurement-events.csv", [
    "source_item_code",
    "order_id",
    "ordered_at",
    "promised_at",
    "received_at",
    "status",
    "ordered_units",
    "received_units",
    "unit_cost_mxn"
  ]);
  const detailedReceiptRows = receiptEventsCsv === undefined
    ? null
    : parseStrictCsv(receiptEventsCsv, "receipt-events.csv", [
      "source_item_code",
      "order_id",
      "receipt_id",
      "received_at",
      "received_units",
      "unit_cost_mxn"
    ], { allowEmpty: true });

  const mapping = new Map();
  const mappingByCanonical = new Map();
  for (const [index, row] of mapRows.entries()) {
    const path = "sku-map.csv row " + (index + 2);
    const sourceCode = text(row.source_item_code, path + ".source_item_code", 120);
    const canonicalCode = text(row.canonical_item_code, path + ".canonical_item_code", 120);
    const sourceUnit = text(row.source_unit, path + ".source_unit", 80);
    const simulationUnit = text(row.simulation_unit, path + ".simulation_unit", 80);
    const conversion = number(row.units_per_source_unit, path + ".units_per_source_unit", { min: 0, exclusiveMin: true });
    const conversionBasis = text(row.unit_conversion_basis, path + ".unit_conversion_basis", 240);
    if (parseBoolean(row.unit_mapping_reviewed, path + ".unit_mapping_reviewed") !== true) {
      fail(path + ".unit_mapping_reviewed", "must be true before an item can be imported");
    }
    if (!configByCode.has(canonicalCode)) {
      fail(path + ".canonical_item_code", "does not match a configured supply SKU");
    }
    const configUnit = configByCode.get(canonicalCode).unitOfMeasure;
    if (configUnit !== undefined && configUnit !== simulationUnit) {
      fail(path + ".simulation_unit", "does not match config.unitOfMeasure for " + canonicalCode);
    }
    if (mapping.has(sourceCode)) fail(path + ".source_item_code", "duplicates a source SKU mapping");
    const existing = mappingByCanonical.get(canonicalCode);
    if (existing && existing.simulationUnit !== simulationUnit) {
      fail(path + ".simulation_unit", "conflicts with another mapping for the same configured SKU");
    }
    const entry = {
      sourceCode,
      canonicalCode,
      sourceUnit,
      simulationUnit,
      unitsPerSourceUnit: conversion,
      unitConversionBasis: conversionBasis
    };
    mapping.set(sourceCode, entry);
    mappingByCanonical.set(canonicalCode, entry);
  }

  const demandByCanonicalMonth = new Map();
  const sourceDemandKeys = new Set();
  for (const [index, row] of demandRows.entries()) {
    const path = "monthly-demand.csv row " + (index + 2);
    const sourceCode = text(row.source_item_code, path + ".source_item_code", 120);
    const map = mapping.get(sourceCode);
    if (!map) fail(path + ".source_item_code", "has no reviewed entry in sku-map.csv");
    const period = text(row.period, path + ".period", 7);
    const periodNumber = monthIndex(period, path + ".period");
    if (periodNumber < start || periodNumber > end) fail(path + ".period", "is outside the declared dataset period");
    const sourceKey = sourceCode + "::" + period;
    if (sourceDemandKeys.has(sourceKey)) fail(path + ".period", "duplicates a source SKU/month observation");
    sourceDemandKeys.add(sourceKey);
    const demandUnits = number(row.demand_units, path + ".demand_units") * map.unitsPerSourceUnit;
    const stockoutObserved = parseBoolean(row.stockout_observed, path + ".stockout_observed");
    const estimatedUnmetText = row.estimated_unmet_demand_units;
    if (estimatedUnmetText !== "" &&
        (metadata.demandBasis !== "issued_plus_estimated_unmet" || !stockoutObserved)) {
      fail(path + ".estimated_unmet_demand_units",
        "is only valid for stockout rows under issued_plus_estimated_unmet");
    }
    const estimatedUnmetDemandUnits = estimatedUnmetText === ""
      ? 0
      : number(estimatedUnmetText, path + ".estimated_unmet_demand_units") * map.unitsPerSourceUnit;
    if (metadata.demandBasis === "issued_plus_estimated_unmet" &&
        stockoutObserved && estimatedUnmetText === "") {
      fail(path + ".estimated_unmet_demand_units", "is required for stockout months under issued_plus_estimated_unmet");
    }
    const key = map.canonicalCode + "::" + period;
    const aggregate = demandByCanonicalMonth.get(key) ?? {
      itemCode: map.canonicalCode,
      period,
      demandUnits: 0,
      stockoutObserved: false,
      estimatedUnmetDemandUnits: 0
    };
    aggregate.demandUnits += demandUnits;
    aggregate.stockoutObserved ||= stockoutObserved;
    aggregate.estimatedUnmetDemandUnits += estimatedUnmetDemandUnits;
    demandByCanonicalMonth.set(key, aggregate);
  }
  const demandObservations = [...demandByCanonicalMonth.values()].map(row => ({
    ...row,
    ...(row.estimatedUnmetDemandUnits > 0 ||
        metadata.demandBasis === "issued_plus_estimated_unmet" && row.stockoutObserved
      ? {}
      : { estimatedUnmetDemandUnits: undefined })
  })).map(row => {
    const normalized = { ...row };
    if (normalized.estimatedUnmetDemandUnits === undefined) delete normalized.estimatedUnmetDemandUnits;
    return normalized;
  });

  const procurementEvents = [];
  const openOrdersBySku = new Map();
  const procurementKeys = new Set();
  const orderStatusCounts = new Map();
  const orderRecords = new Map();
  let excludedOpenOrders = 0;
  for (const [index, row] of procurementRows.entries()) {
    const path = "procurement-events.csv row " + (index + 2);
    const sourceCode = text(row.source_item_code, path + ".source_item_code", 120);
    const map = mapping.get(sourceCode);
    if (!map) fail(path + ".source_item_code", "has no reviewed entry in sku-map.csv");
    const orderId = text(row.order_id, path + ".order_id", 160);
    const key = map.canonicalCode + "::" + orderId;
    if (procurementKeys.has(key)) fail(path + ".order_id", "duplicates a configured SKU/order identifier");
    procurementKeys.add(key);
    const orderRef = createHash("sha256")
      .update(JSON.stringify(["medflow.inventory.order.v1", map.canonicalCode, orderId]))
      .digest("hex");
    const status = text(row.status, path + ".status", 20);
    if (!PURCHASE_STATUSES.has(status)) {
      fail(path + ".status", "must be fulfilled, partial, failed, cancelled or open");
    }
    const orderedAt = assertDateWithinPeriod(row.ordered_at, "orderedAt", start, end, path + ".ordered_at");
    const promisedAt = row.promised_at === "" ? null : date(row.promised_at, path + ".promised_at");
    const receivedAt = row.received_at === "" ? null : date(row.received_at, path + ".received_at");
    if (promisedAt !== null && promisedAt < orderedAt) fail(path + ".promised_at", "cannot precede ordered_at");
    if (receivedAt !== null) assertDateWithinPeriod(receivedAt, "receivedAt", start, end, path + ".received_at");
    if (receivedAt !== null && receivedAt < orderedAt) fail(path + ".received_at", "cannot precede ordered_at");
    const orderedUnits = number(row.ordered_units, path + ".ordered_units", { min: 0, exclusiveMin: true }) *
      map.unitsPerSourceUnit;
    const receivedUnits = number(row.received_units, path + ".received_units") *
      map.unitsPerSourceUnit;
    if (receivedUnits > orderedUnits) fail(path + ".received_units", "cannot exceed ordered_units");
    const unitCostSource = row.unit_cost_mxn === "" ? null : number(row.unit_cost_mxn, path + ".unit_cost_mxn", { min: 0, exclusiveMin: true });
    const unitCostMxn = unitCostSource === null ? null : unitCostSource / map.unitsPerSourceUnit;
    if (receivedUnits > 0 && receivedAt === null) {
      fail(path, "received orders require received_at");
    }
    if (receivedUnits > 0 && unitCostMxn === null && detailedReceiptRows === null) {
      fail(path, "received orders require unit_cost_mxn when detailed receipt events are not supplied");
    }
    if (status === "fulfilled" && (receivedUnits !== orderedUnits || receivedAt === null)) {
      fail(path + ".status", "fulfilled orders must be received in full with a receipt date");
    }
    if (status === "partial" && !(receivedUnits > 0 && receivedUnits < orderedUnits && receivedAt !== null)) {
      fail(path + ".status", "partial orders require a dated positive receipt smaller than the order");
    }
    if ((status === "failed" || status === "cancelled" || status === "open") &&
        (receivedUnits !== 0 || receivedAt !== null)) {
      fail(path + ".status", "failed, cancelled and open orders cannot carry receipt quantities or dates; use partial for partial receipts");
    }
    const orderRecord = {
      itemCode: map.canonicalCode,
      orderRef,
      sourceCode,
      orderId,
      orderedAt,
      promisedAt,
      receivedAt,
      status,
      orderedUnits,
      receivedUnits,
      unitCostMxn
    };
    orderRecords.set(key, orderRecord);
    if (status === "open") {
      excludedOpenOrders++;
      increment(openOrdersBySku, map.canonicalCode);
    } else {
      procurementEvents.push({
        itemCode: map.canonicalCode,
        orderedAt,
        ...(promisedAt === null ? {} : { promisedAt }),
        ...(receivedAt === null ? {} : { receivedAt }),
        status,
        orderedUnits,
        receivedUnits,
        ...(unitCostMxn === null ? {} : { unitCostMxn }),
        ...(detailedReceiptRows === null ? {} : { orderRef })
      });
      if (!orderStatusCounts.has(map.canonicalCode)) orderStatusCounts.set(map.canonicalCode, new Map());
      increment(orderStatusCounts.get(map.canonicalCode), status);
    }
  }

  let normalizedReceiptEvents = null;
  let receiptImportSummary = null;
  if (detailedReceiptRows !== null) {
    const receiptsByOrder = new Map();
    const uniqueReceiptRefs = new Set();
    for (const [index, row] of detailedReceiptRows.entries()) {
      const path = "receipt-events.csv row " + (index + 2);
      const sourceCode = text(row.source_item_code, path + ".source_item_code", 120);
      const map = mapping.get(sourceCode);
      if (!map) fail(path + ".source_item_code", "has no reviewed entry in sku-map.csv");
      const orderId = text(row.order_id, path + ".order_id", 160);
      const orderKey = map.canonicalCode + "::" + orderId;
      const order = orderRecords.get(orderKey);
      if (!order) fail(path + ".order_id", "does not match a purchase-order line in procurement-events.csv");
      if (sourceCode !== order.sourceCode) {
        fail(path + ".source_item_code", "must match the source SKU on the referenced purchase-order line");
      }
      if (order.status === "open" || order.status === "failed" || order.status === "cancelled") {
        fail(path + ".order_id", "cannot contain a receipt for an open, failed or cancelled order");
      }
      const receiptId = text(row.receipt_id, path + ".receipt_id", 160);
      const receiptKey = orderKey + "::" + receiptId;
      if (uniqueReceiptRefs.has(receiptKey)) fail(path + ".receipt_id", "duplicates a receipt identifier for this purchase order");
      uniqueReceiptRefs.add(receiptKey);
      const receivedAt = date(row.received_at, path + ".received_at");
      if (receivedAt < order.orderedAt) fail(path + ".received_at", "cannot precede ordered_at");
      assertDateWithinPeriod(receivedAt, "receivedAt", start, end, path + ".received_at");
      const receivedUnits = number(row.received_units, path + ".received_units", { min: 0, exclusiveMin: true }) *
        map.unitsPerSourceUnit;
      const unitCostSource = number(row.unit_cost_mxn, path + ".unit_cost_mxn", { min: 0, exclusiveMin: true });
      const unitCostMxn = unitCostSource / map.unitsPerSourceUnit;
      const receiptRef = createHash("sha256")
        .update(JSON.stringify(["medflow.inventory.receipt.v1", map.canonicalCode, orderId, receiptId]))
        .digest("hex");
      const receipt = {
        itemCode: map.canonicalCode,
        orderRef: order.orderRef,
        receiptRef,
        receivedAt,
        receivedUnits,
        unitCostMxn
      };
      if (!receiptsByOrder.has(orderKey)) receiptsByOrder.set(orderKey, []);
      receiptsByOrder.get(orderKey).push(receipt);
    }

    normalizedReceiptEvents = [];
    let reconciledOrders = 0;
    let ordersWithReceipts = 0;
    for (const [orderKey, order] of orderRecords.entries()) {
      const receipts = (receiptsByOrder.get(orderKey) ?? [])
        .sort((left, right) => left.receivedAt.localeCompare(right.receivedAt) ||
          left.receiptRef.localeCompare(right.receiptRef));
      if (order.receivedUnits === 0) {
        if (receipts.length > 0) {
          fail("receipt-events.csv", "contains receipts for a purchase order with zero summarized received units");
        }
        if (order.status !== "open" && order.status !== "failed" && order.status !== "cancelled") {
          fail("procurement-events.csv", "a receiving order must have at least one detailed receipt");
        }
        reconciledOrders++;
        continue;
      }
      if (receipts.length === 0) {
        fail("receipt-events.csv", "is missing detailed receipt rows for a purchase order with received units");
      }
      ordersWithReceipts++;
      let cumulativeUnits = 0;
      for (const receipt of receipts) {
        cumulativeUnits += receipt.receivedUnits;
        if (cumulativeUnits > order.orderedUnits + Math.max(1e-8, order.orderedUnits * 1e-9)) {
          fail("receipt-events.csv", "cumulative receipt quantity exceeds the ordered quantity");
        }
      }
      const totalDifference = Math.abs(cumulativeUnits - order.receivedUnits);
      if (totalDifference > Math.max(1e-8, order.receivedUnits * 1e-9)) {
        fail("receipt-events.csv", "receipt quantities do not reconcile to procurement-events.csv received_units");
      }
      if (receipts.at(-1).receivedAt !== order.receivedAt) {
        fail("receipt-events.csv", "latest receipt date does not reconcile to procurement-events.csv received_at");
      }
      if (order.status === "fulfilled" &&
          Math.abs(cumulativeUnits - order.orderedUnits) > Math.max(1e-8, order.orderedUnits * 1e-9)) {
        fail("receipt-events.csv", "fulfilled purchase orders must reconcile to their full ordered quantity");
      }
      normalizedReceiptEvents.push(...receipts);
      reconciledOrders++;
    }
    const knownOrderKeys = new Set(orderRecords.keys());
    for (const orderKey of receiptsByOrder.keys()) {
      if (!knownOrderKeys.has(orderKey)) fail("receipt-events.csv", "contains a receipt without a matching purchase-order line");
    }
    normalizedReceiptEvents.sort((left, right) =>
      left.itemCode.localeCompare(right.itemCode) ||
      left.orderRef.localeCompare(right.orderRef) ||
      left.receivedAt.localeCompare(right.receivedAt) ||
      left.receiptRef.localeCompare(right.receiptRef)
    );
    receiptImportSummary = {
      receiptEventRows: normalizedReceiptEvents.length,
      ordersWithReceiptEvents: ordersWithReceipts,
      reconciledProcurementOrders: reconciledOrders
    };
  }

  const expected = expectedPeriods(start, end);
  const observedPeriodsBySku = new Map();
  for (const observation of demandObservations) {
    if (!observedPeriodsBySku.has(observation.itemCode)) observedPeriodsBySku.set(observation.itemCode, new Set());
    observedPeriodsBySku.get(observation.itemCode).add(observation.period);
  }
  const missingMonthlyObservations = [];
  for (const item of config.supplies) {
    const observed = observedPeriodsBySku.get(item.code) ?? new Set();
    const missing = expected.filter(period => !observed.has(monthLabel(period)));
    missingMonthlyObservations.push({
      itemCode: item.code,
      expectedMonths: expected.length,
      observedMonths: observed.size,
      missingMonthCount: missing.length,
      missingMonthSample: missing.slice(0, 12)
    });
  }
  const mappedConfiguredSkus = [...mappingByCanonical.keys()];
  const unmappedConfiguredSkus = config.supplies
    .map(item => item.code)
    .filter(code => !mappingByCanonical.has(code));
  const procurementSummary = config.supplies.map(item => {
    const counts = orderStatusCounts.get(item.code) ?? new Map();
    return {
      itemCode: item.code,
      fulfilledOrders: counts.get("fulfilled") ?? 0,
      partialOrders: counts.get("partial") ?? 0,
      failedOrders: counts.get("failed") ?? 0,
      cancelledOrders: counts.get("cancelled") ?? 0,
      excludedOpenOrders: openOrdersBySku.get(item.code) ?? 0
    };
  });
  const dataset = {
    metadata: {
      datasetId: metadata.datasetId,
      dataClassification: metadata.dataClassification,
      sourceIds: [...metadata.sourceIds],
      ...(metadata.authorizationReference === undefined
        ? {}
        : { authorizationReference: metadata.authorizationReference }),
      demandBasis: metadata.demandBasis,
      periodStart: metadata.periodStart,
      periodEnd: metadata.periodEnd,
      unitNormalization: "reviewed_source_to_simulation_unit_conversion",
      sourceImportVersion: INVENTORY_IMPORT_VERSION,
      skuMappingSha256: createHash("sha256").update(skuMapCsv).digest("hex"),
      ...(detailedReceiptRows === null ? {} : {
        receiptEventImportVersion: "0.1.0",
        receiptEventsSha256: createHash("sha256").update(receiptEventsCsv).digest("hex")
      })
    },
    demandObservations,
    procurementEvents,
    ...(normalizedReceiptEvents === null ? {} : { receiptEvents: normalizedReceiptEvents })
  };
  const report = {
    status: missingMonthlyObservations.every(row => row.missingMonthCount === 0) &&
      unmappedConfiguredSkus.length === 0
      ? "complete_sku_month_coverage"
      : "imported_with_coverage_gaps",
    importerVersion: INVENTORY_IMPORT_VERSION,
    dataClassification: metadata.dataClassification,
    datasetId: metadata.datasetId,
    periodStart: metadata.periodStart,
    periodEnd: metadata.periodEnd,
    summary: {
      configuredSkus: config.supplies.length,
      mappedConfiguredSkus: mappedConfiguredSkus.length,
      unmappedConfiguredSkus: unmappedConfiguredSkus.length,
      demandObservationRows: demandObservations.length,
      procurementOrderRows: procurementRows.length,
      calibrationProcurementEvents: procurementEvents.length,
      excludedOpenOrders,
      skusWithCompleteMonthlyCoverage: missingMonthlyObservations.filter(row => row.missingMonthCount === 0).length,
      ...(detailedReceiptRows === null ? {} : receiptImportSummary)
    },
    mappingAudit: [...mapping.values()].map(entry => ({
      sourceItemCode: entry.sourceCode,
      canonicalItemCode: entry.canonicalCode,
      sourceUnit: entry.sourceUnit,
      simulationUnit: entry.simulationUnit,
      unitsPerSourceUnit: entry.unitsPerSourceUnit,
      unitConversionBasis: entry.unitConversionBasis
    })),
    missingMonthlyObservations,
    procurementSummary,
    unmappedConfiguredSkus,
    limitations: [
      "The importer accepts explicit CSV contracts; source-system column semantics must be mapped and reviewed before export.",
      "One procurement CSV row represents one purchase-order line summarized to its current state. When detailed receipt events are supplied, receipt quantities and latest receipt dates are reconciled against that order summary before import.",
      "Open purchase orders are excluded from lead-time and supplier-reliability estimation and counted separately; they are not treated as failed deliveries.",
      "The import does not infer lost demand, current on-hand stock, minimum order quantities, shelf life, supplier identity, freight, taxes or discounts.",
      "No source rows are imputed. Missing months and unmapped configured SKUs remain visible for the calibrator to block.",
      "Source-to-simulation unit conversions are human-reviewed declarations. They are not inferred from item descriptions or labels.",
      "When receipt-events.csv is supplied, each receipt is preserved as a separate normalized event. Purchase-order and receipt identifiers are replaced with deterministic SHA-256 references.",
      "All files are processed locally by the CLI; no network calls or external uploads are performed."
    ]
  };
  return { dataset, report };
}

export function inventoryImportSha256(content) {
  return createHash("sha256").update(content).digest("hex");
}
