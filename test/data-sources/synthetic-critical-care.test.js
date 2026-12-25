import test from "node:test";
import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  buildEicuSyntheticForTests,
  buildMimicSyntheticForTests,
  auditSyntheticCriticalCarePackage,
  generateSyntheticCriticalCare,
  validateEicuSyntheticDataset,
  validateMimicSyntheticDataset,
  SYNTHETIC_CRITICAL_CARE_PROFILES
} from "../../src/data-sources/synthetic-critical-care/generator.js";
import { expandSyntheticEicuUnitTransfers } from "../../src/data-sources/synthetic-critical-care/unit-transfers.js";

test("paper parameter profiles distinguish release facts from synthetic assumptions", () => {
  assert.equal(SYNTHETIC_CRITICAL_CARE_PROFILES.eicu.referenceCohort.hospitals, 208);
  assert.equal(SYNTHETIC_CRITICAL_CARE_PROFILES.eicu.referenceCohort.units, 335);
  assert.equal(SYNTHETIC_CRITICAL_CARE_PROFILES.eicu.paperParameters.icuLosQuantilesDays.medianDays, 1.57);
  assert.equal(SYNTHETIC_CRITICAL_CARE_PROFILES.mimic.referenceCohort.icuStays, 94458);
  assert.equal(
    SYNTHETIC_CRITICAL_CARE_PROFILES.eicu.engineeringAssumptions.interfaceCoverageSource,
    "ENGINEERING_STRESS_PARAMETER_NOT_AN_EICU_PAPER_ESTIMATE"
  );
});

test("MIMIC-IV synthetic profile preserves person-admission-ICU hierarchy and event joins", () => {
  const dataset = buildMimicSyntheticForTests({ seed: 20261225, patients: 160 });
  assert.equal(dataset.patientsRequested, 160);
  assert.ok(dataset.generated.emergencyDepartmentStays > 0);
  assert.ok(dataset.generated.emergencyOnlyPatients > 0);
  assert.equal(dataset.tables.ed.edstays.rows.length, dataset.generated.emergencyDepartmentStays);
  const subjects = new Set(dataset.tables.hosp.patients.rows.map(row => row.subject_id));
  const admissions = dataset.tables.hosp.admissions.rows;
  const stays = dataset.tables.icu.icustays.rows;
  assert.ok(admissions.length > 0);
  assert.ok(stays.length > 0);
  assert.ok(admissions.every(row => subjects.has(row.subject_id)));
  assert.ok(admissions.every(row => row.admit_provider_id.length <= 10));
  assert.ok(dataset.tables.hosp.prescriptions.rows.every(row => row.order_provider_id.length <= 10));
  assert.ok(dataset.tables.hosp.labevents.rows.every(row => row.order_provider_id.length <= 10));
  assert.ok(stays.every(row => admissions.some(admission => admission.hadm_id === row.hadm_id && admission.subject_id === row.subject_id)));
  assert.ok(dataset.tables.icu.chartevents.rows.every(row =>
    stays.some(stay => stay.stay_id === row.stay_id && stay.subject_id === row.subject_id && stay.hadm_id === row.hadm_id)
  ));
  assert.ok(dataset.tables.icu.chartevents.rows.every(row => dataset.tables.icu.d_items.rows.some(item => item.itemid === row.itemid)));
  assert.ok(dataset.tables.hosp.diagnoses_icd.rows.every(row => row.icd_code.startsWith("SYN")));
  assert.ok(dataset.tables.hosp.d_icd_diagnoses.rows.every(row => row.long_title.startsWith("Synthetic ")));
  assert.ok(dataset.tables.ed.edstays.rows.every(row => subjects.has(row.subject_id)));
  assert.ok(dataset.tables.ed.edstays.rows.every(row => row.outtime > row.intime));
  assert.ok(dataset.tables.ed.edstays.rows.some(row => row.hadm_id === null), "MIMIC patient cohort includes ED-only subjects");
  assert.ok(dataset.tables.ed.edstays.rows.every(row =>
    dataset.tables.hosp.transfers.rows.some(transfer =>
      transfer.transfer_id === row.stay_id && transfer.eventtype === "ed" &&
      transfer.subject_id === row.subject_id && transfer.hadm_id === row.hadm_id
    )
  ));
  assert.ok(dataset.tables.ed.triage.rows.every(row => row.acuity === null || (row.acuity >= 1 && row.acuity <= 5)));
  assert.ok(dataset.tables.ed.vitalsign.rows.every(row => {
    const stay = dataset.tables.ed.edstays.rows.find(item => item.stay_id === row.stay_id);
    return stay && row.charttime >= stay.intime && row.charttime <= stay.outtime;
  }));
});

