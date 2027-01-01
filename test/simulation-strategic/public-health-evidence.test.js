import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importQueretaroPublicHealthEvidence } from "../../simulation/strategic/government/public-health-evidence.js";

const AGE_GROUPS = [
  "00-04", "05-09", "10-14", "15-19", "20-24", "25-29",
  "30-34", "35-39", "40-44", "45-49", "50-54", "55-59",
  "60-64", "65-69", "70-74", "75-79", "80-84", "85+"
];
const AGE_HEADERS = [
  "pob_00_04", "pob_05_09", "pob_10_14", "pob_15_19", "pob_20_24", "pob_25_29",
  "pob_30_34", "pob_35_39", "pob_40_44", "pob_45_49", "pob_50_54", "pob_55_59",
  "pob_60_64", "pob_65_69", "pob_70_74", "pob_75_79", "pob_80_84", "pob_85_mm"
];
const extractedAt = "2027-01-01T12:00:00.000Z";

async function withDirectory(callback) {
  const directory = await mkdtemp(join(tmpdir(), "medflow-public-health-evidence-"));
  try { await callback(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

function conapoMapping(overrides = {}) {
  return {
    municipalityCode: "cvegeo",
    year: "ano",
    sex: "sexo",
    totalPopulation: "pob_total",
    populationUnit: "persons",
    ageColumns: Object.fromEntries(AGE_GROUPS.map((ageGroup, index) => [ageGroup, AGE_HEADERS[index]])),
    ...overrides
  };
}

function wideConapoRow({ municipalityCode, year, sex, firstAgePopulation = 100, totalPopulation = firstAgePopulation }) {
  const values = AGE_HEADERS.map((_, index) => index === 0 ? firstAgePopulation : 0);
  return [municipalityCode, year, sex, ...values, totalPopulation, "not-retained"].join(",");
}

const conapoHeader = [
  "cvegeo", "ano", "sexo", ...AGE_HEADERS, "pob_total", "descripcion"
].join(",");

test("CONAPO wide municipal age-sex records stream to 18 cohort rows with reconciled totals", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "conapo.csv");
    await writeFile(inputPath, [
      conapoHeader,
      wideConapoRow({ municipalityCode: "22014", year: 2020, sex: "HOMBRES", firstAgePopulation: 100, totalPopulation: 100 }),
      wideConapoRow({ municipalityCode: "22014", year: 2020, sex: "MUJERES", firstAgePopulation: 110, totalPopulation: 110 }),
      wideConapoRow({ municipalityCode: "22001", year: 2040, sex: "HOMBRES", firstAgePopulation: 150, totalPopulation: 150 }),
      wideConapoRow({ municipalityCode: "22001", year: 2040, sex: "MUJERES", firstAgePopulation: 170, totalPopulation: 170 }),
      wideConapoRow({ municipalityCode: "11001", year: 2040, sex: "HOMBRES", firstAgePopulation: 999, totalPopulation: 999 })
    ].join("\n") + "\n");
    const result = await importQueretaroPublicHealthEvidence({
      sourceId: "conapo_municipal_projections_2020_2040",
      inputPath,
      sourceVersion: "2024.05.09",
      outputDir: join(directory, "output"),
      extractedAt,
      mapping: conapoMapping()
    });
    const rows = result.outputCsv.trim().split(/\r?\n/);
    assert.equal(rows.length, 4 * 18 + 1);
    assert.match(rows[0], /municipality_code.*year.*sex.*age_group.*population.*reported_total_population.*evidence_type/);
    assert.match(result.outputCsv, /historical_demographic_reconstruction/);
    assert.match(result.outputCsv, /official_demographic_projection/);
    assert.match(result.outputCsv, /00-04,100,100,historical_demographic_reconstruction/);
    assert.match(result.outputCsv, /85\+,0,100,historical_demographic_reconstruction/);
    assert.equal(result.manifest.provenance.sourceRowCount, 5);
    assert.equal(result.manifest.provenance.includedQuerétaroRowCount, 4);
    assert.equal(result.manifest.provenance.excludedOtherEntityRowCount, 1);
    assert.equal(result.manifest.provenance.outputRowCount, 72);
    assert.equal(result.manifest.coverage.municipalityCount, 2);
    assert.equal(result.manifest.coverage.completeEighteenMunicipalityCoverage, false);
    assert.equal(result.manifest.evidence.populationUnit, "persons");
    assert.equal(result.manifest.evidence.reconciledMunicipalityYearSexRecords, 4);
    assert.deepEqual(result.manifest.evidence.ageGroups, AGE_GROUPS);
    assert.equal(result.manifest.governance.rawRowsRetained, false);
    assert.equal(result.manifest.governance.institutionalImportAllowed, false);
    assert.equal(result.manifest.governance.clinicalCoreWritebackAllowed, false);
    assert.ok(!result.outputCsv.includes("not-retained"));
    assert.ok(!JSON.stringify(result.manifest).includes(inputPath));
    assert.match(result.manifest.provenance.inputSha256, /^[a-f0-9]{64}$/);
  });
});

