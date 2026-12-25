import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { createGunzip, gzipSync } from "node:zlib";
import { DATASET_METHOD_PROFILES } from "./profiles.js";
import { expandSyntheticEicuUnitTransfers } from "./unit-transfers.js";

const MIMIC_HOSP_COLUMNS = {
  patients: ["subject_id","gender","anchor_age","anchor_year","anchor_year_group","dod"],
  admissions: ["subject_id","hadm_id","admittime","dischtime","deathtime","admission_type","admit_provider_id","admission_location","discharge_location","insurance","language","marital_status","race","edregtime","edouttime","hospital_expire_flag"],
  transfers: ["subject_id","hadm_id","transfer_id","eventtype","careunit","intime","outtime"],
  diagnoses_icd: ["subject_id","hadm_id","seq_num","icd_code","icd_version"],
  d_icd_diagnoses: ["icd_code","icd_version","long_title"],
  d_labitems: ["itemid","label","fluid","category"],
  labevents: ["labevent_id","subject_id","hadm_id","specimen_id","itemid","order_provider_id","charttime","storetime","value","valuenum","valueuom","ref_range_lower","ref_range_upper","flag","priority","comments"],
  prescriptions: ["subject_id","hadm_id","pharmacy_id","poe_id","poe_seq","order_provider_id","starttime","stoptime","drug_type","drug","formulary_drug_cd","gsn","ndc","prod_strength","form_rx","dose_val_rx","dose_unit_rx","form_val_disp","form_unit_disp","doses_per_24_hrs","route"],
  d_hcpcs: ["code", "category", "long_description", "short_description"],
  d_icd_procedures: ["icd_code", "icd_version", "long_title"],
  drgcodes: ["subject_id", "hadm_id", "drg_type", "drg_code", "description", "drg_severity", "drg_mortality"],
  emar_detail: ["subject_id", "emar_id", "emar_seq", "parent_field_ordinal", "administration_type", "pharmacy_id", "barcode_type", "reason_for_no_barcode", "complete_dose_not_given", "dose_due", "dose_due_unit", "dose_given", "dose_given_unit", "will_remainder_of_dose_be_given", "product_amount_given", "product_unit", "product_code", "product_description", "product_description_other", "prior_infusion_rate", "infusion_rate", "infusion_rate_adjustment", "infusion_rate_adjustment_amount", "infusion_rate_unit", "route", "infusion_complete", "completion_interval", "new_iv_bag_hung", "continued_infusion_in_other_location", "restart_interval", "side", "site", "non_formulary_visual_verification"],
  emar: ["subject_id", "hadm_id", "emar_id", "emar_seq", "poe_id", "pharmacy_id", "enter_provider_id", "charttime", "medication", "event_txt", "scheduletime", "storetime"],
  hcpcsevents: ["subject_id", "hadm_id", "chartdate", "hcpcs_cd", "seq_num", "short_description"],
  microbiologyevents: ["microevent_id", "subject_id", "hadm_id", "micro_specimen_id", "order_provider_id", "chartdate", "charttime", "spec_itemid", "spec_type_desc", "test_seq", "storedate", "storetime", "test_itemid", "test_name", "org_itemid", "org_name", "isolate_num", "quantity", "ab_itemid", "ab_name", "dilution_text", "dilution_comparison", "dilution_value", "interpretation", "comments"],
  omr: ["subject_id", "chartdate", "seq_num", "result_name", "result_value"],
  pharmacy: ["subject_id", "hadm_id", "pharmacy_id", "poe_id", "starttime", "stoptime", "medication", "proc_type", "status", "entertime", "verifiedtime", "route", "frequency", "disp_sched", "infusion_type", "sliding_scale", "lockout_interval", "basal_rate", "one_hr_max", "doses_per_24_hrs", "duration", "duration_interval", "expiration_value", "expiration_unit", "expirationdate", "dispensation", "fill_quantity"],
  poe_detail: ["poe_id", "poe_seq", "subject_id", "field_name", "field_value"],
  poe: ["poe_id", "poe_seq", "subject_id", "hadm_id", "ordertime", "order_type", "order_subtype", "transaction_type", "discontinue_of_poe_id", "discontinued_by_poe_id", "order_provider_id", "order_status"],
  procedures_icd: ["subject_id", "hadm_id", "seq_num", "chartdate", "icd_code", "icd_version"],
  provider: ["provider_id"],
  services: ["subject_id", "hadm_id", "transfertime", "prev_service", "curr_service"],
};

const MIMIC_ICU_COLUMNS = {
  icustays: ["subject_id","hadm_id","stay_id","first_careunit","last_careunit","intime","outtime","los"],
  caregiver: ["caregiver_id"],
  d_items: ["itemid","label","abbreviation","linksto","category","unitname","param_type","lownormalvalue","highnormalvalue"],
  chartevents: ["subject_id","hadm_id","stay_id","caregiver_id","charttime","storetime","itemid","value","valuenum","valueuom","warning"],
  inputevents: ["subject_id","hadm_id","stay_id","caregiver_id","starttime","endtime","storetime","itemid","amount","amountuom","rate","rateuom","orderid","linkorderid","ordercategoryname","secondaryordercategoryname","ordercomponenttypedescription","ordercategorydescription","patientweight","totalamount","totalamountuom","isopenbag","continueinnextdept","statusdescription","originalamount","originalrate"],
  outputevents: ["subject_id","hadm_id","stay_id","caregiver_id","charttime","storetime","itemid","value","valueuom"],
  procedureevents: ["subject_id","hadm_id","stay_id","caregiver_id","starttime","endtime","storetime","itemid","value","valueuom","location","locationcategory","orderid","linkorderid","ordercategoryname","ordercategorydescription","patientweight","isopenbag","continueinnextdept","statusdescription","originalamount","originalrate"],
  datetimeevents: ["subject_id", "hadm_id", "stay_id", "caregiver_id", "charttime", "storetime", "itemid", "value", "valueuom", "warning"],
  ingredientevents: ["subject_id", "hadm_id", "stay_id", "caregiver_id", "starttime", "endtime", "storetime", "itemid", "amount", "amountuom", "rate", "rateuom", "orderid", "linkorderid", "statusdescription", "originalamount", "originalrate"],
};

const MIMIC_ED_COLUMNS = {
  edstays: ["subject_id","stay_id","hadm_id","intime","outtime","gender","race","arrival_transport","disposition"],
  triage: ["subject_id","stay_id","temperature","heartrate","resprate","o2sat","sbp","dbp","pain","acuity","chiefcomplaint"],
  vitalsign: ["subject_id","stay_id","charttime","temperature","heartrate","resprate","o2sat","sbp","dbp","rhythm","pain"],
  diagnosis: ["subject_id","stay_id","seq_num","icd_code","icd_version","icd_title"]
};

const EICU_COLUMNS = {
  hospital: ["hospitalID","numbedscategory","teachingstatus","region"],
  patient: ["patientUnitStayID","patientHealthSystemStayID","gender","age","ethnicity","hospitalID","wardID","apacheAdmissionDx","admissionHeight","hospitalAdmitTime24","hospitalAdmitOffset","hospitalAdmitSource","hospitalDischargeYear","hospitalDischargeTime24","hospitalDischargeOffset","hospitalDischargeLocation","hospitalDischargeStatus","unitType","unitAdmitTime24","unitAdmitSource","unitVisitNumber","unitStayType","admissionWeight","dischargeWeight","unitDischargeTime24","unitDischargeOffset","unitDischargeLocation","unitDischargeStatus","uniquePid"],
  admissiondx: ["admissionDxID","patientUnitStayID","admitDxEnteredOffset","admitDxPath","admitDxName","admitDxText"],
  diagnosis: ["diagnosisID","patientUnitStayID","activeUponDischarge","diagnosisOffset","diagnosisString","icd9code","diagnosisPriority"],
  lab: ["labID","patientUnitStayID","labResultOffset","labTypeID","labName","labResult","labResultText","labMeasureNameSystem","labMeasureNameInterface","labResultRevisedOffset"],
  medication: ["medicationID","patientUnitStayID","drugOrderOffset","drugStartOffset","drugIVAdmixture","drugOrderCancelled","drugName","drugHiclSeqno","dosage","routeAdmin","frequency","loadingDose","PRN","drugStopOffset","GTC"],
  infusiondrug: ["infusionDrugID","patientUnitStayID","infusionOffset","drugName","drugRate","infusionRate","drugAmount","volumeOfFluid","patientWeight"],
  intakeoutput: ["intakeOutputID","patientUnitStayID","intakeOutputOffset","intakeTotal","outputTotal","dialysisTotal","netTotal","intakeOutputEntryOffset","cellPath","cellLabel","cellValueNumeric","cellValueText"],
  vitalperiodic: ["vitalPeriodicID","patientUnitStayID","observationOffset","temperature","saO2","heartRate","respiration","cvp","etCo2","systemicSystolic","systemicDiastolic","systemicMean","paSystolic","paDiastolic","paMean","st1","st2","st3","ICP"],
  vitalaperiodic: ["vitalAperiodicID","patientUnitStayID","observationOffset","noninvasiveSystolic","noninvasiveDiastolic","noninvasiveMean","paop","cardiacOutput","cardiacInput","svr","svri","pvr","pvri"],
  apacheapsvar: ["apacheApsVarID","patientUnitStayID","intubated","vent","dialysis","eyes","motor","verbal","meds","urine","wbc","temperature","respiratoryRate","sodium","heartRate","meanbp","ph","hematocrit","creatinine","albumin","pao2","pco2","bun","glucose","bilirubin","fio2"],
  treatment: ["treatmentID","patientUnitStayID","treatmentOffset","treatmentString","activeUponDischarge"],
  microlab: ["microLabID","patientUnitStayID","cultureTakenOffset","cultureSite","organism","antibiotic","sensitivityLevel"],
  admissiondrug: ["admissionDrugID","patientUnitStayID","drugOffset","drugEnteredOffset","drugNoteType","specialtyType","userType","rxIncluded","writtenInEICU","drugName","drugDosage","drugUnit","drugAdmitFrequency","drugHiclSeqno"],
  allergy: ["allergyID","patientUnitStayID","allergyOffset","allergyEnteredOffset","allergyNoteType","specialtyType","userType","rxIncluded","writtenInEICU","drugName","allergyType","allergyName","drugHiclSeqno"],
  apachepatientresult: ["apachePatientResultsID","patientUnitStayID","physicianSpeciality","physicianInterventionCategory","acutePhysiologyScore","apacheScore","apacheVersion","predictedICUMortality","actualICUMortality","predictedICULOS","actualICULOS","predictedHospitalMortality","actualHospitalMortality","predictedHospitalLOS","actualHospitalLOS","preopMI","preopCardiacCath","ptcaWithin24h","unabridgedUnitLOS","unabridgedHospLOS","actualVentDays","predVentDays","unabridgedActualVentDays"],
  apachepredvar: ["apachePredVarID","patientUnitStayID","sicuDay","saps3day1","saps3today","saps3yesterday","gender","teachType","region","bedCount","admitSource","graftCount","meds","verbal","motor","eyes","age","admitDiagnosis","thrombolytics","diedInHospital","aids","hepaticFailure","lymphoma","metastaticCancer","leukemia","immunosuppression","cirrhosis","electiveSurgery","activeTx","readmit","ima","midur","ventDay1","oobVentDay1","oobIntubDay1","diabetes","managementSystem","var03hspxlos","pao2","fio2","ejectFx","creatinine","dischargeLocation","visitNumber","amiLocation","day1Meds","day1Verbal","day1Motor","day1Eyes","day1Pao2","day1Fio2"],
  careplancareprovider: ["cplCareProvderID","patientUnitStayID","careProviderSaveOffset","providerType","specialty","interventionCategory","managingPhysician","activeUponDischarge"],
  careplaneol: ["cplEolID","patientUnitStayID","cplEolSaveOffset","cplEolDiscussionOffset","activeUponDischarge"],
  careplangeneral: ["cplGeneralID","patientUnitStayID","activeUponDischarge","cplItemOffset","cplGroup","cplItemValue"],
  careplangoal: ["cplGoalID","patientUnitStayID","cplGoalOffset","cplGoalCategory","cplGoalValue","cplGoalStatus","activeUponDischarge"],
  careplaninfectiousdisease: ["cplInfectID","patientUnitStayID","activeUponDischarge","cplInfectDiseaseOffset","infectDiseaseSite","infectDiseaseAssessment","responseToTherapy","treatment"],
  customlab: ["customLabID","patientUnitStayID","labOtherOffset","labOtherTypeID","labOtherName","labOtherResult","labOtherValueText"],
  note: ["noteID","patientUnitStayID","noteOffset","noteEnteredOffset","noteType","notePath","noteValue","noteText"],
  nurseassessment: ["nurseAssessID","patientUnitStayID","nurseAssessOffset","nurseAssessEntryOffset","cellAttributePath","cellLabel","cellAttribute","cellAttributeValue"],
  nursecare: ["nurseCareID","patientUnitStayID","cellLabel","nurseCareOffset","nurseCareEntryOffset","cellAttributePath","cellAttribute","cellAttributeValue"],
  nursecharting: ["nursingChartID","patientUnitStayID","nursingChartOffset","nursingChartEntryOffset","nursingChartCellTypeCat","nursingChartCellTypeValLabel","nursingChartCellTypeValName","nursingChartValue"],
  pasthistory: ["pastHistoryID","patientUnitStayID","pastHistoryOffset","pastHistoryEnteredOffset","pastHistoryNoteType","pastHistoryPath","pastHistoryValue","pastHistoryValueText"],
  physicalexam: ["physicalExamID","patientUnitStayID","physicalExamOffset","physicalExamPath","physicalExamValue","physicalExamText"],
  respiratorycare: ["respCareID","patientUnitStayID","respCareStatusOffset","currentHistorySeqNum","airwayType","airwaySize","airwayPosition","cuffPressure","ventStartOffset","ventEndOffset","priorVentStartOffset","priorVentEndOffset","apneaParams","lowExhMVLimit","hiExhMVLimit","lowExhTVLimit","hiPeakPresLimit","lowPeakPresLimit","hiRespRateLimit","lowRespRateLimit","sighPresLimit","lowIronOxLimit","highIronOxLimit","meanAirwayPresLimit","peepLimit","cpapLimit","setApneaInterval","setApneaTV","setApneaIPPEEPHigh","setApneaRR","setApneaPeakFlow","setApneaInspTime","setApneaIE","setApneaFIO2"],
  respiratorycharting: ["respChartID","patientUnitStayID","respChartOffset","respChartEntryOffset","respChartTypeCat","respChartValueLabel","respChartValue"]
};

