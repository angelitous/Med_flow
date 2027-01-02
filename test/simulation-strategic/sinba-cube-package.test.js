import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { importSinbaCubePackage } from "../../simulation/strategic/government/sinba-cube-package.js";

const HASH = value => createHash("sha256").update(value).digest("hex");
const extractedAt = "2027-01-02T16:00:00.000Z";

async function withDirectory(callback) {
  const directory = await mkdtemp(join(tmpdir(), "medflow-sinba-intake-"));
  try { await callback(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

function crc32(buffer) {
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
    const crc = crc32(raw);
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

function createWorkbook(headers, rows) {
  const values = [];
  const valueIndexes = new Map();
  const add = value => {
    const text = String(value);
    if (!valueIndexes.has(text)) {
      valueIndexes.set(text, values.length);
      values.push(text);
    }
    return valueIndexes.get(text);
  };
  const xmlRows = [];
  xmlRows.push('<row r="1"><c r="A1" t="s"><v>' + add("Official CLUES crosswalk fixture") + '</v></c></row>');
  const allRows = [headers, ...rows];
  allRows.forEach((row, rowIndex) => {
    const rowNumber = rowIndex + 2;
    const cells = row.map((value, columnIndex) => {
      let column = "";
      let current = columnIndex + 1;
      while (current > 0) {
        const remainder = (current - 1) % 26;
        column = String.fromCharCode(65 + remainder) + column;
        current = Math.floor((current - 1) / 26);
      }
      return '<c r="' + column + rowNumber + '" t="s"><v>' + add(value) + '</v></c>';
    });
    xmlRows.push('<row r="' + rowNumber + '">' + cells.join("") + '</row>');
  });
  const sharedStrings = '<sst count="' + values.length + '" uniqueCount="' + values.length + '">' +
    values.map(value => '<si><t>' + value.replaceAll("&", "&amp;").replaceAll("<", "&lt;") + '</t></si>').join("") +
    '</sst>';
  return createZip([
    ["xl/workbook.xml", '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Establecimientos" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ["xl/sharedStrings.xml", sharedStrings],
    ["xl/worksheets/sheet1.xml", '<worksheet><sheetData>' + xmlRows.join("") + '</sheetData></worksheet>']
  ]);
}

function cluesMapping() {
  return {
    sheetName: "Establecimientos",
    headerRow: 2,
    entityCode: "ENTIDAD",
    municipalityCode: "MUNICIPIO",
    facilityId: "CLUES",
    institution: "INSTITUCION",
    institutionAliases: {
      "SSA": "SSA",
      "IMSS-BIENESTAR": "OPD_IMSS_BIENESTAR"
    },
    facilityPrefixAliases: {
      "22SSA": "SSA",
      "22IMB": "OPD_IMSS_BIENESTAR"
    }
  };
}

function makeContract({ sourceText, dictionaryText, descriptorText, universeText, cluesBytes, overrides = {} }) {
  return {
    sourceId: "sinba_sis_consolidated_2025",
    sourceVersion: "2026-12-15",
    publicationLabel: "PRELIMINAR",
    dataValidationStatus: "PRELIMINARY_PENDING_ENTITY_AND_FEDERAL_PROGRAM_VALIDATION",
    periodYear: 2025,
    institutionalUniverse: "SSA_AND_OPD_IMSS_BIENESTAR",
    expectedInstitutionCodes: ["SSA", "OPD_IMSS_BIENESTAR"],
    expectedMonths: [1, 2],
    institutionalUniverseEvidenceSha256: HASH(universeText),
    geography: {
      stateCode: "22",
      level: "MEDICAL_UNIT",
      codeSystem: "CLUES_11_CHARACTER",
      facilityToMunicipalityCrosswalkSha256: HASH(cluesBytes),
      facilityCrosswalkVersion: "2026-10-27"
    },
    mapping: {
      institutionAliases: {
        "SSA": "SSA",
        "SECRETARIA DE SALUD": "SSA",
        "IMSS-BIENESTAR": "OPD_IMSS_BIENESTAR",
        "OPD IMSS-BIENESTAR": "OPD_IMSS_BIENESTAR"
      },
      dimensionValueAllowlist: {
        serviceLine: ["CONSULTA GENERAL"]
      },
      dimensions: {
        entityCode: "ENTIDAD",
        geographyCode: "MUNICIPIO",
        facilityId: "CLUES",
        institution: "INSTITUCION",
        year: "ANIO",
        month: "MES",
        serviceLine: "SERVICIO"
      },
      measure: {
        variableCode: "CONSULTA_GENERAL",
        unit: "consultas",
        semanticType: "additive_flow",
        aggregationRule: "sum_mutually_exclusive_detail_rows",
        valueColumn: "VALOR",
        mutuallyExclusiveDimensions: ["facilityId", "institution", "year", "month", "serviceLine"],
        excludeSubtotalRows: true,
        subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL", "TOTAL GENERAL"] }
      }
    },
    variableDictionarySha256: HASH(dictionaryText),
    sourceDescriptorSha256: HASH(descriptorText),
    sourceFileSha256: HASH(sourceText),
    sourceFileBytes: Buffer.byteLength(sourceText),
    extractedAt,
    ...overrides
  };
}

async function setSsaOnlyUniverse(fixture) {
  const universeText = JSON.stringify({ institutions: ["SSA"] });
  await writeFile(fixture.universePath, universeText);
  fixture.contract.institutionalUniverse = "SSA_ONLY";
  fixture.contract.expectedInstitutionCodes = ["SSA"];
  fixture.contract.institutionalUniverseEvidenceSha256 = HASH(universeText);
  fixture.contract.mapping.institutionAliases = {
    "SSA": "SSA",
    "SECRETARIA DE SALUD": "SSA"
  };
}

async function buildFixture(directory, overrides = {}) {
  const crosswalkHeaders = ["ENTIDAD", "MUNICIPIO", "CLUES", "INSTITUCION", "NOMBRE", "DIRECCION", "CONTACTO"];
  const crosswalkRows = [
    ["22", "014", "22SSA000001", "SSA", "Hospital confidencial", "Calle confidencial", "Contacto confidencial"],
    ["22", "014", "22SSA000002", "SSA", "Unidad confidencial", "Calle confidencial", "Contacto confidencial"],
    ["22", "001", "22IMB000001", "IMSS-BIENESTAR", "Unidad IMB", "Calle interna", "Responsable interno"],
    ["11", "001", "11SSA000001", "SSA", "Otro estado", "No Querétaro", "No Querétaro"]
  ];
  const cluesBytes = createWorkbook(crosswalkHeaders, crosswalkRows);
  const cluesPath = join(directory, "ESTABLECIMIENTO_SALUD_202609.xlsx");
  await writeFile(cluesPath, cluesBytes);

  const sourceText = [
    "ENTIDAD,MUNICIPIO,CLUES,INSTITUCION,ANIO,MES,SERVICIO,VALOR,TIPO_FILA",
    "22,014,22SSA000001,SECRETARIA DE SALUD,2025,1,CONSULTA GENERAL,12,DETALLE",
    "22,014,22SSA000002,SSA,2025,1,CONSULTA GENERAL,3,DETALLE",
    "22,001,22IMB000001,IMSS-BIENESTAR,2025,2,CONSULTA GENERAL,7,DETALLE",
    "22,014,22SSA000001,SSA,2025,1,CONSULTA GENERAL,100,TOTAL",
    "11,001,11SSA000001,SSA,2025,1,CONSULTA GENERAL,99,DETALLE"
  ].join("\n") + "\n";
  const sourcePath = join(directory, "sinba-sis.csv");
  await writeFile(sourcePath, sourceText);
  const dictionaryText = JSON.stringify({ CONSULTA_GENERAL: { unit: "consultas", additive: true } });
  const descriptorText = JSON.stringify({ product: "SIS", version: "2025", monthly: true });
  const universeText = JSON.stringify({ institutions: ["SSA", "OPD_IMSS_BIENESTAR"] });
  const dictionaryPath = join(directory, "dictionary.json");
  const descriptorPath = join(directory, "descriptor.json");
  const universePath = join(directory, "institution-universe.json");
  await Promise.all([
    writeFile(dictionaryPath, dictionaryText),
    writeFile(descriptorPath, descriptorText),
    writeFile(universePath, universeText)
  ]);
  const contract = makeContract({ sourceText, dictionaryText, descriptorText, universeText, cluesBytes, overrides });
  return {
    contract, sourcePath, cluesPath, dictionaryPath, descriptorPath, universePath,
    cluesMapping: cluesMapping(), sourceText, cluesBytes
  };
}

test("SINBA intake reconciles each medical-unit key to official CLUES and writes only municipality aggregates", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const result = await importSinbaCubePackage({
      contract: fixture.contract,
      sourcePath: fixture.sourcePath,
      dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath,
      institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath,
      cluesMapping: fixture.cluesMapping
    });
    assert.equal(result.manifest.status, "RESEARCH_STAGING_AGGREGATES_CREATED");
    assert.equal(result.manifest.quality.status, "STAGED_REVIEW_REQUIRED_COVERAGE_GAPS");
    assert.equal(result.manifest.quality.municipalityCoverageComplete, false);
    assert.equal(result.manifest.coverage.allStateMunicipalitiesRepresented, false);
    assert.equal(result.manifest.quality.sourceRows, 5);
    assert.equal(result.manifest.quality.includedUnitRows, 3);
    assert.equal(result.manifest.quality.excludedSubtotalRows, 1);
    assert.equal(result.manifest.quality.excludedOtherEntityRows, 1);
    assert.deepEqual(result.manifest.coverage.observedMonths, [1, 2]);
    assert.deepEqual(result.manifest.coverage.observedInstitutionCodes, ["OPD_IMSS_BIENESTAR", "SSA"]);
    assert.equal(result.manifest.coverage.uniqueCluesFacilitiesMatched, 3);
    assert.match(result.outputCsv, /22014,Pedro Escobedo,SSA,2025,1/);
    assert.match(result.outputCsv, /22001,Amealco de Bonfil,OPD_IMSS_BIENESTAR,2025,2/);
    assert.match(result.outputCsv, /CONSULTA_GENERAL,15,,/);
    assert.doesNotMatch(result.outputCsv, /22SSA000001|22SSA000002|22IMB000001|Hospital confidencial|Calle confidencial|Contacto confidencial/);
    assert.doesNotMatch(JSON.stringify(result.manifest), /22SSA000001|22SSA000002|22IMB000001|Hospital confidencial|Calle confidencial|Contacto confidencial/);
    assert.equal(result.manifest.governance.calibrationEligible, false);
    assert.equal(result.manifest.governance.databaseImportPerformed, false);
    assert.equal(result.manifest.governance.rawCluesIdentifiersRetained, false);
  });
});

test("SINBA intake fails closed when source, dictionary, descriptor, institution evidence or CLUES hashes drift", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const wrongSource = { ...fixture.contract, sourceFileSha256: "a".repeat(64) };
    await assert.rejects(importSinbaCubePackage({
      contract: wrongSource, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    }), { code: "SINBA_SOURCE_CHECKSUM_MISMATCH" });
    const wrongDictionary = { ...fixture.contract, variableDictionarySha256: "b".repeat(64) };
    await assert.rejects(importSinbaCubePackage({
      contract: wrongDictionary, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    }), { code: "SINBA_DICTIONARY_CHECKSUM_MISMATCH" });
    const wrongClues = {
      ...fixture.contract,
      geography: { ...fixture.contract.geography, facilityToMunicipalityCrosswalkSha256: "c".repeat(64) }
    };
    await assert.rejects(importSinbaCubePackage({
      contract: wrongClues, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    }), { code: "SINBA_CLUES_CHECKSUM_MISMATCH" });
  });
});

