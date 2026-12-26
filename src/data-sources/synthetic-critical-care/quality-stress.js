import {
  buildEicuSyntheticForTests,
  buildMimicSyntheticForTests,
  validateEicuSyntheticDataset,
  validateMimicSyntheticDataset
} from "./generator.js";

const INTERFACE_TABLES = {
  lab: ["lab"],
  vitalPeriodic: ["vitalperiodic"],
  medication: ["medication", "infusiondrug"],
  intakeOutput: ["intakeoutput"]
};

const EICU_ENTRY_PAIRS = [
  ["note", "noteOffset", "noteEnteredOffset"],
  ["nurseassessment", "nurseAssessOffset", "nurseAssessEntryOffset"],
  ["nursecare", "nurseCareOffset", "nurseCareEntryOffset"],
  ["nursecharting", "nursingChartOffset", "nursingChartEntryOffset"],
  ["respiratorycharting", "respChartOffset", "respChartEntryOffset"],
  ["lab", "labResultOffset", "labResultRevisedOffset"]
];

function clone(value) {
  return structuredClone(value);
}

function requireRows(rows, label, minimum = 1) {
  if (!Array.isArray(rows) || rows.length < minimum) {
    throw new Error("Stress fixture did not produce enough rows for " + label + "; requested at least " + minimum + ", produced " + (rows?.length ?? 0));
  }
  return rows;
}

function timestampShift(value, minutes) {
  const parsed = Date.parse(String(value).replace(" ", "T") + (String(value).endsWith("Z") ? "" : "Z"));
  if (!Number.isFinite(parsed)) throw new TypeError("Invalid timestamp in synthetic fixture: " + value);
  return new Date(parsed + minutes * 60_000).toISOString().slice(0, 19).replace("T", " ");
}

function quantile(values, probability) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return Number(sorted[lower].toFixed(3));
  return Number((sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower)).toFixed(3));
}

function summarizeLags(values, unit) {
  const finite = values.filter(Number.isFinite);
  return {
    unit,
    observations: finite.length,
    negativeLagCount: finite.filter(value => value < 0).length,
    p50: quantile(finite, 0.5),
    p95: quantile(finite, 0.95),
    p99: quantile(finite, 0.99),
    maximum: finite.length ? Number(Math.max(...finite).toFixed(3)) : null
  };
}

/**
 * MIMIC uses absolute, de-identified timestamps and preserves chart/event time
 * separately from store/validation time. The lag is a documentation-time proxy,
 * not a measure of when the source interface delivered a row to MEDFLOW.
 */
export function summarizeMimicRecordingLag(dataset) {
  const values = [];
  const tables = dataset?.tables ?? {};
  for (const moduleName of ["hosp", "icu"]) {
    const module = tables[moduleName] ?? {};
    for (const [tableName, eventField, entryField] of [
      ["labevents", "charttime", "storetime"],
      ["chartevents", "charttime", "storetime"],
      ["outputevents", "charttime", "storetime"]
    ]) {
      for (const row of module[tableName]?.rows ?? []) {
        if (row[eventField] == null || row[entryField] == null) continue;
        const eventTime = Date.parse(String(row[eventField]).replace(" ", "T") + (String(row[eventField]).endsWith("Z") ? "" : "Z"));
        const entryTime = Date.parse(String(row[entryField]).replace(" ", "T") + (String(row[entryField]).endsWith("Z") ? "" : "Z"));
        if (Number.isFinite(eventTime) && Number.isFinite(entryTime)) values.push((entryTime - eventTime) / 60_000);
      }
    }
  }
  return summarizeLags(values, "minutes");
}

/**
 * eICU offsets are minute-relative to each patientUnitStayID. For relevant-time
 * versus entry-time pairs, this function measures the interval only; it does not
 * convert offsets to fabricated wall-clock timestamps or merge unit clocks.
 */