const SYNTHETIC_DIAGNOSES = [
  { code: "SYN0001", name: "Synthetic respiratory deterioration test phenotype" },
  { code: "SYN0002", name: "Synthetic circulatory instability test phenotype" },
  { code: "SYN0003", name: "Synthetic renal-function change test phenotype" },
  { code: "SYN0004", name: "Synthetic infection-workflow test phenotype" },
  { code: "SYN0005", name: "Synthetic postoperative monitoring test phenotype" },
  { code: "SYN0006", name: "Synthetic neurologic observation test phenotype" }
];

const LABS = [
  { label: "Synthetic sodium", unit: "mmol/L", low: 130, high: 150, baseline: 140, spread: 4 },
  { label: "Synthetic potassium", unit: "mmol/L", low: 3.0, high: 5.5, baseline: 4.1, spread: 0.45 },
  { label: "Synthetic creatinine", unit: "mg/dL", low: 0.4, high: 2.0, baseline: 1.0, spread: 0.45 },
  { label: "Synthetic lactate", unit: "mmol/L", low: 0.5, high: 4.0, baseline: 1.6, spread: 0.8 },
  { label: "Synthetic hemoglobin", unit: "g/dL", low: 7.0, high: 18.0, baseline: 12.5, spread: 1.8 },
  { label: "Synthetic white blood cell count", unit: "10^9/L", low: 3.0, high: 18.0, baseline: 8.5, spread: 3.0 }
];

const MIMIC_ITEMS = [
  { id: 9910001, label: "Synthetic heart rate", abbreviation: "SYN_HR", linksto: "chartevents", category: "Synthetic vital signs", unit: "bpm", low: 60, high: 100, type: "Numeric" },
  { id: 9910002, label: "Synthetic respiratory rate", abbreviation: "SYN_RR", linksto: "chartevents", category: "Synthetic vital signs", unit: "insp/min", low: 12, high: 20, type: "Numeric" },
  { id: 9910003, label: "Synthetic oxygen saturation", abbreviation: "SYN_SPO2", linksto: "chartevents", category: "Synthetic vital signs", unit: "%", low: 94, high: 100, type: "Numeric" },
  { id: 9910004, label: "Synthetic mean arterial pressure", abbreviation: "SYN_MAP", linksto: "chartevents", category: "Synthetic vital signs", unit: "mmHg", low: 65, high: 105, type: "Numeric" },
  { id: 9910005, label: "Synthetic temperature", abbreviation: "SYN_TEMP", linksto: "chartevents", category: "Synthetic vital signs", unit: "degC", low: 36, high: 38, type: "Numeric" },
  { id: 9910010, label: "Synthetic IV fluid input", abbreviation: "SYN_IV", linksto: "inputevents", category: "Synthetic inputs", unit: "mL", low: 0, high: 500, type: "Numeric" },
  { id: 9910011, label: "Synthetic urine output", abbreviation: "SYN_UO", linksto: "outputevents", category: "Synthetic outputs", unit: "mL", low: 0, high: 500, type: "Numeric" },
  { id: 9910012, label: "Synthetic ventilation procedure", abbreviation: "SYN_VENT", linksto: "procedureevents", category: "Synthetic procedures", unit: null, low: null, high: null, type: "Text" }
];

function makeRandom(seed) {
  let state = seed >>> 0;
  return {
    next() {
      state = (state + 0x6D2B79F5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      return Math.floor(this.next() * (max - min + 1)) + min;
    },
    bool(probability = 0.5) {
      return this.next() < probability;
    },
    pick(values) {
      return values[Math.floor(this.next() * values.length)];
    },
    normal(mean, standardDeviation) {
      const u1 = Math.max(this.next(), Number.EPSILON);
      const u2 = this.next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return mean + standardDeviation * z;
    }
  };
}

function poisson(random, lambda) {
  const threshold = Math.exp(-lambda);
  let product = 1;
  let count = 0;
  do {
    count += 1;
    product *= random.next();
  } while (product > threshold);
  return count - 1;
}

function table(columns) {
  return { columns, rows: [] };
}

function add(target, row) {
  target.rows.push(row);
}

function round(value, digits = 2) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function pickWeighted(random, entries) {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  const draw = random.next() * total;
  let cumulative = 0;
  for (const [value, weight] of entries) {
    cumulative += weight;
    if (draw <= cumulative) return value;
  }
  return entries.at(-1)[0];
}

function syntheticProviderId(random) {
  return "SYN" + String(random.int(1, 9999999)).padStart(7, "0");
}

function formatTimestamp(date) {
  return date.toISOString().replace("T", " ").replace("Z", "").slice(0, 19);
}

function plusMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

function clockTime(date) {
  return date.toISOString().slice(11, 19);
}

function buildTables(definition) {
  return Object.fromEntries(Object.entries(definition).map(([name, columns]) => [name, table(columns)]));
}

function addTableRow(tables, name, row) {
  add(tables[name], row);
}

function addMimicEmergencyStay({ ed, hosp, random, subjectId, hadmId, gender, stayId, start, end }) {
  const durationMinutes = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000));
  const missingTriage = DATASET_METHOD_PROFILES.mimic.edTriageMissingness;
  const missingVitals = DATASET_METHOD_PROFILES.mimic.edVitalSignMissingness;
  const disposition = hadmId !== null
    ? "ADMITTED"
    : pickWeighted(random, [
      ["HOME", 241632], ["TRANSFER", 7025], ["LEFT WITHOUT BEING SEEN", 6155],
      ["OTHER", 4297], ["LEFT AGAINST MEDICAL ADVICE", 1881], ["ELOPED", 5710], ["EXPIRED", 377]
    ]);
  const arrivalTransport = pickWeighted(random, [
    ["WALK IN", 251849], ["AMBULANCE", 155752], ["UNKNOWN", 15352], ["OTHER", 1266], ["HELICOPTER", 868]
  ]);
  addTableRow(ed, "edstays", {
    subject_id: subjectId,
    stay_id: stayId,
    hadm_id: hadmId,
    intime: formatTimestamp(start),
    outtime: formatTimestamp(end),
    gender,
    race: "SYNTHETIC_NOT_A_DEMOGRAPHIC_REFERENCE",
    arrival_transport: arrivalTransport,
    disposition
  });
  addTableRow(hosp, "transfers", {
    subject_id: subjectId,
    hadm_id: hadmId,
    transfer_id: stayId,
    eventtype: "ed",
    careunit: "Emergency Department",
    intime: formatTimestamp(start),
    outtime: formatTimestamp(end)
  });

  const severity = random.next();
  const triageTemperatureF = round(random.normal(98.6 + severity * 0.6, 0.8), 1);
  const heartRate = clamp(round(random.normal(82 + severity * 24, 12), 1), 35, 190);
  const respiratoryRate = clamp(round(random.normal(17 + severity * 7, 4), 1), 5, 45);
  const oxygenSaturation = clamp(round(random.normal(98 - severity * 7, 2), 1), 65, 100);
  const systolic = clamp(round(random.normal(124 - severity * 22, 14), 1), 60, 230);
  const diastolic = clamp(round(random.normal(76 - severity * 10, 9), 1), 25, 140);
  const acuity = clamp(Math.round(1 + severity * 4), 1, 5);
  addTableRow(ed, "triage", {
    subject_id: subjectId,
    stay_id: stayId,
    temperature: random.bool(missingTriage.temperature) ? null : triageTemperatureF,
    heartrate: random.bool(missingTriage.heartRate) ? null : heartRate,
    resprate: random.bool(missingTriage.respiratoryRate) ? null : respiratoryRate,
    o2sat: random.bool(missingTriage.oxygenSaturation) ? null : oxygenSaturation,
    sbp: random.bool(missingTriage.systolicBloodPressure) ? null : systolic,
    dbp: random.bool(missingTriage.diastolicBloodPressure) ? null : diastolic,
    pain: String(random.int(0, 10)),
    acuity: random.bool(missingTriage.acuity) ? null : acuity,
    chiefcomplaint: random.pick([
      "SYNTHETIC TEST — respiratory complaint",
      "SYNTHETIC TEST — abdominal complaint",
      "SYNTHETIC TEST — weakness",
      "SYNTHETIC TEST — chest discomfort",
      "SYNTHETIC TEST — fever"
    ])
  });

  const cadenceMinutes = random.int(60, 240);
  for (let offset = cadenceMinutes; offset < durationMinutes; offset += random.int(60, 240)) {
    const charttime = plusMinutes(start, offset);
    addTableRow(ed, "vitalsign", {
      subject_id: subjectId,
      stay_id: stayId,
      charttime: formatTimestamp(charttime),
      temperature: random.bool(missingVitals.temperature) ? null : round(random.normal(triageTemperatureF, 0.6), 1),
      heartrate: random.bool(missingVitals.heartRate) ? null : Math.round(random.normal(heartRate, 5)),
      resprate: random.bool(missingVitals.respiratoryRate) ? null : Math.round(random.normal(respiratoryRate, 2)),
      o2sat: random.bool(missingVitals.oxygenSaturation) ? null : Math.round(random.normal(oxygenSaturation, 1.5)),
      sbp: random.bool(missingVitals.systolicBloodPressure) ? null : Math.round(random.normal(systolic, 8)),
      dbp: random.bool(missingVitals.diastolicBloodPressure) ? null : Math.round(random.normal(diastolic, 6)),
      rhythm: random.pick(["SYNTHETIC_NORMAL_TEST_RHYTHM", "SYNTHETIC_TEST_RHYTHM_VARIATION"]),
      pain: String(random.int(0, 10))
    });
  }
  const edDiagnosis = random.pick(SYNTHETIC_DIAGNOSES);
  addTableRow(ed, "diagnosis", {
    subject_id: subjectId,
    stay_id: stayId,
    seq_num: 1,
    icd_code: edDiagnosis.code,
    icd_version: 10,
    icd_title: edDiagnosis.name
  });
}

