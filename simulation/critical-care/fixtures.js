import { createHmac } from "node:crypto";

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 0x1_0000_0000; };
}
function shuffle(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const selected = Math.floor(random() * (index + 1));
    [result[index], result[selected]] = [result[selected], result[index]];
  }
  return result;
}
/** Deterministic software-test data only. No disease labels, outcomes or clinical ground truth. */
export function createSyntheticMonitoringBatch({ visitCount = 40, samplesPerVisit = 30, seed = 20261223 } = {}) {
  if (!Number.isInteger(visitCount) || visitCount < 1 || visitCount > 10000) throw new RangeError("visitCount must be between 1 and 10000");
  if (!Number.isInteger(samplesPerVisit) || samplesPerVisit < 3 || samplesPerVisit > 10000) throw new RangeError("samplesPerVisit must be between 3 and 10000");
  const random = seededRandom(seed);
  const records = [];
  const measures = ["HR", "RR", "SpO2", "MAP", "Temp", "LPM_O2"];
  const startedAt = Date.parse("2026-01-01T00:00:00.000Z");
  for (let visit = 0; visit < visitCount; visit += 1) {
    const sourceVisitId = String(98000000 + visit);
    const visitRef = `visit:synthetic-${visit}`;
    const patientPartitionKey = "hmac-sha256:" + createHmac("sha256", "synthetic-only-secret-v1").update(`patient-${visit}`).digest("hex");
    const baselines = { HR: 68 + random() * 28, RR: 12 + random() * 8, SpO2: 94 + random() * 5, MAP: 75 + random() * 25, Temp: 97.5 + random() * 2, LPM_O2: random() < 0.12 ? 2 + random() * 2 : 0 };
    for (let sample = 0; sample < samplesPerVisit; sample += 1) {
      const observedAt = new Date(startedAt + sample * 60_000).toISOString();
      for (const measure of measures) {
        if (random() < 0.035) continue;
        let value = measure === "LPM_O2" ? Math.max(0, baselines[measure] + random() * 0.4) : baselines[measure] + (random() - 0.5) * (measure === "SpO2" ? 1.4 : 4.0);
        if (random() < 0.004) value += measure === "SpO2" ? -28 : 95;
        const row = { CSN: sourceVisitId, Source: random() < 0.08 ? "Chart" : "Monitor", Measure: measure, Value: Number(value.toFixed(3)), Time: observedAt };
        const context = { sourceVisitId, rowNumber: records.length + 1, datasetRef: "dataset:synthetic-monitoring-v1", visitRef, patientPartitionKey, facilityRef: "facility:synthetic-ed", ingestBatchRef: "batch:synthetic-stress-v1", sourceManifestRef: "manifest:synthetic-fixture-v1" };
        const fault = random();
        if (fault < 0.0008) row.Time = "not-a-timestamp";
        else if (fault < 0.0016) context.sourceVisitId = "00000000";
        else if (fault < 0.0024 && measure === "HR") row.Value = 0;
        records.push({ row, context, scenario: "generated-monitoring" });
        if (random() < 0.0015) records.push({ row: { ...row }, context: { ...context, rowNumber: records.length + 1 }, scenario: "exact-duplicate" });
      }
    }
  }
  return Object.freeze(shuffle(records, random).map(record => Object.freeze(record)));
}
