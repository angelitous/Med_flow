const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z][A-Za-z0-9._-]{1,63}$/;
const ROLE = /^[a-z][a-z0-9_]{1,63}$/;
const CATEGORIES = new Set([
  "office_supply", "cleaning_supply", "linen_supply", "food_service_supply",
  "facility_maintenance", "it_supply", "general_nonclinical"
]);
const UNITS = new Set([
  "each", "box", "pack", "pair", "roll", "liter", "kilogram",
  "meter", "set", "carton", "bottle"
]);
const PRIORITIES = new Set(["low", "normal", "high", "urgent"]);
const REASONS = new Set([
  "routine_replenishment", "unplanned_consumption", "service_opening",
  "damaged_or_expired_stock", "other"
]);
const DECISIONS = new Set(["approved", "rejected"]);
const DECISION_REASONS = new Set([
  "approved_need_confirmed", "approved_budget_reviewed", "approved_stock_checked",
  "rejected_duplicate", "rejected_budget_unavailable", "rejected_not_justified",
  "rejected_outside_scope", "rejected_catalog_item_unavailable"
]);
const EVIDENCE_TYPES = new Set(["need_assessment", "budget_review", "stock_check", "authorization_record"]);
const EVIDENCE_SOURCES = new Set(["institution_dms", "finance_system", "inventory_system", "procurement_portal"]);

export class SupplyRequisitionContractError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SupplyRequisitionContractError";
    this.code = code;
    this.status = 400;
  }
}

function object(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new SupplyRequisitionContractError("INVALID_" + name.toUpperCase(), name + " must be an object");
  }
}

function exactKeys(value, allowed) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new SupplyRequisitionContractError("UNKNOWN_FIELD", "Unsupported field: " + key);
    }
  }
}

function boundedText(value, name, min = 2, max = 64, pattern = CODE) {
  if (typeof value !== "string" || value.length < min || value.length > max || !pattern.test(value)) {
    throw new SupplyRequisitionContractError("INVALID_" + name.toUpperCase(), name + " has an invalid format");
  }
  return value;
}

