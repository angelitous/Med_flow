import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  buildEicuSyntheticForTests,
  buildMimicSyntheticForTests,
  generateSyntheticCriticalCare,
  SYNTHETIC_CRITICAL_CARE_PROFILES
} from "../../src/data-sources/synthetic-critical-care/generator.js";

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
  const validation = dataset.tables.hosp && dataset.generated ? true : false;
  assert.equal(validation, true);
  const subjects = new Set(dataset.tables.hosp.patients.rows.map(row => row.subject_id));
  const admissions = dataset.tables.hosp.admissions.rows;
  const stays = dataset.tables.icu.icustays.rows;
  assert.ok(admissions.length > 0);
  assert.ok(stays.length > 0);
  assert.ok(admissions.every(row => subjects.has(row.subject_id)));
  assert.ok(admissions.every(row => row.admit_provider_id.length <= 10));
  assert.ok(dataset.tables.hosp.prescriptions.rows.every(row => row.order_provider_id.length <= 10));
  assert.ok(stays.every(row => admissions.some(admission => admission.hadm_id === row.hadm_id && admission.subject_id === row.subject_id)));
  assert.ok(dataset.tables.icu.chartevents.rows.every(row =>
    stays.some(stay => stay.stay_id === row.stay_id && stay.subject_id === row.subject_id && stay.hadm_id === row.hadm_id)
  ));
  assert.ok(dataset.tables.icu.chartevents.rows.every(row => dataset.tables.icu.d_items.rows.some(item => item.itemid === row.itemid)));
  assert.ok(dataset.tables.hosp.diagnoses_icd.rows.every(row => row.icd_code.startsWith("SYN")));
  assert.ok(dataset.tables.hosp.d_icd_diagnoses.rows.every(row => row.long_title.startsWith("Synthetic ")));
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
    periodicIntervalMinutes: 5
  });
  assert.equal(dataset.tables.hospital.rows.length, 8);
  assert.equal(dataset.generated.units, 12);
  assert.equal(dataset.tables.patient.rows.length, dataset.generated.patientUnitStays);
  assert.ok(dataset.tables.patient.rows.every(row => /^SYN\d{7}$/.test(row.uniquePid)));
  assert.ok(dataset.tables.patient.rows.every(row => row.hospitalAdmitOffset <= 0 && row.unitDischargeOffset > 0));
  assert.ok(dataset.tables.vitalperiodic.rows.length > 0);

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
  assert.ok(result.profiles.mimic.fileCount > 0);
  assert.ok(result.profiles.eicu.fileCount > 0);

  const mimicManifest = JSON.parse(await readFile(join(root, "mimic-iv-3.1-synthetic", "synthetic-manifest.json"), "utf8"));
  const eicuManifest = JSON.parse(await readFile(join(root, "eicu-crd-2.0-synthetic", "synthetic-manifest.json"), "utf8"));
  assert.equal(mimicManifest.containsRealPatientData, false);
  assert.equal(eicuManifest.derivedFromRestrictedRows, false);
  assert.equal(mimicManifest.classification, "SYNTHETIC_ONLY");
  assert.equal(eicuManifest.classification, "SYNTHETIC_ONLY");
  assert.ok(mimicManifest.files.every(file => file.path.endsWith(".csv.gz") && /^[a-f0-9]{64}$/.test(file.sha256)));

  const patientFile = join(root, "eicu-crd-2.0-synthetic", "eicu", "patient.csv.gz");
  const patientCsv = gunzipSync(await readFile(patientFile)).toString("utf8");
  assert.match(patientCsv.split("\n")[0], /^patientUnitStayID,patientHealthSystemStayID/);
  assert.match(patientCsv, /SYN\\d{7}/);

  const outputFiles = await readdir(join(root, "mimic-iv-3.1-synthetic", "hosp"));
  assert.ok(outputFiles.includes("patients.csv.gz"));
  const report = JSON.parse(await readFile(join(root, "generation-report.json"), "utf8"));
  assert.equal(report.classification, "SYNTHETIC_ONLY");
});
