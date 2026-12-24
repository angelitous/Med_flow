import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";

function projectionError(code, message, status = 409) {
  throw Object.assign(new Error(message), { code, status });
}

export async function getWorkforceOperationalProjection(pool, context) {
  if (context.permissionCode !== "workforce.assignment.read" || context.purposeCode !== "operations") {
    projectionError("AUTHORIZATION_DENIED", "Workforce operational projection requires operations Workforce read permission", 403);
  }
  const rows = await withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT hs.id AS service_id, hs.service_code, hs.name AS service_name, hs.status AS service_status,
         count(wa.id)::integer AS assignment_count,
         count(wa.id) FILTER (WHERE wa.status='pending_approval')::integer AS pending_approval_count,
         count(wa.id) FILTER (WHERE wa.status='suspended')::integer AS suspended_count,
         count(wa.id) FILTER (
           WHERE wa.status='active' AND wa.valid_from <= transaction_timestamp()
             AND (wa.valid_until IS NULL OR wa.valid_until > transaction_timestamp())
             AND hs.status='active' AND principal.status='active'
             AND tenant_membership.status='active' AND facility_membership.status='active'
             AND role_binding.status='active' AND role_binding.valid_from <= transaction_timestamp()
             AND (role_binding.valid_until IS NULL OR role_binding.valid_until > transaction_timestamp())
             AND projection.assignment_id IS NOT NULL
             AND projection.aggregate_version=wa.record_version
             AND projection.assignment_status=wa.status
         )::integer AS eligible_active_count,
         count(wa.id) FILTER (
           WHERE projection.assignment_id IS NULL OR projection.aggregate_version <> wa.record_version
              OR projection.assignment_status <> wa.status
         )::integer AS event_pending_count,
         max(projection.projected_at) AS last_projected_at,
         max(wa.record_version)::integer AS source_record_version,
         max(projection.aggregate_version)::integer AS projection_aggregate_version
       FROM identity.workforce_assignments wa
       JOIN organization.hospital_services hs
         ON hs.tenant_id=wa.tenant_id AND hs.facility_id=wa.facility_id AND hs.id=wa.service_id
       LEFT JOIN identity.principals principal
         ON principal.issuer=wa.issuer AND principal.subject=wa.subject
       LEFT JOIN identity.tenant_memberships tenant_membership
         ON tenant_membership.tenant_id=wa.tenant_id
        AND tenant_membership.issuer=wa.issuer AND tenant_membership.subject=wa.subject
       LEFT JOIN identity.facility_memberships facility_membership
         ON facility_membership.tenant_id=wa.tenant_id AND facility_membership.facility_id=wa.facility_id
        AND facility_membership.issuer=wa.issuer AND facility_membership.subject=wa.subject
       LEFT JOIN identity.role_bindings role_binding
         ON role_binding.tenant_id=wa.tenant_id AND role_binding.facility_id=wa.facility_id
        AND role_binding.issuer=wa.issuer AND role_binding.subject=wa.subject
        AND role_binding.role_code=wa.authorization_role_code
       LEFT JOIN workforce.assignment_event_projection projection
         ON projection.tenant_id=wa.tenant_id AND projection.facility_id=wa.facility_id
        AND projection.purpose_code='operations'
        AND projection.assignment_id=wa.id
        AND projection.consumer_id='workforce-operations-projection-v1'
       WHERE wa.tenant_id=$1 AND wa.facility_id=$2 AND ($3::uuid IS NULL OR wa.service_id=$3)
       GROUP BY hs.id, hs.service_code, hs.name, hs.status
       ORDER BY hs.service_code`,
      [context.tenantId, context.facilityId, context.serviceId ?? null]
    );
    return result.rows;
  });
  const totals = rows.reduce((acc, row) => {
    for (const field of ["assignment_count","pending_approval_count","suspended_count","eligible_active_count","event_pending_count"]) {
      acc[field] += row[field];
    }
    return acc;
  }, {assignment_count:0,pending_approval_count:0,suspended_count:0,eligible_active_count:0,event_pending_count:0});
  const generatedAt = new Date().toISOString();
  const reconciliationState = totals.event_pending_count > 0 ? "pending" : "reconciled";
  return {
    projection_version: "workforce-assignment-projection/v1",
    purpose_code: "operations",
    generated_at: generatedAt,
    period: {as_of:generatedAt,semantics:"current eligibility snapshot; not a historical staffing period"},
    reconciliation: {
      state: reconciliationState,
      pending_assignment_count: totals.event_pending_count,
      method: "canonical assignment state reconciled to durable event projection by aggregate version and status"
    },
    indicators: {
      eligible_active_assignments: {
        numerator: totals.eligible_active_count, denominator: totals.assignment_count,
        source: ["identity.workforce_assignments","identity.principals","identity.tenant_memberships","identity.facility_memberships","identity.role_bindings","organization.hospital_services","workforce.assignment_event_projection"],
        method: "active status, current assignment validity, active principal/memberships/role binding/service and matching projection version",
        updated_at: generatedAt, reconciliation: reconciliationState
      },
      pending_approval_assignments: {
        numerator: totals.pending_approval_count, denominator: totals.assignment_count,
        source: ["identity.workforce_assignments","workforce.assignment_event_projection"],
        method: "canonical pending_approval status", updated_at: generatedAt, reconciliation: reconciliationState
      },
      suspended_assignments: {
        numerator: totals.suspended_count, denominator: totals.assignment_count,
        source: ["identity.workforce_assignments","workforce.assignment_event_projection"],
        method: "canonical suspended status", updated_at: generatedAt, reconciliation: reconciliationState
      },
      staffing_coverage: {
        numerator: totals.eligible_active_count, denominator: null, value: null,
        state: "unavailable", reason: "APPROVED_INSTITUTIONAL_STAFFING_TARGETS_NOT_CONFIGURED",
        source: ["identity.workforce_assignments"],
        method: "Coverage percentage is blocked without a versioned, institution-approved staffing target."
      }
    },
    totals,
    by_service: rows.map(row => ({
      service_id:row.service_id, service_code:row.service_code, service_name:row.service_name,
      service_status:row.service_status, assignment_count:row.assignment_count,
      eligible_active_count:row.eligible_active_count, pending_approval_count:row.pending_approval_count,
      suspended_count:row.suspended_count, event_pending_count:row.event_pending_count,
      last_projected_at:row.last_projected_at, source_record_version:row.source_record_version,
      projection_aggregate_version:row.projection_aggregate_version
    })),
    unavailable_dimensions: {
      shift:"No approved institutional shift roster/dimension is connected.",
      absence:"No canonical institutional absence/leave event source is connected.",
      planned_positions:"No versioned, institution-approved position target is configured.",
      deficits:"Deficit detection and task generation remain blocked until approved staffing targets and an approved operational pathway exist."
    },
    provenance: {
      canonical_source:"identity.workforce_assignments and current identity/service eligibility records",
      derived_source:"workforce.assignment_event_projection",
      synthetic_data_included:false,
      piset_aggregates_included:false
    }
  };
}