function uuid(value, name) {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new SupplyRequisitionContractError("INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
  return value.toLowerCase();
}

export function assertSupplyCatalogItemCreate(value) {
  object(value, "catalog_item");
  exactKeys(value, ["item_code", "category", "label", "unit_code"]);
  const itemCode = boundedText(value.item_code, "item_code", 2, 64);
  const label = boundedText(value.label, "label", 2, 120, /^[^<>\u0000-\u001f]+$/);
  if (!CATEGORIES.has(value.category)) {
    throw new SupplyRequisitionContractError("INVALID_CATEGORY", "Only non-clinical supply categories are permitted");
  }
  if (!UNITS.has(value.unit_code)) {
    throw new SupplyRequisitionContractError("INVALID_UNIT", "unit_code is not supported");
  }
  return { item_code: itemCode, category: value.category, label: label.trim(), unit_code: value.unit_code };
}

export function assertSupplyRequisitionCreate(value, { now = Date.now() } = {}) {
  object(value, "requisition");
  exactKeys(value, [
    "requesting_service_code", "delivery_location_code", "priority",
    "reason_code", "due_at", "lines"
  ]);
  const requestingServiceCode = boundedText(value.requesting_service_code, "requesting_service_code");
  const deliveryLocationCode = boundedText(value.delivery_location_code, "delivery_location_code");
  if (!PRIORITIES.has(value.priority)) {
    throw new SupplyRequisitionContractError("INVALID_PRIORITY", "priority is not supported");
  }
  if (!REASONS.has(value.reason_code)) {
    throw new SupplyRequisitionContractError("INVALID_REASON", "reason_code is not supported");
  }
  let dueAt = null;
  if (value.due_at !== undefined && value.due_at !== null) {
    if (typeof value.due_at !== "string" || !Number.isFinite(Date.parse(value.due_at))) {
      throw new SupplyRequisitionContractError("INVALID_DUE_AT", "due_at must be an ISO-8601 timestamp");
    }
    const parsed = Date.parse(value.due_at);
    if (parsed <= now || parsed > now + 366 * 24 * 60 * 60 * 1000) {
      throw new SupplyRequisitionContractError("INVALID_DUE_AT", "due_at must be in the future and within 366 days");
    }
    dueAt = new Date(parsed).toISOString();
  }
  if (!Array.isArray(value.lines) || value.lines.length < 1 || value.lines.length > 20) {
    throw new SupplyRequisitionContractError("INVALID_LINES", "A requisition must contain between 1 and 20 lines");
  }
  const seen = new Set();
  const lines = value.lines.map((line, index) => {
    object(line, "line");
    exactKeys(line, ["catalog_item_id", "quantity"]);
    const itemId = uuid(line.catalog_item_id, "catalog_item_id");
    if (seen.has(itemId)) {
      throw new SupplyRequisitionContractError("DUPLICATE_CATALOG_ITEM", "Each catalog item may appear only once");
    }
    seen.add(itemId);
    const quantity = line.quantity;
    if (typeof quantity !== "number" || !Number.isFinite(quantity) ||
        quantity <= 0 || quantity > 1000000 || Math.round(quantity * 1000) !== quantity * 1000) {
      throw new SupplyRequisitionContractError("INVALID_QUANTITY", "quantity must be positive, at most 1,000,000 and have no more than 3 decimals");
    }
    return { line_no: index + 1, catalog_item_id: itemId, quantity };
  });
  return {
    requesting_service_code: requestingServiceCode,
    delivery_location_code: deliveryLocationCode,
    priority: value.priority,
    reason_code: value.reason_code,
    due_at: dueAt,
    lines
  };
}

export function assertSupplyRequisitionDecision(value) {
  object(value, "decision");
  exactKeys(value, [
    "expected_version", "decision", "decision_reason_code", "evidence_type",
    "source_system_code", "source_reference", "source_sha256"
  ]);
  if (!Number.isInteger(value.expected_version) || value.expected_version < 1) {
    throw new SupplyRequisitionContractError("INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  if (!DECISIONS.has(value.decision) || !DECISION_REASONS.has(value.decision_reason_code)) {
    throw new SupplyRequisitionContractError("INVALID_DECISION", "decision or decision_reason_code is not supported");
  }
  if (value.decision === "approved" && !value.decision_reason_code.startsWith("approved_")) {
    throw new SupplyRequisitionContractError("INVALID_DECISION_REASON", "Approved requisitions require an approved_* reason");
  }
  if (value.decision === "rejected" && !value.decision_reason_code.startsWith("rejected_")) {
    throw new SupplyRequisitionContractError("INVALID_DECISION_REASON", "Rejected requisitions require a rejected_* reason");
  }
  if (!EVIDENCE_TYPES.has(value.evidence_type)) {
    throw new SupplyRequisitionContractError("INVALID_EVIDENCE_TYPE", "evidence_type is not supported");
  }
  if (!EVIDENCE_SOURCES.has(value.source_system_code)) {
    throw new SupplyRequisitionContractError("INVALID_SOURCE_SYSTEM", "source_system_code is not supported");
  }
  const sourceReference = value.source_reference;
  if (typeof sourceReference !== "string" ||
      !/^urn:medflow:source:supply:[A-Za-z0-9._:-]{3,160}$/.test(sourceReference)) {
    throw new SupplyRequisitionContractError("INVALID_SOURCE_REFERENCE", "source_reference must be an opaque MEDFLOW supply reference");
  }
  if (typeof value.source_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.source_sha256)) {
    throw new SupplyRequisitionContractError("INVALID_SOURCE_SHA256", "source_sha256 must be a lowercase SHA-256 digest");
  }
  return {
    expected_version: value.expected_version,
    decision: value.decision,
    decision_reason_code: value.decision_reason_code,
    evidence_type: value.evidence_type,
    source_system_code: value.source_system_code,
    source_reference: sourceReference,
    source_sha256: value.source_sha256
  };
}

export function assertSupplyRequisitionPathwayDefinition(value) {
  object(value, "pathway");
  exactKeys(value, ["operational_domain", "subject_type", "initial_stage", "transitions", "stages"]);
  if (value.operational_domain !== "supply_chain" || value.subject_type !== "supply_requisition" ||
      value.initial_stage !== "authorize_requisition" || !Array.isArray(value.transitions) ||
      value.transitions.length !== 0 || !Array.isArray(value.stages) || value.stages.length !== 1) {
    throw new SupplyRequisitionContractError("INVALID_SUPPLY_PATHWAY", "Supply authorization requires one bounded human-owned stage");
  }
  const stage = value.stages[0];
  object(stage, "stage");
  exactKeys(stage, ["id", "owner", "title", "automation_class", "requires_evidence", "terminal", "priority", "due_at"]);
  if (stage.id !== "authorize_requisition" || !ROLE.test(stage.owner || "") ||
      typeof stage.title !== "string" || stage.title.length < 8 || stage.title.length > 120 ||
      stage.automation_class !== "D" || stage.requires_evidence !== false || stage.terminal !== true ||
      !new Set(["normal", "high", "urgent"]).has(stage.priority)) {
    throw new SupplyRequisitionContractError("INVALID_SUPPLY_STAGE", "Supply authorization stage must remain single-stage and human-owned");
  }
  let dueAt = null;
  if (stage.due_at !== undefined && stage.due_at !== null) {
    if (typeof stage.due_at !== "string" || !Number.isFinite(Date.parse(stage.due_at))) {
      throw new SupplyRequisitionContractError("INVALID_STAGE_DUE_AT", "stage due_at must be a valid timestamp");
    }
    dueAt = new Date(stage.due_at).toISOString();
  }
  return {
    stage_id: stage.id,
    owner_role_code: stage.owner,
    title: stage.title,
    priority: stage.priority,
    due_at: dueAt
  };
}