function buildMimicSyntheticDataset({ seed, patients }) {
  const random = makeRandom(seed ^ 0x4D494D49);
  const hosp = buildTables(MIMIC_HOSP_COLUMNS);
  const icu = buildTables(MIMIC_ICU_COLUMNS);
  const ed = buildTables(MIMIC_ED_COLUMNS);
  const startBase = new Date("2008-01-01T00:00:00.000Z");
  let hadmSequence = 980000000;
  let transferSequence = 970000000;
  let labSequence = 950000000;
  let specimenSequence = 940000000;
  let prescriptionSequence = 930000000;
  let orderSequence = 920000000;
  const caregiverIds = Array.from({ length: 24 }, (_, index) => 910000 + index);
  caregiverIds.forEach(caregiverId => {
    addTableRow(icu, "caregiver", { caregiver_id: caregiverId });
  });
  MIMIC_ITEMS.forEach(item => {
    addTableRow(icu, "d_items", {
    itemid: item.id,
    label: item.label,
    abbreviation: item.abbreviation,
    linksto: item.linksto,
    category: item.category,
    unitname: item.unit,
    param_type: item.type,
    lownormalvalue: item.low,
    highnormalvalue: item.high
    });
  });
  LABS.forEach((item, index) => {
    addTableRow(hosp, "d_labitems", {
    itemid: 9920001 + index,
    label: item.label,
    fluid: "Synthetic test specimen",
    category: "Synthetic laboratory"
    });
  });
  SYNTHETIC_DIAGNOSES.forEach(item => {
    addTableRow(hosp, "d_icd_diagnoses", {
    icd_code: item.code,
    icd_version: 10,
    long_title: item.name
    });
  });

  let admittedPeople = 0;
  let admissionCount = 0;
  let icuStayCount = 0;

  for (let patientIndex = 0; patientIndex < patients; patientIndex += 1) {
    const subjectId = 990000000 + patientIndex + 1;
    const gender = random.bool(0.51) ? "M" : "F";
    const age = random.int(...DATASET_METHOD_PROFILES.mimic.syntheticAgeSamplingYears);
    const patientAnchorDate = plusMinutes(startBase, random.int(0, 10 * 365 * 24 * 60));
    const anchorYear = patientAnchorDate.getUTCFullYear();
    const anchorYearGroupStart = 2008 + Math.floor((anchorYear - 2008) / 3) * 3;
    const anchorYearGroup = anchorYearGroupStart + " - " + Math.min(2022, anchorYearGroupStart + 2);
    addTableRow(hosp, "patients", {
      subject_id: subjectId,
      gender,
      anchor_age: age,
      anchor_year: anchorYear,
      anchor_year_group: anchorYearGroup,
      dod: null
    });

    if (!random.bool(DATASET_METHOD_PROFILES.mimic.admittedPatientShare)) {
      const edStart = plusMinutes(patientAnchorDate, random.int(0, 1440));
      const edEnd = plusMinutes(edStart, random.int(30, 720));
      addMimicEmergencyStay({
        ed, hosp, random, subjectId, hadmId: null, gender,
        stayId: ++transferSequence, start: edStart, end: edEnd
      });
      continue;
    }
    admittedPeople += 1;
    const admissionsForPerson = 1 + poisson(random, DATASET_METHOD_PROFILES.mimic.additionalAdmissionsPoissonMean);

    for (let admissionIndex = 0; admissionIndex < admissionsForPerson; admissionIndex += 1) {
      const admissionStart = plusMinutes(patientAnchorDate, admissionIndex * 250000);
      const maxSourceDate = new Date("2022-12-31T23:59:59.000Z");
      if (admissionStart >= maxSourceDate) break;
      const hospitalLosHours = random.int(30, 24 * 12);
      const discharge = plusMinutes(admissionStart, hospitalLosHours * 60);
      if (discharge > maxSourceDate) break;
      const hadmId = ++hadmSequence;
      admissionCount += 1;
      const isEmergency = random.bool(DATASET_METHOD_PROFILES.mimic.syntheticEmergencyDepartmentShare);
      const edDurationMinutes = isEmergency ? random.int(30, 360) : 0;
      const edStart = isEmergency ? plusMinutes(admissionStart, -edDurationMinutes) : null;
      const hasIcu = random.bool(DATASET_METHOD_PROFILES.mimic.icuStayPerAdmission);
      const preIcuHours = hasIcu ? random.int(2, Math.max(2, Math.min(24, Math.floor(hospitalLosHours * 0.35)))) : 0;
      const maxIcuHours = Math.max(12, Math.min(96, hospitalLosHours - preIcuHours - 2));
      const icuHours = hasIcu ? random.int(12, maxIcuHours) : 0;
      const icuIn = plusMinutes(admissionStart, preIcuHours * 60);
      const icuOut = plusMinutes(icuIn, icuHours * 60);
      const diagnosis = random.pick(SYNTHETIC_DIAGNOSES);
      const admissionType = isEmergency ? "EMERGENCY" : random.pick(["ELECTIVE", "URGENT"]);
      const dischargeLocation = random.pick(["HOME", "SKILLED NURSING FACILITY", "REHAB", "HOME HEALTH CARE"]);
      addTableRow(hosp, "admissions", {
        subject_id: subjectId,
        hadm_id: hadmId,
        admittime: formatTimestamp(admissionStart),
        dischtime: formatTimestamp(discharge),
        deathtime: null,
        admission_type: admissionType,
        admit_provider_id: syntheticProviderId(random),
        admission_location: isEmergency ? "EMERGENCY ROOM" : "TRANSFER FROM HOSPITAL",
        discharge_location: dischargeLocation,
        insurance: random.pick(["Medicare", "Medicaid", "Private", "Self-pay", "Other"]),
        language: random.pick(["English", "Spanish", "Other"]),
        marital_status: random.pick(["SINGLE", "MARRIED", "WIDOWED", "UNKNOWN"]),
        race: "SYNTHETIC_NOT_A_DEMOGRAPHIC_REFERENCE",
        edregtime: isEmergency ? formatTimestamp(edStart) : null,
        edouttime: isEmergency ? formatTimestamp(admissionStart) : null,
        hospital_expire_flag: 0
      });
      addTableRow(hosp, "diagnoses_icd", {
        subject_id: subjectId,
        hadm_id: hadmId,
        seq_num: 1,
        icd_code: diagnosis.code,
        icd_version: 10
      });

      if (isEmergency) {
        addMimicEmergencyStay({
          ed, hosp, random, subjectId, hadmId, gender,
          stayId: ++transferSequence, start: edStart, end: admissionStart
        });
      }

      const transferRows = [];
      const assignedIcuCareUnit = random.pick([
        "Medical Intensive Care Unit (MICU)",
        "Surgical Intensive Care Unit (SICU)",
        "Cardiac Vascular Intensive Care Unit (CVICU)",
        "Neuro Intensive Care Unit (NICU)"
      ]);
      if (hasIcu) {
        transferRows.push({
          eventtype: "admit",
          careunit: "Medical Ward",
          intime: admissionStart,
          outtime: icuIn
        });
        transferRows.push({
          eventtype: "transfer",
          careunit: assignedIcuCareUnit,
          intime: icuIn,
          outtime: icuOut
        });
        transferRows.push({
          eventtype: "discharge",
          careunit: "Step-Down Unit",
          intime: icuOut,
          outtime: discharge
        });
      } else {
        transferRows.push({
          eventtype: "admit",
          careunit: random.pick(["Medical Ward", "Surgical Ward", "Observation"]),
          intime: admissionStart,
          outtime: discharge
        });
      }
      let currentStayId = null;
      for (const transfer of transferRows) {
        const transferId = ++transferSequence;
        addTableRow(hosp, "transfers", {
          subject_id: subjectId,
          hadm_id: hadmId,
          transfer_id: transferId,
          eventtype: transfer.eventtype,
          careunit: transfer.careunit,
          intime: formatTimestamp(transfer.intime),
          outtime: formatTimestamp(transfer.outtime)
        });
        if (transfer.careunit.includes("Intensive Care")) currentStayId = transferId;
      }

      const labCount = random.int(2, 5);
      for (let labIndex = 0; labIndex < labCount; labIndex += 1) {
        const lab = random.pick(LABS);
        const labDefinitionIndex = LABS.indexOf(lab);
        const at = plusMinutes(admissionStart, random.int(30, hospitalLosHours * 60));
        const value = round(random.normal(lab.baseline, lab.spread), 2);
        addTableRow(hosp, "labevents", {
          labevent_id: ++labSequence,
          subject_id: subjectId,
          hadm_id: hadmId,
          specimen_id: ++specimenSequence,
          itemid: 9920001 + labDefinitionIndex,
          order_provider_id: syntheticProviderId(random),
          charttime: formatTimestamp(at),
          storetime: formatTimestamp(plusMinutes(at, random.int(2, 60))),
          value: String(value),
          valuenum: value,
          valueuom: lab.unit,
          ref_range_lower: lab.low,
          ref_range_upper: lab.high,
          flag: value < lab.low || value > lab.high ? "abnormal" : null,
          priority: random.pick(["ROUTINE", "STAT"]),
          comments: "SYNTHETIC TEST VALUE — NOT A CLINICAL RESULT"
        });
      }

      const prescriptionCount = random.int(1, 3);
      for (let medicationIndex = 0; medicationIndex < prescriptionCount; medicationIndex += 1) {
        const start = plusMinutes(admissionStart, random.int(0, hospitalLosHours * 60 - 30));
        const stop = plusMinutes(start, random.int(30, Math.max(31, hospitalLosHours * 60 - 10)));
        addTableRow(hosp, "prescriptions", {
          subject_id: subjectId,
          hadm_id: hadmId,
          pharmacy_id: ++prescriptionSequence,
          poe_id: "SYN-POE-" + (++orderSequence),
          poe_seq: 1,
          order_provider_id: syntheticProviderId(random),
          starttime: formatTimestamp(start),
          stoptime: formatTimestamp(stop),
          drug_type: "SYNTHETIC_ORDER",
          drug: random.pick(["SYNTHETIC_TEST_MEDICATION_A", "SYNTHETIC_TEST_MEDICATION_B", "SYNTHETIC_TEST_MEDICATION_C"]),
          formulary_drug_cd: "SYNTHETIC",
          gsn: null,
          ndc: null,
          prod_strength: "SYNTHETIC",
          form_rx: "TEST",
          dose_val_rx: "1",
          dose_unit_rx: "unit",
          form_val_disp: "1",
          form_unit_disp: "unit",
          doses_per_24_hrs: 1,
          route: random.pick(["IV", "PO"])
        });
      }

      if (!hasIcu) continue;
      icuStayCount += 1;
      const stayLosHours = (icuOut.getTime() - icuIn.getTime()) / 3600000;
      const careUnit = assignedIcuCareUnit;
      addTableRow(icu, "icustays", {
        subject_id: subjectId,
        hadm_id: hadmId,
        stay_id: currentStayId,
        first_careunit: careUnit,
        last_careunit: careUnit,
        intime: formatTimestamp(icuIn),
        outtime: formatTimestamp(icuOut),
        los: round(stayLosHours / 24, 4)
      });

      const severity = random.next();
      const baselineVitals = {
        heartRate: clamp(Math.round(random.normal(78 + severity * 30, 7)), 48, 150),
        respiration: clamp(Math.round(random.normal(16 + severity * 8, 3)), 8, 38),
        sao2: clamp(Math.round(random.normal(98 - severity * 8, 2)), 78, 100),
        map: clamp(Math.round(random.normal(92 - severity * 22, 8)), 48, 125),
        temperature: round(clamp(random.normal(36.8 + severity * 0.5, 0.3), 35, 40), 1)
      };
      const chartItems = [
        [9910001, baselineVitals.heartRate, "bpm"],
        [9910002, baselineVitals.respiration, "insp/min"],
        [9910003, baselineVitals.sao2, "%"],
        [9910004, baselineVitals.map, "mmHg"],
        [9910005, baselineVitals.temperature, "degC"]
      ];
      for (const [itemid, baseline, unit] of chartItems) {
        const eventCount = random.int(3, 8);
        for (let eventIndex = 0; eventIndex < eventCount; eventIndex += 1) {
          const at = plusMinutes(icuIn, random.int(0, Math.max(1, stayLosHours * 60 - 1)));
          const variation = unit === "degC" ? 0.3 : unit === "%" ? 2 : 5;
          const value = round(clamp(random.normal(baseline, variation), unit === "%" ? 70 : 0, unit === "degC" ? 41 : unit === "%" ? 100 : 250), 2);
          addTableRow(icu, "chartevents", {
            subject_id: subjectId,
            hadm_id: hadmId,
            stay_id: currentStayId,
            caregiver_id: random.pick(caregiverIds),
            charttime: formatTimestamp(at),
            storetime: formatTimestamp(plusMinutes(at, random.int(1, 30))),
            itemid,
            value: String(value),
            valuenum: value,
            valueuom: unit,
            warning: 0
          });
        }
      }

      if (random.bool(0.65)) {
        const start = plusMinutes(icuIn, random.int(0, Math.max(1, stayLosHours * 60 - 120)));
        const end = plusMinutes(start, random.int(30, 120));
        addTableRow(icu, "inputevents", {
          subject_id: subjectId,
          hadm_id: hadmId,
          stay_id: currentStayId,
          caregiver_id: random.pick(caregiverIds),
          starttime: formatTimestamp(start),
          endtime: formatTimestamp(end),
          storetime: formatTimestamp(plusMinutes(start, 5)),
          itemid: 9910010,
          amount: round(random.int(100, 1000), 2),
          amountuom: "mL",
          rate: round(random.int(50, 250), 2),
          rateuom: "mL/hour",
          orderid: ++orderSequence,
          linkorderid: null,
          ordercategoryname: "Synthetic fluid input",
          secondaryordercategoryname: null,
          ordercomponenttypedescription: "Synthetic test",
          ordercategorydescription: "Synthetic",
          patientweight: round(random.normal(78, 12), 1),
          totalamount: round(random.int(100, 1000), 2),
          totalamountuom: "mL",
          isopenbag: 0,
          continueinnextdept: 0,
          statusdescription: "FinishedRunning",
          originalamount: round(random.int(100, 1000), 2),
          originalrate: round(random.int(50, 250), 2)
        });
      }
      const outputCount = random.int(2, 5);
      for (let outputIndex = 0; outputIndex < outputCount; outputIndex += 1) {
        const at = plusMinutes(icuIn, random.int(0, Math.max(1, stayLosHours * 60 - 1)));
        addTableRow(icu, "outputevents", {
          subject_id: subjectId,
          hadm_id: hadmId,
          stay_id: currentStayId,
          caregiver_id: random.pick(caregiverIds),
          charttime: formatTimestamp(at),
          storetime: formatTimestamp(plusMinutes(at, random.int(1, 20))),
          itemid: 9910011,
          value: round(random.int(20, 500), 2),
          valueuom: "mL"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.mimic.syntheticVentilationProbability)) {
        const durationMinutes = Math.floor(stayLosHours * 60);
        const startOffset = random.int(0, Math.max(0, durationMinutes - 30));
        const procedureDuration = random.int(30, Math.max(30, durationMinutes - startOffset));
        const start = plusMinutes(icuIn, startOffset);
        const end = plusMinutes(start, procedureDuration);
        addTableRow(icu, "procedureevents", {
          subject_id: subjectId,
          hadm_id: hadmId,
          stay_id: currentStayId,
          caregiver_id: random.pick(caregiverIds),
          starttime: formatTimestamp(start),
          endtime: formatTimestamp(end),
          storetime: formatTimestamp(plusMinutes(start, 5)),
          itemid: 9910012,
          value: 1,
          valueuom: null,
          location: "Synthetic test location",
          locationcategory: "Synthetic",
          orderid: ++orderSequence,
          linkorderid: null,
          ordercategoryname: "Synthetic ventilation test",
          ordercategorydescription: "Synthetic-only procedure fixture",
          patientweight: round(random.normal(78, 12), 1),
          isopenbag: 0,
          continueinnextdept: 0,
          statusdescription: "Finished",
          originalamount: 1,
          originalrate: 1
        });
      }
    }
  }

  const dataset = {
    profile: "mimic_iv_3_1_synthetic",
    seed,
    patientsRequested: patients,
    generated: {
      admittedPeople,
      admissionCount,
      icuStayCount,
      emergencyDepartmentStays: ed.edstays.rows.length,
      emergencyOnlyPatients: ed.edstays.rows.filter(row => row.hadm_id === null).length
    },
    tables: { hosp, icu, ed },
    tableCount: Object.values(hosp).length + Object.values(icu).length + Object.values(ed).length
  };
  validateMimicSyntheticDataset(dataset);
  return dataset;
}

function createEicuHospitals(random, hospitalCount, unitCount, interfaceCoverage) {
  const hospitalRows = [];
  const units = [];
  const regions = ["Midwest", "Northeast", "South", "West"];
  const bedCategories = ["<100", "100-249", "250-499", "500+"];
  const unitTypes = ["MICU", "SICU", "CCU-CTICU", "Neuro ICU", "Med-Surg ICU"];
  const interfaces = [];
  const weightedHospitals = [];
  for (let index = 0; index < hospitalCount; index += 1) {
    const hospitalID = 880000 + index + 1;
    const sizeProfile = DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.hospitalSizeCategoryProbabilities;
    const sizeDraw = random.next();
    const bedCategory = sizeDraw < sizeProfile.under100Beds ? "<100"
      : sizeDraw < sizeProfile.under100Beds + sizeProfile.beds100to249 ? "100 - 249"
        : sizeDraw < sizeProfile.under100Beds + sizeProfile.beds100to249 + sizeProfile.beds250to499 ? "250 - 499" : ">= 500";
    const weightProfile = DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.unitAllocationWeightsByHospitalSize;
    const sizeWeight = bedCategory === "<100" ? weightProfile.under100Beds
      : bedCategory === "100 - 249" ? weightProfile.beds100to249
        : bedCategory === "250 - 499" ? weightProfile.beds250to499 : weightProfile.beds500Plus;
    hospitalRows.push({
      hospitalID,
      numbedscategory: bedCategory,
      teachingstatus: random.bool(0.45),
      region: random.pick(regions)
    });
    for (let repeat = 0; repeat < Math.round(sizeWeight * 10); repeat += 1) weightedHospitals.push(hospitalID);
    interfaces.push({
      hospitalID,
      lab: random.bool(interfaceCoverage.lab),
      vitalPeriodic: random.bool(interfaceCoverage.vitalPeriodic),
      medication: random.bool(interfaceCoverage.medication),
      intakeOutput: random.bool(interfaceCoverage.intakeOutput)
    });
  }
  // Every contributing hospital receives at least one synthetic ICU unit.
  for (let index = 0; index < hospitalRows.length; index += 1) {
    units.push({
      wardID: 870000 + index + 1,
      hospitalID: hospitalRows[index].hospitalID,
      unitType: random.pick(unitTypes)
    });
  }
  // Remaining units are allocated with a size-weighted, deliberately right-skewed engineering distribution.
  for (let unitIndex = hospitalCount; unitIndex < unitCount; unitIndex += 1) {
    units.push({
      wardID: 870000 + unitIndex + 1,
      hospitalID: random.pick(weightedHospitals),
      unitType: random.pick(unitTypes)
    });
  }
  return { hospitals: hospitalRows, units, interfaces };
}

function eicuClockAt(baseDate, minutes) {
  return clockTime(plusMinutes(baseDate, minutes));
}

function generateEicuVitals(random, stay, severity, intervalMinutes, tables, ids) {
  const duration = stay.unitDischargeOffset;
  let heartRate = 78 + severity * 34;
  let respiration = 17 + severity * 8;
  let oxygen = 98 - severity * 8;
  let systolic = 122 - severity * 24;
  let temperature = 36.7 + severity * 0.7;
  for (let offset = 0; offset < duration; offset += intervalMinutes) {
    heartRate = clamp(heartRate + random.normal(0, 1.8), 42, 165);
    respiration = clamp(respiration + random.normal(0, 0.7), 7, 42);
    oxygen = clamp(oxygen + random.normal(0, 0.5), 70, 100);
    systolic = clamp(systolic + random.normal(0, 1.8), 55, 210);
    temperature = clamp(temperature + random.normal(0, 0.025), 34, 41);
    const diastolic = clamp(systolic * 0.57 + random.normal(0, 3), 25, systolic - 12);
    const mean = (systolic + 2 * diastolic) / 3;
    addTableRow(tables, "vitalperiodic", {
      vitalPeriodicID: ++ids.vitalPeriodic,
      patientUnitStayID: stay.patientUnitStayID,
      observationOffset: offset,
      temperature: random.bool(0.015) ? null : round(temperature, 4),
      saO2: random.bool(0.025) ? null : Math.round(oxygen),
      heartRate: random.bool(0.01) ? null : Math.round(heartRate),
      respiration: random.bool(0.02) ? null : Math.round(respiration),
      cvp: random.bool(0.12) ? Math.round(random.normal(8, 2)) : null,
      etCo2: random.bool(0.18) ? Math.round(random.normal(35, 5)) : null,
      systemicSystolic: random.bool(0.02) ? null : Math.round(systolic),
      systemicDiastolic: random.bool(0.02) ? null : Math.round(diastolic),
      systemicMean: random.bool(0.02) ? null : Math.round(mean),
      paSystolic: random.bool(0.06) ? Math.round(random.normal(30, 6)) : null,
      paDiastolic: random.bool(0.06) ? Math.round(random.normal(14, 4)) : null,
      paMean: random.bool(0.06) ? Math.round(random.normal(20, 4)) : null,
      st1: random.bool(0.05) ? round(random.normal(0, 0.4), 3) : null,
      st2: random.bool(0.05) ? round(random.normal(0, 0.4), 3) : null,
      st3: random.bool(0.05) ? round(random.normal(0, 0.4), 3) : null,
      ICP: random.bool(0.015) ? Math.round(random.normal(12, 4)) : null
    });
  }
}

function buildEicuSyntheticDataset({ seed, patients, hospitalCount, unitCount, periodicIntervalMinutes, interfaceCoverage, unitTransferProbability = DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.unitTransferProbability }) {
  const random = makeRandom(seed ^ 0x45494355);
  const tables = buildTables(EICU_COLUMNS);
  const network = createEicuHospitals(random, hospitalCount, unitCount, interfaceCoverage);
  network.hospitals.forEach(row => {
    addTableRow(tables, "hospital", row);
  });
  const interfaceByHospital = new Map(network.interfaces.map(item => [item.hospitalID, item]));
  const baseDate = new Date("2014-01-01T00:00:00.000Z");
  const ids = {
    patientUnitStay: 850000000,
    patientHealthSystemStay: 840000000,
    admissionDx: 830000000,
    diagnosis: 820000000,
    lab: 810000000,
    medication: 800000000,
    infusionDrug: 790000000,
    intakeOutput: 780000000,
    vitalPeriodic: 1700000000,
    vitalAperiodic: 760000000,
    apacheApsVar: 750000000,
    treatment: 740000000,
    microLab: 730000000,
    admissionDrug: 720000000,
    allergy: 710000000,
    carePlanCareProvider: 700000000,
    carePlanEol: 690000000,
    carePlanGeneral: 680000000,
    carePlanGoal: 670000000,
    carePlanInfectiousDisease: 660000000,
    customLab: 650000000,
    note: 640000000,
    nurseAssessment: 630000000,
    nurseCare: 620000000,
    nurseCharting: 610000000000,
    pastHistory: 600000000,
    physicalExam: 590000000,
    respiratoryCare: 580000000,
    respiratoryCharting: 570000000
  };
  const paper = DATASET_METHOD_PROFILES.eicu.paperParameters;
  const stays = [];
  const patientsUnique = Array.from({ length: patients }, (_, index) => ({
    index,
    uniquePid: "SYN" + String(index + 1).padStart(7, "0"),
    gender: (() => { const value = random.next(); return value < paper.genderMaleShare ? "Male" : value < paper.genderMaleShare + paper.genderFemaleShare ? "Female" : "Other"; })(),
    ageNumber: Math.round(clamp(random.normal(paper.ageMeanYears, paper.ageStandardDeviationYears), 18, 110)),
    ethnicity: "Synthetic distribution — not a population estimate"
  }));
  for (const person of patientsUnique) {
    const visitCount = 1 + (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.repeatPatientReadmissionProbability) ? 1 : 0);
    let lastHospitalDischarge = null;
    for (let visit = 0; visit < visitCount; visit += 1) {
      const unit = random.pick(network.units);
      const unitDurationDays = clamp(
        Math.exp(random.normal(paper.icuLosLogMean, paper.icuLosLogStandardDeviation)),
        0.25,
        12
      );
      const unitDischargeOffset = Math.max(periodicIntervalMinutes, Math.round(unitDurationDays * 24 * 60));
      const firstAdmissionWindowDays = 365;
      const unitAdmitDate = visit === 0
        ? plusMinutes(baseDate, random.int(0, firstAdmissionWindowDays * 24 * 60))
        : plusMinutes(lastHospitalDischarge, random.int(30 * 24 * 60, 90 * 24 * 60));
      const hospitalAdmitOffset = -random.int(60, 48 * 60);
      const patientUnitStayID = ++ids.patientUnitStay;
      const patientHealthSystemStayID = ++ids.patientHealthSystemStay;
      const hospitalID = unit.hospitalID;
      const assignedUnit = unit;
      const interfaceFlags = interfaceByHospital.get(hospitalID);
      const hospitalAdmitDate = plusMinutes(unitAdmitDate, hospitalAdmitOffset);
      const syntheticExpired = random.bool(paper.observedHospitalMortalityShare);
      const hospitalDischargeOffset = syntheticExpired
        ? unitDischargeOffset
        : unitDischargeOffset + random.int(60, 24 * 60);
      const hospitalDischargeDate = plusMinutes(unitAdmitDate, hospitalDischargeOffset);
      const severity = random.next();
      const ventilated = random.bool(DATASET_METHOD_PROFILES.eicu.ventilationProbability);
      const intubated = ventilated && random.bool(DATASET_METHOD_PROFILES.eicu.intubationConditionalOnVentilation);
      const dialysis = random.bool(DATASET_METHOD_PROFILES.eicu.dialysisProbability);
      const admissionDiagnosis = random.pick(SYNTHETIC_DIAGNOSES);
      const stay = {
        patientUnitStayID,
        patientHealthSystemStayID,
        hospitalID,
        wardID: assignedUnit.wardID,
        unitAdmitDate,
        unitDischargeOffset,
        uniquePid: person.uniquePid,
        severity,
        ventilated,
        intubated,
        dialysis
      };
      stays.push(stay);
      addTableRow(tables, "patient", {
        patientUnitStayID,
        patientHealthSystemStayID,
        gender: person.gender,
        age: person.ageNumber > 89 ? ">89" : String(person.ageNumber),
        ethnicity: person.ethnicity,
        hospitalID,
        wardID: assignedUnit.wardID,
        apacheAdmissionDx: "SYNTHETIC:" + admissionDiagnosis.code,
        admissionHeight: round(random.normal(170, 10), 2),
        hospitalAdmitTime24: clockTime(hospitalAdmitDate),
        hospitalAdmitOffset: hospitalAdmitOffset,
        hospitalAdmitSource: random.pick(["Emergency Department", "Floor", "Other ICU", "Direct Admit"]),
        hospitalDischargeYear: hospitalDischargeDate.getUTCFullYear(),
        hospitalDischargeTime24: clockTime(hospitalDischargeDate),
        hospitalDischargeOffset,
        hospitalDischargeLocation: syntheticExpired ? "Expired" : random.pick(["Home", "Skilled Nursing Facility", "Other Hospital"]),
        hospitalDischargeStatus: syntheticExpired ? "Expired" : "Alive",
        unitType: assignedUnit.unitType,
        unitAdmitTime24: clockTime(unitAdmitDate),
        unitAdmitSource: random.pick(["Emergency Department", "Floor", "Operating Room", "Other ICU"]),
        unitVisitNumber: 1,
        unitStayType: visit === 0 ? "admit" : "readmit",
        admissionWeight: round(random.normal(78, 15), 2),
        dischargeWeight: round(random.normal(79, 15), 2),
        unitDischargeTime24: eicuClockAt(unitAdmitDate, unitDischargeOffset),
        unitDischargeOffset,
        unitDischargeLocation: syntheticExpired ? "Expired" : random.pick(["Floor", "Step-Down Unit", "Other ICU", "Home"]),
        unitDischargeStatus: syntheticExpired ? "Expired" : "Alive",
        uniquePid: person.uniquePid
      });

      addTableRow(tables, "admissiondx", {
        admissionDxID: ++ids.admissionDx,
        patientUnitStayID,
        admitDxEnteredOffset: random.int(0, 60),
        admitDxPath: "synthetic|critical-care|workflow-test|" + admissionDiagnosis.code,
        admitDxName: admissionDiagnosis.name,
        admitDxText: "SYNTHETIC TEST DATA — NOT A CLINICAL DIAGNOSIS"
      });
      const diagnosisRows = random.int(1, 3);
      for (let rowIndex = 0; rowIndex < diagnosisRows; rowIndex += 1) {
        const diagnosis = random.pick(SYNTHETIC_DIAGNOSES);
        addTableRow(tables, "diagnosis", {
          diagnosisID: ++ids.diagnosis,
          patientUnitStayID,
          activeUponDischarge: random.bool(0.5) ? "True" : "False",
          diagnosisOffset: random.int(0, Math.min(1440, unitDischargeOffset)),
          diagnosisString: "synthetic|diagnosis|" + diagnosis.code + "|" + diagnosis.name,
          icd9code: "SYNTHETIC-" + diagnosis.code,
          diagnosisPriority: String(rowIndex + 1)
        });
      }

      // Admission medication history is intentionally sparse: the source describes this table as infrequently used.
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.admissionDrugRecordProbability)) {
        const admissionDrugOffset = -random.int(1, 24 * 60);
        addTableRow(tables, "admissiondrug", {
          admissionDrugID: ++ids.admissionDrug,
          patientUnitStayID,
          drugOffset: admissionDrugOffset,
          drugEnteredOffset: Math.min(0, admissionDrugOffset + random.int(0, 60)),
          drugNoteType: "SYNTHETIC_ADMISSION_HISTORY",
          specialtyType: "SYNTHETIC",
          userType: "SYNTHETIC_TEST_USER",
          rxIncluded: "False",
          writtenInEICU: "False",
          drugName: "SYNTHETIC_PRE_ICU_MEDICATION",
          drugDosage: 1,
          drugUnit: "synthetic test unit",
          drugAdmitFrequency: "SYNTHETIC_TEST_FREQUENCY",
          drugHiclSeqno: null
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.allergy)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "allergy", {
          allergyID: ++ids.allergy,
          patientUnitStayID,
          allergyOffset: offset,
          allergyEnteredOffset: Math.min(unitDischargeOffset, offset + random.int(0, 15)),
          allergyNoteType: "SYNTHETIC_TEST_NOTE",
          specialtyType: "SYNTHETIC",
          userType: "SYNTHETIC_TEST_USER",
          rxIncluded: "False",
          writtenInEICU: "True",
          drugName: "SYNTHETIC_TEST_SUBSTANCE",
          allergyType: "SYNTHETIC_TEST_CATEGORY",
          allergyName: "SYNTHETIC_TEST_ALLERGY",
          drugHiclSeqno: null
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.carePlanCareProvider)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "careplancareprovider", {
          cplCareProvderID: ++ids.carePlanCareProvider,
          patientUnitStayID,
          careProviderSaveOffset: offset,
          providerType: "SYNTHETIC_TEST_PROVIDER",
          specialty: "SYNTHETIC",
          interventionCategory: "SYNTHETIC_TEST_CATEGORY",
          managingPhysician: "SYNTHETIC",
          activeUponDischarge: "False"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.carePlanEol)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "careplaneol", {
          cplEolID: ++ids.carePlanEol,
          patientUnitStayID,
          cplEolSaveOffset: offset,
          cplEolDiscussionOffset: Math.min(unitDischargeOffset, offset + random.int(0, 60)),
          activeUponDischarge: "False"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.carePlanGeneral)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "careplangeneral", {
          cplGeneralID: ++ids.carePlanGeneral,
          patientUnitStayID,
          activeUponDischarge: "False",
          cplItemOffset: offset,
          cplGroup: "SYNTHETIC_TEST_CARE_PLAN",
          cplItemValue: "SYNTHETIC_TEST_VALUE"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.carePlanGoal)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "careplangoal", {
          cplGoalID: ++ids.carePlanGoal,
          patientUnitStayID,
          cplGoalOffset: offset,
          cplGoalCategory: "SYNTHETIC_TEST_GOAL",
          cplGoalValue: "SYNTHETIC_TEST_VALUE",
          cplGoalStatus: "SYNTHETIC_TEST_STATUS",
          activeUponDischarge: "False"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.carePlanInfectiousDisease)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "careplaninfectiousdisease", {
          cplInfectID: ++ids.carePlanInfectiousDisease,
          patientUnitStayID,
          activeUponDischarge: "False",
          cplInfectDiseaseOffset: offset,
          infectDiseaseSite: "SYNTHETIC_TEST_SITE",
          infectDiseaseAssessment: "SYNTHETIC_TEST_ASSESSMENT",
          responseToTherapy: "NOT_ASSESSED",
          treatment: "SYNTHETIC_TEST_ONLY"
        });
      }
      if (interfaceFlags.lab && random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.customLabConditionalOnLabInterface)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "customlab", {
          customLabID: ++ids.customLab,
          patientUnitStayID,
          labOtherOffset: offset,
          labOtherTypeID: 999,
          labOtherName: "SYNTHETIC_CUSTOM_LAB",
          labOtherResult: String(round(random.normal(10, 2), 2)),
          labOtherValueText: "SYNTHETIC_TEST_RESULT"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.note)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "note", {
          noteID: ++ids.note,
          patientUnitStayID,
          noteOffset: offset,
          noteEnteredOffset: Math.min(unitDischargeOffset, offset + random.int(0, 20)),
          noteType: "SYNTHETIC_TEST_NOTE",
          notePath: "synthetic|critical-care|test",
          noteValue: "SYNTHETIC",
          noteText: "SYNTHETIC TEST NOTE — NO PATIENT INFORMATION OR CLINICAL ADVICE"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.nurseAssessment)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "nurseassessment", {
          nurseAssessID: ++ids.nurseAssessment,
          patientUnitStayID,
          nurseAssessOffset: offset,
          nurseAssessEntryOffset: Math.min(unitDischargeOffset, offset + random.int(0, 10)),
          cellAttributePath: "synthetic|nursing-assessment",
          cellLabel: "Synthetic test assessment",
          cellAttribute: "syntheticTestField",
          cellAttributeValue: "SYNTHETIC_TEST_VALUE"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.nurseCare)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "nursecare", {
          nurseCareID: ++ids.nurseCare,
          patientUnitStayID,
          cellLabel: "Synthetic test nursing care",
          nurseCareOffset: offset,
          nurseCareEntryOffset: Math.min(unitDischargeOffset, offset + random.int(0, 10)),
          cellAttributePath: "synthetic|nursing-care",
          cellAttribute: "syntheticTestField",
          cellAttributeValue: "SYNTHETIC_TEST_VALUE"
        });
      }
      const nursingChartRows = random.int(1, 3);
      for (let chartIndex = 0; chartIndex < nursingChartRows; chartIndex += 1) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "nursecharting", {
          nursingChartID: ++ids.nurseCharting,
          patientUnitStayID,
          nursingChartOffset: offset,
          nursingChartEntryOffset: Math.min(unitDischargeOffset, offset + random.int(0, 10)),
          nursingChartCellTypeCat: "SYNTHETIC_TEST_CATEGORY",
          nursingChartCellTypeValLabel: "Synthetic test observation",
          nursingChartCellTypeValName: "Synthetic test value",
          nursingChartValue: "SYNTHETIC_TEST_VALUE"
        });
      }
      if (random.bool(0.5)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "pasthistory", {
          pastHistoryID: ++ids.pastHistory,
          patientUnitStayID,
          pastHistoryOffset: offset,
          pastHistoryEnteredOffset: Math.min(unitDischargeOffset, offset + random.int(0, 15)),
          pastHistoryNoteType: "SYNTHETIC_TEST_HISTORY",
          pastHistoryPath: "synthetic|past-history",
          pastHistoryValue: "SYNTHETIC",
          pastHistoryValueText: "SYNTHETIC TEST HISTORY"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.physicalExam)) {
        const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
        addTableRow(tables, "physicalexam", {
          physicalExamID: ++ids.physicalExam,
          patientUnitStayID,
          physicalExamOffset: offset,
          physicalExamPath: "synthetic|physical-exam",
          physicalExamValue: "SYNTHETIC_TEST_VALUE",
          physicalExamText: "SYNTHETIC TEST EXAMINATION"
        });
      }

      addTableRow(tables, "apacheapsvar", {
        apacheApsVarID: ++ids.apacheApsVar,
        patientUnitStayID,
        intubated: intubated ? 1 : 0,
        vent: ventilated ? 1 : 0,
        dialysis: dialysis ? 1 : 0,
        eyes: random.int(2, 4),
        motor: random.int(4, 6),
        verbal: random.int(1, 5),
        meds: random.int(0, 1),
        urine: round(random.normal(60 - severity * 20, 15), 2),
        wbc: round(random.normal(8.5 + severity * 2, 2), 2),
        temperature: round(random.normal(36.8 + severity * 0.5, 0.4), 2),
        respiratoryRate: round(random.normal(18 + severity * 8, 3), 2),
        sodium: round(random.normal(140, 3), 2),
        heartRate: Math.round(random.normal(82 + severity * 25, 8)),
        meanbp: Math.round(random.normal(92 - severity * 20, 8)),
        ph: round(random.normal(7.4 - severity * 0.08, 0.04), 3),
        hematocrit: round(random.normal(36, 4), 2),
        creatinine: round(random.normal(1 + severity * 0.8, 0.35), 2),
        albumin: round(random.normal(3.5 - severity * 0.5, 0.3), 2),
        pao2: round(random.normal(90 - severity * 20, 12), 2),
        pco2: round(random.normal(40 + severity * 5, 5), 2),
        bun: round(random.normal(18 + severity * 10, 6), 2),
        glucose: round(random.normal(110 + severity * 20, 15), 2),
        bilirubin: round(random.normal(0.8 + severity * 0.4, 0.3), 2),
        fio2: round(clamp(random.normal(0.28 + severity * 0.25, 0.08), 0.21, 1), 2)
      });

      if (interfaceFlags.lab) {
        const labCount = random.int(3, 7);
        for (let labIndex = 0; labIndex < labCount; labIndex += 1) {
          const lab = random.pick(LABS);
          const offset = random.int(0, Math.max(1, unitDischargeOffset - 1));
          const result = round(random.normal(lab.baseline + severity * lab.spread * 0.2, lab.spread), 2);
          addTableRow(tables, "lab", {
            labID: ++ids.lab,
            patientUnitStayID,
            labResultOffset: offset,
            labTypeID: 901 + LABS.indexOf(lab),
            labName: lab.label,
            labResult: result,
            labResultText: String(result),
            labMeasureNameSystem: "SYNTHETIC_TEST_SYSTEM",
            labMeasureNameInterface: "SYNTHETIC_TEST_INTERFACE",
            labResultRevisedOffset: Math.min(unitDischargeOffset, offset + random.int(0, 30))
          });
        }
      }

      if (interfaceFlags.medication) {
        const medicationCount = random.int(1, 3);
        for (let medicationIndex = 0; medicationIndex < medicationCount; medicationIndex += 1) {
          const orderOffset = random.int(0, Math.max(1, unitDischargeOffset - 90));
          const startOffset = orderOffset + random.int(0, 30);
          const stopOffset = Math.min(unitDischargeOffset, startOffset + random.int(60, 12 * 60));
          addTableRow(tables, "medication", {
            medicationID: ++ids.medication,
            patientUnitStayID,
            drugOrderOffset: orderOffset,
            drugStartOffset: startOffset,
            drugIVAdmixture: random.bool(0.4) ? "Yes" : "No",
            drugOrderCancelled: random.bool(0.04) ? "Yes" : "No",
            drugName: random.pick(["SYNTHETIC_TEST_DRUG_A", "SYNTHETIC_TEST_DRUG_B", "SYNTHETIC_TEST_DRUG_C"]),
            drugHiclSeqno: null,
            dosage: "1 synthetic test unit",
            routeAdmin: random.pick(["IV", "PO", "Subcutaneous"]),
            frequency: random.pick(["Every 6 hour(s)", "Once", "Continuous"]),
            loadingDose: "0 synthetic units",
            PRN: random.bool(0.2) ? "Yes" : "No",
            drugStopOffset: stopOffset,
            GTC: null
          });
        }
        if (random.bool(0.1 + severity * 0.15)) {
          addTableRow(tables, "infusiondrug", {
            infusionDrugID: ++ids.infusionDrug,
            patientUnitStayID,
            infusionOffset: random.int(0, Math.max(1, unitDischargeOffset - 1)),
            drugName: "SYNTHETIC_TEST_CONTINUOUS_INFUSION",
            drugRate: "0.05 synthetic units/kg/min",
            infusionRate: "5 synthetic units/hour",
            drugAmount: "50 synthetic units",
            volumeOfFluid: "100 synthetic mL",
            patientWeight: String(round(random.normal(78, 15), 2))
          });
        }
      }

      if (interfaceFlags.intakeOutput) {
        for (let offset = 360; offset < unitDischargeOffset; offset += 360) {
          const intake = round(random.int(50, 600), 2);
          const output = round(random.int(30, 450), 2);
          addTableRow(tables, "intakeoutput", {
            intakeOutputID: ++ids.intakeOutput,
            patientUnitStayID,
            intakeOutputOffset: offset,
            intakeTotal: intake,
            outputTotal: output,
            dialysisTotal: dialysis ? round(random.int(0, 200), 2) : 0,
            netTotal: round(intake - output, 2),
            intakeOutputEntryOffset: Math.min(unitDischargeOffset, offset + random.int(0, 10)),
            cellPath: "synthetic|fluid-balance",
            cellLabel: "Synthetic 6-hour fluid balance",
            cellValueNumeric: round(intake - output, 2),
            cellValueText: "SYNTHETIC TEST DATA"
          });
        }
      }

      if (interfaceFlags.vitalPeriodic) {
        generateEicuVitals(random, stay, severity, periodicIntervalMinutes, tables, ids);
      }
      for (let offset = random.int(0, 120); offset < unitDischargeOffset; offset += 240) {
        addTableRow(tables, "vitalaperiodic", {
          vitalAperiodicID: ++ids.vitalAperiodic,
          patientUnitStayID,
          observationOffset: offset,
          noninvasiveSystolic: Math.round(random.normal(120 - severity * 20, 10)),
          noninvasiveDiastolic: Math.round(random.normal(72 - severity * 10, 6)),
          noninvasiveMean: Math.round(random.normal(90 - severity * 16, 8)),
          paop: random.bool(0.08) ? round(random.normal(12, 3), 2) : null,
          cardiacOutput: random.bool(0.08) ? round(random.normal(5, 1), 2) : null,
          cardiacInput: random.bool(0.08) ? round(random.normal(2.8, 0.5), 2) : null,
          svr: random.bool(0.08) ? round(random.normal(1100, 150), 2) : null,
          svri: random.bool(0.08) ? round(random.normal(2000, 300), 2) : null,
          pvr: random.bool(0.08) ? round(random.normal(150, 30), 2) : null,
          pvri: random.bool(0.08) ? round(random.normal(200, 40), 2) : null
        });
      }

      if (ventilated) {
        const ventStartOffset = random.int(0, Math.max(0, unitDischargeOffset - 60));
        const ventEndOffset = Math.min(unitDischargeOffset, ventStartOffset + random.int(60, 12 * 60));
        addTableRow(tables, "treatment", {
          treatmentID: ++ids.treatment,
          patientUnitStayID,
          treatmentOffset: ventStartOffset,
          treatmentString: "SYNTHETIC_TEST_MECHANICAL_VENTILATION",
          activeUponDischarge: random.bool(0.1) ? "True" : "False"
        });
        addTableRow(tables, "respiratorycare", {
          respCareID: ++ids.respiratoryCare,
          patientUnitStayID,
          respCareStatusOffset: ventStartOffset,
          currentHistorySeqNum: 1,
          airwayType: "SYNTHETIC_ORAL_ETT",
          airwaySize: "7.5",
          airwayPosition: "SYNTHETIC_TEST_POSITION",
          cuffPressure: 22,
          ventStartOffset,
          ventEndOffset,
          priorVentStartOffset: null,
          priorVentEndOffset: null,
          apneaParams: "SYNTHETIC_TEST_SETTINGS",
          lowExhMVLimit: 5,
          hiExhMVLimit: 18,
          lowExhTVLimit: 300,
          hiPeakPresLimit: 35,
          lowPeakPresLimit: 5,
          hiRespRateLimit: 35,
          lowRespRateLimit: 8,
          sighPresLimit: 0,
          lowIronOxLimit: 21,
          highIronOxLimit: 100,
          meanAirwayPresLimit: 25,
          peepLimit: 12,
          cpapLimit: 12,
          setApneaInterval: "SYNTHETIC",
          setApneaTV: "SYNTHETIC",
          setApneaIPPEEPHigh: "SYNTHETIC",
          setApneaRR: "SYNTHETIC",
          setApneaPeakFlow: "SYNTHETIC",
          setApneaInspTime: "SYNTHETIC",
          setApneaIE: "SYNTHETIC",
          setApneaFIO2: "SYNTHETIC"
        });
        const respiratoryRows = random.int(1, 4);
        for (let respiratoryIndex = 0; respiratoryIndex < respiratoryRows; respiratoryIndex += 1) {
          const offset = random.int(ventStartOffset, Math.max(ventStartOffset, ventEndOffset));
          addTableRow(tables, "respiratorycharting", {
            respChartID: ++ids.respiratoryCharting,
            patientUnitStayID,
            respChartOffset: offset,
            respChartEntryOffset: Math.min(unitDischargeOffset, offset + random.int(0, 10)),
            respChartTypeCat: "SYNTHETIC_TEST_VENTILATOR_SETTING",
            respChartValueLabel: "Synthetic test respiratory value",
            respChartValue: "SYNTHETIC_TEST_VALUE"
          });
        }
      }
      if (dialysis) {
        addTableRow(tables, "treatment", {
          treatmentID: ++ids.treatment,
          patientUnitStayID,
          treatmentOffset: random.int(0, Math.max(1, unitDischargeOffset - 1)),
          treatmentString: "SYNTHETIC_TEST_RENAL_REPLACEMENT",
          activeUponDischarge: "False"
        });
      }
      if (random.bool(DATASET_METHOD_PROFILES.eicu.engineeringAssumptions.eventGenerationProbabilities.microLab)) {
        addTableRow(tables, "microlab", {
          microLabID: ++ids.microLab,
          patientUnitStayID,
          cultureTakenOffset: random.int(0, Math.max(1, unitDischargeOffset - 1)),
          cultureSite: "Synthetic test specimen site",
          organism: "SYNTHETIC_TEST_ORGANISM",
          antibiotic: "SYNTHETIC_TEST_ANTIMICROBIAL",
          sensitivityLevel: random.pick(["SYNTHETIC_SENSITIVE", "SYNTHETIC_INTERMEDIATE", "SYNTHETIC_RESISTANT"])
        });
      }
      lastHospitalDischarge = hospitalDischargeDate;
      if (syntheticExpired) break;
    }
  }

  const dataset = {
    profile: "eicu_crd_2_0_synthetic",
    seed,
    uniquePatientsRequested: patients,
    generated: {
      uniquePatients: patientsUnique.length,
      patientUnitStays: stays.length,
      hospitals: network.hospitals.length,
      units: network.units.length,
      unitHospitalAssignments: network.units.map(unit => ({ wardID: unit.wardID, hospitalID: unit.hospitalID, unitType: unit.unitType })),
      interfaceAvailability: network.interfaces
    },
    assumptions: {
      interfaceCoverage,
      intervalMinutes: periodicIntervalMinutes,
      unitTransferProbability,
      ...DATASET_METHOD_PROFILES.eicu.engineeringAssumptions
    },
    tables
  };
  const transferExpansion = expandSyntheticEicuUnitTransfers(dataset, {
    probability: unitTransferProbability,
    seed: seed ^ 0x5452414e
  });
  const expandedDataset = transferExpansion.dataset;
  expandedDataset.generated.unitTransfers = transferExpansion.summary;
  expandedDataset.generated.patientUnitStays = expandedDataset.tables.patient.rows.length;
  validateEicuSyntheticDataset(expandedDataset);
  return expandedDataset;
}

