import test from "node:test";
import assert from "node:assert/strict";
import {
  buildHealthSystemRegistry,
  mergeFacilitySources,
  normalizeAreaAssignments,
  normalizeCluesRows,
  normalizeIterRows,
  normalizeSeseqRows,
  parseDelimitedText
} from "../../src/health-system/normalization.js";

test("CSV parser handles BOM, quoted delimiters, escaped quotes and multiline cells", () => {
  const rows = parseDelimitedText('\uFEFFCLUES,Nombre,Dirección\nQTSSA000001,"Centro, Norte","Calle 1\n""A"""\n');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].Nombre, "Centro, Norte");
  assert.equal(rows[0].Dirección, 'Calle 1\n"A"');
});

test("CLUES import filters entity 22 and keeps unreported fields null", () => {
  const rows = [
    { CLUES: "QTSSA000001", ENTIDAD: "22", NOM_MUN: "Querétaro", MUN: "14", NOM_ESTAB: "Centro A", TIPOLOGIA: "Centro de Salud" },
    { CLUES: "OTSSA000001", ENTIDAD: "20", NOM_MUN: "Oaxaca", MUN: "1" }
  ];
  const result = normalizeCluesRows(rows);
  assert.equal(result.length, 1);
  assert.equal(result[0].municipalityCode, "014");
  assert.equal(result[0].facilityType, "HEALTH_CENTER");
  assert.equal(result[0].latitude, null);
  assert.equal(result[0].operatingStatusRaw, null);
});

test("SESEQ import maps service booleans, schedules and unreported values", () => {
  const result = normalizeSeseqRows([{
    CLUES: "QTSSA000001", "Nombre Establecimiento": "C.S. Prueba",
    Municipio: "Querétaro", Jurisdicción: "1",
    "Días de Atención": "Lunes a viernes", "Horarios de Atención": "08:00 a 15:30",
    "C. Médica General": "SI", "C. de Odontólogica": "NO", "C. de Nutrición": "", "C. de Psicología": "SI", "S. Vacunación": "SI"
  }]);
  assert.equal(result[0].services.generalMedicine, true);
  assert.equal(result[0].services.dentistry, false);
  assert.equal(result[0].services.nutrition, null);
  assert.equal(result[0].services.psychology, true);
  assert.equal(result[0].services.vaccination, true);
  assert.equal(result[0].schedule.hours, "08:00 a 15:30");
});

test("ITER import normalizes locality keys and retains only Querétaro", () => {
  const result = normalizeIterRows([
    { ENTIDAD: "22", MUN: "014", NOM_MUN: "Querétaro", LOC: "1", NOM_LOC: "Santiago", POBTOT: "1,049,777", POBMAS: "500000", POBFEM: "549777" },
    { ENTIDAD: "20", MUN: "001", NOM_MUN: "Oaxaca", LOC: "1", NOM_LOC: "Oaxaca", POBTOT: "100" }
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].localityCode, "0001");
  assert.equal(result[0].populationTotal, 1049777);
});

test("source reconciliation matches by CLUES and exposes municipality conflicts", () => {
  const clues = normalizeCluesRows([{ CLUES: "QTSSA000001", ENTIDAD: "22", NOM_MUN: "Querétaro", NOM_ESTAB: "Centro A" }]);
  const seseq = normalizeSeseqRows([{ CLUES: "QTSSA000001", Municipio: "Corregidora", "Nombre Establecimiento": "Centro A" }]);
  const result = mergeFacilitySources(clues, seseq);
  assert.equal(result.reconciliation.matchedCount, 1);
  assert.equal(result.reconciliation.conflictCount, 1);
  assert.equal(result.reconciliation.conflicts[0].field, "municipality");
});