test("SINBA intake fails closed for unknown facilities, institution drift and wrong municipal crosswalk", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const original = await (await import("node:fs/promises")).readFile(fixture.sourcePath, "utf8");
    const unknownFacility = original.replace("22SSA000001", "22SSA999999");
    await writeFile(fixture.sourcePath, unknownFacility);
    fixture.contract.sourceFileSha256 = HASH(unknownFacility);
    fixture.contract.sourceFileBytes = Buffer.byteLength(unknownFacility);
    await assert.rejects(importSinbaCubePackage({
      contract: fixture.contract, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    }), { code: "SINBA_CLUES_KEY_NOT_FOUND" });
  });
});


test("SINBA intake rejects a source institution that conflicts with the CLUES institution", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const source = fixture.sourceText.replace(
      "22,014,22SSA000001,SECRETARIA DE SALUD,2025,1",
      "22,014,22SSA000001,IMSS-BIENESTAR,2025,1"
    );
    await writeFile(fixture.sourcePath, source);
    fixture.contract.sourceFileSha256 = HASH(source);
    fixture.contract.sourceFileBytes = Buffer.byteLength(source);
    await assert.rejects(importSinbaCubePackage({
      contract: fixture.contract, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    }), { code: "SINBA_CLUES_INSTITUTION_MISMATCH" });
  });
});