test("MIMIC synthetic profile is deterministic for a fixed seed", () => {
  const first = buildMimicSyntheticForTests({ seed: 77, patients: 40 });
  const second = buildMimicSyntheticForTests({ seed: 77, patients: 40 });
  assert.deepEqual(first.tables, second.tables);
});

test("eICU synthetic profile preserves multi-hospital keys, offsets, order-vs-infusion semantics and five-minute periodic rows", () => {
  const dataset = buildEicuSyntheticForTests({
    seed: 20261225,
    patients: 48,
    hospitalCount: 8,
    unitCount: 12,
    periodicIntervalMinutes: 5,
    unitTransferProbability: 1
  });
  assert.equal(dataset.tables.hospital.rows.length, 8);
  assert.ok(dataset.tables.hospital.rows.every(row =>
    ["<100", "100 - 249", "250 - 499", ">= 500"].includes(row.numbedscategory)
  ));
  assert.equal(dataset.generated.units, 12);
  assert.equal(dataset.tables.patient.rows.length, dataset.generated.patientUnitStays);
  assert.ok(dataset.tables.patient.rows.every(row => /^SYN\d{7}$/.test(row.uniquePid)));
  assert.ok(dataset.tables.patient.rows.every(row => row.hospitalAdmitOffset < 0 && row.unitDischargeOffset > 0));
  assert.equal(new Set(dataset.tables.patient.rows.map(row => row.patientUnitStayID)).size, dataset.tables.patient.rows.length);
  assert.ok(dataset.generated.unitTransfers.additionalUnitStays > 0);
  const rowsByHealthSystemStay = new Map();
  for (const row of dataset.tables.patient.rows) {
    const group = rowsByHealthSystemStay.get(row.patientHealthSystemStayID) || [];
    group.push(row);
    rowsByHealthSystemStay.set(row.patientHealthSystemStayID, group);
  }
  const transferredEpisodes = [...rowsByHealthSystemStay.values()].filter(rows => rows.length > 1);
  assert.ok(transferredEpisodes.length > 0);
  for (const rows of transferredEpisodes) {
    const ordered = [...rows].sort((left, right) => right.hospitalAdmitOffset - left.hospitalAdmitOffset);
    assert.equal(ordered[0].unitVisitNumber, 1);
    assert.equal(ordered[1].unitVisitNumber, 2);
    assert.equal(ordered[1].unitStayType, "transfer");
    assert.equal(ordered[0].hospitalID, ordered[1].hospitalID);
    assert.notEqual(ordered[0].wardID, ordered[1].wardID);
    assert.equal(ordered[0].unitDischargeOffset, ordered[0].hospitalAdmitOffset - ordered[1].hospitalAdmitOffset);
    assert.equal(ordered[0].hospitalDischargeOffset - ordered[0].hospitalAdmitOffset,
      ordered[1].hospitalDischargeOffset - ordered[1].hospitalAdmitOffset);
  }
  assert.ok(dataset.tables.patient.rows.every(row => row.hospitalDischargeYear >= 2014 && row.hospitalDischargeYear <= 2015));
  assert.ok(dataset.tables.patient.rows.some(row => row.unitStayType === "readmit"), "the synthetic cohort should include repeated admissions");
  assert.ok(dataset.tables.patient.rows.every(row => {
    const ward = dataset.generated.unitHospitalAssignments.find(item => item.wardID === row.wardID);
    return ward && ward.hospitalID === row.hospitalID;
  }));
  assert.ok(dataset.tables.patient.rows.every(row =>
    row.unitDischargeStatus === "Expired"
      ? row.hospitalDischargeStatus === "Expired" && row.hospitalDischargeOffset === row.unitDischargeOffset
      : row.hospitalDischargeOffset > row.unitDischargeOffset
  ));
  assert.ok(dataset.tables.vitalperiodic.rows.length > 0);
  assert.ok(dataset.tables.nursecharting.rows.length > 0);
  assert.ok(dataset.tables.respiratorycare.rows.length > 0);
  assert.ok(dataset.tables.respiratorycharting.rows.length > 0);
  assert.equal(dataset.tables.apachepatientresult.rows.length, 0, "do not fabricate APACHE prediction results");
  assert.equal(dataset.tables.apachepredvar.rows.length, 0, "do not invent APACHE prediction covariates");
  assert.ok(dataset.tables.patient.columns.includes("uniquePid"));
  assert.ok(dataset.tables.apachepatientresult.columns.includes("apachePatientResultsID"));
  assert.ok(dataset.tables.careplancareprovider.columns.includes("cplCareProvderID"));
  assert.ok(dataset.tables.nursecharting.rows.every(row => row.patientUnitStayID > 0));
  assert.ok(dataset.tables.respiratorycare.rows.every(row =>
    dataset.tables.patient.rows.some(patient => patient.patientUnitStayID === row.patientUnitStayID)
  ));
  assert.ok(dataset.tables.admissiondrug.rows.every(row => row.drugOffset < 0 && row.drugEnteredOffset <= 0));

  const patientIds = new Set(dataset.tables.patient.rows.map(row => row.patientUnitStayID));
  assert.ok(dataset.tables.lab.rows.every(row => patientIds.has(row.patientUnitStayID)));
  assert.ok(dataset.tables.medication.rows.every(row => row.patientUnitStayID && row.drugOrderOffset <= row.drugStartOffset && row.drugStartOffset <= row.drugStopOffset));
  assert.ok(dataset.tables.infusiondrug.rows.every(row => patientIds.has(row.patientUnitStayID)));
  assert.ok(dataset.tables.vitalperiodic.rows.every(row => patientIds.has(row.patientUnitStayID)));
  assert.ok(dataset.tables.vitalperiodic.rows.every(row => row.saO2 === null || (row.saO2 >= 70 && row.saO2 <= 100)));

  const offsetsByStay = new Map();
  for (const row of dataset.tables.vitalperiodic.rows) {
    const offsets = offsetsByStay.get(row.patientUnitStayID) || [];
    offsets.push(row.observationOffset);
    offsetsByStay.set(row.patientUnitStayID, offsets);
  }
  for (const offsets of offsetsByStay.values()) {
    for (let index = 1; index < offsets.length; index += 1) {
      assert.equal(offsets[index] - offsets[index - 1], 5);
    }
  }
});

