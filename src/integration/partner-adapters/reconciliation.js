import { assertSyntheticPartnerProfile } from "./profile.js";

/**
 * Read-only source/projection comparison. The partner remains authoritative
 * for Encounter and bed/location state in this synthetic profile.
 */
export function reconcileEncounterProjection(profile, source, projection) {
  assertSyntheticPartnerProfile(profile);
  if (profile.authorities.encounter !== "partner" || profile.writeBack !== false) {
    throw new Error("This reconciliation function requires an inbound-only partner-authoritative profile");
  }
  if (!source || source.kind !== "encounter_discharge_candidate" ||
      source.partnerId !== profile.partnerId ||
      typeof source.sourceVersionToken !== "string" || !source.sourceVersionToken) {
    throw new TypeError("A normalized authoritative source snapshot is required");
  }

  if (!projection) {
    return Object.freeze({
      status: "projection_missing",
      discrepancyCodes: ["MEDFLOW_PROJECTION_MISSING"],
      disposition: "operator_review_or_approved_projection_rebuild",
      automaticWritePerformed: false
    });
  }

  if (projection.partnerId !== profile.partnerId) {
    return Object.freeze({
      status: "authority_mismatch",
      discrepancyCodes: ["PROJECTION_SOURCE_MISMATCH"],
      disposition: "quarantine_for_operator_review",
      automaticWritePerformed: false
    });
  }

  if (projection.sourceVersionToken !== source.sourceVersionToken) {
    return Object.freeze({
      status: "source_version_mismatch",
      discrepancyCodes: ["SOURCE_VERSION_CHANGED"],
      disposition: "re_read_authoritative_history_then_reconcile",
      versionOrderingInferred: false,
      automaticWritePerformed: false
    });
  }

  const discrepancies = [];
  if (projection.status !== source.status) discrepancies.push("STATUS_DIFFERS_AT_SAME_SOURCE_VERSION");
  if ((projection.locationId || null) !== (source.locationId || null)) {
    discrepancies.push("LOCATION_DIFFERS_AT_SAME_SOURCE_VERSION");
  }

  if (discrepancies.length) {
    return Object.freeze({
      status: "same_version_divergence",
      discrepancyCodes: discrepancies,
      disposition: "quarantine_for_operator_review",
      automaticWritePerformed: false
    });
  }

  return Object.freeze({
    status: "consistent",
    discrepancyCodes: [],
    disposition: "no_action",
    automaticWritePerformed: false
  });
}
