const official = (field, value, source, url, publishedAt, note = null) => ({
  field, value, source, url, publishedAt, classification: "PUBLISHED_REFERENCE", note
});
const modeled = (field, value, method, note) => ({
  field, value, method, classification: "SYNTHETIC_ASSUMPTION", note
});

export const NETWORK_MODEL_VERSION = "0.1.0";
export const NETWORK_CLASSIFICATION = "SYNTHETIC_ONLY";

export const QUERETARO_HOSPITAL_PROFILES = [
  {
    id: "qro-seseq-hospital-general",
    name: "Hospital General de Querétaro",
    shortName: "Hospital General · SESEQ",
    provider: "Servicios de Salud del Estado de Querétaro",
    providerCode: "SESEQ",
    municipality: "Querétaro",
    hospitalType: "Hospital general público",
    sourceReferences: [
      official("censableBeds", 120, "INSABI / Gobierno de México", "https://www.gob.mx/insabi/prensa/055-nuevo-hospital-general-de-queretaro-garantiza-derecho-a-la-salud-para-los-mas-humildes-afirma-presidente", "2020-09-02", "La comunicación de apertura reporta 120 camas censables."),
      official("intensiveCareBeds", 16, "INSABI / Gobierno de México", "https://www.gob.mx/insabi/articulos/las-familias-queretanas-podran-recibir-atencion-gratuita-y-de-calidad-en-el-nuevo-hospital-general-de-queretaro-251639", "2020-09-02", "La fuente reporta 16 camas de terapia intensiva; su clasificación contable frente a las 120 camas censables debe confirmarse antes de calibrar."),
      official("consultationRooms", 32, "INSABI / Gobierno de México", "https://www.gob.mx/insabi/prensa/055-nuevo-hospital-general-de-queretaro-garantiza-derecho-a-la-salud-para-los-mas-humildes-afirma-presidente", "2020-09-02"),
      official("operatingRooms", 11, "INSABI / Gobierno de México", "https://www.gob.mx/insabi/prensa/055-nuevo-hospital-general-de-queretaro-garantiza-derecho-a-la-salud-para-los-mas-humildes-afirma-presidente", "2020-09-02"),
      official("serviceDirectory", "Specialty and service catalogue", "SESEQ — Directorio de hospitales", "https://www.seseq.gob.mx/hospitales", "2026-12-23", "The current directory lists hospitalization, emergency, laboratory, imaging and specialty services; it does not publish a current bed-by-department inventory.")
    ],
    capacity: {
      censableBeds: 120,
      intensiveCareBeds: 16,
      consultationRooms: 32,
      operatingRooms: 11,
      reportedWorkforceTotal: null,
      populationPotential: null,
      bedClassificationNote: "The 16 ICU beds are reported separately in the source. The simulation keeps them inside the 120-bed model capacity until the institution confirms whether the categories overlap."
    },
    workforce: {
      total: 862,
      basis: "SYNTHETIC_SCALED_ESTIMATE",
      method: "120 censable beds × 7.18 personnel per bed, rounded; the ratio is anchored to the published HGR No. 1 workforce-to-bed ratio and is not a SESEQ staffing report.",
      shiftShare: 0.22
    },
    activity: {
      outpatientConsultations: modeled("outpatientConsultations", 384, "32 consultorios × 12 visits per consultorio per day", "No public daily activity figure was located for this hospital; this is a scenario input."),
      emergencyVisits: modeled("emergencyVisits", 140, "1.17 visits per censable bed per day", "A throughput assumption, not a published SESEQ emergency-visit count."),
      surgeries: modeled("surgeries", 22, "11 operating rooms × 2 cases per room per day", "A throughput assumption, not a published operating-room log."),
      laboratoryTests: modeled("laboratoryTests", 1800, "15 tests per censable bed per day", "A synthetic activity assumption."),
      imagingStudies: modeled("imagingStudies", 240, "2 studies per censable bed per day", "A synthetic activity assumption."),
      discharges: modeled("discharges", 24, "Censable beds ÷ 5-day illustrative length of stay", "A synthetic flow assumption; not an observed length of stay.")
    },
    initialOccupancy: 0.88,
    emergencyCensus: 18,
    departmentModel: [
      { id: "ICU", name: "Cuidados intensivos", bedWeight: 0, fixedBeds: 16 },
      { id: "IM", name: "Medicina interna", bedWeight: 0.30 },
      { id: "SUR", name: "Cirugía general y recuperación", bedWeight: 0.19 },
      { id: "MAT", name: "Ginecología y obstetricia", bedWeight: 0.14 },
      { id: "PED", name: "Pediatría y neonatología", bedWeight: 0.12 },
      { id: "ONCO", name: "Oncología y tratamientos", bedWeight: 0.09 },
      { id: "ORTHO", name: "Traumatología y ortopedia", bedWeight: 0.08 },
      { id: "OTHER", name: "Otras especialidades y hospitalización", bedWeight: 0.08 }
    ],
    campusModel: {
      classification: "SYNTHETIC_SERVICE_TOPOLOGY",
      note: "Department and bed allocations are synthetic. No real floor plan, building count or BIM asset is asserted."
    }
  },
  {
    id: "qro-imss-hgr-1",
    name: "Hospital General Regional No. 1",
    shortName: "HGR No. 1 · IMSS",
    provider: "Instituto Mexicano del Seguro Social",
    providerCode: "IMSS",
    municipality: "Querétaro",
    hospitalType: "Hospital general regional",
    sourceReferences: [
      official("censableBeds", 291, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07", "Hospital profile published on page 40 of the July 2025 issue."),
      official("consultationRooms", 38, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07"),
      official("operatingRooms", 8, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07"),
      official("reportedWorkforceTotal", 2089, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07", "Includes medical, nursing, allied, cleaning and other hospital staff."),
      official("dailyOutpatientConsultations", 900, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07"),
      official("dailyEmergencyConsultations", 170, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07"),
      official("dailySurgeries", 33, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07"),
      official("dailyImagingStudies", 610, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07"),
      official("dailyLaboratoryTests", 7500, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07"),
      official("dailyDischarges", 63, "IMSS — Familia IMSS, Revista No. 70", "https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40", "2025-07")
    ],
    capacity: {
      censableBeds: 291,
      intensiveCareBeds: null,
      consultationRooms: 38,
      operatingRooms: 8,
      reportedWorkforceTotal: 2089,
      populationPotential: null,
      bedClassificationNote: "Only the published 291 censable beds are used as the bed-capacity denominator. ICU bed count is not inferred."
    },
    workforce: {
      total: 2089,
      basis: "INSTITUTION_PUBLISHED_REFERENCE",
      method: "Total workers reported by IMSS in its July 2025 hospital profile; simulated role distribution and shift attendance are modeled.",
      shiftShare: 0.22
    },
    activity: {
      outpatientConsultations: { field: "outpatientConsultations", value: 900, classification: "PUBLISHED_REFERENCE", source: "IMSS July 2025 hospital profile" },
      emergencyVisits: { field: "emergencyVisits", value: 170, classification: "PUBLISHED_REFERENCE", source: "IMSS July 2025 hospital profile" },
      surgeries: { field: "surgeries", value: 33, classification: "PUBLISHED_REFERENCE", source: "IMSS July 2025 hospital profile" },
      laboratoryTests: { field: "laboratoryTests", value: 7500, classification: "PUBLISHED_REFERENCE", source: "IMSS July 2025 hospital profile" },
      imagingStudies: { field: "imagingStudies", value: 610, classification: "PUBLISHED_REFERENCE", source: "IMSS July 2025 hospital profile" },
      discharges: { field: "discharges", value: 63, classification: "PUBLISHED_REFERENCE", source: "IMSS July 2025 hospital profile" }
    },
    initialOccupancy: 0.91,
    emergencyCensus: 26,
    departmentModel: [
      { id: "ICU", name: "Cuidados intensivos", bedWeight: 0.08 },
      { id: "IM", name: "Medicina interna", bedWeight: 0.25 },
      { id: "SUR", name: "Cirugía general", bedWeight: 0.19 },
      { id: "ORTHO", name: "Traumatología y ortopedia", bedWeight: 0.12 },
      { id: "MAT", name: "Ginecología y obstetricia", bedWeight: 0.10 },
      { id: "PED", name: "Pediatría", bedWeight: 0.09 },
      { id: "ONCO", name: "Oncología", bedWeight: 0.07 },
      { id: "REHAB", name: "Rehabilitación", bedWeight: 0.05 },
      { id: "OTHER", name: "Otras especialidades", bedWeight: 0.05 }
    ],
    campusModel: {
      classification: "SYNTHETIC_SERVICE_TOPOLOGY",
      note: "The service allocation is modeled. No surveyed floor plan, building count or BIM asset is asserted."
    }
  },
  {
    id: "qro-issste-hg",
    name: "Hospital General Querétaro",
    shortName: "Hospital General · ISSSTE",
    provider: "Instituto de Seguridad y Servicios Sociales de los Trabajadores del Estado",
    providerCode: "ISSSTE",
    municipality: "Querétaro",
    hospitalType: "Hospital general",
    sourceReferences: [
      official("censableBeds", 90, "ISSSTE — Reglas para la Regionalización Operativa, Región II Querétaro", "https://dof.gob.mx/2025/ISSSTE/Reglas-Regionalizacion-Operativa-del-ISSSTE.pdf#page=31", "2025-06-06", "The Querétaro-specific regionalization summary lists 90 censable beds."),
      official("consultationRooms", 47, "ISSSTE — Reglas para la Regionalización Operativa, Región II Querétaro", "https://dof.gob.mx/2025/ISSSTE/Reglas-Regionalizacion-Operativa-del-ISSSTE.pdf#page=31", "2025-06-06", "The regionalization summary lists 47 consultorios."),
      official("operatingRooms", 3, "ISSSTE — Reglas para la Regionalización Operativa, Región II Querétaro", "https://dof.gob.mx/2025/ISSSTE/Reglas-Regionalizacion-Operativa-del-ISSSTE.pdf#page=31", "2025-06-06"),
      official("populationPotential", 184983, "ISSSTE — Reglas para la Regionalización Operativa, Región II Querétaro", "https://dof.gob.mx/2025/ISSSTE/Reglas-Regionalizacion-Operativa-del-ISSSTE.pdf#page=31", "2025-06-06", "Population-user figure from the same Querétaro regionalization summary; validate its exact catchment definition before use.")
    ],
    capacity: {
      censableBeds: 90,
      intensiveCareBeds: null,
      consultationRooms: 47,
      operatingRooms: 3,
      reportedWorkforceTotal: null,
      populationPotential: 184983,
      bedClassificationNote: "The ISSSTE 2025 regionalization document provides a Querétaro-specific summary. Exact facility-versus-region accounting must be validated with ISSSTE before calibration."
    },
    workforce: {
      total: 646,
      basis: "SYNTHETIC_SCALED_ESTIMATE",
      method: "90 censable beds × 7.18 personnel per bed, rounded; the ratio is anchored to the published HGR No. 1 workforce-to-bed ratio and is not an ISSSTE staffing report.",
      shiftShare: 0.22
    },
    activity: {
      outpatientConsultations: modeled("outpatientConsultations", 564, "47 consultorios × 12 visits per consultorio per day", "No hospital-specific daily activity figure was located; this is a scenario input."),
      emergencyVisits: modeled("emergencyVisits", 90, "1 visit per censable bed per day", "A throughput assumption, not a published ISSSTE emergency-visit count."),
      surgeries: modeled("surgeries", 6, "3 operating rooms × 2 cases per room per day", "A throughput assumption, not a published operating-room log."),
      laboratoryTests: modeled("laboratoryTests", 1350, "15 tests per censable bed per day", "A synthetic activity assumption."),
      imagingStudies: modeled("imagingStudies", 180, "2 studies per censable bed per day", "A synthetic activity assumption."),
      discharges: modeled("discharges", 18, "Censable beds ÷ 5-day illustrative length of stay", "A synthetic flow assumption; not an observed length of stay.")
    },
    initialOccupancy: 0.84,
    emergencyCensus: 9,
    departmentModel: [
      { id: "ICU", name: "Cuidados intensivos (distribución modelada)", bedWeight: 0.08 },
      { id: "IM", name: "Medicina interna", bedWeight: 0.28 },
      { id: "SUR", name: "Cirugía general", bedWeight: 0.18 },
      { id: "MAT", name: "Ginecología y obstetricia", bedWeight: 0.12 },
      { id: "PED", name: "Pediatría", bedWeight: 0.09 },
      { id: "ORTHO", name: "Traumatología y ortopedia", bedWeight: 0.12 },
      { id: "CARD", name: "Cardiología", bedWeight: 0.06 },
      { id: "OTHER", name: "Otras especialidades", bedWeight: 0.07 }
    ],
    campusModel: {
      classification: "SYNTHETIC_SERVICE_TOPOLOGY",
      note: "Department and bed allocations are synthetic. No real floor plan, building count or BIM asset is asserted."
    }
  }
];

export const NETWORK_SCENARIOS = [
  {
    id: "baseline",
    label: "Operación de referencia",
    demandMultiplier: 1,
    staffAvailability: 1,
    admissionMultiplier: 1,
    diagnosticMultiplier: 1,
    bedAvailabilityMultiplier: 1
  },
  {
    id: "demand-surge",
    label: "Incremento de demanda",
    demandMultiplier: 1.45,
    staffAvailability: 1,
    admissionMultiplier: 1.25,
    diagnosticMultiplier: 1.15,
    bedAvailabilityMultiplier: 1
  },
  {
    id: "staff-shortage",
    label: "Déficit de personal",
    demandMultiplier: 1,
    staffAvailability: 0.68,
    admissionMultiplier: 1,
    diagnosticMultiplier: 1.35,
    bedAvailabilityMultiplier: 1
  },
  {
    id: "bed-saturation",
    label: "Saturación de camas",
    demandMultiplier: 1.1,
    staffAvailability: 1,
    admissionMultiplier: 1.15,
    diagnosticMultiplier: 1.1,
    bedAvailabilityMultiplier: 0.25
  },
  {
    id: "diagnostics-delay",
    label: "Retraso de diagnóstico",
    demandMultiplier: 1,
    staffAvailability: 1,
    admissionMultiplier: 1,
    diagnosticMultiplier: 2.5,
    bedAvailabilityMultiplier: 1
  },
  {
    id: "compound-saturation",
    label: "Saturación compuesta extrema (solo estrés sintético)",
    demandMultiplier: 2,
    staffAvailability: 0.55,
    admissionMultiplier: 1.6,
    diagnosticMultiplier: 2,
    bedAvailabilityMultiplier: 0.1
  }
];