export function validateMimicSyntheticDataset(dataset) {
  const hosp = dataset.tables.hosp;
  const icu = dataset.tables.icu;
  const ed = dataset.tables.ed;
  const subjects = new Set(hosp.patients.rows.map(row => row.subject_id));
  const admissions = new Map(hosp.admissions.rows.map(row => [row.hadm_id, row]));
  const stays = new Map(icu.icustays.rows.map(row => [row.stay_id, row]));
  const icuItems = new Set(icu.d_items.rows.map(row => row.itemid));
  const labItems = new Set(hosp.d_labitems.rows.map(row => row.itemid));
  const errors = [];
  if (subjects.size !== hosp.patients.rows.length) errors.push("duplicate_subject_id");
  if (admissions.size !== hosp.admissions.rows.length) errors.push("duplicate_hadm_id");
  for (const row of hosp.admissions.rows) {
    if (!subjects.has(row.subject_id)) errors.push("admission_subject_fk");
    if (row.dischtime <= row.admittime) errors.push("admission_time_order");
  }

  const transferIds = new Set();
  for (const row of hosp.transfers.rows) {
    if (!subjects.has(row.subject_id)) errors.push("transfer_subject_fk");
    if (row.hadm_id !== null && (!admissions.has(row.hadm_id) || admissions.get(row.hadm_id).subject_id !== row.subject_id)) errors.push("transfer_admission_fk");
    if (row.hadm_id === null && row.eventtype !== "ed") errors.push("orphan_transfer_must_be_ed");
    if (transferIds.has(row.transfer_id)) errors.push("duplicate_transfer_id");
    transferIds.add(row.transfer_id);
    if (row.outtime < row.intime) errors.push("transfer_time_order");
  }

  for (const row of icu.icustays.rows) {
    const admission = admissions.get(row.hadm_id);
    if (!admission || admission.subject_id !== row.subject_id) errors.push("icustay_admission_fk");
    if (row.outtime <= row.intime || row.los <= 0) errors.push("icustay_time_order");
    const transfer = hosp.transfers.rows.find(item => item.transfer_id === row.stay_id);
    if (!transfer || transfer.subject_id !== row.subject_id || transfer.hadm_id !== row.hadm_id || !transfer.careunit.includes("Intensive Care")) errors.push("icustay_transfer_origin");
  }

  const edStays = new Map(ed.edstays.rows.map(row => [row.stay_id, row]));
  if (edStays.size !== ed.edstays.rows.length) errors.push("duplicate_ed_stay_id");
  for (const row of ed.edstays.rows) {
    if (!subjects.has(row.subject_id)) errors.push("edstay_subject_fk");
    if (row.hadm_id !== null && (!admissions.has(row.hadm_id) || admissions.get(row.hadm_id).subject_id !== row.subject_id)) errors.push("edstay_admission_fk");
    if (row.outtime <= row.intime) errors.push("edstay_time_order");
    const transfer = hosp.transfers.rows.find(item => item.transfer_id === row.stay_id);
    if (!transfer || transfer.eventtype !== "ed" || transfer.subject_id !== row.subject_id || transfer.hadm_id !== row.hadm_id) errors.push("edstay_transfer_link");
  }
  for (const tableName of ["triage", "vitalsign", "diagnosis"]) {
    for (const row of ed[tableName].rows) {
      const stay = edStays.get(row.stay_id);
      if (!stay || stay.subject_id !== row.subject_id) errors.push(tableName + "_edstay_fk");
      if (tableName === "triage" && row.acuity !== null && (row.acuity < 1 || row.acuity > 5)) errors.push("triage_esi_bounds");
      if (tableName === "vitalsign" && stay && (row.charttime < stay.intime || row.charttime > stay.outtime)) errors.push("ed_vitalsign_time_bounds");
    }
  }

  for (const tableName of ["chartevents", "inputevents", "outputevents", "procedureevents"]) {
    for (const row of icu[tableName].rows) {
      if (!stays.has(row.stay_id) || !icuItems.has(row.itemid)) errors.push(tableName + "_fk");
      const stay = stays.get(row.stay_id);
      if (stay && (stay.subject_id !== row.subject_id || stay.hadm_id !== row.hadm_id)) errors.push(tableName + "_stay_scope");
      if (tableName === "chartevents" && stay && (row.charttime < stay.intime || row.charttime > stay.outtime || row.storetime < row.charttime)) errors.push("chartevents_time_bounds");
      if (tableName === "inputevents" && stay && (row.starttime < stay.intime || row.endtime > stay.outtime || row.endtime < row.starttime || row.storetime < row.starttime)) errors.push("inputevents_time_bounds");
      if (tableName === "outputevents" && stay && (row.charttime < stay.intime || row.charttime > stay.outtime || row.storetime < row.charttime)) errors.push("outputevents_time_bounds");
      if (tableName === "procedureevents" && stay && (row.starttime < stay.intime || row.endtime > stay.outtime || row.endtime < row.starttime)) errors.push("procedureevents_time_bounds");
    }
  }

  for (const row of hosp.labevents.rows) {
    if (!subjects.has(row.subject_id) || !labItems.has(row.itemid)) errors.push("labevents_fk");
    if (row.hadm_id !== null && (!admissions.has(row.hadm_id) || admissions.get(row.hadm_id).subject_id !== row.subject_id)) errors.push("labevents_hadm_fk");
  }
  for (const row of hosp.diagnoses_icd.rows) {
    if (!admissions.has(row.hadm_id) || admissions.get(row.hadm_id).subject_id !== row.subject_id) errors.push("diagnosis_fk");
  }
  return { valid: errors.length === 0, errors, checked: {
    patientRows: hosp.patients.rows.length,
    admissionRows: hosp.admissions.rows.length,
    emergencyStayRows: ed.edstays.rows.length,
    emergencyOnlyPatients: ed.edstays.rows.filter(row => row.hadm_id === null).length,
    icuStayRows: icu.icustays.rows.length,
    icuEventRows: ["chartevents","inputevents","outputevents","procedureevents"].reduce((sum, name) => sum + icu[name].rows.length, 0),
    labRows: hosp.labevents.rows.length
  } };
}