export function summarizeEicuEntryLag(dataset) {
  const values = [];
  for (const [tableName, eventField, entryField] of EICU_ENTRY_PAIRS) {
    for (const row of dataset?.tables?.[tableName]?.rows ?? []) {
      const eventOffset = row[eventField];
      const entryOffset = row[entryField];
      if (eventOffset == null || entryOffset == null) continue;
      const eventValue = Number(eventOffset);
      const entryValue = Number(entryOffset);
      if (Number.isFinite(eventValue) && Number.isFinite(entryValue)) values.push(entryValue - eventValue);
    }
  }
  return summarizeLags(values, "minutes-from-unit-admission");
}

function addScenario(scenarios, { id, source, dimension, expected, report }) {
  const errors = report.errors ?? [];
  const detected = errors.includes(expected);
  scenarios.push({
    id,
    source,
    dimension,
    expectedInvariant: expected,
    detected,
    totalDetectedInvariants: errors.length,
    passed: detected
  });
  if (!detected) {
    throw new Error("Stress injection was not detected: " + id + " expected " + expected + "; observed " + errors.join(","));
  }
}

function allInterfaceCoverage(value) {
  return { lab: value, vitalPeriodic: value, medication: value, intakeOutput: value };
}

function countInterfaceRows(tables) {
  return {
    lab: tables.lab.rows.length,
    vitalPeriodic: tables.vitalperiodic.rows.length,
    medication: tables.medication.rows.length,
    infusionDrug: tables.infusiondrug.rows.length,
    intakeOutput: tables.intakeoutput.rows.length
  };
}

function observedInterfaceCoverage(dataset) {
  const availability = dataset.generated.interfaceAvailability ?? [];
  const result = {};
  for (const name of Object.keys(INTERFACE_TABLES)) {
    const available = availability.filter(row => row[name] === true).length;
    result[name] = {
      hospitals: availability.length,
      availableHospitals: available,
      unavailableHospitals: availability.length - available,
      observedShare: availability.length ? Number((available / availability.length).toFixed(4)) : null
    };
  }
  return result;
}

function rowCount(dataset) {
  return Object.values(dataset.tables).reduce((sum, table) => sum + (table.rows?.length ?? 0), 0);
}

function runLoadSweep({ seed, patientScales, hospitalCount, unitCount, periodicIntervalMinutes }) {
  const samples = [];
  for (const patients of patientScales) {
    const started = process.hrtime.bigint();
    const sampleSeed = (seed + patients * 101) >>> 0;
    const mimic = buildMimicSyntheticForTests({ seed: sampleSeed, patients });
    const eicu = buildEicuSyntheticForTests({
      seed: sampleSeed,
      patients,
      hospitalCount,
      unitCount,
      periodicIntervalMinutes,
      interfaceCoverage: allInterfaceCoverage(0.75),
      unitTransferProbability: 0.15
    });
    const mimicValidation = validateMimicSyntheticDataset(mimic);
    const eicuValidation = validateEicuSyntheticDataset(eicu);
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    const totalRows = rowCount(mimic) + rowCount(eicu);
    if (!mimicValidation.valid || !eicuValidation.valid) {
      throw new Error("Load sweep integrity validation failed at patient scale " + patients + ": " + [...mimicValidation.errors, ...eicuValidation.errors].join(","));
    }
    samples.push({
      patientsRequestedPerSource: patients,
      seed: sampleSeed,
      mimicRows: rowCount(mimic),
      eicuRows: rowCount(eicu),
      totalRows,
      generationAndValidationMs: Number(elapsedMs.toFixed(3)),
      rowsPerSecond: elapsedMs > 0 ? Number((totalRows * 1000 / elapsedMs).toFixed(2)) : null,
      mimicValid: mimicValidation.valid,
      eicuValid: eicuValidation.valid
    });
  }
  return samples;
}

