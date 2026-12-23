export const HEALTH_SYSTEM_MODEL_VERSION = "0.1.0";
export const QUERETARO_ENTITY_CODE = "22";

export const SOURCES = {
  clues: { id: "DGIS_CLUES", title: "Catálogo CLUES", url: "https://www.dgis.salud.gob.mx/contenidos/intercambio/clues_gobmx.html", downloadUrl: "https://gobi.salud.gob.mx/gobi/catalogos/catalogosmaestros/ESTABLECIMIENTO_SALUD_202609.xlsx?V=2026.10.27", latestPublishedSnapshot: "2026-09", catalogPageLastUpdated: "2026-09", format: "XLSX", sizeMB: 25.4 },
  seseq: { id: "SESEQ_PRIMARY_CARE_DIRECTORY", title: "Directorio de Centros de Salud SESEQ", url: "https://www.seseq.gob.mx/dir_unidades" },
  hospitals: { id: "SESEQ_HOSPITAL_DIRECTORY", title: "Directorio de Hospitales SESEQ", url: "https://www.seseq.gob.mx/hospitales" },
  iter: { id: "INEGI_CPV2020_ITER", title: "Censo de Población y Vivienda 2020 — ITER", url: "https://www.inegi.org.mx/programas/ccpv/2020/#Datos_abiertos" },
  jurisdictions: { id: "SESEQ_JURISDICTIONS", title: "Acuerdo de circunscripción territorial de Jurisdicciones Sanitarias SESEQ", url: "https://www.seseq.gob.mx/pages/organizacion/download.php?id=Organizacion_V%2Fimages%2FOrganizacion%2FAcuerdo+de+circunscripcion+territorial+de+las+jurisdicciones+sanitarias+SESEQ.pdf", publishedOn: "2009-05-29" },
  imss: { id: "IMSS_QRO_2026", title: "IMSS y Gobierno de Querétaro dan la bienvenida a 205 especialistas", url: "https://www.imss.gob.mx/prensa/archivo/202604/232", publishedOn: "2026-04-29" },
  issste: { id: "ISSSTE_REGIONALIZATION_2025", title: "Regionalización operativa ISSSTE, Región II Querétaro", url: "https://dof.gob.mx/2025/ISSSTE/Reglas-Regionalizacion-Operativa-del-ISSSTE.pdf", publishedOn: "2025-06-06" },
  pmi: { id: "DGPLADES_PMI_QRO_2024", title: "Plan Maestro de Infraestructura Física en Salud — Querétaro", url: "https://www.gob.mx/cms/uploads/attachment/file/956318/22QUERETARO.pdf", updatedOn: "2024-09" },
  hgqOpening2020: { id: "INSABI_HGQ_OPENING_2020", title: "Apertura del nuevo Hospital General de Querétaro", url: "https://www.gob.mx/insabi/prensa/055-nuevo-hospital-general-de-queretaro-garantiza-derecho-a-la-salud-para-los-mas-humildes-afirma-presidente", publishedOn: "2020-09-02" },
  stateReport: { id: "QUERETARO_4TO_INFORME_2025", title: "Cuarto Informe de Gobierno de Querétaro", url: "https://queretaro.gob.mx/documents/20121/1207533/4to%2BInfGobQro_baja.pdf/a217799f-884d-788f-3e63-718afc5b6580?t=1758138667371", publishedOn: "2025" }
};

export const MUNICIPALITIES = [
  { code: "001", name: "Amealco de Bonfil", population2020: 66841 },
  { code: "002", name: "Pinal de Amoles", population2020: 27365 },
  { code: "003", name: "Cadereyta de Montes", population2020: 69075 },
  { code: "004", name: "Arroyo Seco", population2020: 13142 },
  { code: "005", name: "Colón", population2020: 67121 },
  { code: "006", name: "Corregidora", population2020: 212567 },
  { code: "007", name: "Ezequiel Montes", population2020: 45141 },
  { code: "008", name: "Huimilpan", population2020: 36808 },
  { code: "009", name: "Jalpan de Serra", population2020: 27343 },
  { code: "010", name: "Landa de Matamoros", population2020: 18794 },
  { code: "011", name: "El Marqués", population2020: 231668 },
  { code: "012", name: "Pedro Escobedo", population2020: 77404 },
  { code: "013", name: "Peñamiller", population2020: 19141 },
  { code: "014", name: "Querétaro", population2020: 1049777 },
  { code: "015", name: "San Joaquín", population2020: 8359 },
  { code: "016", name: "San Juan del Río", population2020: 297804 },
  { code: "017", name: "Tequisquiapan", population2020: 72201 },
  { code: "018", name: "Tolimán", population2020: 27916 }
];

