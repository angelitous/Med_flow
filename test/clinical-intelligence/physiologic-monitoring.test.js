import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { normalizeMcMedNumericRow, PHYSIOLOGIC_OBSERVATION_SCHEMA } from "../../src/clinical-intelligence/physiologic-monitoring-contract.js";
import { aggregatePhysiologicWindow } from "../../src/clinical-intelligence/physiologic-window-features.js";
import { createSyntheticMonitoringBatch } from "../../simulation/critical-care/fixtures.js";
function context(overrides = {}) {
  return { sourceVisitId: "12345", rowNumber: 1, datasetRef: "dataset:mc-med-v1", visitRef: "visit:study-1", patientPartitionKey: "hmac-sha256:" + createHmac("sha256", "test-key").update("patient-1").digest("hex"), facilityRef: "facility:research-ed", ingestBatchRef: "batch:unit-test", sourceManifestRef: "manifest:mc-med-v1", ...overrides };
}
function row(overrides = {}) { return { CSN: "12345", Source: "Monitor", Measure: "HR", Value: 80, Time: "2026-01-01T00:00:00Z", ...overrides }; }

test("normalizes MC-MED temperature from Fahrenheit to Celsius and omits the raw visit identifier", () => {
  const observation = normalizeMcMedNumericRow(row({ Measure: "Temp", Value: 98.6 }), context());
  assert.equal(observation.schemaVersion, PHYSIOLOGIC_OBSERVATION_SCHEMA);
  assert.ok(Math.abs(observation.measurement.value - 37) < 1e-10);
  assert.equal(observation.measurement.unit, "degC");
  assert.equal(observation.measurement.sourceUnit, "degF");
  assert.equal(JSON.stringify(observation).includes("12345"), false);
});

test("preserves monitor and chart provenance without conflating sources", () => {
  const monitor = normalizeMcMedNumericRow(row(), context());
  const chart = normalizeMcMedNumericRow(row({ Source: "Chart" }), context({ rowNumber: 2 }));
  const window = aggregatePhysiologicWindow([monitor, chart], { windowStart: "2026-01-01T00:00:00Z", windowEnd: "2026-01-01T00:01:00Z" });
  assert.deepEqual(window.groups.map(group => group.sourceKind), ["Chart", "Monitor"]);
});

test("rejects transient join mismatches, unsupported source, invalid timestamps and implausible values", () => {
  assert.throws(() => normalizeMcMedNumericRow(row(), context({ sourceVisitId: "99999" })), /join mismatch/);
  assert.throws(() => normalizeMcMedNumericRow(row({ Source: "Device" }), context()), /Source must be/);
  assert.throws(() => normalizeMcMedNumericRow(row({ Time: "2026-01-01T00:00:00" }), context()), /explicit timezone/);
  assert.throws(() => normalizeMcMedNumericRow(row({ Time: "2026-02-30T00:00:00Z" }), context()), /valid ISO-8601/);
  assert.throws(() => normalizeMcMedNumericRow(row({ Measure: "HR", Value: 0 }), context()), /plausibility bounds/);
  assert.throws(() => normalizeMcMedNumericRow(row({ Measure: "unknown" }), context()), /Unsupported MC-MED measure/);
  assert.throws(() => normalizeMcMedNumericRow(row({ Value: "" }), context()), /non-empty number/);
});

test("does not infer units for MC-MED fields documented only in source-native units", () => {
  const observation = normalizeMcMedNumericRow(row({ Measure: "1min_HRV", Value: 42 }), context());
  assert.equal(observation.measurement.unit, "source_native");
  assert.equal(observation.measurement.sourceUnit, "source_native");
});