export function validateEicuSyntheticDataset(dataset) {
  const tables = dataset.tables;
  const hospitalIds = new Set(tables.hospital.rows.map(row => row.hospitalID));
  const wardToHospital = new Map((dataset.generated.unitHospitalAssignments || []).map(unit => [unit.wardID, unit.hospitalID]));
  const patientByStay = new Map(tables.patient.rows.map(row => [row.patientUnitStayID, row]));
  const hospitalSystemStayRows = new Map();
  const errors = [];
  if (patientByStay.size !== tables.patient.rows.length) errors.push("duplicate_patient_unit_stay");

  const uniquePidRows = new Map();
  for (const row of tables.patient.rows) {
    const hospitalRows = hospitalSystemStayRows.get(row.patientHealthSystemStayID) || [];
    hospitalRows.push(row);
    hospitalSystemStayRows.set(row.patientHealthSystemStayID, hospitalRows);
    if (!hospitalIds.has(row.hospitalID)) errors.push("patient_hospital_fk");
    const unitHospitalId = wardToHospital.get(row.wardID);
    if (unitHospitalId !== row.hospitalID) errors.push("patient_ward_hospital_scope");
    if (row.unitDischargeOffset <= 0 || row.hospitalAdmitOffset >= 0) errors.push("patient_offset_bounds");
    if (row.hospitalDischargeOffset < row.unitDischargeOffset) errors.push("hospital_after_unit_discharge");
    if (row.hospitalDischargeYear < 2014 || row.hospitalDischargeYear > 2015) errors.push("patient_date_outside_eicu_period");
    const hospitalExpired = row.hospitalDischargeStatus === "Expired";
    const unitExpired = row.unitDischargeStatus === "Expired";
    if (unitExpired && (!hospitalExpired || row.hospitalDischargeOffset !== row.unitDischargeOffset)) errors.push("death_discharge_time_semantics");
    if (!unitExpired && row.hospitalDischargeOffset <= row.unitDischargeOffset) errors.push("alive_discharge_time_semantics");
    if (!/^SYN\d{7}$/.test(row.uniquePid)) errors.push("synthetic_unique_pid_width");
    const rowsForPerson = uniquePidRows.get(row.uniquePid) || [];
    rowsForPerson.push(row);
    uniquePidRows.set(row.uniquePid, rowsForPerson);
  }
  // A hospital-system stay may contain multiple unit stays. Each unit has
  // its own offset origin, while hospital-level offsets preserve one common
  // hospital admission/discharge interval across all rows in the group.
  for (const [healthSystemStayID, rows] of hospitalSystemStayRows) {
    if (rows.length < 2) {
      if (rows[0]?.unitVisitNumber !== 1) errors.push("unit_visit_number_sequence");
      continue;
    }
    const ordered = [...rows].sort((left, right) => right.hospitalAdmitOffset - left.hospitalAdmitOffset);
    const first = ordered[0];
    const hospitalLength = first.hospitalDischargeOffset - first.hospitalAdmitOffset;
    for (let index = 0; index < ordered.length; index += 1) {
      const row = ordered[index];
      if (row.uniquePid !== first.uniquePid || row.hospitalID !== first.hospitalID) errors.push("healthsystem_stay_identity_scope");
      if (row.hospitalDischargeStatus !== first.hospitalDischargeStatus || row.hospitalDischargeOffset - row.hospitalAdmitOffset !== hospitalLength) errors.push("healthsystem_hospital_timeline_consistency");
      if (row.unitVisitNumber !== index + 1) errors.push("unit_visit_number_sequence");
      if (index === 0) {
        if (!["admit", "readmit"].includes(row.unitStayType)) errors.push("healthsystem_first_unit_stay_type");
        continue;
      }
      if (row.unitStayType !== "transfer") errors.push("healthsystem_subsequent_unit_stay_type");
      const previous = ordered[index - 1];
      const previousUnitDischarge = -previous.hospitalAdmitOffset + previous.unitDischargeOffset;
      const nextUnitAdmission = -row.hospitalAdmitOffset;
      if (nextUnitAdmission < previousUnitDischarge) errors.push("healthsystem_unit_transfer_overlap");
    }
    if (new Set(ordered.map(row => row.patientUnitStayID)).size !== ordered.length) errors.push("healthsystem_duplicate_unit_stay");
  }

  for (const rows of uniquePidRows.values()) {
    const episodeStarts = rows.filter(row => row.unitVisitNumber === 1);
    if (episodeStarts.length > 1) {
      const episodeTypes = new Set(episodeStarts.map(row => row.unitStayType));
      if (!episodeTypes.has("admit") || !episodeTypes.has("readmit")) errors.push("repeat_patient_readmission_type");
      if (new Set(episodeStarts.map(row => row.patientHealthSystemStayID)).size !== episodeStarts.length) errors.push("repeat_patient_healthsystem_stay_reuse");
    }
  }

  const childTables = ["admissiondx","diagnosis","lab","medication","infusiondrug","intakeoutput","vitalperiodic","vitalaperiodic","apacheapsvar","treatment","microlab","admissiondrug","allergy","careplancareprovider","careplaneol","careplangeneral","careplangoal","careplaninfectiousdisease","customlab","note","nurseassessment","nursecare","nursecharting","pasthistory","physicalexam","respiratorycare","respiratorycharting"];
  for (const name of childTables) {
    for (const row of tables[name].rows) {
      const patient = patientByStay.get(row.patientUnitStayID);
      if (!patient) errors.push(name + "_patient_fk");
      if (name !== "apacheapsvar" && row.patientUnitStayID === undefined) errors.push(name + "_missing_stay_id");
      const offsetField = {
        admissiondx: "admitDxEnteredOffset",
        diagnosis: "diagnosisOffset",
        lab: "labResultOffset",
        medication: "drugOrderOffset",
        infusiondrug: "infusionOffset",
        intakeoutput: "intakeOutputOffset",
        vitalperiodic: "observationOffset",
        vitalaperiodic: "observationOffset",
        treatment: "treatmentOffset",
        microlab: "cultureTakenOffset",
        allergy: "allergyOffset",
        careplancareprovider: "careProviderSaveOffset",
        careplaneol: "cplEolSaveOffset",
        careplangeneral: "cplItemOffset",
        careplangoal: "cplGoalOffset",
        careplaninfectiousdisease: "cplInfectDiseaseOffset",
        customlab: "labOtherOffset",
        note: "noteOffset",
        nurseassessment: "nurseAssessOffset",
        nursecare: "nurseCareOffset",
        nursecharting: "nursingChartOffset",
        pasthistory: "pastHistoryOffset",
        physicalexam: "physicalExamOffset",
        respiratorycare: "respCareStatusOffset",
        respiratorycharting: "respChartOffset"
      }[name];
      if (offsetField && patient && (row[offsetField] < 0 || row[offsetField] > patient.unitDischargeOffset)) errors.push(name + "_offset_bounds");
    }
  }

  const interfaceByHospital = new Map(dataset.generated.interfaceAvailability.map(item => [item.hospitalID, item]));
  const stayIdsByTable = {};
  for (const name of ["lab", "vitalperiodic", "medication", "infusiondrug", "intakeoutput"]) {
    stayIdsByTable[name] = new Set(tables[name].rows.map(row => row.patientUnitStayID));
  }
  for (const row of tables.patient.rows) {
    const interfaceFlags = interfaceByHospital.get(row.hospitalID);
    if (!interfaceFlags) errors.push("patient_hospital_interface_missing");
    if (!interfaceFlags?.lab && stayIdsByTable.lab.has(row.patientUnitStayID)) errors.push("lab_row_without_interface");
    if (!interfaceFlags?.vitalPeriodic && stayIdsByTable.vitalperiodic.has(row.patientUnitStayID)) errors.push("periodic_vital_without_interface");
    if (!interfaceFlags?.medication && (stayIdsByTable.medication.has(row.patientUnitStayID) || stayIdsByTable.infusiondrug.has(row.patientUnitStayID))) errors.push("medication_row_without_interface");
    if (!interfaceFlags?.intakeOutput && stayIdsByTable.intakeoutput.has(row.patientUnitStayID)) errors.push("intake_output_without_interface");
  }

  const offsetsByStay = new Map();
  for (const row of tables.vitalperiodic.rows) {
    const values = offsetsByStay.get(row.patientUnitStayID) || [];
    values.push(row.observationOffset);
    offsetsByStay.set(row.patientUnitStayID, values);
    if (row.saO2 !== null && (row.saO2 < 70 || row.saO2 > 100)) errors.push("periodic_spo2_range");
    if (row.heartRate !== null && (row.heartRate < 0 || row.heartRate > 250)) errors.push("periodic_heart_rate_range");
  }
  for (const offsets of offsetsByStay.values()) {
    for (let index = 1; index < offsets.length; index += 1) {
      if (offsets[index] - offsets[index - 1] !== dataset.assumptions.intervalMinutes) errors.push("vital_periodic_interval");
    }
  }
  for (const row of tables.admissiondrug.rows) {
    if (row.drugOffset > 0 || row.drugEnteredOffset > 0 || row.drugOffset < -7 * 24 * 60) errors.push("admissiondrug_pre_icu_offset_bounds");
  }
  for (const row of tables.nurseassessment.rows) {
    if (row.nurseAssessEntryOffset < row.nurseAssessOffset) errors.push("nurseassessment_entry_order");
  }
  for (const row of tables.nursecare.rows) {
    if (row.nurseCareEntryOffset < row.nurseCareOffset) errors.push("nursecare_entry_order");
  }
  for (const row of tables.nursecharting.rows) {
    if (row.nursingChartEntryOffset < row.nursingChartOffset) errors.push("nursecharting_entry_order");
  }
  for (const row of tables.note.rows) {
    if (row.noteEnteredOffset < row.noteOffset) errors.push("note_entry_order");
  }
  for (const row of tables.respiratorycare.rows) {
    if (row.ventStartOffset < 0 || row.ventEndOffset > patientByStay.get(row.patientUnitStayID).unitDischargeOffset || row.ventEndOffset < row.ventStartOffset) errors.push("respiratorycare_time_bounds");
  }
  for (const row of tables.respiratorycharting.rows) {
    if (row.respChartEntryOffset < row.respChartOffset) errors.push("respiratorycharting_entry_order");
  }
  for (const row of tables.medication.rows) {
    if (row.drugOrderOffset > row.drugStartOffset || row.drugStartOffset > row.drugStopOffset) errors.push("medication_offset_order");
  }

  return { valid: errors.length === 0, errors, checked: {
    uniquePatientsRequested: dataset.uniquePatientsRequested,
    patientUnitStayRows: tables.patient.rows.length,
    hospitalRows: tables.hospital.rows.length,
    unitRows: dataset.generated.units,
    periodicVitalRows: tables.vitalperiodic.rows.length,
    labRows: tables.lab.rows.length
  } };
}