test("SINBA intake rejects a source category value that is not in the exact dictionary", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const source = fixture.sourceText.replace("CONSULTA GENERAL", "UNMAPPED FREE TEXT");
    await writeFile(fixture.sourcePath, source);
    fixture.contract.sourceFileSha256 = HASH(source);
    fixture.contract.sourceFileBytes = Buffer.byteLength(source);
    await assert.rejects(importSinbaCubePackage({
      contract: fixture.contract, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    }), { code: "SINBA_CATEGORY_VALUE_NOT_IN_DICTIONARY" });
  });
});

test("SINBA intake rejects a source municipality that conflicts with the CLUES facility crosswalk", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const source = fixture.sourceText.replace(
      "22,014,22SSA000001,SECRETARIA DE SALUD,2025,1",
      "22,001,22SSA000001,SECRETARIA DE SALUD,2025,1"
    );
    await writeFile(fixture.sourcePath, source);
    fixture.contract.sourceFileSha256 = HASH(source);
    fixture.contract.sourceFileBytes = Buffer.byteLength(source);
    await assert.rejects(importSinbaCubePackage({
      contract: fixture.contract, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    }), { code: "SINBA_CLUES_MUNICIPALITY_MISMATCH" });
  });
});

test("monthly SIS reports missing months as a coverage blocker and never fills them with zero", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const source = [
      "ENTIDAD,MUNICIPIO,CLUES,INSTITUCION,ANIO,MES,SERVICIO,VALOR,TIPO_FILA",
      "22,014,22SSA000001,SSA,2025,1,CONSULTA GENERAL,12,DETALLE"
    ].join("\n") + "\n";
    await writeFile(fixture.sourcePath, source);
    fixture.contract.sourceFileSha256 = HASH(source);
    fixture.contract.sourceFileBytes = Buffer.byteLength(source);
    const result = await importSinbaCubePackage({
      contract: fixture.contract, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    });
    assert.equal(result.manifest.quality.status, "STAGED_REVIEW_REQUIRED_COVERAGE_GAPS");
    assert.deepEqual(result.manifest.coverage.missingExpectedMonths, [2]);
    assert.equal(result.manifest.governance.calibrationEligible, false);
    assert.doesNotMatch(result.outputCsv, /,0,|,0\.0,/);
  });
});

