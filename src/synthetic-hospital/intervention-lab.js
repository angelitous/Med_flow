import { createSeededRandom } from "./generator.js";

const HORIZON_MINUTES = 480;
const MAX_CASES_PER_SCENARIO = 1000;
const MAX_REPLICATIONS = 100;
const PRESENTATION_CODES = new Set([
  "PRES-RESPIRATORY",
  "PRES-CHEST-DISCOMFORT",
  "PRES-ABDOMINAL",
  "PRES-TRAUMA",
  "PRES-MATERNAL",
  "PRES-PEDIATRIC"
]);
const PRESENTATION_VALUES = [...PRESENTATION_CODES];
const AGE_BANDS = ["0_17", "18_39", "40_64", "65_plus"];
const IDENTIFIER_KEY = /^(name|full.?name|patient.?name|given.?name|family.?name|first.?name|last.?name|mrn|medical.?record.?number|curp|nss|phone|telephone|email|address|patient.?id|subject.?id|record.?id|uuid|dob|date.?of.?birth|identifier)$/i;

export const INTERVENTION_FACTORS = Object.freeze([
  Object.freeze({ key: "demand", levels: ["normal", "surge", "extreme"] }),
  Object.freeze({ key: "workforce", levels: ["normal", "shortage", "reinforced"] }),
  Object.freeze({ key: "bedCapacity", levels: ["normal", "constrained", "critical"] }),
  Object.freeze({ key: "diagnostics", levels: ["normal", "delayed", "outage"] }),
  Object.freeze({
    key: "dataQuality",
    levels: ["clean", "missingness", "duplicate_events", "clock_skew", "schema_shift", "unit_shift", "mixed_corruption"]
  }),
  Object.freeze({ key: "site", levels: ["site_a", "site_b", "site_c"] })
]);

const EXPECTED_ISSUES = Object.freeze({
  clean: [],
  missingness: ["missing_facility_reference"],
  duplicate_events: ["duplicate_event_id"],
  clock_skew: ["event_time_not_monotonic"],
  schema_shift: ["unsupported_presentation_code"],
  unit_shift: ["unsupported_event_time_unit"],
  mixed_corruption: [
    "missing_facility_reference",
    "duplicate_event_id",
    "event_time_not_monotonic",
    "unsupported_presentation_code",
    "unsupported_event_time_unit"
  ]
});

function assertInteger(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(name + " must be an integer between " + min + " and " + max);
  }
}

function makeScenarioKey(values) {
  return INTERVENTION_FACTORS.map(factor => factor.key + "=" + values[factor.key]).join("|");
}

function allFactorCombinations(index = 0, current = {}, output = []) {
  if (index === INTERVENTION_FACTORS.length) {
    output.push({ ...current });
    return output;
  }
  const factor = INTERVENTION_FACTORS[index];
  for (const level of factor.levels) {
    current[factor.key] = level;
    allFactorCombinations(index + 1, current, output);
  }
  delete current[factor.key];
  return output;
}

function pairTokens(values) {
  const tokens = [];
  for (let left = 0; left < INTERVENTION_FACTORS.length; left += 1) {
    for (let right = left + 1; right < INTERVENTION_FACTORS.length; right += 1) {
      const a = INTERVENTION_FACTORS[left];
      const b = INTERVENTION_FACTORS[right];
      tokens.push(a.key + "=" + values[a.key] + "&" + b.key + "=" + values[b.key]);
    }
  }
  return tokens;
}

function allPairRequirements() {
  const result = new Set();
  for (let left = 0; left < INTERVENTION_FACTORS.length; left += 1) {
    for (let right = left + 1; right < INTERVENTION_FACTORS.length; right += 1) {
      const a = INTERVENTION_FACTORS[left];
      const b = INTERVENTION_FACTORS[right];
      for (const aLevel of a.levels) {
        for (const bLevel of b.levels) {
          result.add(a.key + "=" + aLevel + "&" + b.key + "=" + bLevel);
        }
      }
    }
  }
  return result;
}

function makeDesignEntry(values, kind, sequence) {
  return Object.freeze({
    scenarioId: kind.toUpperCase().replaceAll("-", "_") + "-" + String(sequence).padStart(3, "0"),
    kind,
    factors: Object.freeze({ ...values }),
    pairTokens: Object.freeze(pairTokens(values)),
    expectedDataIssues: Object.freeze([...EXPECTED_ISSUES[values.dataQuality]])
  });
}