test("eICU unit transfer re-keys later observations and splits cross-unit medication and ventilation intervals", () => {
  const source = {
    seed: 42,
    tables: {
      hospital: { rows: [{ hospitalID: 1 }] },
      patient: {
        rows: [{
          patientUnitStayID: 10,
          patientHealthSystemStayID: 100,
          uniquePid: "SYN0000001",
          hospitalID: 1,
          wardID: 11,
          unitType: "MICU",
          unitVisitNumber: 1,
          unitStayType: "admit",
          unitAdmitTime24: "00:00:00",
          unitDischargeTime24: "10:00:00",
          unitDischargeOffset: 600,
          unitDischargeLocation: "Home",
          unitDischargeStatus: "Alive",
          hospitalAdmitOffset: -1200,
          hospitalDischargeOffset: 1800,
          hospitalDischargeStatus: "Alive",
          admissionWeight: 80,
          dischargeWeight: 79
        }]
      },
      lab: { rows: [{ labID: 1, patientUnitStayID: 10, labResultOffset: 500, labResultRevisedOffset: 550 }] },
      vitalperiodic: { rows: [{ vitalPeriodicID: 1, patientUnitStayID: 10, observationOffset: 500 }] },
      medication: {
        rows: [{
          medicationID: 1, patientUnitStayID: 10,
          drugOrderOffset: 0, drugStartOffset: 0, drugStopOffset: 600
        }]
      },
      respiratorycare: {
        rows: [{
          respCareID: 1, patientUnitStayID: 10, respCareStatusOffset: 0,
          ventStartOffset: 0, ventEndOffset: 600,
          priorVentStartOffset: null, priorVentEndOffset: null
        }]
      },
      apacheapsvar: { rows: [{ apacheApsVarID: 1, patientUnitStayID: 10, heartRate: 90 }] },
      admissiondrug: { rows: [{ admissionDrugID: 1, patientUnitStayID: 10, drugOffset: -60, drugEnteredOffset: -30 }] }
    },
    generated: {
      unitHospitalAssignments: [
        { wardID: 11, hospitalID: 1, unitType: "MICU" },
        { wardID: 12, hospitalID: 1, unitType: "SICU" }
      ]
    },
    assumptions: { intervalMinutes: 5 }
  };
  const originalSnapshot = structuredClone(source);
  const { dataset, summary } = expandSyntheticEicuUnitTransfers(source, { probability: 1, seed: 42 });
  assert.deepEqual(source, originalSnapshot, "transfer expansion must not mutate its input");
  assert.equal(summary.additionalUnitStays, 1);

  const transfer = summary.transfers[0];
  const split = transfer.transferOffsetFromFirstUnit;
  const first = dataset.tables.patient.rows.find(row => row.patientUnitStayID === transfer.patientUnitStayIDFrom);
  const second = dataset.tables.patient.rows.find(row => row.patientUnitStayID === transfer.patientUnitStayIDTo);
  assert.ok(split >= 120 && split <= 480 && split % 5 === 0);
  assert.equal(first.unitDischargeOffset, split);
  assert.equal(first.unitDischargeLocation, "Other ICU");
  assert.equal(second.unitVisitNumber, 2);
  assert.equal(second.unitStayType, "transfer");
  assert.equal(second.unitAdmitSource, "Other ICU");
  assert.equal(second.unitDischargeOffset, 600 - split);
  assert.equal(second.hospitalDischargeOffset - second.hospitalAdmitOffset, 3000);

  const lab = dataset.tables.lab.rows[0];
  assert.equal(lab.patientUnitStayID, second.patientUnitStayID);
  assert.equal(lab.labResultOffset, 500 - split);
  assert.equal(lab.labResultRevisedOffset, 550 - split);
  const vital = dataset.tables.vitalperiodic.rows[0];
  assert.equal(vital.patientUnitStayID, second.patientUnitStayID);
  assert.equal(vital.observationOffset, 500 - split);

  assert.equal(dataset.tables.medication.rows.length, 2);
  const medicationSegments = [...dataset.tables.medication.rows].sort((left, right) => left.patientUnitStayID - right.patientUnitStayID);
  assert.equal(medicationSegments[0].drugStopOffset, split);
  assert.equal(medicationSegments[1].patientUnitStayID, second.patientUnitStayID);
  assert.equal(medicationSegments[1].drugStartOffset, 0);
  assert.equal(medicationSegments[1].drugStopOffset, 600 - split);

  assert.equal(dataset.tables.respiratorycare.rows.length, 2);
  const respiratorySegments = [...dataset.tables.respiratorycare.rows].sort((left, right) => left.patientUnitStayID - right.patientUnitStayID);
  assert.equal(respiratorySegments[0].ventEndOffset, split);
  assert.equal(respiratorySegments[1].patientUnitStayID, second.patientUnitStayID);
  assert.equal(respiratorySegments[1].ventStartOffset, 0);
  assert.equal(respiratorySegments[1].ventEndOffset, 600 - split);

  assert.equal(dataset.tables.apacheapsvar.rows.length, 2);
  assert.ok(dataset.tables.apacheapsvar.rows.some(row => row.patientUnitStayID === second.patientUnitStayID));
  assert.equal(dataset.tables.admissiondrug.rows[0].patientUnitStayID, first.patientUnitStayID);

  const disabled = expandSyntheticEicuUnitTransfers(source, { probability: 0, seed: 42 });
  assert.equal(disabled.summary.additionalUnitStays, 0);
  assert.equal(disabled.dataset.tables.patient.rows.length, 1);
});