test("CLUES annual snapshot emits municipal facility counts and discards names, IDs, addresses and contacts", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "clues.csv");
    await writeFile(inputPath, [
      "ENTIDAD,MUNICIPIO,CLUES,INSTITUCION,TIPO,ESTATUS,NOMBRE,DIRECCION,RESPONSABLE",
      "22,014,22SSA000001,SSA,HOSPITAL,1 - EN OPERACIÓN,Hospital confidencial,Calle confidencial,Contacto confidencial",
      "22,014,22SSA000002,SSA,CONSULTORIO,2 - FUERA DE OPERACIÓN,Unidad confidencial,Dirección confidencial,Persona confidencial",
      "22,001,22IMB000001,IMSS-BIENESTAR,CENTRO DE SALUD,1 - EN OPERACIÓN,Nombre interno,Dirección interna,Responsable interno",
      "11,001,11SSA000001,SSA,HOSPITAL,1 - EN OPERACIÓN,No Querétaro,No Querétaro,No Querétaro"
    ].join("\n") + "\n");
    const result = await importQueretaroPublicHealthEvidence({
      sourceId: "clues_annual_2025",
      inputPath,
      sourceVersion: "2025-annual-close-v2026.05.12",
      outputDir: join(directory, "output"),
      extractedAt,
      mapping: {
        entityCode: "ENTIDAD",
        municipalityCode: "MUNICIPIO",
        facilityId: "CLUES",
        institution: "INSTITUCION",
        facilityType: "TIPO",
        operationStatus: "ESTATUS",
        operationalValues: ["1 - EN OPERACIÓN"]
      }
    });
    const manifestText = JSON.stringify(result.manifest);
    assert.equal(result.manifest.provenance.sourceRowCount, 4);
    assert.equal(result.manifest.provenance.includedQuerétaroRowCount, 3);
    assert.equal(result.manifest.provenance.excludedOtherEntityRowCount, 1);
    assert.equal(result.manifest.evidence.uniqueFacilityKeysObserved, 3);
    assert.equal(result.manifest.coverage.municipalityCount, 2);
    assert.equal(result.manifest.governance.rowLevelFacilityIdentifiersRetained, false);
    assert.equal(result.manifest.governance.personalContactFieldsRetained, false);
    assert.equal(result.manifest.governance.addressFieldsRetained, false);
    assert.match(result.outputCsv, /operational_facility_count/);
    assert.match(result.outputCsv, /HOSPITAL/);
    assert.match(result.outputCsv, /IMSS-BIENESTAR/);
    assert.doesNotMatch(result.outputCsv, /22SSA000001|Hospital confidencial|Calle confidencial|Contacto confidencial/);
    assert.doesNotMatch(manifestText, /22SSA000001|Hospital confidencial|Calle confidencial|Contacto confidencial/);
  });
});

