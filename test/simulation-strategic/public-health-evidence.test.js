import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importQueretaroPublicHealthEvidence } from "../../simulation/strategic/government/public-health-evidence.js";

async function withDirectory(callback) {
  const directory = await mkdtemp(join(tmpdir(), "medflow-public-health-evidence-"));
  try { await callback(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

const extractedAt = "2027-01-01T12:00:00.000Z";

test("CONAPO municipal age-sex cohorts stream to municipal aggregates with reconstruction/projection status", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "conapo.csv");
    await writeFile(inputPath, [
      "ENT,MUN,ANIO,SEXO,GRUPO_EDAD,POB,DESCRIPCION",
      "22,014,2020,Hombres,0 a 4,100,not-retained",
      "22,014,2020,Mujeres,0 a 4,110,not-retained",
      "22,001,2040,Hombres,85 y más,150,not-retained",
      "22,001,2040,Mujeres,85 y más,170,not-retained",
      "11,001,2040,Hombres,85 y más,999,outside-state"
    ].join("\n") + "\n");
    const result = await importQueretaroPublicHealthEvidence({
      sourceId: "conapo_municipal_projections_2020_2040",
      inputPath,
      sourceVersion: "2024.05.09",
      outputDir: join(directory, "output"),
      extractedAt,
      mapping: {
        entityCode: "ENT",
        municipalityCode: "MUN",
        year: "ANIO",
        sex: "SEXO",
        ageGroup: "GRUPO_EDAD",
        population: "POB",
        populationUnit: "persons"
      }
    });
    const rows = result.outputCsv.trim().split(/\r?\n/);
    assert.equal(rows.length, 5);
    assert.match(rows[0], /municipality_code.*year.*sex.*age_group.*population.*evidence_type/);
    assert.match(result.outputCsv, /historical_demographic_reconstruction/);
    assert.match(result.outputCsv, /official_demographic_projection/);
    assert.equal(result.manifest.provenance.sourceRowCount, 5);
    assert.equal(result.manifest.provenance.includedQuerétaroRowCount, 4);
    assert.equal(result.manifest.provenance.excludedOtherEntityRowCount, 1);
    assert.equal(result.manifest.coverage.municipalityCount, 2);
    assert.equal(result.manifest.coverage.completeEighteenMunicipalityCoverage, false);
    assert.equal(result.manifest.evidence.populationUnit, "persons");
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
    assert.equal(result.manifest.governance.facilityIdentifiersRetained, false);
    assert.equal(result.manifest.governance.personalContactFieldsRetained, false);
    assert.equal(result.manifest.governance.addressFieldsRetained, false);
    assert.match(result.outputCsv, /operational_facility_count/);
    assert.match(result.outputCsv, /HOSPITAL/);
    assert.match(result.outputCsv, /IMSS-BIENESTAR/);
    assert.doesNotMatch(result.outputCsv, /22SSA000001|Hospital confidencial|Calle confidencial|Contacto confidencial/);
    assert.doesNotMatch(manifestText, /22SSA000001|Hospital confidencial|Calle confidencial|Contacto confidencial/);
  });
});

test("CONAPO loader rejects duplicate cohort cells and unsupported population units", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "duplicate.csv");
    await writeFile(inputPath, [
      "E,M,Y,S,A,P",
      "22,001,2025,M,0-4,100",
      "22,001,2025,M,0-4,101"
    ].join("\n"));
    const mapping = {
      entityCode: "E", municipalityCode: "M", year: "Y",
      sex: "S", ageGroup: "A", population: "P", populationUnit: "persons"
    };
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
    await writeFile(inputPath, "E,M,Y,S,A,P\n22,001,2040,M,85+,1\n");
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "conapo_municipal_projections_2020_2040", inputPath,
      sourceVersion: "2024.05.09", outputDir: join(directory, "out"),
      extractedAt, mapping: { entityCode: "UNKNOWN", municipalityCode: "M", year: "Y", sex: "S", ageGroup: "A", population: "P", populationUnit: "persons" }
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