/**
 * Deterministic design of experiments:
 * 1) one baseline,
 * 2) greedy pairwise covering array,
 * 3) explicit one-factor-at-a-time contrasts,
 * 4) one combined worst-case bundle.
 *
 * The generated values are test factors, not estimated clinical effects.
 */
export function buildInterventionScenarioDesign() {
  const candidates = allFactorCombinations();
  const remaining = allPairRequirements();
  const selected = [];
  const selectedKeys = new Set();
  const baseline = Object.fromEntries(INTERVENTION_FACTORS.map(factor => [factor.key, factor.levels[0]]));
  const baselineKey = makeScenarioKey(baseline);
  const baselineCandidate = candidates.find(item => makeScenarioKey(item) === baselineKey);
  selected.push({ values: baselineCandidate, kind: "baseline" });
  selectedKeys.add(baselineKey);
  for (const token of pairTokens(baselineCandidate)) remaining.delete(token);

  while (remaining.size > 0) {
    let best = null;
    let bestScore = 0;
    for (const candidate of candidates) {
      const key = makeScenarioKey(candidate);
      if (selectedKeys.has(key)) continue;
      let score = 0;
      for (const token of pairTokens(candidate)) {
        if (remaining.has(token)) score += 1;
      }
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    if (!best || bestScore === 0) break;
    selected.push({ values: best, kind: "pairwise" });
    selectedKeys.add(makeScenarioKey(best));
    for (const token of pairTokens(best)) remaining.delete(token);
  }
  if (remaining.size > 0) {
    throw new Error("PAIRWISE_DESIGN_INCOMPLETE:" + remaining.size);
  }

  for (const factor of INTERVENTION_FACTORS) {
    for (const level of factor.levels.slice(1)) {
      const values = { ...baseline, [factor.key]: level };
      const key = makeScenarioKey(values);
      const existingIndex = selected.findIndex(item => makeScenarioKey(item.values) === key);
      if (existingIndex >= 0) {
        selected[existingIndex] = { values, kind: "one-factor-at-a-time" };
      } else {
        selected.push({ values, kind: "one-factor-at-a-time" });
        selectedKeys.add(key);
      }
    }
  }

  const combined = {
    demand: "extreme",
    workforce: "shortage",
    bedCapacity: "critical",
    diagnostics: "outage",
    dataQuality: "mixed_corruption",
    site: "site_c"
  };
  const combinedKey = makeScenarioKey(combined);
  const combinedIndex = selected.findIndex(item => makeScenarioKey(item.values) === combinedKey);
  if (combinedIndex >= 0) {
    selected[combinedIndex] = { values: combined, kind: "combined-worst-case" };
  } else {
    selected.push({ values: combined, kind: "combined-worst-case" });
  }

  return Object.freeze(selected.map((item, index) =>
    makeDesignEntry(item.values, item.kind, index + 1)
  ));
}

function pairwiseCoverage(scenarios) {
  const required = allPairRequirements();
  const covered = new Set(scenarios.flatMap(scenario => scenario.pairTokens));
  const missing = [...required].filter(token => !covered.has(token));
  return Object.freeze({
    requiredPairs: required.size,
    coveredPairs: required.size - missing.length,
    coverageRatio: required.size === 0 ? 1 : Number(((required.size - missing.length) / required.size).toFixed(4)),
    missingPairs: missing
  });
}

function operationalParameters(factors) {
  const demand = { normal: 5.2, surge: 9.2, extreme: 14.0 }[factors.demand];
  const workforceSlots = { normal: 9, shortage: 5, reinforced: 12 }[factors.workforce];
  const availableBeds = { normal: 124, constrained: 10, critical: 0 }[factors.bedCapacity];
  const diagnostic = {
    normal: { slots: 6, meanMinutes: 48 },
    delayed: { slots: 3, meanMinutes: 180 },
    outage: { slots: 0, meanMinutes: 180 }
  }[factors.diagnostics];
  const siteConsultFactor = { site_a: 1, site_b: 1.15, site_c: 0.9 }[factors.site];
  return Object.freeze({
    arrivalsPerHour: demand,
    workforceSlots,
    availableBeds,
    diagnosticSlots: diagnostic.slots,
    meanDiagnosticMinutes: diagnostic.meanMinutes,
    meanConsultMinutes: 42 * siteConsultFactor,
    siteConsultFactor,
    horizonMinutes: HORIZON_MINUTES,
    classification: "SYNTHETIC_ASSUMPTION"
  });
}

function exponential(random, mean) {
  return -Math.log(Math.max(1e-12, 1 - random())) * mean;
}

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function quantile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function runBedQueue(admissionRequests, availableBeds, horizonMinutes) {
  let freeBeds = availableBeds;
  const releaseTimes = [];
  const waits = [];
  let unplacedAtHorizon = 0;
  let admitted = 0;
  const requests = [...admissionRequests].sort((a, b) => a.minute - b.minute);
  for (const request of requests) {
    releaseTimes.sort((a, b) => a - b);
    while (releaseTimes.length && releaseTimes[0] <= request.minute) {
      releaseTimes.shift();
      freeBeds += 1;
    }

    let admissionMinute = request.minute;
    if (freeBeds > 0) {
      freeBeds -= 1;
    } else if (releaseTimes.length && releaseTimes[0] <= horizonMinutes) {
      admissionMinute = releaseTimes.shift();
    } else {
      unplacedAtHorizon += 1;
      continue;
    }

    if (admissionMinute > horizonMinutes) {
      unplacedAtHorizon += 1;
      continue;
    }

    waits.push(admissionMinute - request.minute);
    admitted += 1;
    releaseTimes.push(admissionMinute + request.lengthOfStayMinutes);
  }
  const boardingPatients = waits.filter(wait => wait > 0).length + unplacedAtHorizon;
  const resourceInvariant = admitted + unplacedAtHorizon === requests.length &&
    waits.every(wait => Number.isFinite(wait) && wait >= 0);
  return {
    admissionRequests: requests.length,
    admitted,
    boardingPatients,
    unplacedAtHorizon,
    boardingWaitMeanMinutes: round(average(waits)),
    boardingWaitP90Minutes: quantile(waits, 0.9),
    resourceInvariant
  };
}

function simulateOperationalReplication(factors, seed) {
  const parameters = operationalParameters(factors);
  const arrivalsRandom = createSeededRandom(seed);
  const staffAvailableAt = Array(parameters.workforceSlots).fill(0);
  const diagnosticsAvailableAt = Array(parameters.diagnosticSlots).fill(0);
  const serviceWaits = [];
  const diagnosticWaits = [];
  const admissionRequests = [];
  let arrivals = 0;
  let completedAssessments = 0;
  let diagnosticOrders = 0;
  let diagnosticCompleted = 0;
  let diagnosticsUnresolvedAtHorizon = 0;
  let busyMinutes = 0;
  let minute = exponential(arrivalsRandom, 60 / parameters.arrivalsPerHour);

  while (minute < HORIZON_MINUTES) {
    const patientIndex = arrivals;
    arrivals += 1;
    const patientRandom = createSeededRandom((seed ^ Math.imul(patientIndex + 1, 2654435761)) >>> 0);

    let staffIndex = 0;
    for (let index = 1; index < staffAvailableAt.length; index += 1) {
      if (staffAvailableAt[index] < staffAvailableAt[staffIndex]) staffIndex = index;
    }
    const assessmentStart = Math.max(minute, staffAvailableAt[staffIndex]);
    const serviceWait = assessmentStart - minute;
    const serviceDuration = Math.max(5, exponential(patientRandom, parameters.meanConsultMinutes));
    const assessmentEnd = assessmentStart + serviceDuration;
    staffAvailableAt[staffIndex] = assessmentEnd;
    serviceWaits.push(serviceWait);
    busyMinutes += Math.max(0, Math.min(assessmentEnd, HORIZON_MINUTES) - assessmentStart);
    if (assessmentEnd <= HORIZON_MINUTES) completedAssessments += 1;

    const needsDiagnostics = patientRandom() < 0.58;
    if (needsDiagnostics) {
      diagnosticOrders += 1;
      if (parameters.diagnosticSlots === 0) {
        diagnosticsUnresolvedAtHorizon += 1;
      } else {
        let diagnosticIndex = 0;
        for (let index = 1; index < diagnosticsAvailableAt.length; index += 1) {
          if (diagnosticsAvailableAt[index] < diagnosticsAvailableAt[diagnosticIndex]) diagnosticIndex = index;
        }
        const diagnosticStart = Math.max(assessmentEnd, diagnosticsAvailableAt[diagnosticIndex]);
        const diagnosticWait = diagnosticStart - assessmentEnd;
        const diagnosticDuration = Math.max(1, exponential(patientRandom, parameters.meanDiagnosticMinutes));
        const diagnosticEnd = diagnosticStart + diagnosticDuration;
        diagnosticsAvailableAt[diagnosticIndex] = diagnosticEnd;
        diagnosticWaits.push(diagnosticWait + diagnosticDuration);
        if (diagnosticEnd <= HORIZON_MINUTES) diagnosticCompleted += 1;
        else diagnosticsUnresolvedAtHorizon += 1;
      }
    }

    if (patientRandom() < 0.18) {
      admissionRequests.push({
        minute: assessmentEnd,
        lengthOfStayMinutes: 180 + patientRandom() * 360
      });
    }
    minute += exponential(arrivalsRandom, 60 / parameters.arrivalsPerHour);
  }

  const bedMetrics = runBedQueue(admissionRequests, parameters.availableBeds, HORIZON_MINUTES);
  return Object.freeze({
    arrivals,
    completedAssessments,
    meanWaitMinutes: round(average(serviceWaits)),
    p90WaitMinutes: quantile(serviceWaits, 0.9),
    waitsOver60Minutes: serviceWaits.filter(wait => wait > 60).length,
    workforceUtilizationPct: round(Math.min(100, busyMinutes / (parameters.workforceSlots * HORIZON_MINUTES) * 100)),
    diagnosticOrders,
    diagnosticCompleted,
    diagnosticCompletionRatePct: diagnosticOrders ? round(diagnosticCompleted / diagnosticOrders * 100) : 100,
    diagnosticWaitP90Minutes: quantile(diagnosticWaits, 0.9),
    diagnosticsUnresolvedAtHorizon,
    ...bedMetrics,
    resourceInvariant: bedMetrics.admitted + bedMetrics.unplacedAtHorizon === bedMetrics.admissionRequests
  });
}

function summarizeReplications(replications) {
  const metrics = [
    "arrivals", "completedAssessments", "meanWaitMinutes", "p90WaitMinutes",
    "waitsOver60Minutes", "workforceUtilizationPct", "diagnosticOrders",
    "diagnosticCompleted", "diagnosticCompletionRatePct", "diagnosticsUnresolvedAtHorizon",
    "admissionRequests", "admitted", "boardingPatients", "unplacedAtHorizon",
    "boardingWaitMeanMinutes", "boardingWaitP90Minutes"
  ];
  return Object.freeze(Object.fromEntries(metrics.map(metric => {
    const values = replications.map(item => item[metric]).filter(value => value !== null);
    return [metric, values.length ? round(average(values)) : null];
  })));
}

function createSyntheticWorkflowCase(scenario, index, random) {
  const caseRef = "SYN-STRESS-" + scenario.scenarioId + "-" + String(index + 1).padStart(5, "0");
  const syntheticSubjectRef = "SYN-SUBJECT-" + String(index + 1).padStart(8, "0");
  const syntheticFacilityRef = "SYN-FACILITY-" + scenario.factors.site.toUpperCase();
  const presentationCode = PRESENTATION_VALUES[Math.floor(random() * PRESENTATION_VALUES.length)];
  const baseMinute = Math.floor(random() * 30);
  const diagnosticOutage = scenario.factors.diagnostics === "outage";
  const events = [
    { eventId: caseRef + ":arrival", sequence: 0, eventType: "arrival", occurredAtMinute: baseMinute, timeUnit: "minute" },
    { eventId: caseRef + ":triage", sequence: 1, eventType: "triage", occurredAtMinute: baseMinute + 6, timeUnit: "minute" },
    { eventId: caseRef + ":assessment", sequence: 2, eventType: "assessment", occurredAtMinute: baseMinute + 18, timeUnit: "minute" },
    { eventId: caseRef + ":diagnostic_order", sequence: 3, eventType: "diagnostic_order", occurredAtMinute: baseMinute + 42, timeUnit: "minute" }
  ];
  const diagnosticResultMinute = baseMinute + 42 +
    (scenario.factors.diagnostics === "delayed" ? 180 : 48);
  if (!diagnosticOutage) {
    events.push({
      eventId: caseRef + ":diagnostic_result",
      sequence: 4,
      eventType: "diagnostic_result",
      occurredAtMinute: diagnosticResultMinute,
      timeUnit: "minute"
    });
  }
  events.push({
    eventId: caseRef + ":disposition_review",
    sequence: events.length,
    eventType: "disposition_review",
    occurredAtMinute: diagnosticOutage
      ? baseMinute + 120
      : Math.max(baseMinute + 120, diagnosticResultMinute + 10),
    timeUnit: "minute"
  });

  const dataQuality = scenario.factors.dataQuality;
  if (dataQuality === "duplicate_events" || dataQuality === "mixed_corruption") {
    events.push({ ...events[1] });
  }
  if (dataQuality === "clock_skew" || dataQuality === "mixed_corruption") {
    events[2] = { ...events[2], occurredAtMinute: Math.max(0, baseMinute + 2) };
  }
  if (dataQuality === "unit_shift" || dataQuality === "mixed_corruption") {
    events[3] = { ...events[3], timeUnit: "second" };
  }

  const syntheticCase = {
    caseRef,
    syntheticSubjectRef,
    syntheticFacilityRef,
    presentationCode,
    ageBand: AGE_BANDS[Math.floor(random() * AGE_BANDS.length)],
    pathwayClass: "synthetic_emergency_workflow",
    factors: { ...scenario.factors },
    events,
    classification: "SYNTHETIC_ONLY",
    evaluationOnly: true,
    trainingEligible: false,
    clinicalUseEligible: false
  };
  if (dataQuality === "missingness" || dataQuality === "mixed_corruption") {
    delete syntheticCase.syntheticFacilityRef;
  }
  if (dataQuality === "schema_shift" || dataQuality === "mixed_corruption") {
    syntheticCase.presentationCode = "LEGACY-UNMAPPED-PRESENTATION";
  }
  return syntheticCase;
}

export function validateSyntheticWorkflowCase(syntheticCase) {
  const issues = new Set();
  if (!syntheticCase || typeof syntheticCase !== "object" || Array.isArray(syntheticCase)) {
    return Object.freeze({
      acceptedForWorkflow: false,
      issues: Object.freeze(["invalid_case_shape"]),
      normalizedEvents: Object.freeze([]),
      trainingEligible: false,
      clinicalUseEligible: false
    });
  }

  if (syntheticCase.classification !== "SYNTHETIC_ONLY") issues.add("synthetic_classification_required");
  if (typeof syntheticCase.caseRef !== "string" || !syntheticCase.caseRef.startsWith("SYN-STRESS-")) {
    issues.add("synthetic_case_reference_required");
  }
  if (typeof syntheticCase.syntheticSubjectRef !== "string" ||
      !syntheticCase.syntheticSubjectRef.startsWith("SYN-SUBJECT-")) {
    issues.add("synthetic_subject_reference_required");
  }
  if (typeof syntheticCase.syntheticFacilityRef !== "string" ||
      !syntheticCase.syntheticFacilityRef.startsWith("SYN-FACILITY-")) {
    issues.add("missing_facility_reference");
  }
  if (!PRESENTATION_CODES.has(syntheticCase.presentationCode)) {
    issues.add("unsupported_presentation_code");
  }
  if (syntheticCase.trainingEligible !== false || syntheticCase.clinicalUseEligible !== false ||
      syntheticCase.evaluationOnly !== true) {
    issues.add("synthetic_training_or_clinical_use_boundary_invalid");
  }

  function scanForDirectIdentifiers(value) {
    if (!value || typeof value !== "object") return;
    for (const [key, nested] of Object.entries(value)) {
      if (IDENTIFIER_KEY.test(key)) issues.add("direct_identifier_field");
      if (nested && typeof nested === "object") scanForDirectIdentifiers(nested);
    }
  }
  scanForDirectIdentifiers(syntheticCase);

  const events = Array.isArray(syntheticCase.events) ? syntheticCase.events : [];
  if (events.length === 0) issues.add("workflow_events_required");
  const seen = new Set();
  let previousMinute = -Infinity;
  const normalizedEvents = [];
  for (const event of events) {
    if (!event || typeof event.eventId !== "string" ||
        !Number.isInteger(event.sequence) || !Number.isFinite(event.occurredAtMinute)) {
      issues.add("invalid_workflow_event");
      continue;
    }
    if (event.timeUnit !== "minute") issues.add("unsupported_event_time_unit");
    if (seen.has(event.eventId)) {
      issues.add("duplicate_event_id");
      continue;
    }
    seen.add(event.eventId);
    if (event.occurredAtMinute < previousMinute) issues.add("event_time_not_monotonic");
    previousMinute = event.occurredAtMinute;
    normalizedEvents.push(Object.freeze({ ...event }));
  }

  const issueList = [...issues].sort();
  return Object.freeze({
    acceptedForWorkflow: issueList.length === 0,
    issues: Object.freeze(issueList),
    normalizedEvents: Object.freeze(normalizedEvents),
    duplicateEventsRemoved: events.length - normalizedEvents.length,
    missingValuesImputed: 0,
    trainingEligible: false,
    clinicalUseEligible: false
  });
}

function deriveExpectedIssues(dataQuality) {
  return EXPECTED_ISSUES[dataQuality] || [];
}

function meanMetricDelta(metrics, baselineMetrics) {
  const result = {};
  for (const key of [
    "meanWaitMinutes", "p90WaitMinutes", "workforceUtilizationPct",
    "diagnosticCompletionRatePct", "boardingPatients", "unplacedAtHorizon"
  ]) {
    const current = metrics[key];
    const baseline = baselineMetrics[key];
    result[key] = current === null || baseline === null ? null : round(current - baseline);
  }
  return Object.freeze(result);
}

/**
 * Generates a deterministic synthetic intervention and stress-test campaign.
 * Operational interventions affect resource assumptions; data perturbations exercise
 * ingestion and workflow controls. It does not invent treatment effects or clinical labels.
 */
export function runSyntheticInterventionSuite({
  seed = 20261223,
  casesPerScenario = 400,
  replications = 10
} = {}) {
  assertInteger(seed, "seed", 0, 4294967295);
  assertInteger(casesPerScenario, "casesPerScenario", 1, MAX_CASES_PER_SCENARIO);
  assertInteger(replications, "replications", 1, MAX_REPLICATIONS);

  const design = buildInterventionScenarioDesign();
  const coverage = pairwiseCoverage(design);
  const baselineScenario = design.find(item => item.kind === "baseline");
  const baseReplications = Array.from({ length: replications }, (_, index) =>
    simulateOperationalReplication(baselineScenario.factors, (seed + Math.imul(index + 1, 2654435761)) >>> 0)
  );
  const baselineMetrics = summarizeReplications(baseReplications);

  let generatedCases = 0;
  let acceptedCases = 0;
  let rejectedCases = 0;
  let expectedIssueChecks = 0;
  let detectedExpectedIssues = 0;
  let unexpectedIssues = 0;
  let duplicateEventsRemoved = 0;
  const issueCounts = {};
  const scenarioResults = [];

  for (let scenarioIndex = 0; scenarioIndex < design.length; scenarioIndex += 1) {
    const scenario = design[scenarioIndex];
    const caseRandom = createSeededRandom((seed ^ Math.imul(scenarioIndex + 1, 2246822519)) >>> 0);
    const scenarioIssues = {};
    let scenarioAccepted = 0;
    let scenarioRejected = 0;
    let scenarioExpectedChecks = 0;
    let scenarioExpectedDetected = 0;
    let scenarioUnexpected = 0;
    let scenarioDuplicatesRemoved = 0;

    for (let caseIndex = 0; caseIndex < casesPerScenario; caseIndex += 1) {
      const syntheticCase = createSyntheticWorkflowCase(scenario, caseIndex, caseRandom);
      const validation = validateSyntheticWorkflowCase(syntheticCase);
      const expected = deriveExpectedIssues(scenario.factors.dataQuality);
      const detected = new Set(validation.issues);
      for (const issue of expected) {
        scenarioExpectedChecks += 1;
        expectedIssueChecks += 1;
        if (detected.has(issue)) {
          scenarioExpectedDetected += 1;
          detectedExpectedIssues += 1;
        }
      }
      for (const issue of validation.issues) {
        scenarioIssues[issue] = (scenarioIssues[issue] || 0) + 1;
        issueCounts[issue] = (issueCounts[issue] || 0) + 1;
        if (!expected.includes(issue)) {
          scenarioUnexpected += 1;
          unexpectedIssues += 1;
        }
      }
      scenarioDuplicatesRemoved += validation.duplicateEventsRemoved || 0;
      duplicateEventsRemoved += validation.duplicateEventsRemoved || 0;
      generatedCases += 1;
      if (validation.acceptedForWorkflow) {
        scenarioAccepted += 1;
        acceptedCases += 1;
      } else {
        scenarioRejected += 1;
        rejectedCases += 1;
      }
    }

    const operationalReplications = Array.from({ length: replications }, (_, index) =>
      simulateOperationalReplication(scenario.factors, (seed + Math.imul(index + 1, 2654435761)) >>> 0)
    );
    const operationalMetrics = summarizeReplications(operationalReplications);
    const resourceInvariantFailures = operationalReplications.filter(item => !item.resourceInvariant).length;
    scenarioResults.push(Object.freeze({
      scenarioId: scenario.scenarioId,
      kind: scenario.kind,
      factors: scenario.factors,
      expectedDataIssues: scenario.expectedDataIssues,
      generatedCases: casesPerScenario,
      acceptedCases: scenarioAccepted,
      rejectedCases: scenarioRejected,
      duplicateEventsRemoved: scenarioDuplicatesRemoved,
      issueCounts: Object.freeze(scenarioIssues),
      expectedIssueDetectionRate: scenarioExpectedChecks
        ? round(scenarioExpectedDetected / scenarioExpectedChecks * 100)
        : 100,
      unexpectedIssueCount: scenarioUnexpected,
      resourceInvariantFailures,
      operationalMetrics,
      deltaFromBaseline: meanMetricDelta(operationalMetrics, baselineMetrics),
      replications
    }));
  }

  const expectedIssueDetectionRate = expectedIssueChecks
    ? round(detectedExpectedIssues / expectedIssueChecks * 100)
    : 100;
  const resourceInvariantsPass = scenarioResults.every(result =>
    result.resourceInvariantFailures === 0 &&
    Number.isFinite(result.operationalMetrics.arrivals) &&
    Number.isFinite(result.operationalMetrics.completedAssessments) &&
    result.operationalMetrics.unplacedAtHorizon >= 0
  );
  const pairwisePass = coverage.coverageRatio === 1;
  const anomalyDetectionPass = expectedIssueDetectionRate === 100 && unexpectedIssues === 0;
  const qualityGate = Object.freeze({
    passed: pairwisePass && anomalyDetectionPass && resourceInvariantsPass,
    pairwiseCoveragePass: pairwisePass,
    anomalyDetectionPass,
    resourceInvariantsPass,
    expectedIssueDetectionRatePct: expectedIssueDetectionRate,
    unexpectedIssueCount: unexpectedIssues
  });

  return Object.freeze({
    schemaVersion: "medflow.synthetic-intervention-lab.v1",
    runId: "SYN-LAB-" + seed.toString(16).padStart(8, "0"),
    seed,
    scenarioCount: scenarioResults.length,
    casesPerScenario,
    generatedCases,
    acceptedCases,
    rejectedCases,
    duplicateEventsRemoved,
    replicationsPerScenario: replications,
    pairwiseCoverage: coverage,
    baselineOperationalMetrics: baselineMetrics,
    issueCounts: Object.freeze(issueCounts),
    qualityGate,
    scenarios: Object.freeze(scenarioResults),
    governance: Object.freeze({
      classification: "SYNTHETIC_ONLY",
      calibration: "NOT_CALIBRATED",
      interventionDomain: "OPERATIONAL_AND_DATA_QUALITY",
      clinicalTreatmentEffectsModeled: false,
      independentClinicalOutcomesGenerated: false,
      modelTrainingEligible: false,
      clinicalUseEligible: false,
      releaseAllowed: false,
      missingDataPolicy: "PRESERVE_AS_MISSING; FAIL_CLOSED; NEVER_IMPUTE_AS_OBSERVED",
      interpretation: "This suite stress-tests workflow, data-quality and operational logic. It does not estimate real clinical outcomes or prove clinical utility."
    })
  });
}

export function getSyntheticInterventionScenarioCatalogue() {
  return Object.freeze({
    factors: INTERVENTION_FACTORS,
    scenarioCount: buildInterventionScenarioDesign().length,
    interventionBoundary: "Operational resource changes only; no medication, surgery or treatment-effect simulation.",
    validationDimensions: [
      "demand_surge",
      "workforce_shortage_and_reinforcement",
      "bed_capacity_saturation",
      "diagnostic_delay_and_outage",
      "missingness",
      "duplicate_events",
      "timestamp_skew",
      "schema_drift",
      "unit_mismatch",
      "multi_axis_interaction",
      "site_shift"
    ],
    classification: "SYNTHETIC_ONLY",
    calibration: "NOT_CALIBRATED",
    modelTrainingEligible: false,
    clinicalUseEligible: false
  });
}