test("non-additive monthly snapshots retain only the declared latest month", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const source = [
      "ENTIDAD,MUNICIPIO,CLUES,INSTITUCION,ANIO,MES,SERVICIO,VALOR,TIPO_FILA",
      "22,014,22SSA000001,SSA,2025,1,DIABETES CONTROL,10,DETALLE",
      "22,014,22SSA000001,SSA,2025,2,DIABETES CONTROL,12,DETALLE"
    ].join("\n") + "\n";
    await writeFile(fixture.sourcePath, source);
    fixture.contract.sourceFileSha256 = HASH(source);
    fixture.contract.sourceFileBytes = Buffer.byteLength(source);
    await setSsaOnlyUniverse(fixture);
    fixture.contract.mapping.dimensionValueAllowlist = { serviceLine: ["DIABETES CONTROL"] };
    fixture.contract.mapping.measure = {
      variableCode: "DIABETES_CONTROL",
      unit: "personas en control",
      semanticType: "non_additive_snapshot",
      aggregationRule: "select_latest_month_in_period",
      valueColumn: "VALOR",
      snapshotMonth: 2,
      mutuallyExclusiveDimensions: ["facilityId", "institution", "year", "month", "serviceLine"],
      excludeSubtotalRows: true,
      subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL"] }
    };
    const result = await importSinbaCubePackage({
      contract: fixture.contract, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    });
    assert.equal(result.manifest.quality.excludedNonSnapshotMonths, 1);
    assert.match(result.outputCsv, /,2025,2,DIABETES CONTROL,12,/);
    assert.doesNotMatch(result.outputCsv, /,2025,1,DIABETES CONTROL/);
  });
});

