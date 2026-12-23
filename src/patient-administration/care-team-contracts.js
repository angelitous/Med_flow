const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CARE_ROLES = new Set([
  "primary_clinician",
  "consulting_clinician",
  "covering_clinician",
  "care_coordinator"
]);
const END_REASONS = new Set([
  "care_completed",
  "transferred",
  "discharged",
  "assignment_expired",
  "administrative_correction"
]);

function fail(code, message, status = 400) {
  throw Object.assign(new Error(message), { code, status });
}

function exactKeys(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("INVALID_BODY", "A JSON object is required");
  }

  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      fail("UNKNOWN_FIELD", "Unsupported field: " + key);
    }
  }
}

function timestamp(value, field) {
  if (
    typeof value !== "string" ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T.+(?:Z|[+-][0-9]{2}:[0-9]{2})$/i.test(value) ||
    !Number.isFinite(Date.parse(value))
  ) {
    fail("INVALID_" + field.toUpperCase(), field + " must be an ISO-8601 timestamp");
  }

  return new Date(value).toISOString();
}

export function assertPatientCareTeamAssignmentCreate(body) {
  exactKeys(body, ["workforce_assignment_id", "care_role_code", "valid_from", "valid_until"]);

  if (typeof body.workforce_assignment_id !== "string" || !UUID.test(body.workforce_assignment_id)) {
    fail("INVALID_WORKFORCE_ASSIGNMENT_ID", "workforce_assignment_id must be a UUID");
  }

  if (!CARE_ROLES.has(body.care_role_code)) {
    fail("INVALID_CARE_ROLE", "Unsupported delegated care role");
  }

  const validFrom = timestamp(body.valid_from, "valid_from");
  const validUntil = body.valid_until == null ? null : timestamp(body.valid_until, "valid_until");

  if (Date.parse(validFrom) < Date.now() - 60_000) {
    fail("INVALID_VALID_FROM", "Care-team assignments cannot grant retroactive access");
  }

  if (validUntil && Date.parse(validUntil) <= Date.parse(validFrom)) {
    fail("INVALID_VALIDITY_RANGE", "valid_until must be later than valid_from");
  }

  if (body.care_role_code === "covering_clinician" && !validUntil) {
    fail("COVERAGE_EXPIRY_REQUIRED", "Covering clinician assignments require an explicit end time");
  }

  return {
    workforceAssignmentId: body.workforce_assignment_id,
    careRoleCode: body.care_role_code,
    validFrom,
    validUntil
  };
}

export function assertCareTeamExpectedVersion(body) {
  exactKeys(body, ["expected_version"]);

  if (!Number.isSafeInteger(body.expected_version) || body.expected_version < 1) {
    fail("INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }

  return body.expected_version;
}

export function assertPatientCareTeamEnd(body) {
  exactKeys(body, ["expected_version", "reason_code"]);

  const expectedVersion = assertCareTeamExpectedVersion({
    expected_version: body.expected_version
  });

  if (!END_REASONS.has(body.reason_code)) {
    fail("INVALID_END_REASON", "Unsupported care-team end reason");
  }

  return {
    expectedVersion,
    reasonCode: body.reason_code
  };
}
