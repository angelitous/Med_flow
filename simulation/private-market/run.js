import { BedTurnoverSimulation } from "./bed-turnover-model.js";

function args(argv) {
  const result = { cases: 1000, seed: 20261221 };
  for (const item of argv) {
    const match = /^--(cases|seed)=(\d+)$/.exec(item);
    if (match) result[match[1]] = Number(match[2]);
  }
  if (!Number.isInteger(result.cases) || result.cases < 1 || result.cases > 100000) throw new Error("cases must be 1..100000");
  return result;
}

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const { cases, seed } = args(process.argv.slice(2));
const rng = random(seed);
const simulator = new BedTurnoverSimulation({ maxPending: Math.max(100, cases) });
const started = performance.now();
let duplicateDeliveries = 0;
let reorderedReadbacks = 0;

for (let index = 1; index <= cases; index++) {
  const suffix = String(index).padStart(6, "0");
  const caseId = "SYNTH-CASE-" + suffix;
  const baseTime = Date.parse("2026-01-01T00:00:00.000Z") + index * 3_600_000;
  const discharge = {
    tenantId: "SYNTH-TENANT-01", facilityId: "SYNTH-FACILITY-01", sourceSystemId: "SYNTH-HIS-ADT",
    eventId: "SYNTH-EVT-D-" + suffix, aggregateId: caseId, aggregateVersion: 1,
    type: "DISCHARGE_CONFIRMED", occurredAt: new Date(baseTime).toISOString(),
    patientRef: "SYNTH-PATIENT-" + suffix, encounterRef: "SYNTH-ENCOUNTER-" + suffix, bedRef: "SYNTH-BED-" + suffix
  };
  const available = {
    ...discharge, eventId: "SYNTH-EVT-A-" + suffix, aggregateVersion: 2,
    type: "BED_AVAILABLE_READBACK", occurredAt: new Date(baseTime + 240_000).toISOString()
  };
  if (rng() < 0.1) {
    simulator.ingest(available);
    reorderedReadbacks++;
    simulator.ingest(discharge);
  } else {
    simulator.ingest(discharge);
    simulator.ingest(available);
  }
  simulator.ingest(discharge);
  duplicateDeliveries++;
  simulator.acknowledgeCleaning({
    caseId, actor: { actorId: "SYNTH-HOUSEKEEPER-01", role: "housekeeping", purpose: "operations", authorized: true },
    evidenceRef: "SYNTH-EVIDENCE-CLEAN-" + suffix, completedAt: new Date(baseTime + 180_000).toISOString(),
    idempotencyKey: "SYNTH-CMD-CLEAN-" + suffix, expectedVersion: 2
  });
}

const elapsedMs = performance.now() - started;
const report = {
  mode: "deterministic-in-memory-simulation-only",
  seed,
  casesRequested: cases,
  elapsedMs: Number(elapsedMs.toFixed(2)),
  casesPerSecond: Number((cases / (elapsedMs / 1000)).toFixed(1)),
  duplicateDeliveries,
  reorderedReadbacks,
  ...simulator.summary()
};
console.log(JSON.stringify(report, null, 2));
if (report.statuses.resolved !== cases || report.pendingEvents !== 0 || report.metrics.quarantined !== 0 || report.metrics.rejected !== 0) process.exitCode = 1;