test("official catchment assignments require a matching locality and reject double assignment", () => {
  const localities = normalizeIterRows([
    { ENTIDAD: "22", MUN: "014", LOC: "1", NOM_MUN: "Querétaro", NOM_LOC: "Localidad A", POBTOT: "100" },
    { ENTIDAD: "22", MUN: "014", LOC: "2", NOM_MUN: "Querétaro", NOM_LOC: "Localidad B", POBTOT: "150" }
  ]);
  const assignment = {
    clues: "QTSSA000001", institution: "SESEQ", municipalityCode: "014", localityCode: "0001",
    assignmentMethod: "OFFICIAL_ASSIGNMENT", sourceName: "Jurisdicción sanitaria",
    sourceUrl: "https://example.gob.mx/adscripcion"
  };
  const result = normalizeAreaAssignments([assignment], localities);
  assert.equal(result[0].populationTotal, 100);
  assert.throws(() => normalizeAreaAssignments([
    assignment, { ...assignment, clues: "QTSSA000002" }
  ], localities), /Doble adscripción oficial/i);
});

test("registry has all municipalities and jurisdictions but does not invent catchments", () => {
  const registry = buildHealthSystemRegistry();
  assert.equal(registry.municipalities.length, 18);
  assert.equal(registry.jurisdictions.length, 4);
  assert.equal(registry.referencePopulation.totalPopulation, 2368467);
  assert.equal(registry.areaAssignments.length, 0);
  assert.equal(registry.reconciliation.completeStateCatalogVerified, false);
  assert.ok(registry.establishments.every(item => item.populationAssociation?.status === "NOT_ASSIGNED"));
});

test("facility capacity evidence preserves historical versus currently verified infrastructure", () => {
  const registry = buildHealthSystemRegistry({
    capacityObservations: [
      {
        clues: "QTSSA001752", metric: "censableBeds", value: 120, unit: "beds",
        evidenceStatus: "CURRENT_VERIFIED", currentOperationalStatus: "FUNCTIONAL",
        observedOn: "2026-12-01", sourceName: "Facility physical inventory",
        sourceUrl: "https://example.gob.mx/inventory"
      },
      {
        clues: "QTSSA001752", metric: "consultationRooms", value: 32, unit: "rooms",
        evidenceStatus: "PUBLISHED_HISTORICAL", currentOperationalStatus: "NOT_VERIFIED",
        observedOn: "2020-09-02", sourceName: "Hospital opening release",
        sourceUrl: "https://example.gob.mx/hospital-opening"
      }
    ]
  });
  const facility = registry.establishments.find(item => item.clues === "QTSSA001752");
  assert.equal(facility.capacity.censableBeds, 120);
  assert.equal(facility.capacity.consultationRooms, null);
  assert.equal(facility.capacityEvidence.length, 4);
});

test("capacity observations and referral edges reject unknown facilities", () => {
  assert.throws(() => buildHealthSystemRegistry({
    capacityObservations: [{
      clues: "QTSSA999999", metric: "censableBeds", value: 10, unit: "beds",
      evidenceStatus: "CURRENT_VERIFIED", currentOperationalStatus: "FUNCTIONAL",
      observedOn: "2026-12-01", sourceName: "Inventory", sourceUrl: "https://example.gob.mx"
    }]
  }), /CLUES de infraestructura no existe/i);
  assert.throws(() => buildHealthSystemRegistry({
    referralRelationships: [{
      originClues: "QTSSA001752", destinationClues: "QTSSA999999",
      institution: "SESEQ", relationshipType: "REFERRAL",
      effectiveDate: "2026-01-01", sourceName: "Referral map",
      sourceUrl: "https://example.gob.mx/referrals"
    }]
  }), /Relación de referencia incompleta o inválida/i);
});

test("documented referrals preserve direction, institution, type and citation", () => {
  const registry = buildHealthSystemRegistry({
    referralRelationships: [{
      originClues: "QTSSA001752", destinationClues: "QTSSA001740",
      institution: "SESEQ", relationshipType: "REFERRAL",
      serviceLine: "Pediatría y ginecoobstetricia",
      effectiveDate: "2026-01-01", sourceName: "Hospital referral protocol",
      sourceUrl: "https://example.gob.mx/referrals"
    }]
  });
  assert.equal(registry.referrals.length, 1);
  assert.equal(registry.referrals[0].originClues, "QTSSA001752");
  assert.equal(registry.referrals[0].destinationClues, "QTSSA001740");
  assert.equal(registry.referrals[0].institution, "SESEQ");
});
 
