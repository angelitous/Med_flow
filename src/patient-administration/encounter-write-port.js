function encounterPortError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

/**
 * Owner command used by resource operations after it changes a bed assignment.
 * The caller supplies its active authorized transaction so the bed ledger and
 * encounter version increment commit or roll back together.
 */
export async function bumpEncounterVersionForBedAssignmentInTransaction(client, context, {
  encounterId,
  expectedVersion
}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("An active PostgreSQL transaction client is required");
  }
  if (!context || context.permissionCode !== "bed.assign") {
    throw encounterPortError(403, "AUTHORIZATION_DENIED", "Encounter version update requires bed.assign authority");
  }
  const updated = await client.query(
    `UPDATE patient_administration.encounters
        SET record_version = record_version + 1, updated_at = now()
      WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 AND record_version = $4
      RETURNING record_version`,
    [context.tenantId, context.facilityId, encounterId, expectedVersion]
  );
  if (updated.rowCount !== 1) {
    throw encounterPortError(409, "VERSION_CONFLICT", "Encounter changed; reload it before retrying");
  }
  return updated.rows[0];
}
