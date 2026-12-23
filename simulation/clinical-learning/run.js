import { buildSyntheticDataset } from "../../src/clinical-learning/dataset-builder.js";
import { createZeroBaseline, runCandidateTrainingCycle } from "../../src/clinical-learning/orchestrator.js";
import { createSyntheticClinicalScenarios, clinicalLearningAcceptancePolicy } from "./fixtures.js";

const scenarios = createSyntheticClinicalScenarios({ count: 1200, seed: 20261223 });
const dataset = buildSyntheticDataset(scenarios, {
  splitSecret: "synthetic-demo-split-secret-not-for-clinical-data-20261223",
  snapshotAt: "2026-12-23T12:00:00.000Z"
});
const baseline = createZeroBaseline(dataset.manifest.featureNames, dataset.splits.train);
const candidate = await runCandidateTrainingCycle({
  dataset,
  baselineModel: baseline,
  acceptancePolicy: clinicalLearningAcceptancePolicy(),
  trainingOptions: { epochs: 350, learningRate: 0.08, l2: 0.002 },
  evaluateBootstrapReplicates: 500
});
process.stdout.write(JSON.stringify({
  demonstration: "synthetic-only",
  dataset: {
    manifestHash: dataset.manifest.manifestHash,
    exampleCount: dataset.manifest.exampleCount,
    patientCount: dataset.manifest.patientCount,
    splitCounts: dataset.manifest.splitCounts,
    modelDevelopmentEligible: dataset.manifest.modelDevelopmentEligible,
    clinicalUseEligible: dataset.manifest.clinicalUseEligible
  },
  candidate: {
    candidateId: candidate.candidateId,
    status: candidate.status,
    dataClass: candidate.dataClass,
    metrics: candidate.metrics,
    baselineMetrics: candidate.baselineMetrics,
    checks: candidate.checks,
    artifactSha256: candidate.artifactSha256,
    eligibleForClinicalUse: candidate.eligibleForClinicalUse,
    releaseAllowed: candidate.releaseAllowed,
    deploymentPerformed: candidate.deploymentPerformed
  },
  boundary: "Synthetic performance is an engineering test only; no clinical validity or deployment is established."
}, null, 2) + "\n");
