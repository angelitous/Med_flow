import { randomUUID } from "node:crypto";

function identityPortError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

/**
 * Creates the patient identity and its first access scope inside the caller's
 * already-authorized PostgreSQL transaction. The scope must exist before the
 * SELECT because forced RLS intentionally hides a patient outside that scope.
 */
export async function createPatientIdentityInTransaction(client, context) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("An active PostgreSQL transaction client is required");
  }
  if (!context || context.permissionCode !== "patient.create") {
    throw identityPortError(403, "AUTHORIZATION_DENIED", "Patient identity creation requires patient.create authority");
  }

  const patientId = randomUUID();
  const displayReference = "PT-" + randomUUID();

  try {
    await client.query(
      `INSERT INTO patient_administration.patients (
         tenant_id, id, display_reference, identity_state,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, 'unresolved', $4, $5)`,
      [context.tenantId, patientId, displayReference, context.actorIssuer, context.actorSubject]
    );
  } catch (error) {
    if (error.code === "23505") {
      throw identityPortError(409, "PATIENT_REFERENCE_CONFLICT", "The patient reference already exists in this institution");
    }
    throw error;
  }

  await client.query(
    `INSERT INTO patient_administration.patient_access_scopes (
       tenant_id, patient_id, facility_id, purpose_code,
       granted_by_issuer, granted_by_subject
     ) VALUES ($1, $2, $3, $4, $5, $6)`,
    [context.tenantId, patientId, context.facilityId, context.purposeCode, context.actorIssuer, context.actorSubject]
  );

  const inserted = await client.query(
    `SELECT id, display_reference, identity_state, status, record_version, created_at
       FROM patient_administration.patients
      WHERE tenant_id = $1 AND id = $2`,
    [context.tenantId, patientId]
  );
  if (inserted.rowCount !== 1) {
    throw new Error("Patient was not visible after its access scope was created");
  }
  return inserted.rows[0];
}