test("partial CLUES import never claims complete state coverage", () => {
  const registry = buildHealthSystemRegistry({
    cluesRows: [{ CLUES: "QTSSA000001", ENTIDAD: "22", NOM_MUN: "Querétaro", MUN: "014", NOM_ESTAB: "Centro de prueba" }]
  });
  assert.equal(registry.reconciliation.cluesSnapshotImported, true);
  assert.equal(registry.reconciliation.completeStateCatalogVerified, false);
  assert.equal(registry.reconciliation.completenessStatus, "CLUES_IMPORTED_REQUIRES_RECONCILIATION");
});
 
test("CLUES import enriches matching records with the seed reference and keeps provenance", () => {
  const registry = buildHealthSystemRegistry({
    cluesRows: [{
      CLUES: "QTSSA001752", ENTIDAD: "22", MUN: "014",
      NOM_MUN: "Querétaro", NOM_ESTAB: "Hospital General de Querétaro",
      INSTITUCION: "SESEQ", TIPOLOGIA: "Hospital"
    }]
  });
  const facility = registry.establishments.find(item => item.clues === "QTSSA001752");
  assert.equal(registry.reconciliation.matchedSeedReferenceCount, 1);
  assert.equal(facility.facilityType, "GENERAL_HOSPITAL");
  assert.ok(facility.services.specialties.length > 0);
  assert.ok(facility.sources.some(item => item.sourceId === "DGIS_CLUES"));
  assert.ok(facility.sources.some(item => item.sourceId === "SESEQ_HOSPITAL_DIRECTORY"));
});
 
test("officially assigned localities must point to an imported facility of the same institution", () => {
  assert.throws(() => buildHealthSystemRegistry({
    areaAssignments: [{
      clues: "QTSSA001752", institution: "IMSS", municipalityCode: "014", localityCode: "0001",
      assignmentMethod: "OFFICIAL_ASSIGNMENT", sourceName: "Institutional assignment",
      sourceUrl: "https://example.gob.mx/assignment"
    }],
    iterRows: [{ ENTIDAD: "22", MUN: "014", LOC: "1", NOM_MUN: "Querétaro", NOM_LOC: "Localidad A", POBTOT: "100" }]
  }), /institución de la adscripción no coincide/i);
});

test("SESEQ directory importer recognizes the published column set and all service flags", () => {
  const [facility] = normalizeSeseqRows([{
    Jurisdicción: "1",
    CLUES: "QTSSA000830",
    "Nombre Establecimiento": "C.S. Santa Barbara",
    Municipio: "Corregidora",
    Dirección: "Calle Luis Echeverria s/n",
    "Dias de Atención": "Lunes a Domingo",
    "Horarios de Atención": "L-V 8:00 a 20:00",
    "C. Médica General": "SI",
    "C. de Odontólogica": "SI",
    "C. de Nutrición": "NO",
    "C. de Psicología": "NO",
    "Ultrasonido Obstétrico": "NO",
    "S. Vacunación": "SI",
    "Rayos X": "NO",
    "Toma de Muestras Lab.": "NO",
    Telemedicina: "NO",
    "C. Especialidad": "NO",
    "Medicina Tradicional": "NO"
  }]);
  assert.equal(facility.clues, "QTSSA000830");
  assert.equal(facility.jurisdictionNumber, 1);
  assert.equal(facility.municipality, "Corregidora");
  assert.equal(facility.services.generalMedicine, true);
  assert.equal(facility.services.dentistry, true);
  assert.equal(facility.services.nutrition, false);
  assert.equal(facility.services.psychology, false);
  assert.equal(facility.services.obstetricUltrasound, false);
  assert.equal(facility.services.vaccination, true);
  assert.equal(facility.services.xray, false);
  assert.equal(facility.services.laboratorySampling, false);
  assert.equal(facility.services.telemedicine, false);
  assert.equal(facility.services.specialtyConsultation, false);
  assert.equal(facility.services.traditionalMedicine, false);
});
 
