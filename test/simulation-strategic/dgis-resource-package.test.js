import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import {
  importDgisResourcePackage,
  inspectDgisResourcePackage
} from "../../simulation/strategic/government/dgis-resource-package.js";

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
  for (const [name, value] of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const raw = Buffer.isBuffer(value) ? value : Buffer.from(value, "utf8");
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
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

function columnName(index) {
  let value = index + 1;
  let name = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function escapeXml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function createWorkbook({ sheetName = "Recursos", rows }) {
  const shared = [];
  const sharedIndex = new Map();
  const addShared = value => {
    const key = String(value);
    if (!sharedIndex.has(key)) {
      sharedIndex.set(key, shared.length);
      shared.push(key);
    }
    return sharedIndex.get(key);
  };
  const xmlRows = [];
  const allRows = [["DGIS Resource Package"], ...rows];
  allRows.forEach((row, rowIndex) => {
    const rowNumber = rowIndex + 1;
    const cells = row.map((value, colIndex) => {
      const reference = columnName(colIndex) + rowNumber;
      if (typeof value === "number") {
        return '<c r="' + reference + '" t="n"><v>' + value + "</v></c>";
      }
      const index = addShared(value ?? "");
      return '<c r="' + reference + '" t="s"><v>' + index + "</v></c>";
    });
    xmlRows.push('<row r="' + rowNumber + '">' + cells.join("") + "</row>");
  });
  const workbook = '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' +
    escapeXml(sheetName) + '" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
  const sharedStrings = "<sst>" + shared.map(value => "<si><t>" + escapeXml(value) + "</t></si>").join("") + "</sst>";
  const worksheet = '<worksheet><dimension ref="A1:J' + allRows.length + '"/><sheetData>' + xmlRows.join("") + "</sheetData></worksheet>";
  return createZip([
    ["xl/workbook.xml", workbook],
    ["xl/_rels/workbook.xml.rels", rels],
    ["xl/sharedStrings.xml", sharedStrings],
    ["xl/worksheets/sheet1.xml", worksheet]
  ]);
}

const headers = [
  "ENTIDAD", "MUNICIPIO", "ANIO", "INSTITUCION", "FAMILIA",
  "RECURSO", "CANTIDAD", "UNIDAD", "ESTATUS", "CLUES"
];
const workbookRows = [
  headers,
  ["22", "014", 2025, "SSA", "physical_resources", "Camas censables", 120, "camas", "reportado", "22SSA000001"],
  ["22", "014", 2025, "SSA", "physical_resources", "Camas censables", 15, "camas", "reportado", "22SSA000002"],
  ["22", "001", 2025, "IMSS-BIENESTAR", "medical_equipment", "Ultrasonido", 2, "equipos", "funcionando", "22IMB000001"],
  ["22", "", 2025, "SSA", "physical_resources", "Camas censables", 900, "camas", "reportado", "22SSA000003"],
  ["11", "001", 2025, "SSA", "physical_resources", "Camas censables", 999, "camas", "reportado", "11SSA000001"]
];
const extractedAt = "2027-01-01T20:00:00.000Z";

async function withDirectory(callback) {
  const directory = await mkdtemp(join(tmpdir(), "medflow-dgis-resource-package-"));
  try { await callback(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

function packageMapping(overrides = {}) {
  return {
    selections: [{
      entry: "recursos/RecursosFisicos.xlsx",
      sheetName: "Recursos",
      headerRow: 2,
      entityCode: "ENTIDAD",
      municipalityCode: "MUNICIPIO",
      year: "ANIO",
      institution: "INSTITUCION",
      resourceFamily: "FAMILIA",
      resourceName: "RECURSO",
      quantity: "CANTIDAD",
      unit: "UNIDAD",
      status: "ESTATUS",
      facilityId: "CLUES",
      ...overrides
    }]
  };
}

async function makePackage(directory, rows = workbookRows) {
  const inputPath = join(directory, "dgis-resources-2025.zip");
  const workbook = createWorkbook({ rows });
  await writeFile(inputPath, createZip([
    ["recursos/RecursosFisicos.xlsx", workbook],
    ["README.txt", "synthetic source package fixture"]
  ]));
  return inputPath;
}

test("DGIS resource package inspector records ZIP inventory and workbook sheet structure without importing values", async () => {
  await withDirectory(async directory => {
    const inputPath = await makePackage(directory);
    const result = await inspectDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025",
      inputPath,
      sourceVersion: "2026-09-23",
      extractedAt
    });
    assert.equal(result.status, "PACKAGE_INSPECTED_NOT_IMPORTED");
    assert.equal(result.source.institutionalUniverse, "SECTOR_WIDE_AS_PUBLISHED");
    assert.equal(result.provenance.fileCount, 2);
    assert.equal(result.provenance.workbookCount, 1);
    assert.equal(result.governance.dataRowsImported, false);
    const workbook = result.inventory.find(item => item.extension === "xlsx");
    assert.equal(workbook.workbook.visibleSheets.length, 1);
    assert.equal(workbook.workbook.visibleSheets[0].name, "Recursos");
    assert.equal(workbook.workbook.visibleSheets[0].rowCount, workbookRows.length + 1);
    assert.equal(workbook.csvHeaders, null);
  });
});

test("DGIS XLSX importer rejects entity-encoded markup in public source cell text", async () => {
  await withDirectory(async directory => {
    const maliciousRows = [
      ...workbookRows.slice(0, 2),
      ["22", "014", 2025, "SSA", "physical_resources", "<script>alert(1)</script>", 1, "camas", "reportado", "22SSA000001"]
    ];
    const inputPath = await makePackage(directory, maliciousRows);
    await assert.rejects(importDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025",
      inputPath,
      sourceVersion: "2026-09-23",
      mapping: packageMapping(),
      extractedAt
    }), { code: "XLSX_INVALID_XML_TEXT" });
  });
});

test("DGIS sectorial resource importer keeps state and municipal rows separate and removes facility identifiers", async () => {
  await withDirectory(async directory => {
    const inputPath = await makePackage(directory);
    const result = await importDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025",
      inputPath,
      sourceVersion: "2026-09-23",
      mapping: packageMapping(),
      extractedAt
    });
    const csv = result.outputCsv;
    const manifestText = JSON.stringify(result.manifest);
    assert.equal(result.manifest.source.institutionalUniverse, "SECTOR_WIDE_AS_PUBLISHED");
    assert.equal(result.manifest.provenance.includedQuerétaroRowCount, 4);
    assert.equal(result.manifest.provenance.excludedOtherEntityRowCount, 1);
    assert.equal(result.manifest.provenance.outputRowCount, 3);
    assert.equal(result.manifest.coverage.municipalityCount, 2);
    assert.equal(result.manifest.coverage.stateLevelAggregateRows, 1);
    assert.match(csv, /municipality,year,institution,resource_family/);
    assert.match(csv, /135,camas/);
    assert.match(csv, /900,camas/);
    assert.match(csv, /Ultrasonido,2,equipos/);
    assert.doesNotMatch(csv, /22SSA000001|22SSA000002|22IMB000001|11SSA000001/);
    assert.doesNotMatch(manifestText, /22SSA000001|22SSA000002|22IMB000001|11SSA000001/);
    assert.equal(result.manifest.governance.facilityIdentifiersRetained, false);
    assert.equal(result.manifest.governance.clinicalCoreWritebackAllowed, false);
  });
});

