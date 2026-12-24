import { normalizeMcMedNumericRow } from "../../src/clinical-intelligence/physiologic-monitoring-contract.js";
import { aggregatePhysiologicWindow } from "../../src/clinical-intelligence/physiologic-window-features.js";
import { createSyntheticMonitoringBatch } from "./fixtures.js";

const records = createSyntheticMonitoringBatch({ visitCount: 80, samplesPerVisit: 45, seed: 20261223 });
const accepted = [];
const rejected = [];
for (const { row, context, scenario } of records) {
  try { accepted.push(normalizeMcMedNumericRow(row, context)); }
  catch (error) { rejected.push({ scenario, reason: error.message }); }
}
const visits = new Map();
for (const observation of accepted) {
  if (!visits.has(observation.visitRef)) visits.set(observation.visitRef, []);
  visits.get(observation.visitRef).push(observation);
}
let featureGroupCount = 0;
for (const observations of visits.values()) {
  const window = aggregatePhysiologicWindow(observations, { windowStart: "2026-01-01T00:00:00.000Z", windowEnd: "2026-01-01T00:45:00.000Z" });
  featureGroupCount += window.groups.length;
}
process.stdout.write(JSON.stringify({
  demonstration: "synthetic-software-stress-only", rowsSupplied: records.length,
  rowsAccepted: accepted.length, rowsRejected: rejected.length, visitsAggregated: visits.size,
  featureGroups: featureGroupCount,
  rejectionReasons: rejected.reduce((counts, item) => { counts[item.reason] = (counts[item.reason] ?? 0) + 1; return counts; }, {}),
  clinicalLabelsGenerated: false, modelTrainingPerformed: false, clinicalUseEligible: false, releaseAllowed: false,
  boundary: "This run tests normalization, provenance, missingness, artefacts, duplicate handling and window aggregation. It does not validate physiology, predict deterioration or establish clinical performance."
}, null, 2) + "\n");
