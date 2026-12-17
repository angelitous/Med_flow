import { PATHWAY_STAGES, POLICY_LEVELS, SAFETY_HOOKS } from "./catalog.js";

const KNOWN_STAGES = new Set(PATHWAY_STAGES.map(stage => stage.id));

function finding({ hook, code, message, status = "attention", evidenceRef = null }) {
  return { hook, code, message, status, evidenceRef };
}

function validateApprovalMetadata(config, label) {
  if (
    !config ||
    typeof config !== "object" ||
    typeof config.version !== "string" ||
    !config.version.trim() ||
    typeof config.approvedBy !== "string" ||
    !config.approvedBy.trim() ||
    typeof config.approvedAt !== "string" ||
    !Number.isFinite(Date.parse(config.approvedAt))
  ) {
    throw new TypeError(`${label} requires version, approver and approval time`);
  }
}

function validateSafetyPolicyConfig(policyConfig) {
  validateApprovalMetadata(policyConfig, "An approved, versioned institutional safety policy");
  if (!policyConfig.hooks || typeof policyConfig.hooks !== "object" || Array.isArray(policyConfig.hooks)) {
    throw new TypeError("Safety policy requires hook policies");
  }
  const configuredHooks = Object.keys(policyConfig.hooks);
  const unknownHooks = configuredHooks.filter(hook => !SAFETY_HOOKS.includes(hook));
  const missingHooks = SAFETY_HOOKS.filter(hook => !Object.hasOwn(policyConfig.hooks, hook));
  if (unknownHooks.length || missingHooks.length) {
    throw new TypeError(
      `Safety policy coverage mismatch; missing: ${missingHooks.join(",")}; unknown: ${unknownHooks.join(",")}`
    );
  }
  for (const [hook, level] of Object.entries(policyConfig.hooks)) {
    if (!POLICY_LEVELS.includes(level)) {
      throw new TypeError(`Invalid safety policy: ${hook}=${level}`);
    }
  }
}

function validatePathwayDefinition(pathwayDefinition) {
  validateApprovalMetadata(pathwayDefinition, "An approved, versioned pathway definition");
  if (!Array.isArray(pathwayDefinition.transitions)) {
    throw new TypeError("Pathway definition requires an explicit transition list");
  }
  const seen = new Set();
  for (const transition of pathwayDefinition.transitions) {
    if (
      !transition ||
      !KNOWN_STAGES.has(transition.from) ||
      !KNOWN_STAGES.has(transition.to) ||
      transition.from === transition.to
    ) {
      throw new TypeError("Pathway definition contains an invalid transition");
    }
    const key = `${transition.from}->${transition.to}`;
    if (seen.has(key)) throw new TypeError(`Duplicate pathway transition: ${key}`);
    seen.add(key);
  }
}