test("DGIS resource importer handles CSV entries with fixed metadata and does not invent facility counts", async () => {
  await withDirectory(async directory => {
    const inputPath = join(directory, "dgis-resources-csv.zip");
    const csv = [
      "ENTIDAD,MUNICIPIO,ANIO,RECURSO,CANTIDAD",
      "22,014,2025,Camas censables,120",
      "11,001,2025,Camas censables,999"
    ].join("\n") + "\n";
    await writeFile(inputPath, createZip([
      ["tablas/recursos.csv", csv],
      ["README.txt", "synthetic CSV package"]
    ]));
    const result = await importDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025",
      inputPath,
      sourceVersion: "2026-09-23",
      mapping: {
        selections: [{
          entry: "tablas/recursos.csv",
          headerRow: 1,
          entityCode: "ENTIDAD",
          year: "ANIO",
          fixedInstitution: "SECTOR_AS_PUBLISHED",
          fixedResourceFamily: "physical_resources",
          resourceName: "RECURSO",
          quantity: "CANTIDAD",
          fixedUnit: "camas"
        }]
      },
      extractedAt
    });
    assert.equal(result.manifest.provenance.includedQuerétaroRowCount, 1);
    assert.equal(result.manifest.provenance.excludedOtherEntityRowCount, 1);
    assert.equal(result.manifest.provenance.selectedTables[0].inputFormat, "CSV");
    assert.equal(result.manifest.coverage.geographyLevels[0], "state");
    assert.match(result.outputCsv, /state,22,,,2025/);
    assert.match(result.outputCsv, /120,camas/);
    assert.match(result.outputCsv, /,1,\n$/);
    assert.equal(result.manifest.governance.facilityIdentifiersRetained, false);
  });
});

