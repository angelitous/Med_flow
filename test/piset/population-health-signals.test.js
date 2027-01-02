import test from "node:test";
import assert from "node:assert/strict";
import { buildPopulationHealthSignals } from "../../src/piset/population-health-signals.js";

function row(period, value, overrides = {}) {
  const [year, month] = period.split("-");
  const start = year + "-" + month + "-01";
  const end = new Date(Date.UTC(Number(year), Number(month), 0)).toISOString().slice(0, 10);
  return {
    source_code: "DGIS_SINBA",
    dataset_code: "disease_cases",
    source_version: "2026-01",
    denominator_source_code: "CONAPO",
    geography_level: "municipality",
    geo_code: "QRO-001",
    geo_label: "Municipio de prueba",
    measure_code: "incident_cases",
    dimension_code: "condition_code",
    dimension_value: "I10",
    case_definition_ref: "I10-v1",
    period_start: start,
    period_end: end,
    value,
    unit_code: "case",
    ...overrides
  };
}
function baseline(values, overrides = {}) {
  return values.map((value, index) => {
    const month = String(index + 1).padStart(2, "0");
    return row("2025-" + month, value, overrides);
  });
}

test("emits a review-only anomaly after at least eight comparable baseline periods", () => {
  const observations = [...baseline([10, 11, 9, 10, 12, 9, 11, 10]), row("2025-09", 35)];
  const [signal] = buildPopulationHealthSignals(observations);
  assert.equal(signal.alert_code, "POP_TEMPORAL_COUNT_ANOMALY_CANDIDATE");
  assert.equal(signal.status, "candidate");
  assert.equal(signal.evidence.baseline_periods, 8);
  assert.equal(signal.evidence.current_count, 35);
  assert.equal(signal.evidence.dataset_code, "disease_cases");
  assert.equal(signal.evidence.source_version, "2026-01");
  assert.equal(signal.evidence.denominator_source_code, "CONAPO");
  assert.equal(signal.evidence.dimension_code, "condition_code");
  assert.equal(signal.evidence.dimension_value, "I10");
  assert.equal(signal.evidence.unit_code, "case");
  assert.match(signal.summary, /no una declaración de brote/);
});

test("does not emit a signal with fewer than eight historical periods", () => {
  const observations = [...baseline([10, 11, 9, 10, 12, 9, 11]), row("2025-08", 35)];
  assert.deepEqual(buildPopulationHealthSignals(observations), []);
});

test("does not pool different source systems or case definitions", () => {
  const observations = [
    ...baseline([10, 11, 9, 10, 12, 9, 11, 10]),
    row("2025-09", 35, { source_code: "SINAVE_SUIVE" })
  ];
  assert.deepEqual(buildPopulationHealthSignals(observations), []);
  const changedDefinition = [
    ...baseline([10, 11, 9, 10, 12, 9, 11, 10]),
    row("2025-09", 35, { case_definition_ref: "I10-v2" })
  ];
  assert.deepEqual(buildPopulationHealthSignals(changedDefinition), []);
});

test("does not pool different datasets or denominator provenance", () => {
  const base = baseline([10, 11, 9, 10, 12, 9, 11, 10], {
    dataset_code: "disease_cases_v1",
    denominator_source_code: "INEGI_CENSUS"
  });
  const otherDataset = [...base, row("2025-09", 35, {
    dataset_code: "alternate_dataset",
    denominator_source_code: "INEGI_CENSUS"
  })];
  assert.deepEqual(buildPopulationHealthSignals(otherDataset), []);
  const otherDenominator = [...base, row("2025-09", 35, {
    dataset_code: "disease_cases_v1",
    denominator_source_code: "CONAPO"
  })];
  assert.deepEqual(buildPopulationHealthSignals(otherDenominator), []);
});


test("does not pool different source versions into one temporal baseline", () => {
  const base = baseline([10, 11, 9, 10, 12, 9, 11, 10]);
  const changedVersion = [...base, row("2025-09", 35, { source_version: "2026-02" })];
  assert.deepEqual(buildPopulationHealthSignals(changedVersion), []);
});

test("does not expose small cells below the configured privacy floor", () => {
  const observations = [...baseline([10, 11, 9, 10, 12, 9, 11, 10]), row("2025-09", 4)];
  assert.deepEqual(buildPopulationHealthSignals(observations), []);
});

test("fails closed on duplicate period rows instead of summing them", () => {
  const observations = [...baseline([10, 11, 9, 10, 12, 9, 11, 10]), row("2025-09", 20), row("2025-09", 35)];
  assert.deepEqual(buildPopulationHealthSignals(observations), []);
});

test("does not mix different geography levels or period durations", () => {
  const observations = [
    ...baseline([10, 11, 9, 10, 12, 9, 11, 10]),
    row("2025-09", 35, { geography_level: "state" })
  ];
  assert.deepEqual(buildPopulationHealthSignals(observations), []);
});

test("rejects invalid calendar dates and non-comparable period durations", () => {
  const invalidDate = [...baseline([10, 11, 9, 10, 12, 9, 11, 10]), row("2025-09", 80, {
    period_start: "2025-09-01", period_end: "2025-02-31"
  })];
  assert.deepEqual(buildPopulationHealthSignals(invalidDate), []);
  const shortWindow = [...baseline([10, 11, 9, 10, 12, 9, 11, 10]), row("2025-09", 80, {
    period_start: "2025-09-01", period_end: "2025-09-07"
  })];
  assert.deepEqual(buildPopulationHealthSignals(shortWindow), []);
});

test("validates resource bounds and option ranges", () => {
  assert.throws(() => buildPopulationHealthSignals({}, {}), /array/);
  assert.throws(() => buildPopulationHealthSignals([], { minimumHistoryPeriods: 2 }), /between 6 and 60/);
  assert.throws(() => buildPopulationHealthSignals([], { minimumCellCount: 2 }), /between 5 and 1000/);
  assert.throws(() => buildPopulationHealthSignals([], { robustScoreThreshold: 1 }), /between 2 and 10/);
  assert.throws(() => buildPopulationHealthSignals(Array(50001).fill({})), /50000/);
});
