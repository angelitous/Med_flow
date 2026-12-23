export function assertBedPatientConservation({ patients, beds } = {}) {
  if (!Array.isArray(patients) || !Array.isArray(beds)) {
    throw new TypeError("patients and beds must be arrays.");
  }

  const patientById = new Map();
  for (const patient of patients) {
    if (!patient || typeof patient.id !== "string" || !patient.id) {
      throw new Error("PATIENT_ID_REQUIRED");
    }
    if (patientById.has(patient.id)) {
      throw new Error("DUPLICATE_PATIENT_ID:" + patient.id);
    }
    patientById.set(patient.id, patient);
  }

  const bedById = new Map();
  for (const bed of beds) {
    if (!bed || typeof bed.id !== "string" || !bed.id) {
      throw new Error("BED_ID_REQUIRED");
    }
    if (bedById.has(bed.id)) {
      throw new Error("DUPLICATE_BED_ID:" + bed.id);
    }
    bedById.set(bed.id, bed);

    if (bed.status === "occupied") {
      if (typeof bed.patientId !== "string" || !bed.patientId) {
        throw new Error("OCCUPIED_BED_WITHOUT_PATIENT:" + bed.id);
      }
      const patient = patientById.get(bed.patientId);
      if (!patient || patient.bedId !== bed.id) {
        throw new Error("OCCUPIED_BED_PATIENT_MISMATCH:" + bed.id);
      }
    } else if (bed.patientId !== null && bed.patientId !== undefined) {
      throw new Error("NON_OCCUPIED_BED_HAS_PATIENT:" + bed.id);
    }
  }

  for (const patient of patients) {
    if (patient.bedId === null || patient.bedId === undefined) continue;
    const bed = bedById.get(patient.bedId);
    if (!bed || bed.status !== "occupied" || bed.patientId !== patient.id) {
      throw new Error("PATIENT_BED_MISMATCH:" + patient.id);
    }
  }

  return {
    patients: patients.length,
    beds: beds.length,
    occupiedBeds: beds.filter(bed => bed.status === "occupied").length,
    assignedPatients: patients.filter(patient => patient.bedId !== null && patient.bedId !== undefined).length
  };
}
