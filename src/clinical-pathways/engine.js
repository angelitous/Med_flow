import {
  PATHWAY_STAGES,
  PATHWAY_TRANSITIONS,
  POLICY_LEVELS,
  SAFETY_HOOKS
} from "./catalog.js";

const KNOWN_STAGES = new Set(PATHWAY_STAGES.map(stage => stage.id));

function finding({ hook, code, message, status = "attention", evidenceRef = null }) {
  return { hook, code, message, status, evidenceRef };
}

function validatePolicyConfig(policyConfig) {
  if (!policyConfig || typeof policyConfig !== "object") {
    throw new TypeError("An approved, versioned institutional safety policy is required");
  }
  const { version, approvedBy, approvedAt, hooks } = policyConfig;
  if (
    typeof version !== "string" || !version.trim() ||
    typeof approvedBy !== "string" || !approvedBy.trim() ||
    typeof approvedAt !== "string" || !Number.isFinite(Date.parse(approvedAt)) ||
    !hooks || typeof hooks !== "object" || Array.isArray(hooks)
  ) {
    throw new TypeError("Safety policy requires version, approver, approval time and hook policies");
  }

  const configuredHooks = Object.keys(hooks);
  const unknownHooks = configuredHooks.filter(hook => !SAFETY_HOOKS.includes(hook));
  const missingHooks = SAFETY_HOOKS.filter(hook => !Object.hasOwn(hooks, hook));
  if (unknownHooks.length || missingHooks.length) {
    throw new TypeError(
      `Safety policy coverage mismatch; missing: ${missingHooks.join(",")}; unknown: ${unknownHooks.join(",")}`
    );
  }
  for (const [hook, level] of Object.entries(hooks)) {
    if (!POLICY_LEVELS.includes(level)) {
      throw new TypeError(`Invalid safety policy: ${hook}=${level}`);
    }
  }
}

/** Evaluates supplied workflow facts under an explicitly approved policy. */
export function evaluateSafetyHooks(input, policyConfig) {
  validatePolicyConfig(policyConfig);
  const policy = policyConfig.hooks;
  const f = input ?? {};
  const findings = [];
  const add = (hook, code, message, status, evidenceRef) =>
    findings.push(finding({ hook, code, message, status, evidenceRef }));

  if (f.identity?.match === false) {
    add("identity", "IDENTITY_MISMATCH", "La identidad requiere resolución antes de continuar.", "critical", f.identity.evidenceRef);
  } else if (f.identity?.verified !== true) {
    add("identity", "IDENTITY_UNVERIFIED", "La identidad no está verificada; no asumir coincidencia.", "unknown", f.identity?.evidenceRef);
  }

  if (f.allergy?.status === "alert") {
    add("allergy", "ALLERGY_ALERT", "Existe una alerta de alergia que requiere revisión humana.", "critical", f.allergy.evidenceRef);
  } else if (!f.allergy || f.allergy.status === "unknown") {
    add("allergy", "ALLERGY_STATUS_UNKNOWN", "Estado de alergias no documentado o desconocido.", "unknown", f.allergy?.evidenceRef);
  }

  if (f.diagnostic?.criticalResultPending === true) {
    add("diagnostic", "CRITICAL_RESULT_PENDING", "Hay un resultado crítico pendiente de reconocimiento/documentación.", "critical", f.diagnostic.evidenceRef);
  }
  if (f.deterioration?.unacknowledged === true) {
    add("deterioration", "DETERIORATION_UNACKNOWLEDGED", "Hay una señal de deterioro sin acuse documentado.", "critical", f.deterioration.evidenceRef);
  }
  if (f.medication?.reconciliationRequired === true && f.medication?.reconciled !== true) {
    add("medication", "MEDICATION_RECONCILIATION_PENDING", "Conciliación de medicamentos pendiente.", "attention", f.medication.evidenceRef);
  }
  if (f.consent?.required === true && f.consent?.status !== "documented") {
    add("consent", "CONSENT_NOT_DOCUMENTED", "Consentimiento requerido sin documentación confirmada.", "attention", f.consent.evidenceRef);
  }
  if (f.handoff?.required === true && f.handoff?.complete !== true) {
    add("handoff", "HANDOFF_INCOMPLETE", "Entrega/traslado con información pendiente.", "attention", f.handoff.evidenceRef);
  }
  if (f.discharge?.pendingItems === true) {
    add("discharge", "DISCHARGE_PENDING_ITEMS", "El egreso contiene pendientes que requieren responsable y plan.", "attention", f.discharge.evidenceRef);
  }
  if (f.followUp?.required === true && f.followUp?.documented !== true) {
    add("follow_up", "FOLLOW_UP_NOT_DOCUMENTED", "Continuidad/seguimiento requerido sin documentación.", "attention", f.followUp.evidenceRef);
  }
  if (f.supervision?.trainee === true && f.supervision?.reviewed !== true) {
    add("supervision", "SUPERVISION_PENDING", "La actividad de personal en formación requiere revisión del supervisor.", "attention", f.supervision.evidenceRef);
  }

  return findings.map(item => ({
    ...item,
    policy: policy[item.hook],
    action: policy[item.hook],
    policyVersion: policyConfig.version,
    policyApprovedBy: policyConfig.approvedBy,
    policyApprovedAt: policyConfig.approvedAt
  }));
}

