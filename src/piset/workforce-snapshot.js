const MAX_GROUPS = 5000;
const MINIMUM_CELL_COUNT = 5;
const CODE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export function buildWorkforceSnapshot(rows, {
  scope = "facility",
  observedAt = new Date().toISOString()
} = {}) {
  if (!Array.isArray(rows)) throw new TypeError("workforce rows must be an array");
  if (rows.length > MAX_GROUPS) throw new RangeError("workforce snapshot exceeds 5000 aggregate groups");
  if (!["facility", "service"].includes(scope)) throw new TypeError("scope must be facility or service");
  if (typeof observedAt !== "string" || !Number.isFinite(Date.parse(observedAt))) {
    throw new TypeError("observedAt must be a valid timestamp");
  }

  const seen = new Set();
  const groups = rows.map((row, index) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new TypeError("workforce aggregate row " + index + " must be an object");
    }
    const allowed = ["service_code", "workforce_role_code", "active_assignments"];
    if (Object.keys(row).some(key => !allowed.includes(key))) {
      throw new TypeError("workforce aggregate rows may contain only service and role codes and counts");
    }
    if (typeof row.service_code !== "string" || !CODE.test(row.service_code) ||
        typeof row.workforce_role_code !== "string" || !CODE.test(row.workforce_role_code) ||
        !Number.isSafeInteger(row.active_assignments) || row.active_assignments < 0) {
      throw new TypeError("workforce aggregate row contains invalid codes or count");
    }
    const key = row.service_code + "|" + row.workforce_role_code;
    if (seen.has(key)) throw new TypeError("duplicate workforce aggregate group");
    seen.add(key);
    return {
      service_code: row.service_code,
      workforce_role_code: row.workforce_role_code,
      active_assignments: row.active_assignments
    };
  }).sort((a, b) =>
    a.service_code.localeCompare(b.service_code) ||
    a.workforce_role_code.localeCompare(b.workforce_role_code)
  );

  const interpretation = "Counts active assignment records, not unique people, FTE, scheduled shifts or staffing adequacy.";
  if (groups.some(group => group.active_assignments > 0 &&
      group.active_assignments < MINIMUM_CELL_COUNT)) {
    return {
      source_code: "MEDFLOW_WORKFORCE_ASSIGNMENTS",
      scope,
      status: "suppressed_small_cell",
      observed_at: observedAt,
      total_active_assignments: null,
      groups: [],
      suppression_threshold: MINIMUM_CELL_COUNT,
      interpretation
    };
  }

  const total = groups.reduce((sum, row) => sum + row.active_assignments, 0);
  if (!Number.isSafeInteger(total)) throw new RangeError("workforce assignment total exceeds safe integer bounds");
  return {
    source_code: "MEDFLOW_WORKFORCE_ASSIGNMENTS",
    scope,
    status: "available",
    observed_at: observedAt,
    total_active_assignments: total,
    groups,
    interpretation
  };
}