test("eICU interface absence generates source missingness without inventing rows", () => {
  const dataset = buildEicuSyntheticForTests({
    seed: 13,
    patients: 16,
    hospitalCount: 4,
    unitCount: 6,
    interfaceCoverage: { lab: 0, vitalPeriodic: 0, medication: 0, intakeOutput: 0 }
  });
  assert.equal(dataset.tables.lab.rows.length, 0);
  assert.equal(dataset.tables.vitalperiodic.rows.length, 0);
  assert.equal(dataset.tables.medication.rows.length, 0);
  assert.equal(dataset.tables.infusiondrug.rows.length, 0);
  assert.equal(dataset.tables.intakeoutput.rows.length, 0);
  assert.ok(dataset.tables.patient.rows.length > 0);
});

test("eICU synthetic profile is deterministic for a fixed seed", () => {
  const options = { seed: 9001, patients: 20, hospitalCount: 4, unitCount: 6 };
  const first = buildEicuSyntheticForTests(options);
  const second = buildEicuSyntheticForTests(options);
  assert.deepEqual(first.tables, second.tables);
});


test("independent validators detect broken MIMIC ED and eICU temporal/source-scope invariants", () => {
  const mimic = buildMimicSyntheticForTests({ seed: 31337, patients: 80 });
  const brokenMimic = structuredClone(mimic);
  brokenMimic.tables.ed.edstays.rows[0].subject_id = -1;
  const mimicReport = validateMimicSyntheticDataset(brokenMimic);
  assert.equal(mimicReport.valid, false);
  assert.ok(mimicReport.errors.includes("edstay_subject_fk"));

  const eicu = buildEicuSyntheticForTests({
    seed: 20261225,
    patients: 32,
    hospitalCount: 6,
    unitCount: 10,
    periodicIntervalMinutes: 5
  });
  const brokenEicu = structuredClone(eicu);
  brokenEicu.tables.vitalperiodic.rows[1].observationOffset += 1;
  const eicuReport = validateEicuSyntheticDataset(brokenEicu);
  assert.equal(eicuReport.valid, false);
  assert.ok(eicuReport.errors.includes("vital_periodic_interval"));
});

