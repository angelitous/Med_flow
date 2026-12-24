import test from "node:test";
import assert from "node:assert/strict";
import {
  buildInterventionScenarioDesign,
  getSyntheticInterventionScenarioCatalogue,
  runSyntheticInterventionSuite,
  validateSyntheticWorkflowCase
} from "../../src/synthetic-hospital/intervention-lab.js";

test("scenario design is deterministic and achieves complete pairwise factor coverage", () => {
  const first = buildInterventionScenarioDesign();
  const second = buildInterventionScenarioDesign();
  assert.deepEqual(first, second);
  const report = runSyntheticInterventionSuite({
    seed: 20261223,
    casesPerScenario: 3,
    replications: 2
  });
  assert.equal(report.pairwiseCoverage.coverageRatio, 1);
  assert.equal(report.pairwiseCoverage.coveredPairs, report.pairwiseCoverage.requiredPairs);
  assert.ok(report.scenarioCount >= 15);
  assert.equal(first.filter(item => item.kind === "combined-worst-case").length, 1);
  assert.ok(first.some(item => item.factors.demand === "extreme" &&
    item.factors.workforce === "shortage" &&
    item.factors.bedCapacity === "critical" &&
    item.factors.diagnostics === "outage" &&
    item.factors.dataQuality === "mixed_corruption" &&
    item.factors.site === "site_c"));
});

test("synthetic intervention suite is reproducible and detects every injected data-quality fault", () => {
  const options = { seed: 77, casesPerScenario: 5, replications: 3 };
  const first = runSyntheticInterventionSuite(options);
  const second = runSyntheticInterventionSuite(options);
  assert.deepEqual(first, second);
  assert.equal(first.qualityGate.passed, true);
  assert.equal(first.qualityGate.expectedIssueDetectionRatePct, 100);
  assert.equal(first.qualityGate.unexpectedIssueCount, 0);
  assert.ok(first.generatedCases > first.scenarioCount);
  assert.ok(first.rejectedCases > 0);
});

test("one-factor interventions move operational metrics in the expected direction under common seeds", () => {
  const report = runSyntheticInterventionSuite({
    seed: 9876,
    casesPerScenario: 1,
    replications: 20
  });
  const scenario = (key, value) => report.scenarios.find(item =>
    item.kind === "one-factor-at-a-time" &&
    item.factors[key] === value &&
    Object.entries(item.factors).every(([factor, level]) =>
      factor === key || level === "normal" || (factor === "dataQuality" && level === "clean") ||
      (factor === "site" && level === "site_a")
    )
  );
  const demandSurge = scenario("demand", "surge");
  const workforceShortage = scenario("workforce", "shortage");
  const reinforcedWorkforce = scenario("workforce", "reinforced");
  const bedCritical = scenario("bedCapacity", "critical");
  const diagnosticOutage = scenario("diagnostics", "outage");
  assert.ok(demandSurge.operationalMetrics.meanWaitMinutes >= report.baselineOperationalMetrics.meanWaitMinutes);
  assert.ok(workforceShortage.operationalMetrics.meanWaitMinutes >= report.baselineOperationalMetrics.meanWaitMinutes);
  assert.ok(reinforcedWorkforce.operationalMetrics.meanWaitMinutes <= report.baselineOperationalMetrics.meanWaitMinutes);
  assert.ok(bedCritical.operationalMetrics.unplacedAtHorizon >= 0);
  assert.equal(diagnosticOutage.operationalMetrics.diagnosticCompletionRatePct, 0);
});

test("missing values are not imputed and direct identifiers fail closed", () => {
  const report = runSyntheticInterventionSuite({
    seed: 5,
    casesPerScenario: 1,
    replications: 1
  });
  assert.equal(report.governance.missingDataPolicy, "PRESERVE_AS_MISSING; FAIL_CLOSED; NEVER_IMPUTE_AS_OBSERVED");
  assert.equal(report.governance.modelTrainingEligible, false);

  const unsafe = validateSyntheticWorkflowCase({
    caseRef: "SYN-STRESS-UNSAFE-00001",
    syntheticSubjectRef: "SYN-SUBJECT-00000001",
    syntheticFacilityRef: "SYN-FACILITY-SITE_A",
    presentationCode: "PRES-RESPIRATORY",
    trainingEligible: false,
    clinicalUseEligible: false,
    evaluationOnly: true,
    classification: "SYNTHETIC_ONLY",
    patientName: "not-allowed",
    events: [{
      eventId: "SYN-STRESS-UNSAFE-00001:arrival",
      sequence: 0,
      eventType: "arrival",
      occurredAtMinute: 0,
      timeUnit: "minute"
    }]
  });
  assert.equal(unsafe.acceptedForWorkflow, false);
  assert.ok(unsafe.issues.includes("direct_identifier_field"));
  assert.equal(unsafe.trainingEligible, false);

  const trainingFlagViolation = validateSyntheticWorkflowCase({
    caseRef: "SYN-STRESS-UNSAFE-00002",
    syntheticSubjectRef: "SYN-SUBJECT-00000002",
    syntheticFacilityRef: "SYN-FACILITY-SITE_A",
    presentationCode: "PRES-RESPIRATORY",
    trainingEligible: true,
    clinicalUseEligible: false,
    evaluationOnly: true,
    classification: "SYNTHETIC_ONLY",
    events: [{
      eventId: "SYN-STRESS-UNSAFE-00002:arrival",
      sequence: 0,
      eventType: "arrival",
      occurredAtMinute: 0,
      timeUnit: "minute"
    }]
  });
  assert.ok(trainingFlagViolation.issues.includes("synthetic_training_or_clinical_use_boundary_invalid"));
});

test("scenario catalogue clearly excludes treatment effects and clinical-use eligibility", () => {
  const catalogue = getSyntheticInterventionScenarioCatalogue();
  assert.equal(catalogue.classification, "SYNTHETIC_ONLY");
  assert.equal(catalogue.calibration, "NOT_CALIBRATED");
  assert.equal(catalogue.modelTrainingEligible, false);
  assert.equal(catalogue.clinicalUseEligible, false);
  assert.match(catalogue.interventionBoundary, /no medication, surgery or treatment-effect simulation/i);
});

test("unsafe inputs are rejected before stress generation", () => {
  assert.throws(() => runSyntheticInterventionSuite({ seed: -1 }), /seed must be an integer/i);
  assert.throws(() => runSyntheticInterventionSuite({ casesPerScenario: 1001 }), /casesPerScenario must be an integer/i);
  assert.throws(() => runSyntheticInterventionSuite({ replications: 101 }), /replications must be an integer/i);
});
