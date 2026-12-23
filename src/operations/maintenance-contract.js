const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE = /^[a-z][a-z0-9_]{1,63}$/;
const ASSET_TYPES = new Set([
  "medical_equipment", "building_system", "it_equipment",
  "transport_equipment", "utility_system", "other"
]);
const CRITICALITIES = new Set(["low", "normal", "high", "critical"]);
const REQUEST_TYPES = new Set(["corrective", "preventive", "inspection", "safety_check"]);
const ISSUE_CODES = new Set([
  "power_failure", "mechanical_fault", "calibration_due",
  "physical_damage", "environmental_control", "preventive_due", "other"
]);
const PRIORITIES = new Set(["low", "normal", "high", "urgent"]);
const SOURCES = new Set(["staff_report", "scheduled_plan", "inspection", "system_alert"]);
const EVIDENCE_TYPES = new Set([
  "work_order_report", "service_report", "inspection_report",
  "calibration_certificate", "photo_record"
]);
const EVIDENCE_SOURCES = new Set(["institution_dms", "facility_cmms", "vendor_service_portal"]);

export class MaintenanceContractError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "MaintenanceContractError";
    this.code = code;
    this.status = 400;
  }
}

function object(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new MaintenanceContractError("INVALID_" + name.toUpperCase(), name + " must be an object");
  }
}

function exactKeys(value, allowed) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new MaintenanceContractError("UNKNOWN_FIELD", "Unsupported field: " + key);
    }
  }
}

function text(value, name, min, max, pattern = null) {
  if (typeof value !== "string" || value.trim().length < min || value.length > max ||
      (pattern && !pattern.test(value))) {
    throw new MaintenanceContractError("INVALID_" + name.toUpperCase(), name + " has an invalid format or length");
  }
  return value.trim();
}

function enumValue(value, name, allowed) {
  if (typeof value !== "string" || !allowed.has(value)) {
    throw new MaintenanceContractError("INVALID_" + name.toUpperCase(), name + " is not an allowed value");
  }
  return value;
}

export function assertMaintenanceAssetCreate(body) {
  object(body, "maintenance_asset");
  exactKeys(body, ["asset_code", "asset_type", "label", "location_code", "criticality"]);
  return Object.freeze({
    asset_code: text(body.asset_code, "asset_code", 2, 64, /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/),
    asset_type: enumValue(body.asset_type, "asset_type", ASSET_TYPES),
    label: text(body.label, "label", 2, 160),
    location_code: text(body.location_code, "location_code", 2, 96, /^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/),
    criticality: enumValue(body.criticality, "criticality", CRITICALITIES)
  });
}

export function assertMaintenanceRequestCreate(body, { now = Date.now() } = {}) {
  object(body, "maintenance_request");
  exactKeys(body, ["asset_id", "request_type", "issue_code", "priority", "source_code", "due_at"]);
  const assetId = text(body.asset_id, "asset_id", 36, 36, UUID);
  const dueAt = body.due_at === undefined || body.due_at === null ? null : body.due_at;
  if (dueAt !== null) {
    if (typeof dueAt !== "string" || !Number.isFinite(Date.parse(dueAt)) || Date.parse(dueAt) <= now) {
      throw new MaintenanceContractError("INVALID_DUE_AT", "due_at must be a valid future timestamp");
    }
  }
  return Object.freeze({
    asset_id: assetId.toLowerCase(),
    request_type: enumValue(body.request_type, "request_type", REQUEST_TYPES),
    issue_code: enumValue(body.issue_code, "issue_code", ISSUE_CODES),
    priority: enumValue(body.priority ?? "normal", "priority", PRIORITIES),
    source_code: enumValue(body.source_code, "source_code", SOURCES),
    due_at: dueAt === null ? null : new Date(dueAt).toISOString()
  });
}

export function assertMaintenanceVerification(body) {
  object(body, "maintenance_verification");
  exactKeys(body, [
    "expected_version", "evidence_type", "source_system_code",
    "source_reference", "source_sha256"
  ]);
  if (!Number.isInteger(body.expected_version) || body.expected_version < 1) {
    throw new MaintenanceContractError("INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  const sourceReference = text(
    body.source_reference, "source_reference", 32, 192,
    /^urn:medflow:source:maintenance:[A-Za-z0-9._:-]{3,160}$/
  );
  const sourceSha256 = text(body.source_sha256, "source_sha256", 64, 64, /^[a-f0-9]{64}$/);
  return Object.freeze({
    expected_version: body.expected_version,
    evidence_type: enumValue(body.evidence_type, "evidence_type", EVIDENCE_TYPES),
    source_system_code: enumValue(body.source_system_code, "source_system_code", EVIDENCE_SOURCES),
    source_reference: sourceReference,
    source_sha256: sourceSha256
  });
}

export function assertMaintenancePathwayDefinition(definition) {
  object(definition, "maintenance_pathway");
  exactKeys(definition, ["operational_domain", "subject_type", "initial_stage", "transitions", "stages"]);
  if (
    definition.operational_domain !== "maintenance" ||
    definition.subject_type !== "maintenance_request" ||
    !Array.isArray(definition.stages) ||
    definition.stages.length !== 1 ||
    !Array.isArray(definition.transitions) ||
    definition.transitions.length !== 0
  ) {
    throw new MaintenanceContractError(
      "INVALID_MAINTENANCE_PATHWAY",
      "Maintenance v1 pathway must be a single-stage, non-clinical operational task"
    );
  }
  const stage = definition.stages[0];
  object(stage, "maintenance_stage");
  exactKeys(stage, ["id", "owner", "title", "automation_class", "requires_evidence", "terminal", "priority", "due_at"]);
  if (
    typeof stage.id !== "string" || !/^[a-z][a-z0-9_-]{1,63}$/.test(stage.id) ||
    typeof stage.owner !== "string" || !CODE.test(stage.owner) ||
    typeof stage.title !== "string" || stage.title.trim().length < 2 || stage.title.length > 180 ||
    stage.automation_class !== "D" ||
    stage.requires_evidence !== false ||
    stage.terminal !== true ||
    !PRIORITIES.has(stage.priority ?? "normal")
  ) {
    throw new MaintenanceContractError(
      "INVALID_MAINTENANCE_STAGE",
      "Maintenance task must be human-owned, terminal, and use no clinical evidence resolver"
    );
  }
  if (stage.due_at !== undefined && stage.due_at !== null &&
      (typeof stage.due_at !== "string" || !Number.isFinite(Date.parse(stage.due_at)))) {
    throw new MaintenanceContractError("INVALID_MAINTENANCE_DUE_AT", "Maintenance stage due_at must be a valid timestamp");
  }
  if (definition.initial_stage !== undefined && definition.initial_stage !== stage.id) {
    throw new MaintenanceContractError("INVALID_INITIAL_STAGE", "Maintenance initial_stage must name the only stage");
  }
  return Object.freeze({
    stage_id: stage.id,
    owner_role_code: stage.owner,
    title: stage.title.trim(),
    priority: stage.priority ?? "normal",
    due_at: stage.due_at ?? null
  });
}

export function isUuid(value) {
  return typeof value === "string" && UUID.test(value);
}