function validateInterfaceCoverageSweep({ seed, patients, hospitalCount, unitCount, periodicIntervalMinutes }) {
  const sweep = [];
  for (const coverage of [0, 0.5, 1]) {
    const dataset = buildEicuSyntheticForTests({
      seed: (seed + Math.round(coverage * 1000)) >>> 0,
      patients,
      hospitalCount,
      unitCount,
      periodicIntervalMinutes,
      interfaceCoverage: allInterfaceCoverage(coverage),
      unitTransferProbability: 0.15
    });
    const validation = validateEicuSyntheticDataset(dataset);
    if (!validation.valid) {
      throw new Error("Interface coverage validation failed at configured coverage " + coverage + ": " + validation.errors.join(","));
    }
    const observed = observedInterfaceCoverage(dataset);
    const rows = countInterfaceRows(dataset.tables);
    if (coverage === 0) {
      const populated = Object.entries(rows).filter(([name, count]) => count > 0);
      if (populated.length) throw new Error("Interface absence produced rows: " + JSON.stringify(populated));
      if (Object.values(observed).some(item => item.availableHospitals !== 0)) {
        throw new Error("Zero-coverage profile unexpectedly marks an interface available");
      }
    }
    if (coverage === 1 && Object.values(observed).some(item => item.availableHospitals !== hospitalCount)) {
      throw new Error("Full-coverage profile did not mark every hospital as interface-available");
    }
    sweep.push({
      configuredInterfaceAvailabilityProbability: coverage,
      classification: "ENGINEERING_STRESS_PARAMETER_NOT_SOURCE_PREVALENCE",
      observed,
      emittedRows: rows,
      valid: validation.valid,
      interpretation: "No rows under an unavailable interface means interface data were not collected; it does not establish that the clinical event did not occur."
    });
  }
  return sweep;
}

/**
 * Runs a deterministic fault-injection campaign against the two source-shaped
 * synthetic datasets. Each mutation is applied to a clone; the original clean
 * fixtures are revalidated afterwards to prove isolation and retry safety.
 *
 * This campaign estimates neither clinical prevalence nor the frequency of
 * real-world data defects. Injection rates are selected test cases only.
 */