function csvCell(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function csvText(columns, rows) {
  const lines = [columns.map(csvCell).join(",")];
  for (const row of rows) lines.push(columns.map(column => csvCell(row[column])).join(","));
  return lines.join("\n") + "\n";
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function writeTable(root, folder, name, definition) {
  const relativePath = join(folder, name + ".csv.gz").replaceAll("\\", "/");
  const path = join(root, folder, name + ".csv.gz");
  await mkdir(dirname(path), { recursive: true });
  const compressed = gzipSync(Buffer.from(csvText(definition.columns, definition.rows), "utf8"), { level: 6, mtime: 0 });
  await writeFile(path, compressed);
  return {
    path: relativePath,
    rows: definition.rows.length,
    bytes: compressed.length,
    sha256: await sha256File(path)
  };
}

async function writeDatasetProfile(root, datasetName, modules, details) {
  const base = join(root, datasetName);
  const files = [];
  for (const [moduleName, tables] of Object.entries(modules)) {
    for (const [tableName, definition] of Object.entries(tables)) {
      files.push(await writeTable(base, moduleName, tableName, definition));
    }
  }
  const manifest = {
    schemaVersion: "medflow.synthetic-critical-care-dataset.v1",
    datasetName,
    generatedAt: new Date().toISOString(),
    classification: "SYNTHETIC_ONLY",
    containsRealPatientData: false,
    derivedFromRestrictedRows: false,
    intendedUse: ["schema-contract tests", "ETL rehearsal", "referential-integrity tests", "temporal validation", "load and failure testing"],
    prohibitedClaims: ["not source data", "not clinically representative", "not clinical validation", "not training evidence", "not a Mexican population estimate"],
    schemaTableCount: files.length,
    populatedTableCount: files.filter(file => file.rows > 0).length,
    emptyHeaderTableCount: files.filter(file => file.rows === 0).length,
    emptyHeaderTables: files.filter(file => file.rows === 0).map(file => file.path),
    schemaCoverageStatus: "ALL_INCLUDED_SOURCE_DDL_TABLES_HAVE_HEADERS_POPULATED_ROWS_ARE_SYNTHETIC_SUBSET_ONLY",
    ...details,
    files
  };
  await writeFile(join(base, "synthetic-manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return { directory: base, fileCount: files.length, totalRows: files.reduce((sum, item) => sum + item.rows, 0), files };
}

const SYNTHETIC_PACKAGE_LAYOUTS = {
  "mimic-iv-3.1-synthetic": {
    hosp: MIMIC_HOSP_COLUMNS,
    icu: MIMIC_ICU_COLUMNS,
    ed: MIMIC_ED_COLUMNS
  },
  "eicu-crd-2.0-synthetic": {
    eicu: EICU_COLUMNS
  }
};

async function inspectCsvGzip(path, expectedColumns) {
  let header = "";
  let headerComplete = false;
  let inQuotes = false;
  let quotePending = false;
  let fieldCount = 1;
  let rowCount = 0;
  let malformedRows = 0;
  let finalCharacterWasNewline = false;

  const stream = createReadStream(path).pipe(createGunzip());
  for await (const chunk of stream) {
    const text = chunk.toString("utf8");
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];

      if (quotePending) {
        if (character === '"') {
          quotePending = false;
          if (!headerComplete) header += character;
          finalCharacterWasNewline = false;
          continue;
        }
        inQuotes = false;
        quotePending = false;
      }

      if (character === '"') {
        if (inQuotes) quotePending = true;
        else inQuotes = true;
        if (!headerComplete) header += character;
        finalCharacterWasNewline = false;
        continue;
      }

      if (!inQuotes && character === ",") fieldCount += 1;

      if (!headerComplete) {
        if (character === "\n" && !inQuotes) {
          header = header.replace(/\r$/, "");
          headerComplete = true;
          fieldCount = 1;
          finalCharacterWasNewline = true;
          continue;
        }
        header += character;
        finalCharacterWasNewline = false;
        continue;
      }

      if (character === "\n" && !inQuotes) {
        rowCount += 1;
        if (fieldCount !== expectedColumns.length) malformedRows += 1;
        fieldCount = 1;
        finalCharacterWasNewline = true;
      } else {
        finalCharacterWasNewline = false;
      }
    }
  }

  if (quotePending) inQuotes = false;
  if (inQuotes) throw new Error("CSV contains an unterminated quoted field");
  if (!headerComplete) throw new Error("CSV is missing its header row");
  if (!finalCharacterWasNewline) {
    rowCount += 1;
    if (fieldCount !== expectedColumns.length) malformedRows += 1;
  }

  const actualColumns = header.split(",");
  const headerMatches = actualColumns.length === expectedColumns.length &&
    actualColumns.every((column, index) => column === expectedColumns[index]);
  return {
    headerMatches,
    expectedColumnCount: expectedColumns.length,
    actualColumnCount: actualColumns.length,
    rowCount,
    malformedRows
  };
}

export async function auditSyntheticCriticalCarePackage(outputDir) {
  const root = resolve(outputDir);
  const errors = [];
  const auditedProfiles = {};
  let fileCount = 0;
  let totalRows = 0;

  async function exists(path) {
    try {
      return await lstat(path);
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  for (const [profileName, moduleDefinitions] of Object.entries(SYNTHETIC_PACKAGE_LAYOUTS)) {
    const profileRoot = join(root, profileName);
    const profileStat = await exists(profileRoot);
    if (!profileStat) continue;
    if (profileStat.isSymbolicLink() || !profileStat.isDirectory()) {
      errors.push({ profile: profileName, code: "PROFILE_DIRECTORY_NOT_REGULAR" });
      continue;
    }

    const manifestPath = join(profileRoot, "synthetic-manifest.json");
    let manifest;
    try {
      manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    } catch (error) {
      errors.push({ profile: profileName, code: "MANIFEST_READ_FAILED", detail: error.message });
      continue;
    }

    if (manifest.schemaVersion !== "medflow.synthetic-critical-care-dataset.v1" ||
        manifest.datasetName !== profileName ||
        manifest.classification !== "SYNTHETIC_ONLY" ||
        manifest.containsRealPatientData !== false ||
        manifest.derivedFromRestrictedRows !== false) {
      errors.push({ profile: profileName, code: "MANIFEST_GOVERNANCE_FLAGS_INVALID" });
    }

    const expectedFiles = new Map();
    for (const [moduleName, tables] of Object.entries(moduleDefinitions)) {
      for (const [tableName, definition] of Object.entries(tables)) {
        expectedFiles.set(moduleName + "/" + tableName + ".csv.gz", definition);
      }
    }
    const manifestFiles = Array.isArray(manifest.files) ? manifest.files : [];
    const manifestPaths = manifestFiles
      .filter(file => file && typeof file.path === "string")
      .map(file => file.path);
    if (manifestPaths.length !== manifestFiles.length) {
      errors.push({ profile: profileName, code: "INVALID_MANIFEST_FILE_ENTRY" });
    }
    if (new Set(manifestPaths).size !== manifestPaths.length) {
      errors.push({ profile: profileName, code: "DUPLICATE_MANIFEST_PATH" });
    }
    for (const expectedPath of expectedFiles.keys()) {
      if (!manifestPaths.includes(expectedPath)) {
        errors.push({ profile: profileName, file: expectedPath, code: "EXPECTED_TABLE_MISSING_FROM_MANIFEST" });
      }
    }
    for (const entry of manifestFiles) {
      if (!entry || typeof entry.path !== "string") continue;
      const expectedColumns = expectedFiles.get(entry.path);
      if (!expectedColumns) {
        errors.push({ profile: profileName, file: entry.path, code: "UNEXPECTED_TABLE_PATH" });
        continue;
      }
      const absolutePath = resolve(profileRoot, entry.path);
      const relativePath = relative(profileRoot, absolutePath);
      if (relativePath === ".." || relativePath.startsWith(".." + sep) || absolutePath === profileRoot) {
        errors.push({ profile: profileName, file: entry.path, code: "PACKAGE_PATH_ESCAPE" });
        continue;
      }

      try {
        const fileStat = await lstat(absolutePath);
        if (fileStat.isSymbolicLink() || !fileStat.isFile()) {
          errors.push({ profile: profileName, file: entry.path, code: "PACKAGE_FILE_NOT_REGULAR" });
          continue;
        }
        if (fileStat.size !== entry.bytes) {
          errors.push({ profile: profileName, file: entry.path, code: "PACKAGE_FILE_SIZE_MISMATCH" });
        }
        const digest = await sha256File(absolutePath);
        if (digest !== entry.sha256) {
          errors.push({ profile: profileName, file: entry.path, code: "PACKAGE_FILE_SHA256_MISMATCH" });
          continue;
        }
        const csv = await inspectCsvGzip(absolutePath, expectedColumns);
        if (!csv.headerMatches) errors.push({ profile: profileName, file: entry.path, code: "CSV_HEADER_MISMATCH" });
        if (csv.rowCount !== entry.rows) errors.push({ profile: profileName, file: entry.path, code: "CSV_ROW_COUNT_MISMATCH", expected: entry.rows, actual: csv.rowCount });
        if (csv.malformedRows > 0) errors.push({ profile: profileName, file: entry.path, code: "CSV_FIELD_COUNT_MISMATCH", malformedRows: csv.malformedRows });
        fileCount += 1;
        totalRows += csv.rowCount;
      } catch (error) {
        errors.push({ profile: profileName, file: entry.path, code: "PACKAGE_FILE_AUDIT_FAILED", detail: error.message });
      }
    }
    auditedProfiles[profileName] = {
      fileCount: manifestFiles.length,
      expectedFileCount: expectedFiles.size,
      packageRows: manifestFiles.reduce((sum, file) => sum + (file && Number.isSafeInteger(file.rows) ? file.rows : 0), 0)
    };
  }

  if (Object.keys(auditedProfiles).length === 0) errors.push({ code: "NO_SYNTHETIC_PROFILE_FOUND" });
  return {
    schemaVersion: "medflow.synthetic-critical-care-package-audit.v1",
    auditedAt: new Date().toISOString(),
    outputDir: root,
    valid: errors.length === 0,
    profileCount: Object.keys(auditedProfiles).length,
    fileCount,
    totalRows,
    profiles: auditedProfiles,
    errors
  };
}

export async function generateSyntheticCriticalCare(options = {}) {
  const seed = options.seed ?? 20261225;
  const patients = options.patients ?? 500;
  const outputDir = options.outputDir ?? ".local/medflow-data-sources/synthetic-critical-care";
  const profile = options.profile ?? "both";
  const hospitalCount = options.hospitalCount ?? 208;
  const unitCount = options.unitCount ?? 335;
  const periodicIntervalMinutes = options.periodicIntervalMinutes ?? 5;
  const interfaceCoverage = options.interfaceCoverage ?? DATASET_METHOD_PROFILES.eicu.interfaceCoverage;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new TypeError("seed must be a 32-bit unsigned integer");
  if (!Number.isSafeInteger(patients) || patients < 1 || patients > 25000) throw new RangeError("patients must be between 1 and 25000");
  if (!["both", "mimic", "eicu"].includes(profile)) throw new TypeError("profile must be both, mimic or eicu");
  if (!Number.isSafeInteger(hospitalCount) || hospitalCount < 1 || hospitalCount > 208) throw new RangeError("hospitalCount must be between 1 and 208");
  if (!Number.isSafeInteger(unitCount) || unitCount < 1 || unitCount > 335) throw new RangeError("unitCount must be between 1 and 335");
  if (unitCount < hospitalCount) throw new RangeError("unitCount cannot be smaller than hospitalCount");
  if (![5, 10, 15, 30, 60].includes(periodicIntervalMinutes)) throw new RangeError("periodicIntervalMinutes must be 5, 10, 15, 30 or 60");
  for (const key of ["lab", "vitalPeriodic", "medication", "intakeOutput"]) {
    if (typeof interfaceCoverage[key] !== "number" || interfaceCoverage[key] < 0 || interfaceCoverage[key] > 1) {
      throw new TypeError("interfaceCoverage." + key + " must be between 0 and 1");
    }
  }

  await mkdir(outputDir, { recursive: true });
  const generatedProfiles = {};
  if (profile === "both" || profile === "mimic") {
    const mimic = buildMimicSyntheticDataset({ seed, patients });
    const validation = validateMimicSyntheticDataset(mimic);
    if (!validation.valid) throw new Error("MIMIC synthetic fixture validation failed: " + validation.errors.join(", "));
    const files = await writeDatasetProfile(outputDir, "mimic-iv-3.1-synthetic", mimic.tables, {
      sourceSchemaTarget: "MIMIC-IV v3.1 core hosp/icu headers plus MIMIC-IV-ED v2.2 companion module headers",
      structuralCompatibility: "ALL_CORE_MIMIC_TABLE_HEADERS_EXACT_COLUMN_NAME_PARITY; ED_COMPANION_FIELDS_FROM_V2_2_DOCUMENTATION; SELECTED_SYNTHETIC_ROWS_ONLY",
      sourceReference: DATASET_METHOD_PROFILES.mimic.referenceCohort,
      generatorParameters: { seed, patients, admissionHierarchy: DATASET_METHOD_PROFILES.mimic },
      validation
    });
    generatedProfiles.mimic = { ...files, validation };
  }
  if (profile === "both" || profile === "eicu") {
    const eicu = buildEicuSyntheticDataset({ seed, patients, hospitalCount, unitCount, periodicIntervalMinutes, interfaceCoverage });
    const validation = validateEicuSyntheticDataset(eicu);
    if (!validation.valid) throw new Error("eICU synthetic fixture validation failed: " + validation.errors.join(", "));
    const files = await writeDatasetProfile(outputDir, "eicu-crd-2.0-synthetic", { eicu: eicu.tables }, {
      sourceSchemaTarget: "eICU-CRD v2.0 complete core table-header set",
      structuralCompatibility: "ALL_31_TABLE_HEADERS_EXACT_COLUMN_NAME_PARITY; SELECTED_SYNTHETIC_ROWS_ONLY",
      sourceReference: DATASET_METHOD_PROFILES.eicu.referenceCohort,
      generatorParameters: {
        seed: seed ^ 0x45494355,
        uniquePatientsRequested: patients,
        hospitalCount,
        unitCount,
        periodicIntervalMinutes,
        interfaceCoverage,
        paperParameters: DATASET_METHOD_PROFILES.eicu.paperParameters,
        engineeringAssumptions: DATASET_METHOD_PROFILES.eicu.engineeringAssumptions
      },
      generated: eicu.generated,
      validation
    });
    generatedProfiles.eicu = { ...files, validation };
  }
  const summary = {
    schemaVersion: "medflow.synthetic-critical-care-generation-report.v1",
    generatedAt: new Date().toISOString(),
    classification: "SYNTHETIC_ONLY",
    seed,
    requestedPatients: patients,
    outputDir,
    profiles: generatedProfiles,
    useRestrictions: [
      "Do not represent generated rows as MIMIC-IV or eICU source data.",
      "Do not use generated labels or values as clinical ground truth.",
      "Do not train, evaluate or report clinical performance from these fixtures.",
      "Do not load these fixtures into the institutional clinical Core."
    ]
  };
  const packageAudit = await auditSyntheticCriticalCarePackage(outputDir);
  if (!packageAudit.valid) {
    throw new Error("Synthetic package post-write audit failed: " + JSON.stringify(packageAudit.errors));
  }
  summary.packageAudit = packageAudit;
  await writeFile(join(outputDir, "generation-report.json"), JSON.stringify(summary, null, 2) + "\n", "utf8");
  return summary;
}

export function buildMimicSyntheticForTests(options = {}) {
  return buildMimicSyntheticDataset({ seed: options.seed ?? 17, patients: options.patients ?? 20 });
}

export function buildEicuSyntheticForTests(options = {}) {
  return buildEicuSyntheticDataset({
    seed: options.seed ?? 17,
    patients: options.patients ?? 20,
    hospitalCount: options.hospitalCount ?? 4,
    unitCount: options.unitCount ?? 8,
    periodicIntervalMinutes: options.periodicIntervalMinutes ?? 5,
    interfaceCoverage: options.interfaceCoverage ?? DATASET_METHOD_PROFILES.eicu.interfaceCoverage,
    unitTransferProbability: options.unitTransferProbability
  });
}

export const SYNTHETIC_CRITICAL_CARE_PROFILES = DATASET_METHOD_PROFILES;
