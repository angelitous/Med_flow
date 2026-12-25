const CHILD_EVENT_OFFSETS = {
  admissiondx: ["admitDxEnteredOffset"],
  diagnosis: ["diagnosisOffset"],
  lab: ["labResultOffset", "labResultRevisedOffset"],
  infusiondrug: ["infusionOffset"],
  intakeoutput: ["intakeOutputOffset", "intakeOutputEntryOffset"],
  vitalperiodic: ["observationOffset"],
  vitalaperiodic: ["observationOffset"],
  treatment: ["treatmentOffset"],
  microlab: ["cultureTakenOffset"],
  allergy: ["allergyOffset", "allergyEnteredOffset"],
  careplancareprovider: ["careProviderSaveOffset"],
  careplaneol: ["cplEolSaveOffset", "cplEolDiscussionOffset"],
  careplangeneral: ["cplItemOffset"],
  careplangoal: ["cplGoalOffset"],
  careplaninfectiousdisease: ["cplInfectDiseaseOffset"],
  customlab: ["labOtherOffset"],
  note: ["noteOffset", "noteEnteredOffset"],
  nurseassessment: ["nurseAssessOffset", "nurseAssessEntryOffset"],
  nursecare: ["nurseCareOffset", "nurseCareEntryOffset"],
  nursecharting: ["nursingChartOffset", "nursingChartEntryOffset"],
  pasthistory: ["pastHistoryOffset", "pastHistoryEnteredOffset"],
  physicalexam: ["physicalExamOffset"],
  respiratorycharting: ["respChartOffset", "respChartEntryOffset"]
};

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function nextIdentity(rows, field) {
  return rows.reduce((maximum, row) => Math.max(maximum, Number(row[field]) || 0), 0) + 1;
}

function addClockMinutes(value, minutes) {
  const [hours, mins, seconds = "00"] = String(value).split(":");
  const total = (Number(hours) * 60 + Number(mins) + minutes) % 1440;
  const normalized = (total + 1440) % 1440;
  return [
    String(Math.floor(normalized / 60)).padStart(2, "0"),
    String(normalized % 60).padStart(2, "0"),
    String(Number(seconds) || 0).padStart(2, "0")
  ].join(":");
}

function shiftFields(row, fields, minutes) {
  for (const field of fields) {
    if (Number.isFinite(row[field])) row[field] -= minutes;
  }
}

/**
 * Adds source-shaped eICU unit-transfer episodes without changing the source
 * semantics: one hospital-system stay may contain multiple ICU unit stays,
 * and every event remains keyed to its unit-specific patientUnitStayID.
 *
 * The input is not mutated. Transfer frequency is an explicit engineering
 * stress parameter, not an empirical eICU prevalence estimate.
 */