/**
 * Evaluates a stage transition. Review/escalation is a hold, not a warning:
 * an authorized human must resolve it before the stage can advance.
 */
export function evaluatePathway({
  currentStage,
  targetStage,
  completedEvidence = [],
  requiredEvidence = {},
  safetyFindings = [],
  safetyPolicyVersion,
  allowedTransitions = PATHWAY_TRANSITIONS
}) {
  if (!KNOWN_STAGES.has(currentStage) || !KNOWN_STAGES.has(targetStage)) {
    throw new TypeError("Unknown pathway stage");
  }
  if (typeof safetyPolicyVersion !== "string" || !safetyPolicyVersion.trim()) {
    throw new TypeError("A safety policy version is required for pathway evaluation");
  }
  if (!Array.isArray(allowedTransitions)) {
    throw new TypeError("Allowed transitions must come from a versioned pathway definition");
  }
  if (!Array.isArray(completedEvidence) || !requiredEvidence || typeof requiredEvidence !== "object") {
    throw new TypeError("Invalid pathway evidence configuration");
  }
  if (!Array.isArray(safetyFindings)) {
    throw new TypeError("Safety findings must be an array");
  }

  const currentOrder = PATHWAY_STAGES.find(stage => stage.id === currentStage).order;
  const targetOrder = PATHWAY_STAGES.find(stage => stage.id === targetStage).order;
  if (targetOrder < currentOrder) {
    throw new RangeError("Backward transitions require an explicit correction workflow");
  }

  const transitionAllowed = currentStage === targetStage ||
    allowedTransitions.some(transition =>
      transition?.from === currentStage && transition?.to === targetStage
    );
  if (!transitionAllowed) {
    throw new RangeError("Forward transition is not defined by the approved pathway");
  }

  for (const item of safetyFindings) {
    if (
      !item ||
      !["warn", "confirm", "escalate", "block"].includes(item.action) ||
      item.policyVersion !== safetyPolicyVersion
    ) {
      throw new TypeError("Safety finding is invalid or uses a different policy version");
    }
  }

  const required = requiredEvidence[targetStage] ?? [];
  if (!Array.isArray(required)) {
    throw new TypeError("Required evidence for a pathway stage must be an array");
  }

  const completed = new Set(completedEvidence);
  const missingEvidence = required.filter(key => !completed.has(key));
  const blockingFindings = safetyFindings.filter(item => item.action === "block");
  const reviewFindings = safetyFindings.filter(item =>
    item.action === "confirm" || item.action === "escalate"
  );
  const requiresHumanReview = missingEvidence.length > 0 || reviewFindings.length > 0;

  return {
    allowed: missingEvidence.length === 0 &&
      blockingFindings.length === 0 &&
      reviewFindings.length === 0,
    currentStage,
    targetStage,
    safetyPolicyVersion,
    missingEvidence,
    blockingFindings,
    reviewFindings,
    requiresHumanReview
  };
}

export function createPathwaySnapshot({
  tenantId,
  encounterId,
  patientReference,
  currentStage = "admission",
  version = 1
}) {
  if (!tenantId || !encounterId || !patientReference) {
    throw new TypeError("tenantId, encounterId and patientReference are required");
  }
  if (!KNOWN_STAGES.has(currentStage)) {
    throw new TypeError("Unknown pathway stage");
  }
  if (!Number.isInteger(version) || version < 1) {
    throw new TypeError("Pathway version must be a positive integer");
  }

  return Object.freeze({
    tenantId,
    encounterId,
    patientReference,
    currentStage,
    version,
    stages: PATHWAY_STAGES.map(({ id, label, order }) => ({
      id,
      label,
      order,
      status: id === currentStage ? "active" : "pending"
    })),
    createdAt: new Date().toISOString()
  });
}