test("additive small cells are suppressed after municipal aggregation", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const source = [
      "ENTIDAD,MUNICIPIO,CLUES,INSTITUCION,ANIO,MES,SERVICIO,VALOR,TIPO_FILA",
      "22,014,22SSA000001,SSA,2025,1,CONSULTA GENERAL,2,DETALLE"
    ].join("\n") + "\n";
    await writeFile(fixture.sourcePath, source);
    fixture.contract.sourceFileSha256 = HASH(source);
    fixture.contract.sourceFileBytes = Buffer.byteLength(source);
    fixture.contract.expectedInstitutionCodes = ["SSA"];
    const result = await importSinbaCubePackage({
      contract: fixture.contract, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    });
    assert.equal(result.manifest.quality.suppressedSmallCells, 1);
    assert.match(result.outputCsv, /SUPPRESSED_SMALL_CELL_LE_5/);
    assert.doesNotMatch(result.outputCsv, /,2,,consultas,/);
  });
});

test("rate outputs recompute the aggregate ratio from numerator and denominator columns", async () => {
  await withDirectory(async directory => {
    const fixture = await buildFixture(directory);
    const source = [
      "ENTIDAD,MUNICIPIO,CLUES,INSTITUCION,ANIO,MES,SERVICIO,NUMERADOR,DENOMINADOR,TIPO_FILA",
      "22,014,22SSA000001,SSA,2025,1,CONTROL,4,10,DETALLE",
      "22,014,22SSA000002,SSA,2025,1,CONTROL,6,10,DETALLE"
    ].join("\n") + "\n";
    await writeFile(fixture.sourcePath, source);
    fixture.contract.sourceFileSha256 = HASH(source);
    fixture.contract.sourceFileBytes = Buffer.byteLength(source);
    fixture.contract.expectedInstitutionCodes = ["SSA"];
    fixture.contract.mapping.dimensionValueAllowlist = { serviceLine: ["CONTROL"] };
    fixture.contract.mapping.measure = {
      variableCode: "CONTROL_RATE",
      unit: "%",
      semanticType: "rate_or_ratio",
      aggregationRule: "recompute_from_numerator_denominator",
      numeratorVariableCode: "CONTROLLED",
      denominatorVariableCode: "ELIGIBLE",
      numeratorColumn: "NUMERADOR",
      denominatorColumn: "DENOMINADOR",
      mutuallyExclusiveDimensions: ["facilityId", "institution", "year", "month", "serviceLine"],
      excludeSubtotalRows: true,
      subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL"] }
    };
    const result = await importSinbaCubePackage({
      contract: fixture.contract, sourcePath: fixture.sourcePath, dictionaryPath: fixture.dictionaryPath,
      descriptorPath: fixture.descriptorPath, institutionalUniverseEvidencePath: fixture.universePath,
      cluesPath: fixture.cluesPath, cluesMapping: fixture.cluesMapping
    });
    assert.match(result.outputCsv, /CONTROL_RATE,50,/);
  });
});