export const JURISDICTIONS = [
  { id: "JS-01", number: 1, seat: "Querétaro", municipalityCodes: ["014", "008", "006", "011"], sourceId: "SESEQ_JURISDICTIONS" },
  { id: "JS-02", number: 2, seat: "San Juan del Río", municipalityCodes: ["016", "001", "005", "012", "017"], sourceId: "SESEQ_JURISDICTIONS" },
  { id: "JS-03", number: 3, seat: "Cadereyta de Montes", municipalityCodes: ["003", "007", "013", "015", "018"], sourceId: "SESEQ_JURISDICTIONS" },
  { id: "JS-04", number: 4, seat: "Jalpan de Serra", municipalityCodes: ["009", "002", "004", "010"], sourceId: "SESEQ_JURISDICTIONS" }
];

const SOURCE_URLS = {
  SESEQ_PRIMARY_CARE_DIRECTORY: "https://www.seseq.gob.mx/dir_unidades",
  SESEQ_HOSPITAL_DIRECTORY: "https://www.seseq.gob.mx/hospitales"
};
const src = id => ({ sourceId: id, sourceUrl: SOURCE_URLS[id] || null, retrievedOn: "2026-12-23" });
const emptyCapacity = () => ({
  consultationRooms: null, censableBeds: null, nonCensableBeds: null,
  intensiveCareBeds: null, operatingRooms: null, deliveryRooms: null,
  laboratory: null, radiology: null, ultrasound: null, CT: null, MRI: null,
  workforceTotal: null, dailyConsultationCapacity: null
});
const primary = values => ({
  generalMedicine: null, dentistry: null, nutrition: null, psychology: null,
  obstetricUltrasound: null, vaccination: null, xray: null,
  laboratorySampling: null, telemedicine: null, specialtyConsultation: null,
  traditionalMedicine: null, ...values
});
const hospital = values => ({
  outpatientConsultation: null, specialties: [], hospitalization: null,
  emergency: null, laboratory: null, imaging: null, ...values
});
const facility = (clues, name, municipalityCode, municipality, jurisdictionId, type, address, schedule, services, sourceId) => ({
  id: clues, clues, name, institution: "SESEQ", institutionName: "Servicios de Salud del Estado de Querétaro",
  municipalityCode, municipality, jurisdictionId, facilityType: type,
  levelOfCare: type === "GENERAL_HOSPITAL" || type === "SPECIALTY_HOSPITAL" ? "SECONDARY" : type === "CESSA" ? "PRIMARY_PLUS" : "PRIMARY",
  address, schedule, services, capacity: emptyCapacity(),
  capacityEvidence: [], workforceEvidence: [],
  populationAssociation: { status: "NOT_ASSIGNED", assignedResidents: null, method: null },
  sources: [src(sourceId)],
  verification: { status: "PROVIDER_DIRECTORY_REFERENCE", currentOperationIndependentlyVerified: false }
});