test("generator writes gzip CSV table subsets and a synthetic-only provenance manifest", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-critical-care-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const result = await generateSyntheticCriticalCare({
    profile: "both",
    patients: 12,
    seed: 42,
    hospitalCount: 3,
    unitCount: 5,
    periodicIntervalMinutes: 60,
    outputDir: root
  });
  assert.equal(result.classification, "SYNTHETIC_ONLY");
  assert.equal(result.packageAudit.valid, true);
  assert.ok(result.packageAudit.fileCount > 0);
  assert.ok(result.packageAudit.totalRows > 0);
  assert.ok(result.profiles.mimic.fileCount > 0);
  assert.ok(result.profiles.eicu.fileCount > 0);

  const mimicManifest = JSON.parse(await readFile(join(root, "mimic-iv-3.1-synthetic", "synthetic-manifest.json"), "utf8"));
  const eicuManifest = JSON.parse(await readFile(join(root, "eicu-crd-2.0-synthetic", "synthetic-manifest.json"), "utf8"));
  assert.equal(mimicManifest.containsRealPatientData, false);
  assert.equal(eicuManifest.derivedFromRestrictedRows, false);
  assert.equal(mimicManifest.classification, "SYNTHETIC_ONLY");
  assert.equal(eicuManifest.classification, "SYNTHETIC_ONLY");
  assert.equal(mimicManifest.schemaTableCount, 35);
  assert.equal(mimicManifest.files.length, 35);
  assert.equal(eicuManifest.schemaTableCount, 31);
  assert.equal(eicuManifest.files.length, 31);
  assert.ok(mimicManifest.emptyHeaderTableCount > 0);
  assert.ok(mimicManifest.files.some(file => file.path === "hosp/microbiologyevents.csv.gz" && file.rows === 0));
  assert.ok(mimicManifest.files.some(file => file.path === "icu/datetimeevents.csv.gz" && file.rows === 0));
  assert.ok(mimicManifest.files.every(file => file.path.endsWith(".csv.gz") && /^[a-f0-9]{64}$/.test(file.sha256)));

  const mimicEdFiles = await readdir(join(root, "mimic-iv-3.1-synthetic", "ed"));
  assert.ok(mimicEdFiles.includes("edstays.csv.gz"));
  assert.ok(mimicEdFiles.includes("triage.csv.gz"));
  const patientFile = join(root, "eicu-crd-2.0-synthetic", "eicu", "patient.csv.gz");
  const patientCsv = gunzipSync(await readFile(patientFile)).toString("utf8");
  assert.match(patientCsv.split("\n")[0], /^patientUnitStayID,patientHealthSystemStayID/);
  assert.match(patientCsv, /SYN\d{7}/);

  const outputFiles = await readdir(join(root, "mimic-iv-3.1-synthetic", "hosp"));
  assert.ok(outputFiles.includes("patients.csv.gz"));
  const report = JSON.parse(await readFile(join(root, "generation-report.json"), "utf8"));
  assert.equal(report.classification, "SYNTHETIC_ONLY");
  assert.equal(report.packageAudit.valid, true);

  const independentAudit = await auditSyntheticCriticalCarePackage(root);
  assert.equal(independentAudit.valid, true);
  assert.equal(independentAudit.fileCount, mimicManifest.files.length + eicuManifest.files.length);

  await appendFile(patientFile, Buffer.from([0]));
  const tamperedAudit = await auditSyntheticCriticalCarePackage(root);
  assert.equal(tamperedAudit.valid, false);
  assert.ok(tamperedAudit.errors.some(error =>
    error.profile === "eicu-crd-2.0-synthetic" &&
    error.file === "eicu/patient.csv.gz" &&
    error.code === "PACKAGE_FILE_SIZE_MISMATCH"
  ));
  assert.ok(tamperedAudit.errors.some(error => error.code === "PACKAGE_FILE_SHA256_MISMATCH"));
});