test("DGIS SSA/IMSS-Bienestar package remains a separate institutional universe", async () => {
  await withDirectory(async directory => {
    const inputPath = await makePackage(directory);
    const result = await importDgisResourcePackage({
      sourceId: "dgis_resources_ssa_imb_2025",
      inputPath,
      sourceVersion: "2026-09-29",
      mapping: packageMapping(),
      extractedAt
    });
    assert.equal(result.manifest.source.id, "dgis_resources_ssa_imb_2025");
    assert.equal(result.manifest.source.institutionalUniverse, "SSA_AND_IMSS_BIENESTAR_ONLY");
    assert.equal(result.manifest.provenance.outputRowCount, 3);
    assert.doesNotMatch(result.outputCsv, /SECTOR_PUBLIC_AND_PRIVATE/);
  });
});

test("DGIS importer refuses version drift, unknown mapped headers and unsupported resource family labels", async () => {
  await withDirectory(async directory => {
    const inputPath = await makePackage(directory);
    await assert.rejects(inspectDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025", inputPath,
      sourceVersion: "2025-current", extractedAt
    }), { code: "DGIS_RESOURCE_VERSION_MISMATCH" });
    await assert.rejects(importDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025", inputPath,
      sourceVersion: "2026-09-23",
      mapping: packageMapping({ quantity: "UNKNOWN_HEADER" }),
      extractedAt
    }), { code: "RESOURCE_MAPPED_COLUMN_NOT_FOUND" });
    const invalidRows = [...workbookRows.slice(0, 2), [
      "22", "014", 2025, "SSA", "equipment-ish", "Equipo", 1, "unidad", "reportado", "22SSA000001"
    ]];
    const invalidPackage = await makePackage(directory, invalidRows);
    await assert.rejects(importDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025", inputPath: invalidPackage,
      sourceVersion: "2026-09-23",
      mapping: packageMapping(),
      extractedAt
    }), { code: "RESOURCE_FAMILY_INVALID" });
  });
});

test("DGIS importer rejects duplicate establishment/resource/year measurements", async () => {
  await withDirectory(async directory => {
    const duplicate = [...workbookRows.slice(0, 2), workbookRows[1]];
    const inputPath = await makePackage(directory, duplicate);
    await assert.rejects(importDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025",
      inputPath,
      sourceVersion: "2026-09-23",
      mapping: packageMapping(),
      extractedAt
    }), { code: "DGIS_RESOURCE_DUPLICATE_FACILITY_MEASURE" });
  });
});

test("DGIS importer preserves state-level aggregates rather than allocating them to municipalities", async () => {
  await withDirectory(async directory => {
    const inputPath = await makePackage(directory);
    const mapping = packageMapping();
    delete mapping.selections[0].municipalityCode;
    const result = await importDgisResourcePackage({
      sourceId: "dgis_resources_sectorial_2025", inputPath,
      sourceVersion: "2026-09-23", mapping, extractedAt
    });
    assert.equal(result.manifest.coverage.municipalityCount, 0);
    assert.equal(result.manifest.coverage.stateLevelAggregateRows, 2);
    assert.match(result.outputCsv, /state,22,,,2025/);
    assert.equal(result.manifest.evidence.noMunicipalAllocationOfStateRows, true);
  });
});