test("ITER locality import retains age, sex and health-affiliation aggregates without imputing suppressed values", () => {
  const [locality] = normalizeIterRows([{
    ENTIDAD: "22", MUN: "014", NOM_MUN: "Querétaro", LOC: "123", NOM_LOC: "Localidad de prueba",
    POBTOT: "1000", POBMAS: "480", POBFEM: "520",
    POB0_14: "210", POB15_64: "690", POB65_MAS: "100",
    P_60YMAS: "130", P_60YMAS_F: "75", P_60YMAS_M: "55",
    P_0A2: "22", P_0A2_F: "10", P_0A2_M: "12",
    P_18A24: "90", P_18A24_F: "45", P_18A24_M: "45",
    PDER_SS: "800", PSINDER: "200", PDER_IMSS: "500",
    PDER_ISTE: "100", PDER_ISTEE: "20", PDER_SEGP: "30",
    PDER_IMSSB: "0", PAFIL_IPRIV: "40", PAFIL_OTRA: "10",
    LATITUD: "20.5", LONGITUD: "-100.4"
  }]);
  assert.deepEqual(locality.ageStructure, {
    age0To14: 210, age15To64: 690, age65Plus: 100,
    age60Plus: 130, age60PlusFemale: 75, age60PlusMale: 55,
    age0To2: 22, age0To2Female: 10, age0To2Male: 12,
    age18To24: 90, age18To24Female: 45, age18To24Male: 45
  });
  assert.deepEqual(locality.healthAffiliation, {
    affiliatedTotal: 800, notAffiliated: 200, imss: 500, issste: 100,
    isssteState: 20, insabi: 30, imssBienestar: 0, pemexDefenseMarina: null,
    privateInstitution: 40, otherInstitution: 10
  });
  assert.equal(locality.latitude, 20.5);
  assert.equal(locality.longitude, -100.4);
  const [dmsLocality] = normalizeIterRows([{
    ENTIDAD: "22", MUN: "014", LOC: "125", POBTOT: "10",
    LATITUD: "20°35'12.000\"N", LONGITUD: "100°23'12.000\"W"
  }]);
  assert.ok(Math.abs(dmsLocality.latitude - (20 + 35 / 60 + 12 / 3600)) < 1e-8);
  assert.ok(Math.abs(dmsLocality.longitude - -(100 + 23 / 60 + 12 / 3600)) < 1e-8);
  const [suppressed] = normalizeIterRows([{
    ENTIDAD: "22", MUN: "014", LOC: "124", POBTOT: "4", POBMAS: "*", POBFEM: "*", PSINDER: "*"
  }]);
  assert.equal(suppressed.populationTotal, 4);
  assert.equal(suppressed.populationMale, null);
  assert.equal(suppressed.healthAffiliation.notAffiliated, null);
});
 
test("municipal and sanitary-jurisdiction summaries conserve the census reference population", () => {
  const registry = buildHealthSystemRegistry();
  assert.equal(registry.municipalities.reduce((sum, item) => sum + item.population2020, 0), 2368467);
  assert.equal(registry.jurisdictions.reduce((sum, item) => sum + item.censusPopulation2020, 0), 2368467);
  assert.deepEqual(registry.jurisdictions.map(item => item.municipalityCount), [4, 5, 5, 4]);
  const queretaro = registry.municipalities.find(item => item.code === "014");
  assert.equal(queretaro.facilityCountByInstitution.SESEQ, 3);
  assert.equal(queretaro.censusYear, 2020);
});

