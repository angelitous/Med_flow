import { HOSPITAL_MODEL } from "./catalog.js";
import { assertBedPatientConservation } from "./invariants.js";

export function createSeededRandom(seed) {
  let state = Number(seed) >>> 0;
  return function random() {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function nextBedStatus(value) {
  if (value < 0.78) return "occupied";
  if (value < 0.88) return "available";
  if (value < 0.91) return "reserved";
  if (value < 0.95) return "cleaning";
  return "maintenance";
}

export function createSyntheticHospitalDataset({ seed = 20261218, patientCount = 48 } = {}) {
  const random = createSeededRandom(seed);
  const beds = [];

  for (const building of HOSPITAL_MODEL.buildings) {
    for (const floor of building.floors) {
      for (let index = 1; index <= floor.bedCapacity; index += 1) {
        beds.push({
          id: building.code + "-" + floor.level + "-" + String(index).padStart(3, "0"),
          buildingId: building.id,
          floorId: floor.id,
          status: nextBedStatus(random()),
          patientId: null,
          synthetic: true
        });
      }
    }
  }

  const occupiedBeds = beds.filter(item => item.status === "occupied");
  const departments = HOSPITAL_MODEL.departments;
  const patients = [];
  let occupiedIndex = 0;

  for (let index = 1; index <= patientCount; index += 1) {
    const choice = random();
    let status = "assessment";
    if (choice < 0.12) status = "waiting";
    else if (choice < 0.25) status = "triage";
    else if (choice < 0.43) status = "assessment";
    else if (choice < 0.60) status = "diagnostics";
    else if (choice < 0.89) status = "admitted";
    else if (choice < 0.96) status = "discharge_planning";
    else status = "discharged";

    const department = departments[Math.floor(random() * departments.length)];
    const patientId = "SYN-PAT-" + String(index).padStart(4, "0");
    const bed = status === "admitted" && occupiedIndex < occupiedBeds.length
      ? occupiedBeds[occupiedIndex++]
      : null;

    if (bed) bed.patientId = patientId;
    else if (status === "admitted") status = "boarding";

    patients.push({
      id: patientId,
      encounterId: "SYN-ENC-" + String(index).padStart(4, "0"),
      departmentId: department.id,
      status,
      arrivalOffsetMinutes: Math.floor(random() * 480),
      bedId: bed ? bed.id : null,
      synthetic: true
    });
  }

  // Never retain an occupied bed unless its patient is explicitly represented.
  for (const bed of beds) {
    if (bed.status === "occupied" && !bed.patientId) bed.status = "available";
  }

  const bedCounts = beds.reduce((counts, bed) => {
    counts[bed.status] = (counts[bed.status] || 0) + 1;
    return counts;
  }, {});

  const dataset = {
    seed: Number(seed) >>> 0,
    generatedAt: new Date().toISOString(),
    classification: "SYNTHETIC_ONLY",
    patients,
    beds,
    bedCounts
  };
  assertBedPatientConservation(dataset);
  return dataset;
}
