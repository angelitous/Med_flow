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
    "C. Médica General": "SI", "C. Odontológica": "NO", "C. de Nutrición": ""
  }]);
  assert.equal(result[0].services.generalMedicine, true);
  assert.equal(result[0].services.dentistry, false);
  assert.equal(result[0].services.nutrition, null);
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
  assert.equal(registry.reconciliation.completeStateCatalogImported, false);
  assert.ok(registry.establishments.every(item => item.populationAssociation?.status === "NOT_ASSIGNED"));
});