export const SEED_FACILITIES = [
  facility("QTSSA001740", "Hospital de Especialidades del Niño y la Mujer Dr. Felipe Núñez Lara", "014", "Querétaro", "JS-01", "SPECIALTY_HOSPITAL", "Avenida Luis Vega y Monroy No. 1000, Colinas del Cimatario, Querétaro, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, hospital({ outpatientConsultation: true, specialties: ["Pediatría", "Ginecoobstetricia", "Neonatología", "Neuropediatría", "Oncología pediátrica", "Neurocirugía", "Traumatología", "Genética", "Nefrología pediátrica", "Cardiología pediátrica"], hospitalization: true, emergency: true, laboratory: true, imaging: true }), "SESEQ_HOSPITAL_DIRECTORY"),
  facility("QTSSA001752", "Hospital General de Querétaro", "014", "Querétaro", "JS-01", "GENERAL_HOSPITAL", "Av. José Antonio García Jimeno No. 1000, Ex Hacienda la Capilla, Querétaro, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, hospital({ outpatientConsultation: true, specialties: ["Medicina interna", "Gastroenterología", "Cardiología", "Hematología", "Oncología", "Cirugía general", "Nefrología", "Oftalmología", "Traumatología y ortopedia", "Psiquiatría", "Neurología", "Neurocirugía", "Neumología", "Hemodiálisis", "Hemodinamia"], hospitalization: true, emergency: true, laboratory: true, imaging: true }), "SESEQ_HOSPITAL_DIRECTORY"),
  facility("QTSSA012935", "Hospital General de San Juan del Río", "016", "San Juan del Río", "JS-02", "GENERAL_HOSPITAL", "Boulevard Luis Donaldo Colosio No. 422, Sagrado Corazón, San Juan del Río, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, hospital({ outpatientConsultation: true, specialties: ["Pediatría", "Neonatología", "Ginecoobstetricia", "Medicina interna", "Cirugía general", "Traumatología y ortopedia", "Nefrología", "Neurología", "Neurocirugía", "Hemodiálisis", "Endoscopia"], hospitalization: true, emergency: true, laboratory: true, imaging: true }), "SESEQ_HOSPITAL_DIRECTORY"),
  facility("QTSSA000475", "Hospital General de Cadereyta", "003", "Cadereyta de Montes", "JS-03", "GENERAL_HOSPITAL", "Carretera San Juan del Río–Xilitla, esquina Zaragoza, Cadereyta de Montes, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, hospital({ outpatientConsultation: true, specialties: ["Pediatría", "Ginecoobstetricia", "Medicina interna", "Cirugía general", "Traumatología y ortopedia", "Psicología", "Medicina integrada", "Telemedicina especializada"], hospitalization: true, emergency: true, laboratory: true, imaging: true }), "SESEQ_HOSPITAL_DIRECTORY"),
  facility("QTSSA001052", "Hospital General de Jalpan", "009", "Jalpan de Serra", "JS-04", "GENERAL_HOSPITAL", "Nicolás Bravo esquina Galeana, Alcantarillas, Jalpan de Serra, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, hospital({ outpatientConsultation: true, specialties: ["Pediatría", "Ginecoobstetricia", "Medicina interna", "Cirugía general", "Traumatología y ortopedia"], hospitalization: true, emergency: true, laboratory: true, imaging: true }), "SESEQ_HOSPITAL_DIRECTORY"),
  facility("QTSSA003451", "CESSA Amealco", "001", "Amealco de Bonfil", "JS-02", "CESSA", "Carretera Estatal Amealco–San Ildefonso 0+300, Amealco de Bonfil, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, primary({ generalMedicine: true, dentistry: true, nutrition: true, psychology: true, obstetricUltrasound: true, vaccination: true, xray: true, laboratorySampling: true, telemedicine: true, specialtyConsultation: true, traditionalMedicine: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA012923", "C.S. Satélite", "014", "Querétaro", "JS-01", "HEALTH_CENTER", "Calle Cordillera del Himalaya No. 3956, Colinas del Poniente, Querétaro, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, primary({ generalMedicine: true, dentistry: true, nutrition: true, psychology: true, obstetricUltrasound: true, vaccination: true, laboratorySampling: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA012602", "C.S. Emiliano Zapata", "006", "Corregidora", "JS-01", "HEALTH_CENTER", "Av. El Jacal s/n, Puerta Real 5ta. Sección, Corregidora, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, primary({ generalMedicine: true, dentistry: true, nutrition: false, psychology: true, obstetricUltrasound: false, vaccination: true, xray: false, laboratorySampling: false, telemedicine: false, specialtyConsultation: false, traditionalMedicine: false }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA000830", "C.S. Santa Bárbara", "006", "Corregidora", "JS-01", "HEALTH_CENTER", "Calle Luis Echeverría s/n, Santa Bárbara, Corregidora, Qro.", { days: "Lunes a domingo", hours: "L-V 08:00–20:00; S-D 08:00–19:00" }, primary({ generalMedicine: true, dentistry: true, nutrition: false, psychology: false, obstetricUltrasound: false, vaccination: true, xray: false, laboratorySampling: false, telemedicine: false, specialtyConsultation: false, traditionalMedicine: false }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA002551", "C.S. Oriente", "016", "San Juan del Río", "JS-02", "HEALTH_CENTER", "Av. Universidad esquina Av. Gandhi, La Floresta, San Juan del Río, Qro.", { days: "Lunes a domingo", hours: "24 horas" }, primary({ generalMedicine: true, dentistry: true, psychology: true, vaccination: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA000895", "C.S. Ezequiel Montes", "007", "Ezequiel Montes", "JS-03", "HEALTH_CENTER", "Calle Benito Juárez s/n, Centro, Ezequiel Montes, Qro.", { days: "Lunes a domingo", hours: "L-V 07:00–21:30; S-D 08:00–19:00" }, primary({ generalMedicine: true, dentistry: true, vaccination: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA001566", "C.S. Peñamiller", "013", "Peñamiller", "JS-03", "HEALTH_CENTER", "Av. López Portillo y Zaragoza s/n, Peñamiller, Qro.", { days: "Lunes a domingo", hours: "L-V 08:00–20:00; S-D 08:00–19:00" }, primary({ generalMedicine: true, dentistry: true, vaccination: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA002044", "C.S. San Joaquín", "015", "San Joaquín", "JS-03", "HEALTH_CENTER", "Calle Guadalupe Victoria s/n, San Joaquín, Qro.", { days: "Lunes a domingo", hours: "L-V 07:00–21:00; S-D 08:00–19:00" }, primary({ generalMedicine: true, dentistry: true, vaccination: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA002452", "C.S. Carrizalillo", "018", "Tolimán", "JS-03", "HEALTH_CENTER", "Carrizalillo, Tolimán, Qro.", { days: "Lunes a viernes", hours: "08:00–15:30" }, primary({ generalMedicine: true, vaccination: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA000405", "C.S. La Florida", "004", "Arroyo Seco", "JS-04", "HEALTH_CENTER", "Calle Zaragoza s/n, La Florida, Arroyo Seco, Qro.", { days: "Lunes a viernes", hours: "08:00–15:30" }, primary({ generalMedicine: true, dentistry: true, vaccination: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA001064", "C.S. Jalpan Urbano 1", "009", "Jalpan de Serra", "JS-04", "HEALTH_CENTER", "Calle Policarpo Olvera s/n, El Coco, Jalpan de Serra, Qro.", { days: "Lunes a domingo", hours: "L-V 08:00–21:00; S-D 08:00–19:00" }, primary({ generalMedicine: true, dentistry: true, psychology: true }), "SESEQ_PRIMARY_CARE_DIRECTORY"),
  facility("QTSSA012991", "C.S. Landa de Matamoros", "010", "Landa de Matamoros", "JS-04", "HEALTH_CENTER", "Barrio San Esteban, Landa de Matamoros, Qro.", { days: "Lunes a viernes", hours: "08:00–21:00" }, primary({ generalMedicine: true, dentistry: true, vaccination: true }), "SESEQ_PRIMARY_CARE_DIRECTORY")
];

const hgqSeed = SEED_FACILITIES.find(item => item.clues === "QTSSA001752");
hgqSeed.capacityEvidence.push(
  {
    clues: "QTSSA001752", metric: "consultationRooms", value: 32, unit: "consultorios",
    evidenceStatus: "PUBLISHED_HISTORICAL", currentOperationalStatus: "NOT_VERIFIED",
    observedOn: "2020-09-02",
    source: { sourceId: "INSABI_HGQ_OPENING_2020", sourceUrl: SOURCES.hgqOpening2020.url },
    note: "Dato de publicación de apertura; no se interpreta como inventario funcional vigente."
  },
  {
    clues: "QTSSA001752", metric: "consultationRooms", value: 37, unit: "consultorios",
    evidenceStatus: "PUBLISHED_HISTORICAL", currentOperationalStatus: "NOT_VERIFIED",
    observedOn: "2024-09",
    source: { sourceId: "DGPLADES_PMI_QRO_2024", sourceUrl: SOURCES.pmi.url },
    note: "Referencia del Plan Maestro 2024; se conserva separada del dato de apertura y no se usa como capacidad vigente."
  }
);

export const INSTITUTION_RESOURCE_SCOPES = [
  {
    id: "SESEQ-STATE-2025", institution: "SESEQ", scopeType: "STATEWIDE_PROGRAM_OUTPUT",
    metrics: { consultationsGeneralMedicine: 1215475, consultationsSpecialty: 185882, mobileUnitsReported: 64, mobileServiceLocalities: 544, peopleBenefitedByMobileServices: 245666, mobileMedicalDentalConsultations: 100011, mobileHealthPromotionActions: 416487, surgeries: 22837, births: 10876 },
    period: "Cuarto Informe de Gobierno 2025",
    source: { sourceId: "QUERETARO_4TO_INFORME_2025", url: SOURCES.stateReport.url },
    limitation: "Resultados de programa y periodo; no son capacidad instalada ni demanda diaria por establecimiento."
  },
  {
    id: "IMSS-QRO-2026", institution: "IMSS", scopeType: "STATEWIDE_INSTITUTIONAL_NETWORK",
    metrics: { populationServed: 1600000, familyMedicineUnits: 22, hospitals: 3, familyMedicineConsultationsPreviousYear: 2361000, specialtyConsultationsPreviousYear: 620000, surgeriesPreviousYear: 35419 },
    period: "Comunicado 29-04-2026; actividad del año previo",
    source: { sourceId: "IMSS_QRO_2026", url: SOURCES.imss.url },
    limitation: "Universo reportado por IMSS; no es excluyente respecto de población residente o de otras instituciones."
  },
  {
    id: "ISSSTE-REGION-II-2025", institution: "ISSSTE", scopeType: "INSTITUTIONAL_REGIONAL_RESOURCE_POOL",
    metrics: { potentialUsers: 184983, medicalUnits: 13, consultationRooms: 47, censableBeds: 90, operatingRooms: 3 },
    period: "Regionalización operativa ISSSTE 2025",
    source: { sourceId: "ISSSTE_REGIONALIZATION_2025", url: SOURCES.issste.url },
    limitation: "Recursos agregados de Región II; no deben asignarse a un hospital individual."
  }
];

export function municipalityFor(code) {
  return MUNICIPALITIES.find(item => item.code === String(code).padStart(3, "0")) || null;
}
