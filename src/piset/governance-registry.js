import { randomUUID } from "node:crypto";

function governanceError(code, message) {
  const error = new Error(message);
  error.status = 403;
  error.code = code;
  return error;
}

function timestamp(value, name) {
  const parsed = typeof value === "string" || value instanceof Date
    ? new Date(value).getTime()
    : NaN;
  if (!Number.isFinite(parsed)) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_INVALID", name + " is missing or invalid");
  }
  return parsed;
}

function activeAt(record, asOfMs, label) {
  if (!record || record.status_code !== "approved") {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_NOT_APPROVED", label + " has no approved institutional registry record");
  }
  const start = timestamp(record.valid_from, label + ".valid_from");
  const end = timestamp(record.valid_until, label + ".valid_until");
  if (start > asOfMs || end <= asOfMs || timestamp(record.approved_at, label + ".approved_at") > asOfMs) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_EXPIRED", label + " is not valid at the requested projection time");
  }
}

function requireSameBatch(rows, fields) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50000) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_INVALID", "A non-empty aggregate case-rate batch is required");
  }
  const first = rows[0];
  for (const row of rows) {
    if (!row || fields.some(field => row[field] !== first[field])) {
      throw governanceError("CLINICAL_CASE_GOVERNANCE_MIXED_SCOPE",
        "A governance-approved batch must use one source pair, condition, case definition and authorization scope");
    }
  }
  return first;
}

/**
 * Resolves all authority from tenant/facility/purpose-scoped, read-only PostgreSQL
 * registry rows. The caller must execute this with the same transaction/client
 * that persists the PISET import to avoid a revocation time-of-check/time-of-use gap.
 */
