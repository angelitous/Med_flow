import test from "node:test";
import assert from "node:assert/strict";
import { buildWorkforceSnapshot } from "../../src/piset/workforce-snapshot.js";

test("builds a facility-level aggregate without returning staff identities", () => {
  const snapshot = buildWorkforceSnapshot([
    { service_code: "EMERGENCY", workforce_role_code: "NURSE", active_assignments: 8 },
    { service_code: "INTERNAL_MEDICINE", workforce_role_code: "PHYSICIAN", active_assignments: 5 }
  ], { observedAt: "2026-12-23T08:00:00.000Z" });
  assert.equal(snapshot.source_code, "MEDFLOW_WORKFORCE_ASSIGNMENTS");
  assert.equal(snapshot.scope, "facility");
  assert.equal(snapshot.total_active_assignments, 13);
  assert.equal(snapshot.groups.length, 2);
  assert.equal("staff_id" in snapshot.groups[0], false);
  assert.match(snapshot.interpretation, /not unique people, FTE/);
});

test("suppresses every workforce group when any group has fewer than five assignments", () => {
  const snapshot = buildWorkforceSnapshot([
    { service_code: "EMERGENCY", workforce_role_code: "NURSE", active_assignments: 8 },
    { service_code: "LABORATORY", workforce_role_code: "TECHNICIAN", active_assignments: 4 }
  ], { observedAt: "2027-01-02T07:00:00.000Z" });
  assert.equal(snapshot.status, "suppressed_small_cell");
  assert.equal(snapshot.suppression_threshold, 5);
  assert.equal(snapshot.total_active_assignments, null);
  assert.deepEqual(snapshot.groups, []);
});

test("supports service-scoped aggregates and deterministic ordering", () => {
  const snapshot = buildWorkforceSnapshot([
    { service_code: "Z", workforce_role_code: "RN", active_assignments: 6 },
    { service_code: "A", workforce_role_code: "MD", active_assignments: 5 }
  ], { scope: "service" });
  assert.equal(snapshot.scope, "service");
  assert.deepEqual(snapshot.groups.map(row => row.service_code), ["A", "Z"]);
});

test("returns a valid zero-assignment snapshot rather than inventing coverage", () => {
  const snapshot = buildWorkforceSnapshot([]);
  assert.equal(snapshot.status, "available");
  assert.equal(snapshot.total_active_assignments, 0);
  assert.deepEqual(snapshot.groups, []);
});

test("rejects direct identifiers and unsupported source fields", () => {
  assert.throws(() => buildWorkforceSnapshot([
    { service_code: "EMERGENCY", workforce_role_code: "RN", active_assignments: 1, staff_id: "person-1" }
  ]), /only service and role codes and counts/);
  assert.throws(() => buildWorkforceSnapshot([
    { service_code: "EMERGENCY", workforce_role_code: "RN", active_assignments: 1, display_name: "Staff member" }
  ]), /only service and role codes and counts/);
});

test("rejects duplicate groups, negative counts, invalid codes and invalid scope", () => {
  const row = { service_code: "EMERGENCY", workforce_role_code: "RN", active_assignments: 1 };
  assert.throws(() => buildWorkforceSnapshot([row, row]), /duplicate/);
  assert.throws(() => buildWorkforceSnapshot([{ ...row, active_assignments: -1 }]), /invalid codes or count/);
  assert.throws(() => buildWorkforceSnapshot([{ ...row, service_code: "Emergency Department" }]), /invalid codes or count/);
  assert.throws(() => buildWorkforceSnapshot([], { scope: "tenant" }), /scope/);
  assert.throws(() => buildWorkforceSnapshot([], { observedAt: "not-a-date" }), /timestamp/);
});

test("bounds aggregate group cardinality", () => {
  assert.throws(() => buildWorkforceSnapshot(Array(5001).fill({
    service_code: "EMERGENCY", workforce_role_code: "RN", active_assignments: 1
  })), /5000/);
});