export function runCriticalCareQualityStressCampaign(options = {}) {
  const seed = options.seed ?? 20261226;
  const patients = options.patients ?? 96;
  const hospitalCount = options.hospitalCount ?? 8;
  const unitCount = options.unitCount ?? 16;
  const periodicIntervalMinutes = options.periodicIntervalMinutes ?? 5;
  const patientScales = options.patientScales ?? [32, 100, 250];
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError("seed must be an unsigned 32-bit integer");
  if (!Number.isSafeInteger(patients) || patients < 16 || patients > 1000) throw new RangeError("patients must be between 16 and 1000");
  if (!Number.isSafeInteger(hospitalCount) || hospitalCount < 2 || hospitalCount > patients) throw new RangeError("hospitalCount must be between 2 and patients");
  if (!Number.isSafeInteger(unitCount) || unitCount < hospitalCount || unitCount > 2000) throw new RangeError("unitCount must be between hospitalCount and 2000");
  if (!Number.isSafeInteger(periodicIntervalMinutes) || periodicIntervalMinutes < 1 || periodicIntervalMinutes > 60) throw new RangeError("periodicIntervalMinutes must be between 1 and 60");
  if (!Array.isArray(patientScales) || patientScales.some(value => !Number.isSafeInteger(value) || value < hospitalCount || value > 1000)) {
    throw new TypeError("patientScales must contain integers between hospitalCount and 1000");
  }

  const mimic = buildMimicSyntheticForTests({ seed, patients });
  const eicu = buildEicuSyntheticForTests({
    seed,
    patients,
    hospitalCount,
    unitCount,
    periodicIntervalMinutes,
    interfaceCoverage: allInterfaceCoverage(1),
    unitTransferProbability: 1
  });
  const mimicSnapshot = clone(mimic.tables);
  const eicuSnapshot = clone(eicu.tables);
  const mimicBaseline = validateMimicSyntheticDataset(mimic);
  const eicuBaseline = validateEicuSyntheticDataset(eicu);
  if (!mimicBaseline.valid || !eicuBaseline.valid) {
    throw new Error("Clean baseline failed before fault injection: " + [...mimicBaseline.errors, ...eicuBaseline.errors].join(","));
  }

  const scenarios = [];

  const duplicateTransfer = clone(mimic);
  const transferRows = requireRows(duplicateTransfer.tables.hosp.transfers.rows, "MIMIC transfer duplicate", 2);
  transferRows[1].transfer_id = transferRows[0].transfer_id;
  addScenario(scenarios, {
    id: "mimic-duplicate-transfer-identifier",
    source: "MIMIC-IV 3.1",
    dimension: "conformance",
    expected: "duplicate_transfer_id",
    report: validateMimicSyntheticDataset(duplicateTransfer)
  });

  const lateMimicEntry = clone(mimic);
  const mimicEvent = requireRows(lateMimicEntry.tables.icu.chartevents.rows, "MIMIC delayed chart-entry event")[0];
  mimicEvent.storetime = timestampShift(mimicEvent.charttime, -1);
  addScenario(scenarios, {
    id: "mimic-entry-before-chart-time",
    source: "MIMIC-IV 3.1",
    dimension: "plausibility",
    expected: "chartevents_time_bounds",
    report: validateMimicSyntheticDataset(lateMimicEntry)
  });

  const outOfStayMimicEvent = clone(mimic);
  const outOfStayEvent = requireRows(outOfStayMimicEvent.tables.icu.chartevents.rows, "MIMIC out-of-stay event")[0];
  const outOfStay = outOfStayMimicEvent.tables.icu.icustays.rows.find(row => row.stay_id === outOfStayEvent.stay_id);
  outOfStayEvent.charttime = timestampShift(outOfStay.outtime, 1);
  outOfStayEvent.storetime = timestampShift(outOfStayEvent.charttime, 1);
  addScenario(scenarios, {
    id: "mimic-event-after-unit-discharge",
    source: "MIMIC-IV 3.1",
    dimension: "plausibility",
    expected: "chartevents_time_bounds",
    report: validateMimicSyntheticDataset(outOfStayMimicEvent)
  });

  const duplicateEicuStay = clone(eicu);
  const patientRows = requireRows(duplicateEicuStay.tables.patient.rows, "eICU duplicate unit-stay key", 2);
  patientRows[1].patientUnitStayID = patientRows[0].patientUnitStayID;
  addScenario(scenarios, {
    id: "eicu-duplicate-patient-unit-stay-id",
    source: "eICU-CRD 2.0",
    dimension: "conformance",
    expected: "duplicate_patient_unit_stay",
    report: validateEicuSyntheticDataset(duplicateEicuStay)
  });

  const orphanLab = clone(eicu);
  const orphanLabRow = requireRows(orphanLab.tables.lab.rows, "eICU orphan lab reference")[0];
  orphanLabRow.patientUnitStayID = -1;
  addScenario(scenarios, {
    id: "eicu-orphan-lab-unit-stay-reference",
    source: "eICU-CRD 2.0",
    dimension: "conformance",
    expected: "lab_patient_fk",
    report: validateEicuSyntheticDataset(orphanLab)
  });

  const lateEicuEntry = clone(eicu);
  const lateNote = requireRows(lateEicuEntry.tables.note.rows, "eICU delayed note entry")[0];
  lateNote.noteEnteredOffset = lateNote.noteOffset - 1;
  addScenario(scenarios, {
    id: "eicu-entry-before-relevant-time",
    source: "eICU-CRD 2.0",
    dimension: "plausibility",
    expected: "note_entry_order",
    report: validateEicuSyntheticDataset(lateEicuEntry)
  });

  const outOfStayEicu = clone(eicu);
  const outOfStayVital = requireRows(outOfStayEicu.tables.vitalperiodic.rows, "eICU unit-offset boundary")[0];
  const vitalStay = outOfStayEicu.tables.patient.rows.find(row => row.patientUnitStayID === outOfStayVital.patientUnitStayID);
  outOfStayVital.observationOffset = vitalStay.unitDischargeOffset + 1;
  addScenario(scenarios, {
    id: "eicu-observation-after-unit-discharge",
    source: "eICU-CRD 2.0",
    dimension: "plausibility",
    expected: "vitalperiodic_offset_bounds",
    report: validateEicuSyntheticDataset(outOfStayEicu)
  });

  const overlappingTransfer = clone(eicu);
  const transfer = requireRows(overlappingTransfer.generated.unitTransfers.transfers, "eICU transfer-overlap scenario")[0];
  const destination = overlappingTransfer.tables.patient.rows.find(row => row.patientUnitStayID === transfer.patientUnitStayIDTo);
  destination.hospitalAdmitOffset += 1;
  addScenario(scenarios, {
    id: "eicu-overlapping-unit-transfer-boundary",
    source: "eICU-CRD 2.0",
    dimension: "plausibility",
    expected: "healthsystem_unit_transfer_overlap",
    report: validateEicuSyntheticDataset(overlappingTransfer)
  });

  const mimicLag = summarizeMimicRecordingLag(mimic);
  const eicuLag = summarizeEicuEntryLag(eicu);
  if (mimicLag.observations === 0 || eicuLag.observations === 0) throw new Error("Recording-time lag fixtures are unexpectedly empty");
  if (mimicLag.negativeLagCount > 0 || eicuLag.negativeLagCount > 0) {
    throw new Error("Clean generated entry-time lags contain negative intervals");
  }

  const interfaceCoverage = validateInterfaceCoverageSweep({
    seed,
    patients: Math.max(32, Math.min(patients, 128)),
    hospitalCount,
    unitCount,
    periodicIntervalMinutes
  });

  const loadSweep = runLoadSweep({
    seed,
    patientScales,
    hospitalCount,
    unitCount,
    periodicIntervalMinutes
  });

  const mimicRecovery = buildMimicSyntheticForTests({ seed, patients });
  const eicuRecovery = buildEicuSyntheticForTests({
    seed,
    patients,
    hospitalCount,
    unitCount,
    periodicIntervalMinutes,
    interfaceCoverage: allInterfaceCoverage(1),
    unitTransferProbability: 1
  });
  const recovery = {
    originalMimicUnchanged: JSON.stringify(mimic.tables) === JSON.stringify(mimicSnapshot),
    originalEicuUnchanged: JSON.stringify(eicu.tables) === JSON.stringify(eicuSnapshot),
    deterministicMimicRegeneration: JSON.stringify(mimic.tables) === JSON.stringify(mimicRecovery.tables),
    deterministicEicuRegeneration: JSON.stringify(eicu.tables) === JSON.stringify(eicuRecovery.tables),
    baselineStillValid: validateMimicSyntheticDataset(mimic).valid && validateEicuSyntheticDataset(eicu).valid
  };
  if (Object.values(recovery).some(value => value !== true)) throw new Error("Isolation/recovery verification failed: " + JSON.stringify(recovery));

  return {
    schemaVersion: "medflow.critical-care-quality-stress-report.v1",
    classification: "SYNTHETIC_ONLY",
    methodology: {
      campaignType: "DETERMINISTIC_FAULT_INJECTION_AND_SCALE_SWEEP",
      seed,
      injectedDefectFrequency: "ENGINEERING_TEST_CASE_SELECTION_NOT_SOURCE_PREVALENCE",
      sourceTimeModelsPreserved: true,
      missingInterfaceInterpretation: "NO_INTERFACE_ROWS_DO_NOT_ESTABLISH_ABSENCE_OF_CLINICAL_EVENTS",
      clinicalCorrectnessAssessment: "NOT_ASSESSABLE_FROM_SYNTHETIC_FIXTURES"
    },
    baseline: {
      mimicValid: mimicBaseline.valid,
      eicuValid: eicuBaseline.valid,
      mimicRows: rowCount(mimic),
      eicuRows: rowCount(eicu)
    },
    scenarios,
    scenarioSummary: {
      total: scenarios.length,
      detected: scenarios.filter(item => item.detected).length,
      missed: scenarios.filter(item => !item.detected).length
    },
    recordingTimeLag: { mimicChartToStore: mimicLag, eicuRelevantToEntryOffset: eicuLag },
    interfaceCoverageSweep: interfaceCoverage,
    loadSweep,
    recovery
  };
}