export async function resolvePisetClinicalCaseRateGovernance(client, context, {
  rows, policyVersion, sourceMetadata, asOf, correlationId = randomUUID()
}) {
  if (!client || typeof client.query !== "function") throw new TypeError("An authorized PostgreSQL transaction client is required");
  if (context?.permissionCode !== "piset.aggregate.import" ||
      !["quality", "research"].includes(context?.purposeCode)) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_ACCESS_DENIED",
      "Clinical case-rate governance requires quality/research PISET aggregate-import permission");
  }
  if (typeof policyVersion !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(policyVersion)) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_INVALID", "A registered evidence-policy version is required");
  }
  const first = requireSameBatch(rows, [
    "source_code","dataset_code","source_version","denominator_source_code",
    "denominator_source_version","condition_code","geography_level",
    "case_definition_ref","case_definition_version","authorization_ref","privacy_assessment_ref"
  ]);
  const asOfMs = timestamp(asOf, "asOf");
  const asOfDate = new Date(asOfMs);
  if (!sourceMetadata || sourceMetadata.source_version !== first.source_version) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_SOURCE_MISMATCH",
      "Source metadata version does not match the registered numerator source version");
  }

  const tenantId = context.tenantId;
  const facilityId = context.facilityId;
  const purposeCode = context.purposeCode;
  // Use one transaction-scoped lock per tenant/facility. Governance-table write
  // triggers take the same lock, so revocation cannot race the subsequent reads/import.
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::text || ':' || $2::text || ':piset-governance-registry', 0))",
    [tenantId,facilityId]
  );

  const numeratorResult = await client.query(
    `SELECT status_code,quality_status,license_code,methodology_ref,valid_from,valid_until,approval_ref,approved_by,approved_at
       FROM intelligence.piset_governance_source_versions
      WHERE tenant_id=$1 AND facility_id=$2 AND source_code=$3 AND dataset_code=$4 AND source_version=$5`,
    [tenantId,facilityId,first.source_code,first.dataset_code,first.source_version]
  );
  const denominatorResult = await client.query(
    `SELECT status_code,quality_status,valid_from,valid_until,approval_ref,approved_by,approved_at
       FROM intelligence.piset_governance_source_versions
      WHERE tenant_id=$1 AND facility_id=$2 AND source_code=$3 AND dataset_code='population' AND source_version=$4`,
    [tenantId,facilityId,first.denominator_source_code,first.denominator_source_version]
  );
  const definitionResult = await client.query(
    `SELECT status_code,condition_code,reference_standard,valid_from,valid_until,approval_ref,approved_by,approved_at
       FROM intelligence.piset_governance_case_definitions
      WHERE tenant_id=$1 AND facility_id=$2 AND case_definition_ref=$3 AND case_definition_version=$4`,
    [tenantId,facilityId,first.case_definition_ref,first.case_definition_version]
  );
  const authorizationResult = await client.query(
    `SELECT purpose_code,numerator_source_code,numerator_dataset_code,numerator_source_version,
            denominator_source_code,denominator_dataset_code,denominator_source_version,
            condition_code,geography_level,geography_scope_code,status_code,valid_from,valid_until,
            approval_ref,approved_by,approved_at
       FROM intelligence.piset_governance_secondary_use_authorizations
      WHERE tenant_id=$1 AND facility_id=$2 AND authorization_ref=$3`,
    [tenantId,facilityId,first.authorization_ref]
  );
  const privacyResult = await client.query(
    `SELECT purpose_code,numerator_source_code,numerator_source_version,
            denominator_source_code,denominator_source_version,condition_code,geography_level,geography_scope_code,
            aggregate_only,patient_level_processing_permitted,minimum_cell_count,status_code,
            valid_from,valid_until,approval_ref,approved_by,approved_at
       FROM intelligence.piset_governance_privacy_assessments
      WHERE tenant_id=$1 AND facility_id=$2 AND privacy_assessment_ref=$3`,
    [tenantId,facilityId,first.privacy_assessment_ref]
  );
  const policyResult = await client.query(
    `SELECT purpose_code,minimum_cell_count,max_source_age_days,status_code,valid_from,valid_until,
            approval_ref,approved_by,approved_at
       FROM intelligence.piset_governance_evidence_policies
      WHERE tenant_id=$1 AND facility_id=$2 AND policy_version=$3 AND purpose_code=$4`,
    [tenantId,facilityId,policyVersion,purposeCode]
  );

  const numerator = numeratorResult.rows[0];
  const denominator = denominatorResult.rows[0];
  const definition = definitionResult.rows[0];
  const authorization = authorizationResult.rows[0];
  const privacy = privacyResult.rows[0];
  const evidencePolicy = policyResult.rows[0];

  activeAt(numerator,asOfMs,"numerator source version");
  activeAt(denominator,asOfMs,"population denominator source version");
  activeAt(definition,asOfMs,"case definition");
  activeAt(authorization,asOfMs,"secondary-use authorization");
  activeAt(privacy,asOfMs,"privacy assessment");
  activeAt(evidencePolicy,asOfMs,"clinical evidence policy");

  const extractedAt = timestamp(sourceMetadata.extracted_at,"sourceMetadata.extracted_at");
  if (extractedAt > asOfMs ||
      extractedAt < timestamp(numerator.valid_from,"numerator.valid_from") ||
      extractedAt >= timestamp(numerator.valid_until,"numerator.valid_until")) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_SOURCE_MISMATCH",
      "Source extraction timestamp is outside the approved source-version interval");
  }
  if (sourceMetadata.license_code !== numerator.license_code ||
      sourceMetadata.methodology_ref !== numerator.methodology_ref ||
      numerator.quality_status !== "validated" || denominator.quality_status !== "validated") {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_SOURCE_MISMATCH",
      "Source metadata, license or quality status does not match the approved source registry");
  }
  if (definition.condition_code !== first.condition_code) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_CASE_DEFINITION_MISMATCH",
      "Condition code does not match the approved case-definition version");
  }
  if (authorization.purpose_code !== purposeCode ||
      authorization.numerator_source_code !== first.source_code ||
      authorization.numerator_dataset_code !== first.dataset_code ||
      authorization.numerator_source_version !== first.source_version ||
      authorization.denominator_source_code !== first.denominator_source_code ||
      authorization.denominator_dataset_code !== "population" ||
      authorization.denominator_source_version !== first.denominator_source_version ||
      authorization.condition_code !== first.condition_code ||
      authorization.geography_level !== first.geography_level ||
      (authorization.geography_scope_code !== null &&
       rows.some(row => row.geo_code !== authorization.geography_scope_code))) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_AUTHORIZATION_SCOPE_MISMATCH",
      "The persisted secondary-use authorization does not cover this source pair, purpose, condition or geography");
  }
  if (privacy.purpose_code !== purposeCode ||
      privacy.numerator_source_code !== first.source_code ||
      privacy.numerator_source_version !== first.source_version ||
      privacy.denominator_source_code !== first.denominator_source_code ||
      privacy.denominator_source_version !== first.denominator_source_version ||
      privacy.condition_code !== first.condition_code ||
      privacy.geography_level !== first.geography_level ||
      (privacy.geography_scope_code !== null &&
       rows.some(row => row.geo_code !== privacy.geography_scope_code)) ||
      privacy.aggregate_only !== true || privacy.patient_level_processing_permitted !== false ||
      !Number.isInteger(privacy.minimum_cell_count) || privacy.minimum_cell_count < 5) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_PRIVACY_SCOPE_MISMATCH",
      "The persisted privacy assessment does not authorize this aggregate-only source and condition scope");
  }
  if (evidencePolicy.purpose_code !== purposeCode ||
      !Number.isInteger(evidencePolicy.minimum_cell_count) || evidencePolicy.minimum_cell_count < 5 ||
      !Number.isInteger(evidencePolicy.max_source_age_days) ||
      evidencePolicy.max_source_age_days < 1 || evidencePolicy.max_source_age_days > 730) {
    throw governanceError("CLINICAL_CASE_GOVERNANCE_POLICY_SCOPE_MISMATCH",
      "The persisted evidence policy is not valid for this purpose or contains unsafe limits");
  }

  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id,facility_id,actor_issuer,actor_subject,purpose_code,permission_code,
       action,resource_type,resource_id,outcome,policy_version,correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,'read','piset_governance_registry',NULL,'allowed',$7,$8)`,
    [tenantId,facilityId,context.actorIssuer,context.actorSubject,purposeCode,
      context.permissionCode,context.policyVersion,correlationId]
  );

  const approvedAt = value => new Date(timestamp(value,"approval timestamp")).toISOString();
  const governedRows = rows.map(row => ({
    ...row,
    case_definition_status:"approved",
    case_definition_approved_by:definition.approved_by,
    case_definition_approved_at:approvedAt(definition.approved_at),
    authorization_purpose:authorization.purpose_code,
    authorization_status:"approved",
    authorization_expires_at:approvedAt(authorization.valid_until),
    privacy_status:"approved",
    privacy_expires_at:approvedAt(privacy.valid_until),
    reference_standard:definition.reference_standard,
    source_quality_status:"validated"
  }));
  const governedPolicy = {
    version:policyVersion,
    approvedBy:evidencePolicy.approved_by,
    approvedAt:approvedAt(evidencePolicy.approved_at),
    purposeCode:evidencePolicy.purpose_code,
    minimumCellCount:Math.max(evidencePolicy.minimum_cell_count,privacy.minimum_cell_count),
    maxSourceAgeDays:evidencePolicy.max_source_age_days
  };
  return Object.freeze({rows:Object.freeze(governedRows),policy:Object.freeze(governedPolicy)});
}