test("window aggregation uses [start,end), ignores future rows, deduplicates exact copies and excludes conflicting timestamps", () => {
  const first = normalizeMcMedNumericRow(row({ Value: 70, Time: "2026-01-01T00:00:00Z" }), context({ rowNumber: 1 }));
  const duplicate = normalizeMcMedNumericRow(row({ Value: 70, Time: "2026-01-01T00:00:00Z" }), context({ rowNumber: 2 }));
  const conflict = normalizeMcMedNumericRow(row({ Value: 74, Time: "2026-01-01T00:00:00Z" }), context({ rowNumber: 3 }));
  const second = normalizeMcMedNumericRow(row({ Value: 80, Time: "2026-01-01T00:00:30Z" }), context({ rowNumber: 4 }));
  const atEnd = normalizeMcMedNumericRow(row({ Value: 200, Time: "2026-01-01T00:01:00Z" }), context({ rowNumber: 5 }));
  const result = aggregatePhysiologicWindow([first, duplicate, conflict, second, atEnd], { windowStart: "2026-01-01T00:00:00Z", windowEnd: "2026-01-01T00:01:00Z" });
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].observationCount, 1);
  assert.equal(result.groups[0].exactDuplicateCount, 1);
  assert.equal(result.groups[0].conflictingTimestampCount, 1);
  assert.equal(result.groups[0].features.mean, 80);
});

test("refuses to aggregate observations across patient, visit, facility or dataset boundaries", () => {
  const base = normalizeMcMedNumericRow(row(), context());
  const alternatePatientKey = "hmac-sha256:" + createHmac("sha256", "test-key").update("patient-2").digest("hex");
  const alternateScopes = [
    { visitRef: "visit:study-2" },
    { facilityRef: "facility:other-ed" },
    { datasetRef: "dataset:other-v1" },
    { patientPartitionKey: alternatePatientKey }
  ];
  for (const [index, overrides] of alternateScopes.entries()) {
    const other = normalizeMcMedNumericRow(row({ Value: 81 }), context({ rowNumber: index + 2, ...overrides }));
    assert.throws(
      () => aggregatePhysiologicWindow([base, other], { windowStart: "2026-01-01T00:00:00Z", windowEnd: "2026-01-01T00:01:00Z" }),
      /cannot mix patient, visit, facility or dataset scopes/
    );
  }
  const sameScope = aggregatePhysiologicWindow([base], { windowStart: "2026-01-01T00:00:00Z", windowEnd: "2026-01-01T00:01:00Z" });
  assert.deepEqual(sameScope.scope, {
    datasetRef: base.datasetRef,
    facilityRef: base.facilityRef,
    visitRef: base.visitRef,
    patientPartitionKey: base.patientPartitionKey
  });
});

test("computes descriptive features and slope without generating a clinical alert", () => {
  const observations = [0, 30, 60].map((seconds, index) => normalizeMcMedNumericRow(row({ Value: 60 + index * 10, Time: new Date(Date.parse("2026-01-01T00:00:00Z") + seconds * 1000).toISOString() }), context({ rowNumber: index + 1 })));
  const result = aggregatePhysiologicWindow(observations, { windowStart: "2026-01-01T00:00:00Z", windowEnd: "2026-01-01T00:02:00Z" });
  assert.equal(result.groups[0].observationCount, 3);
  assert.equal(result.groups[0].features.min, 60);
  assert.equal(result.groups[0].features.max, 80);
  assert.ok(result.groups[0].features.slopePerHour > 0);
  assert.equal(Object.hasOwn(result, "alert"), false);
});

test("deterministic synthetic stress batch exercises acceptance and rejection paths at scale", () => {
  const first = createSyntheticMonitoringBatch({ visitCount: 35, samplesPerVisit: 35, seed: 77 });
  const second = createSyntheticMonitoringBatch({ visitCount: 35, samplesPerVisit: 35, seed: 77 });
  assert.equal(first.length, second.length);
  assert.deepEqual(first.slice(0, 20), second.slice(0, 20));
  let accepted = 0, rejected = 0;
  for (const item of first) { try { normalizeMcMedNumericRow(item.row, item.context); accepted += 1; } catch { rejected += 1; } }
  assert.ok(first.length > 5000); assert.ok(accepted > 0); assert.ok(rejected > 0);
});

test("rejects invalid window ranges", () => {
  assert.throws(() => aggregatePhysiologicWindow([], { windowStart: "2026-01-01T00:01:00Z", windowEnd: "2026-01-01T00:00:00Z" }), /later than/);
  assert.throws(() => aggregatePhysiologicWindow([], { windowStart: "2026-01-01T00:00:00", windowEnd: "2026-01-01T00:01:00Z" }), /explicit timezone/);
  assert.throws(() => aggregatePhysiologicWindow([], { windowStart: "2026-02-30T00:00:00Z", windowEnd: "2026-03-01T00:00:00Z" }), /valid ISO-8601/);
});
