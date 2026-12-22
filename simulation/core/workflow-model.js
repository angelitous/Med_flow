/**
 * Admission workflow crosswalk for the currently proposed patient-journey YAML.
 * It is kept separate from the seven-stage clinical pathway: the two models
 * describe different axes and must not be collapsed into a false 1:1 mapping.
 */
export const ADMISSION_STAGES = Object.freeze([
  "identity_resolution", "encounter_registration", "bed_request",
  "bed_confirmation", "care_handoff", "admission_closeout"
]);

export const PATHWAY_CROSSWALK = Object.freeze({
  identity_resolution: { relatedClinicalStages: ["admission"], relation: "precondition" },
  encounter_registration: { relatedClinicalStages: ["admission"], relation: "administrative_support" },
  bed_request: { relatedClinicalStages: ["admission"], relation: "resource_coordination" },
  bed_confirmation: { relatedClinicalStages: ["admission"], relation: "resource_confirmation" },
  care_handoff: { relatedClinicalStages: ["admission", "discharge_transfer"], relation: "handoff_constraint" },
  admission_closeout: { relatedClinicalStages: ["admission"], relation: "administrative_closeout" }
});

export function evaluateAdmissionStage(stageId, facts = {}) {
  if (!ADMISSION_STAGES.includes(stageId)) throw new TypeError(`unknown_admission_stage:${stageId}`);
  const requireAll = keys => keys.every(key => facts[key] === true);
  switch (stageId) {
    case "identity_resolution":
      if (facts.ambiguous === true) return { permitted: false, status: "needs_human_review", reason: "identity_ambiguous_no_auto_merge" };
      if (!requireAll(["patientIdentifierSource", "assigningAuthority", "identityAccepted"])) {
        return { permitted: false, status: "blocked", reason: "identity_evidence_incomplete" };
      }
      return { permitted: true, status: "ready", reason: "identity_evidence_complete" };
    case "encounter_registration":
      if (!requireAll(["identityAccepted", "admissionAuthority", "idempotencyKeyPresent"])) {
        return { permitted: false, status: "blocked", reason: "encounter_preconditions_missing" };
      }
      return { permitted: true, status: "ready", reason: "encounter_preconditions_complete" };
    case "bed_request":
      if (facts.authoritativeBedState !== true || facts.bedStateFresh !== true) {
        return { permitted: false, status: "waiting_external", reason: "authoritative_bed_state_missing_or_stale" };
      }
      return { permitted: true, status: "ready", reason: "bed_source_authoritative_and_fresh" };
    case "bed_confirmation":
      if (facts.assignmentReceipt !== true) return { permitted: false, status: "blocked", reason: "assignment_receipt_missing" };
      return { permitted: true, status: "ready", reason: "assignment_receipt_verified" };
    case "care_handoff":
      if (facts.sendingOwnerAck !== true || facts.receivingOwnerAck !== true) {
        return { permitted: false, status: "escalated", reason: "handoff_owner_acknowledgement_missing" };
      }
      if (!Array.isArray(facts.unresolvedItems)) throw new TypeError("unresolvedItems must be an array");
      return { permitted: true, status: "ready", reason: "handoff_acknowledged_with_open_items_explicit" };
    case "admission_closeout":
      if (facts.evidenceBundle !== true || facts.accountableOwnerAttestation !== true) {
        return { permitted: false, status: "blocked", reason: "closeout_evidence_or_attestation_missing" };
      }
      return { permitted: true, status: "ready", reason: "closeout_requirements_complete" };
    default:
      return { permitted: false, status: "blocked", reason: "no_rule" };
  }
}

export function advanceAdmissionWorkflow({ currentStage, targetStage, currentVersion, expectedVersion, facts }) {
  if (!ADMISSION_STAGES.includes(currentStage) || !ADMISSION_STAGES.includes(targetStage)) throw new TypeError("unknown_workflow_stage");
  if (currentVersion !== expectedVersion) return { advanced: false, reason: "stale_workflow_version", currentVersion };
  const currentIndex = ADMISSION_STAGES.indexOf(currentStage);
  if (ADMISSION_STAGES[currentIndex + 1] !== targetStage) return { advanced: false, reason: "transition_not_in_registry", currentVersion };
  const gate = evaluateAdmissionStage(targetStage, facts);
  if (!gate.permitted) return { advanced: false, ...gate, currentVersion };
  return { advanced: true, status: "in_progress", currentStage: targetStage, version: currentVersion + 1, gate };
}
