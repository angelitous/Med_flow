import { createHmac } from "node:crypto";

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 0x1_0000_0000; };
}
function logistic(value) {
  return 1 / (1 + Math.exp(-value));
}
export function createSyntheticClinicalScenarios({ count = 1200, seed = 20261223 } = {}) {
  if (!Number.isInteger(count) || count < 300) throw new Error("Synthetic scenario count must be at least 300");
  const random = seededRandom(seed);
  const patientKey = "medflow-synthetic-patient-split-secret-v1";
  const records = [];
  for (let index = 0; index < count; index += 1) {
    const age = 18 + Math.floor(random() * 83);
    const marker = random();
    const comorbidity = random() < 0.32 ? 1 : 0;
    const ageNormalized = (age - 55) / 20;
    const probability = logistic(-0.55 + 0.62 * ageNormalized + 2.1 * marker + 0.85 * comorbidity);
    const label = random() < probability ? 1 : 0;
    const patientId = "synthetic-patient-" + String(index).padStart(6, "0");
    const partitionKey = "hmac-sha256:" +
      createHmac("sha256", patientKey).update(patientId).digest("hex");
    records.push({
      dataClass: "synthetic",
      syntheticLabelSource: "scenario_generator",
      syntheticRef: "synthetic-case-" + String(index).padStart(6, "0"),
      patientPartitionKey: partitionKey,
      predictionAt: "2026-12-01T12:00:00.000Z",
      features: { age_normalized: ageNormalized, risk_marker: marker, comorbidity },
      label
    });
  }
  return Object.freeze(records);
}
export function clinicalLearningAcceptancePolicy() {
  return Object.freeze({
    minimumTestSamples: 100,
    minimumPositiveSamples: 20,
    minimumNegativeSamples: 20,
    minimumSensitivity: 0.72,
    minimumAuroc: 0.76,
    sensitivityComparisonMode: "absolute_only",
    maximumBrierScore: 0.22,
    maximumEce: 0.14,
    sensitivityNonInferiorityMargin: 0.15,
    brierNonInferiorityMargin: 0.05
  });
}
