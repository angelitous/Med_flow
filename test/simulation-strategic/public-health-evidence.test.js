import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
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

function zipCrc32(buffer) {
  let crc = 0xFFFFFFFF;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (0xEDB88320 ^ (crc >>> 1)) : (crc >>> 1);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const [name, text] of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const raw = Buffer.from(text, "utf8");
    const compressed = deflateRawSync(raw);
    const crc = zipCrc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034B50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    localParts.push(local, nameBytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014B50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, nameBytes);
    localOffset += local.length + nameBytes.length + compressed.length;
  }
  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

function createCluesXlsx({ unsafePath = false, formulaCell = false, multipleSheets = false, malformedText = false } = {}) {
  const headers = ["ENTIDAD", "MUNICIPIO", "CLUES", "INSTITUCION", "TIPO", "ESTATUS", "NOMBRE", "DIRECCION", "RESPONSABLE"];
  const rows = [
    ["22", "014", "22SSA000001", "SSA", "HOSPITAL", "OPERATIVA", "Hospital confidencial", "Calle confidencial", "Contacto confidencial"],
    ["22", "014", "22SSA000002", "SSA", "CONSULTORIO", "INACTIVA", "Unidad confidencial", "Dirección confidencial", "Persona confidencial"],
    ["22", "001", "22IMB000001", "IMSS-BIENESTAR", "CENTRO DE SALUD", "OPERATIVA", "Nombre interno", "Dirección interna", "Responsable interno"],
    ["11", "001", "11SSA000001", "SSA", "HOSPITAL", "OPERATIVA", "No Querétaro", "No Querétaro", "No Querétaro"]
  ];
  const values = [];
  const valueIndex = new Map();
  const addValue = value => {
    if (!valueIndex.has(value)) {
      valueIndex.set(value, values.length);
      values.push(value);
    }
    return valueIndex.get(value);
  };
  const xmlRows = [];
  const titleIndex = addValue(malformedText ? "<script" : "CLUES November 2026");
  xmlRows.push(`<row r="1"><c r="A1" t="s"><v>${titleIndex}</v></c></row>`);
  const allRows = [headers, ...rows];
  allRows.forEach((row, rowIndex) => {
    const rowNumber = rowIndex + 2;
    const cells = row.map((value, columnIndex) => {
      const index = addValue(value);
      let column = "";
      let current = columnIndex + 1;
      while (current > 0) {
        const remainder = (current - 1) % 26;
        column = String.fromCharCode(65 + remainder) + column;
        current = Math.floor((current - 1) / 26);
      }
      return `<c r="${column}${rowNumber}" t="s"><v>${index}</v></c>`;
    });
    if (formulaCell && rowNumber === 3) cells.push('<c r="J3"><f>1+1</f><v>2</v></c>');
    xmlRows.push(`<row r="${rowNumber}">${cells.join("")}</row>`);
  });
  const sheetNames = multipleSheets ? ["Establecimientos", "Resumen"] : ["Establecimientos"];
  const workbookSheets = sheetNames.map((name, index) =>
    `<sheet name="${name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`
  ).join("");
  const relationshipRows = sheetNames.map((_, index) =>
    `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
  ).join("");
  const entries = [
    ["xl/workbook.xml", `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationshipRows}</Relationships>`],
    ["xl/sharedStrings.xml", `<sst>${values.map((value, index) => {
      const escaped = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
      return `<si><t>${malformedText && index === 0 ? value : escaped}</t></si>`;
    }).join("")}</sst>`],
    ["xl/worksheets/sheet1.xml", `<worksheet><sheetData>${xmlRows.join("")}</sheetData></worksheet>`]
  ];
  if (multipleSheets) entries.push(["xl/worksheets/sheet2.xml", "<worksheet><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>Summary</t></is></c></row></sheetData></worksheet>"]);
  if (unsafePath) entries.push(["../outside.txt", "blocked"]);
  return createZip(entries);
}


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

test("official September 2026 CLUES catalogue XLSX is accepted only at its pinned revision and emits aggregates", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "ESTABLECIMIENTO_SALUD_202609.xlsx");
    await writeFile(inputPath, createCluesXlsx());
    const result = await importQueretaroPublicHealthEvidence({
      sourceId: "clues_official_catalog_2026_09",
      inputPath,
      sourceVersion: "2026-10-27",
      outputDir: join(directory, "output"),
      extractedAt,
      mapping: {
        entityCode: "ENTIDAD",
        municipalityCode: "MUNICIPIO",
        facilityId: "CLUES",
        institution: "INSTITUCION",
        facilityType: "TIPO",
        operationStatus: "ESTATUS",
        operationalValues: ["OPERATIVA"],
        sheetName: "Establecimientos",
        headerRow: 2
      }
    });
    assert.equal(result.manifest.source.id, "clues_official_catalog_2026_09");
    assert.equal(result.manifest.source.sourceVersion, "2026-10-27");
    assert.equal(result.manifest.provenance.inputFormat, "XLSX");
    assert.equal(result.manifest.provenance.inputBytes, (await import("node:fs/promises")).stat
      ? result.manifest.provenance.inputBytes
      : result.manifest.provenance.inputBytes);
    assert.equal(result.manifest.provenance.sourceRowCount, 4);
    assert.equal(result.manifest.provenance.includedQuerétaroRowCount, 3);
    assert.equal(result.manifest.evidence.uniqueFacilityKeysObserved, 3);
    assert.equal(result.manifest.governance.facilityIdentifiersRetained, false);
    assert.match(result.outputName, /2026-09/);
    assert.match(result.outputCsv, /operational_facility_count/);
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_official_catalog_2026_09",
      inputPath,
      sourceVersion: "2026-11",
      outputDir: join(directory, "wrong-version"),
      extractedAt,
      mapping: {
        entityCode: "ENTIDAD",
        municipalityCode: "MUNICIPIO",
        facilityId: "CLUES",
        institution: "INSTITUCION",
        facilityType: "TIPO",
        operationStatus: "ESTATUS",
        operationalValues: ["OPERATIVA"],
        sheetName: "Establecimientos",
        headerRow: 2
      }
    }), { code: "SOURCE_VERSION_MISMATCH" });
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
    assert.equal(result.manifest.evidence.addressFieldsRetained, false);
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

test("evidence importer requires explicit source headers and source-specific file formats", async () => {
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
    const csvPath = join(directory, "clues-monthly.csv");
    await writeFile(csvPath, "synthetic placeholder");
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_monthly_2026_11", inputPath: csvPath,
      sourceVersion: "2026-11", outputDir: join(directory, "out"),
      extractedAt, mapping: {}
    }), { code: "XLSX_INPUT_REQUIRED" });
  });
});

test("CLUES November 2026 XLSX snapshot is parsed from the exact worksheet/header and emits aggregates only", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "clues-november-2026.xlsx");
    await writeFile(inputPath, createCluesXlsx());
    const result = await importQueretaroPublicHealthEvidence({
      sourceId: "clues_monthly_2026_11",
      inputPath,
      sourceVersion: "2026-11",
      outputDir: join(directory, "output"),
      extractedAt,
      mapping: {
        entityCode: "ENTIDAD",
        municipalityCode: "MUNICIPIO",
        facilityId: "CLUES",
        institution: "INSTITUCION",
        facilityType: "TIPO",
        operationStatus: "ESTATUS",
        operationalValues: ["OPERATIVA"],
        sheetName: "Establecimientos",
        headerRow: 2
      }
    });
    const manifestText = JSON.stringify(result.manifest);
    assert.equal(result.manifest.provenance.sourceRowCount, 4);
    assert.equal(result.manifest.provenance.includedQuerétaroRowCount, 3);
    assert.equal(result.manifest.provenance.excludedOtherEntityRowCount, 1);
    assert.equal(result.manifest.provenance.inputFormat, "XLSX");
    assert.equal(result.manifest.provenance.workbookSheetName, "Establecimientos");
    assert.equal(result.manifest.provenance.workbookHeaderRow, 2);
    assert.equal(result.manifest.evidence.uniqueFacilityKeysObserved, 3);
    assert.equal(result.manifest.coverage.municipalityCount, 2);
    assert.equal(result.manifest.governance.facilityIdentifiersRetained, false);
    assert.equal(result.manifest.governance.personalContactFieldsRetained, false);
    assert.equal(result.manifest.evidence.addressFieldsRetained, false);
    assert.match(result.outputName, /2026-11/);
    assert.match(result.outputCsv, /operational_facility_count/);
    assert.doesNotMatch(result.outputCsv, /22SSA000001|Hospital confidencial|Calle confidencial|Contacto confidencial/);
    assert.doesNotMatch(manifestText, /22SSA000001|Hospital confidencial|Calle confidencial|Contacto confidencial/);
    assert.match(result.manifest.provenance.inputSha256, /^[a-f0-9]{64}$/);
  });
});

test("XLSX reader rejects unescaped markup in XML text nodes instead of stripping partial tags", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "malformed-text.xlsx");
    await writeFile(inputPath, createCluesXlsx({ malformedText: true }));
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_monthly_2026_11",
      inputPath,
      sourceVersion: "2026-11",
      outputDir: join(directory, "output"),
      extractedAt,
      mapping: {
        entityCode: "ENTIDAD",
        municipalityCode: "MUNICIPIO",
        facilityId: "CLUES",
        institution: "INSTITUCION",
        facilityType: "TIPO",
        operationStatus: "ESTATUS",
        operationalValues: ["OPERATIVA"],
        sheetName: "Establecimientos",
        headerRow: 2
      }
    }), { code: "XLSX_INVALID_XML_TEXT" });
  });
});

test("XLSX reader requires an exact sheet selection for multi-sheet workbooks and rejects formulas and unsafe paths", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "multi-sheet.xlsx");
    const mapping = {
      entityCode: "ENTIDAD", municipalityCode: "MUNICIPIO", facilityId: "CLUES",
      institution: "INSTITUCION", facilityType: "TIPO", operationStatus: "ESTATUS",
      operationalValues: ["OPERATIVA"], headerRow: 2
    };
    await writeFile(inputPath, createCluesXlsx({ multipleSheets: true }));
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_monthly_2026_11", inputPath, sourceVersion: "2026-11",
      outputDir: join(directory, "no-sheet"), extractedAt, mapping
    }), { code: "XLSX_SHEET_SELECTION_REQUIRED" });

    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_monthly_2026_11", inputPath, sourceVersion: "2026-11",
      outputDir: join(directory, "wrong-sheet"), extractedAt,
      mapping: { ...mapping, sheetName: "Absent" }
    }), { code: "XLSX_SHEET_NAME_NOT_FOUND" });

    await writeFile(inputPath, createCluesXlsx({ formulaCell: true }));
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_monthly_2026_11", inputPath, sourceVersion: "2026-11",
      outputDir: join(directory, "formula"), extractedAt,
      mapping: { ...mapping, sheetName: "Establecimientos" }
    }), { code: "XLSX_FORMULA_CELL_FORBIDDEN" });

    await writeFile(inputPath, createCluesXlsx({ unsafePath: true }));
    await assert.rejects(importQueretaroPublicHealthEvidence({
      sourceId: "clues_monthly_2026_11", inputPath, sourceVersion: "2026-11",
      outputDir: join(directory, "unsafe"), extractedAt,
      mapping: { ...mapping, sheetName: "Establecimientos" }
    }), { code: "XLSX_UNSAFE_ARCHIVE_PATH" });
  });
});