test("CONAPO loader rejects duplicate municipality-year-sex records and unsupported population units", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "duplicate.csv");
    await writeFile(inputPath, [
      conapoHeader,
      wideConapoRow({ municipalityCode: "22001", year: 2025, sex: "HOMBRES", firstAgePopulation: 100, totalPopulation: 100 }),
      wideConapoRow({ municipalityCode: "22001", year: 2025, sex: "HOMBRES", firstAgePopulation: 101, totalPopulation: 101 })
    ].join("\n"));
    const mapping = conapoMapping();
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "conapo_municipal_projections_2020_2040", inputPath,
      sourceVersion: "2024.05.09", outputDir: join(directory, "out"),
      extractedAt, mapping
    }), { code: "DUPLICATE_DEMOGRAPHIC_CELL" });
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "conapo_municipal_projections_2020_2040", inputPath,
      sourceVersion: "2024.05.09", outputDir: join(directory, "out"),
      extractedAt, mapping: { ...mapping, populationUnit: "unknown" }
    }), { code: "POPULATION_UNIT_REQUIRED" });
  });
});

test("CONAPO loader rejects cohort totals that do not reconcile to reported population", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "non-reconciled.csv");
    await writeFile(inputPath, [
      conapoHeader,
      wideConapoRow({ municipalityCode: "22001", year: 2025, sex: "MUJERES", firstAgePopulation: 100, totalPopulation: 101 })
    ].join("\n"));
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "conapo_municipal_projections_2020_2040", inputPath,
      sourceVersion: "2024.05.09", outputDir: join(directory, "out"),
      extractedAt, mapping: conapoMapping()
    }), { code: "DEMOGRAPHIC_TOTAL_MISMATCH" });
  });
});

test("CLUES loader rejects duplicated facility keys and does not silently infer operational status", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "duplicate-clues.csv");
    await writeFile(inputPath, [
      "E,M,ID,INST,TYPE,STATUS",
      "22,001,22SSA000001,SSA,HOSPITAL,OPEN",
      "22,001,22SSA000001,SSA,HOSPITAL,OPEN"
    ].join("\n"));
    const mapping = {
      entityCode: "E", municipalityCode: "M", facilityId: "ID",
      institution: "INST", facilityType: "TYPE", operationStatus: "STATUS",
      operationalValues: ["1 - EN OPERACIÓN"]
    };
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_annual_2025", inputPath,
      sourceVersion: "2025-annual-close-v2026.05.12",
      outputDir: join(directory, "out"), extractedAt, mapping
    }), { code: "DUPLICATE_FACILITY_IDENTIFIER" });
  });
});

test("evidence importer requires explicit source headers and refuses the unparsed XLSX monthly CLUES snapshot", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "conapo.csv");
    await writeFile(inputPath, [conapoHeader, wideConapoRow({
      municipalityCode: "22001", year: 2040, sex: "HOMBRES", firstAgePopulation: 1, totalPopulation: 1
    })].join("\n"));
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "conapo_municipal_projections_2020_2040", inputPath,
      sourceVersion: "2024.05.09", outputDir: join(directory, "out"),
      extractedAt,
      mapping: conapoMapping({
        municipalityCode: "UNKNOWN_MUNICIPALITY_HEADER"
      })
    }), { code: "MAPPED_COLUMN_NOT_FOUND" });
    const xlsxPath = join(directory, "clues.xlsx");
    await writeFile(xlsxPath, "synthetic placeholder");
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_monthly_2026_11", inputPath: xlsxPath,
      sourceVersion: "2026-11", outputDir: join(directory, "out"),
      extractedAt, mapping: {}
    }), { code: "UNSUPPORTED_PUBLIC_EVIDENCE_SOURCE" });
  });
});