/** Evaluates supplied workflow facts under a complete, institution-approved policy. */
export function evaluateSafetyHooks(input, policyConfig) {
  validateSafetyPolicyConfig(policyConfig);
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
  } else if (!f.diagnostic || f.diagnostic.status === "unknown" || typeof f.diagnostic.criticalResultPending !== "boolean") {
    add("diagnostic", "DIAGNOSTIC_STATUS_UNKNOWN", "No existe una evaluación diagnóstica autoritativa disponible para este punto del flujo.", "unknown", f.diagnostic?.evidenceRef);
  }

  if (f.deterioration?.unacknowledged === true) {
    add("deterioration", "DETERIORATION_UNACKNOWLEDGED", "Hay una señal de deterioro sin acuse documentado.", "critical", f.deterioration.evidenceRef);
  } else if (!f.deterioration || f.deterioration.status === "unknown" || typeof f.deterioration.unacknowledged !== "boolean") {
    add("deterioration", "DETERIORATION_STATUS_UNKNOWN", "No existe una evaluación autoritativa de deterioro disponible para este punto del flujo.", "unknown", f.deterioration?.evidenceRef);
  }

  if (f.medication?.reconciliationRequired === true && f.medication?.reconciled !== true) {
    add("medication", "MEDICATION_RECONCILIATION_PENDING", "Conciliación de medicamentos pendiente.", "attention", f.medication.evidenceRef);
  } else if (!f.medication || f.medication.status === "unknown" ||
      typeof f.medication.reconciliationRequired !== "boolean" ||
      (f.medication.reconciliationRequired === true && typeof f.medication.reconciled !== "boolean")) {
    add("medication", "MEDICATION_STATUS_UNKNOWN", "El estado de conciliación de medicamentos no está disponible.", "unknown", f.medication?.evidenceRef);
  }

  if (f.consent?.required === true && f.consent?.status !== "documented") {
    add("consent", "CONSENT_NOT_DOCUMENTED", "Consentimiento requerido sin documentación confirmada.", "attention", f.consent.evidenceRef);
  } else if (!f.consent || f.consent.status === "unknown" || typeof f.consent.required !== "boolean" ||
      (f.consent.required === true && typeof f.consent.status !== "string")) {
    add("consent", "CONSENT_STATUS_UNKNOWN", "No se pudo determinar si existe un requisito de consentimiento y su estado documental.", "unknown", f.consent?.evidenceRef);
  }

  if (f.handoff?.required === true && f.handoff?.complete !== true) {
    add("handoff", "HANDOFF_INCOMPLETE", "Entrega/traslado con información pendiente.", "attention", f.handoff.evidenceRef);
  } else if (!f.handoff || f.handoff.status === "unknown" || typeof f.handoff.required !== "boolean" ||
      (f.handoff.required === true && typeof f.handoff.complete !== "boolean")) {
    add("handoff", "HANDOFF_STATUS_UNKNOWN", "No existe confirmación autoritativa del estado de entrega/traslado.", "unknown", f.handoff?.evidenceRef);
  }

  if (f.discharge?.pendingItems === true) {
    add("discharge", "DISCHARGE_PENDING_ITEMS", "El egreso contiene pendientes que requieren responsable y plan.", "attention", f.discharge.evidenceRef);
  } else if (!f.discharge || f.discharge.status === "unknown" || typeof f.discharge.pendingItems !== "boolean") {
    add("discharge", "DISCHARGE_STATUS_UNKNOWN", "No existe una evaluación autoritativa de requisitos de egreso para este punto del flujo.", "unknown", f.discharge?.evidenceRef);
  }

  if (f.followUp?.required === true && f.followUp?.documented !== true) {
    add("follow_up", "FOLLOW_UP_NOT_DOCUMENTED", "Continuidad/seguimiento requerido sin documentación.", "attention", f.followUp.evidenceRef);
  } else if (!f.followUp || f.followUp.status === "unknown" || typeof f.followUp.required !== "boolean" ||
      (f.followUp.required === true && typeof f.followUp.documented !== "boolean")) {
    add("follow_up", "FOLLOW_UP_STATUS_UNKNOWN", "No existe una determinación autoritativa de requisitos de continuidad/seguimiento.", "unknown", f.followUp?.evidenceRef);
  }

  if (f.supervision?.trainee === true && f.supervision?.reviewed !== true) {
    add("supervision", "SUPERVISION_PENDING", "La actividad de personal en formación requiere revisión del supervisor.", "attention", f.supervision.evidenceRef);
  } else if (!f.supervision || f.supervision.status === "unknown" || typeof f.supervision.trainee !== "boolean" ||
      (f.supervision.trainee === true && typeof f.supervision.reviewed !== "boolean")) {
    add("supervision", "SUPERVISION_STATUS_UNKNOWN", "No se pudo verificar el estatus de supervisión y privilegios del actor.", "unknown", f.supervision?.evidenceRef);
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
 * Pathway evaluation runs the safety hooks itself. Callers cannot supply an
 * empty/forged findings array to bypass safety evaluation.
 */
export function evaluatePathway({
  currentStage,
  targetStage,
  completedEvidence = [],
  requiredEvidence = {},
  safetyInput = {},
  safetyPolicyConfig,
  pathwayDefinition
}) {
  if (!KNOWN_STAGES.has(currentStage) || !KNOWN_STAGES.has(targetStage)) {
    throw new TypeError("Unknown pathway stage");
  }
  validateSafetyPolicyConfig(safetyPolicyConfig);
  validatePathwayDefinition(pathwayDefinition);

  if (!Array.isArray(completedEvidence) || !requiredEvidence || typeof requiredEvidence !== "object") {
    throw new TypeError("Invalid pathway evidence configuration");
  }

  const currentOrder = PATHWAY_STAGES.find(stage => stage.id === currentStage).order;
  const targetOrder = PATHWAY_STAGES.find(stage => stage.id === targetStage).order;
  if (targetOrder < currentOrder) {
    throw new RangeError("Backward transitions require an explicit correction workflow");
  }

  const transitionAllowed = currentStage === targetStage ||
    pathwayDefinition.transitions.some(transition =>
      transition.from === currentStage && transition.to === targetStage
    );
  if (!transitionAllowed) {
    throw new RangeError("Forward transition is not defined by the approved pathway");
  }

  const required = requiredEvidence[targetStage] ?? [];
  if (!Array.isArray(required)) {
    throw new TypeError("Required evidence for a pathway stage must be an array");
  }

  const completed = new Set(completedEvidence);
  const missingEvidence = required.filter(key => !completed.has(key));
  const safetyFindings = evaluateSafetyHooks(safetyInput, safetyPolicyConfig);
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
    pathwayVersion: pathwayDefinition.version,
    pathwayApprovedBy: pathwayDefinition.approvedBy,
    safetyPolicyVersion: safetyPolicyConfig.version,
    safetyFindings,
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