export function expandSyntheticEicuUnitTransfers(dataset, options = {}) {
  if (!dataset || !dataset.tables?.patient?.rows || !dataset.tables?.hospital?.rows) {
    throw new TypeError("A generated eICU dataset with patient and hospital tables is required");
  }

  const probability = options.probability ?? 0.15;
  const seed = options.seed ?? dataset.seed ?? 0;
  if (typeof probability !== "number" || !Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new RangeError("probability must be a number between 0 and 1");
  }
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new TypeError("seed must be a 32-bit unsigned integer");
  }

  const result = structuredClone(dataset);
  const random = seededRandom(seed);
  const patientRows = result.tables.patient.rows;
  const assignments = result.generated?.unitHospitalAssignments ?? [];
  const unitsByHospital = new Map();

  for (const unit of assignments) {
    const group = unitsByHospital.get(unit.hospitalID) ?? [];
    group.push(unit);
    unitsByHospital.set(unit.hospitalID, group);
  }

  const interval = result.assumptions?.intervalMinutes ?? 5;
  const minimumUnitMinutes = Math.max(120, interval * 6);
  let nextPatientUnitStayID = nextIdentity(patientRows, "patientUnitStayID");
  let nextApacheApsVarID = nextIdentity(result.tables.apacheapsvar?.rows ?? [], "apacheApsVarID");
  let nextMedicationID = nextIdentity(result.tables.medication?.rows ?? [], "medicationID");
  let nextRespCareID = nextIdentity(result.tables.respiratorycare?.rows ?? [], "respCareID");
  const transfers = [];

  // Work from the original one-unit rows only. Each selected episode receives
  // exactly one additional unit stay in this bounded engineering fixture.
  for (const original of [...patientRows]) {
    if (random() >= probability) continue;

    const sameHospitalUnits = (unitsByHospital.get(original.hospitalID) ?? [])
      .filter(unit => unit.wardID !== original.wardID);
    if (sameHospitalUnits.length === 0) continue;

    const totalUnitMinutes = Number(original.unitDischargeOffset);
    const maximumSplit = totalUnitMinutes - minimumUnitMinutes;
    if (!Number.isFinite(totalUnitMinutes) || maximumSplit < minimumUnitMinutes) continue;

    const firstSlot = Math.ceil(minimumUnitMinutes / interval);
    const lastSlot = Math.floor(maximumSplit / interval);
    if (lastSlot < firstSlot) continue;
    const splitMinutes = (firstSlot + Math.floor(random() * (lastSlot - firstSlot + 1))) * interval;
    const destinationUnit = sameHospitalUnits[Math.floor(random() * sameHospitalUnits.length)];
    const sourceStayID = original.patientUnitStayID;
    const destinationStayID = nextPatientUnitStayID++;
    const originalHospitalAdmitOffset = original.hospitalAdmitOffset;
    const originalHospitalDischargeOffset = original.hospitalDischargeOffset;
    const originalUnitDischargeOffset = original.unitDischargeOffset;
    const originalUnitDischargeTime24 = original.unitDischargeTime24;
    const originalUnitDischargeLocation = original.unitDischargeLocation;
    const originalUnitDischargeStatus = original.unitDischargeStatus;

    // The first unit transfers the patient alive to another ICU unit.
    original.unitDischargeOffset = splitMinutes;
    original.unitDischargeTime24 = addClockMinutes(original.unitAdmitTime24, splitMinutes);
    original.unitDischargeLocation = "Other ICU";
    original.unitDischargeStatus = "Alive";

    const nextStay = {
      ...original,
      patientUnitStayID: destinationStayID,
      hospitalAdmitOffset: originalHospitalAdmitOffset - splitMinutes,
      hospitalDischargeOffset: originalHospitalDischargeOffset - splitMinutes,
      unitType: destinationUnit.unitType ?? original.unitType,
      wardID: destinationUnit.wardID,
      unitAdmitTime24: addClockMinutes(original.unitAdmitTime24, splitMinutes),
      unitAdmitSource: "Other ICU",
      unitVisitNumber: Number(original.unitVisitNumber ?? 1) + 1,
      unitStayType: "transfer",
      admissionWeight: original.dischargeWeight ?? original.admissionWeight,
      unitDischargeOffset: originalUnitDischargeOffset - splitMinutes,
      unitDischargeTime24: originalUnitDischargeTime24,
      unitDischargeLocation: originalUnitDischargeLocation,
      unitDischargeStatus: originalUnitDischargeStatus
    };
    patientRows.push(nextStay);

    // Move observations/orders whose event time belongs to the second unit.
    // Entry times are shifted with their event, preserving delayed-entry order.
    for (const [tableName, offsetFields] of Object.entries(CHILD_EVENT_OFFSETS)) {
      const table = result.tables[tableName];
      if (!table) continue;
      const primaryOffset = offsetFields[0];
      for (const row of table.rows) {
        if (row.patientUnitStayID !== sourceStayID) continue;
        if (Number.isFinite(row[primaryOffset]) && row[primaryOffset] >= splitMinutes) {
          row.patientUnitStayID = destinationStayID;
          shiftFields(row, offsetFields, splitMinutes);
        }
      }
    }

    // APACHE APS input variables are keyed per ICU unit stay. Clone the
    // synthetic physiology inputs for the new unit; never fabricate APACHE
    // result or prediction rows.
    for (const row of [...(result.tables.apacheapsvar?.rows ?? [])]) {
      if (row.patientUnitStayID !== sourceStayID) continue;
      result.tables.apacheapsvar.rows.push({
        ...row,
        apacheApsVarID: nextApacheApsVarID++,
        patientUnitStayID: destinationStayID
      });
    }

    // A medication order that spans the transfer is represented in both unit
    // stays, with a bounded first-unit segment and a continuation at offset 0.
    const medications = result.tables.medication?.rows ?? [];
    for (const row of [...medications]) {
      if (row.patientUnitStayID !== sourceStayID) continue;
      const start = Number(row.drugStartOffset);
      const stop = Number(row.drugStopOffset);
      if (start >= splitMinutes) {
        row.patientUnitStayID = destinationStayID;
        row.drugOrderOffset = Math.max(0, Number(row.drugOrderOffset) - splitMinutes);
        row.drugStartOffset = start - splitMinutes;
        row.drugStopOffset = stop - splitMinutes;
      } else if (start < splitMinutes && stop > splitMinutes) {
        row.drugStopOffset = splitMinutes;
        medications.push({
          ...row,
          medicationID: nextMedicationID++,
          patientUnitStayID: destinationStayID,
          drugOrderOffset: 0,
          drugStartOffset: 0,
          drugStopOffset: stop - splitMinutes
        });
      }
    }

    // Respiratory-care records describe an interval. Split an interval that
    // crosses the boundary instead of assigning part of one unit's timeline
    // to another unit.
    const respiratoryRows = result.tables.respiratorycare?.rows ?? [];
    for (const row of [...respiratoryRows]) {
      if (row.patientUnitStayID !== sourceStayID) continue;
      const ventStart = Number(row.ventStartOffset);
      const ventEnd = Number(row.ventEndOffset);
      if (ventStart >= splitMinutes) {
        row.patientUnitStayID = destinationStayID;
        row.respCareStatusOffset = Math.max(0, Number(row.respCareStatusOffset) - splitMinutes);
        row.ventStartOffset = ventStart - splitMinutes;
        row.ventEndOffset = ventEnd - splitMinutes;
        row.priorVentStartOffset = null;
        row.priorVentEndOffset = null;
      } else if (ventStart < splitMinutes && ventEnd > splitMinutes) {
        row.ventEndOffset = splitMinutes;
        respiratoryRows.push({
          ...row,
          respCareID: nextRespCareID++,
          patientUnitStayID: destinationStayID,
          respCareStatusOffset: 0,
          ventStartOffset: 0,
          ventEndOffset: ventEnd - splitMinutes,
          priorVentStartOffset: null,
          priorVentEndOffset: null
        });
      }
    }

    transfers.push({
      patientUnitStayIDFrom: sourceStayID,
      patientUnitStayIDTo: destinationStayID,
      patientHealthSystemStayID: original.patientHealthSystemStayID,
      hospitalID: original.hospitalID,
      fromWardID: original.wardID,
      toWardID: destinationUnit.wardID,
      transferOffsetFromFirstUnit: splitMinutes
    });
  }

  result.generated.patientUnitStays = patientRows.length;
  result.generated.unitTransfers = {
    schemaVersion: "medflow.synthetic-eicu-unit-transfer-expansion.v1",
    probability,
    seed,
    additionalUnitStays: transfers.length,
    hospitalSystemStaysWithTransfers: new Set(transfers.map(item => item.patientHealthSystemStayID)).size,
    transfers
  };

  return { dataset: result, summary: result.generated.unitTransfers };
}