test("official locality catchment totals are attached to the matching facility and remain scoped", () => {
  const registry = buildHealthSystemRegistry({
    iterRows: [
      { ENTIDAD: "22", MUN: "014", LOC: "1", NOM_MUN: "Querétaro", NOM_LOC: "Localidad A", POBTOT: "100" },
      { ENTIDAD: "22", MUN: "014", LOC: "2", NOM_MUN: "Querétaro", NOM_LOC: "Localidad B", POBTOT: "150" }
    ],
    areaAssignments: [{
      clues: "QTSSA001752", municipalityCode: "014", localityCode: "0001",
      assignmentMethod: "OFFICIAL_ASSIGNMENT", sourceName: "Official jurisdiction list",
      sourceUrl: "https://example.gob.mx/adscripcion"
    }]
  });
  const facility = registry.establishments.find(item => item.clues === "QTSSA001752");
  assert.equal(facility.populationAssociation.status, "OFFICIAL_ASSIGNMENT_PRESENT");
  assert.equal(facility.populationAssociation.officialAssignedResidents, 100);
  assert.equal(facility.populationAssociation.assignedLocalityCount, 1);
  assert.equal(facility.populationAssociation.estimatedResidents, 0);
  assert.equal(registry.catchments.length, 1);
});
 
test("ITER special 9998/9999 rows remain municipal aggregates and cannot be assigned to facilities", () => {
  const rows = normalizeIterRows([
    { ENTIDAD: "22", MUN: "014", NOM_MUN: "Querétaro", LOC: "1", NOM_LOC: "Localidad normal", POBTOT: "100" },
    { ENTIDAD: "22", MUN: "014", NOM_MUN: "Querétaro", LOC: "9998", NOM_LOC: "Acumulado localidades de una vivienda", POBTOT: "12" },
    { ENTIDAD: "22", MUN: "014", NOM_MUN: "Querétaro", LOC: "9999", NOM_LOC: "Acumulado localidades de dos viviendas", POBTOT: "30" }
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(item => item.localityCode === "9998").localityType, "ONE_DWELLING_LOCALITIES_AGGREGATE");
  assert.equal(rows.find(item => item.localityCode === "9999").localityType, "TWO_DWELLING_LOCALITIES_AGGREGATE");
  assert.equal(rows.find(item => item.localityCode === "0001").assignableToFacility, true);
  assert.throws(() => buildHealthSystemRegistry({
    iterRows: [
      { ENTIDAD: "22", MUN: "014", LOC: "9998", NOM_MUN: "Querétaro", POBTOT: "12" }
    ],
    areaAssignments: [{
      clues: "QTSSA001752", municipalityCode: "014", localityCode: "9998",
      assignmentMethod: "OFFICIAL_ASSIGNMENT", sourceName: "Invalid aggregate assignment",
      sourceUrl: "https://example.gob.mx/invalid"
    }]
  }), /acumulados ITER 9998\/9999 no pueden asignarse/i);
});

test("CLUES import accepts official geographic keys and human-readable entity values", () => {
  const [facility] = normalizeCluesRows([{
    CLUES: "QTSSA000830",
    "CLAVE DE ENTIDAD": "22",
    ENTIDAD: "Querétaro",
    "CLAVE DE MUNICIPIO": "006",
    MUNICIPIO: "Corregidora",
    "CLAVE DE LOCALIDAD": "0001",
    LOCALIDAD: "Santa Bárbara",
    "NOMBRE DEL ESTABLECIMIENTO": "C.S. Santa Bárbara",
    "NOMBRE DE LA INSTITUCION": "Servicios de Salud del Estado de Querétaro",
    "NOMBRE DEL TIPO DE ESTABLECIMIENTO": "Centro de Salud",
    "ESTATUS DE OPERACION": "En operación"
  }]);
  assert.equal(facility.municipalityCode, "006");
  assert.equal(facility.localityCode, "0001");
  assert.equal(facility.name, "C.S. Santa Bárbara");
  assert.equal(facility.institution, "SESEQ");
  assert.equal(facility.facilityType, "HEALTH_CENTER");
  assert.equal(facility.operatingStatusRaw, "En operación");
});
