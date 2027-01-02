import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import { posix as path } from "node:path";

const MAX_ARCHIVE_ENTRIES = 2048;
const MAX_ENTRY_BYTES = 128 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 250;
const MAX_COLUMNS = 512;
const MAX_ROWS = 2_000_000;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xFFFFFFFF;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function checkedSlice(buffer, start, length, label) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length < 0 ||
      start + length > buffer.length) {
    fail("XLSX_ARCHIVE_TRUNCATED", "XLSX archive has an invalid " + label + " range");
  }
  return buffer.subarray(start, start + length);
}

function decodeXml(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    const key = entity.toLowerCase();
    if (key === "amp") return "&";
    if (key === "lt") return "<";
    if (key === "gt") return ">";
    if (key === "quot") return '"';
    if (key === "apos") return "'";
    const codePoint = key.startsWith("#x") ? Number.parseInt(key.slice(2), 16) : Number.parseInt(key.slice(1), 10);
    if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10FFFF ||
        (codePoint >= 0xD800 && codePoint <= 0xDFFF)) {
      fail("XLSX_INVALID_XML_ENTITY", "XLSX contains an invalid XML character reference");
    }
    return String.fromCodePoint(codePoint);
  });
}

function parseAttributes(xml) {
  const attributes = {};
  for (const match of xml.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g)) {
    attributes[match[1]] = decodeXml(match[2]);
  }
  return attributes;
}

function assertSafeXml(xml, name) {
  if (xml.includes("<!DOCTYPE") || xml.includes("<!ENTITY")) {
    fail("XLSX_XML_DTD_FORBIDDEN", "XLSX XML cannot contain DTD or entity declarations: " + name);
  }
}

function parseZipDirectory(buffer) {
  const lowerBound = Math.max(0, buffer.length - 65_557);
  let endOffset = -1;
  for (let offset = buffer.length - 22; offset >= lowerBound; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054B50) {
      const commentLength = buffer.readUInt16LE(offset + 20);
      if (offset + 22 + commentLength === buffer.length) {
        endOffset = offset;
        break;
      }
    }
  }
  if (endOffset < 0) fail("XLSX_END_OF_CENTRAL_DIRECTORY_MISSING", "XLSX is not a valid single-disk ZIP archive");

  const disk = buffer.readUInt16LE(endOffset + 4);
  const centralDisk = buffer.readUInt16LE(endOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(endOffset + 8);
  const entryCount = buffer.readUInt16LE(endOffset + 10);
  const centralSize = buffer.readUInt32LE(endOffset + 12);
  const centralOffset = buffer.readUInt32LE(endOffset + 16);
  if (disk !== 0 || centralDisk !== 0 || entriesOnDisk !== entryCount ||
      entryCount === 0xFFFF || centralSize === 0xFFFFFFFF || centralOffset === 0xFFFFFFFF) {
    fail("XLSX_UNSUPPORTED_ZIP_LAYOUT", "Multi-disk and ZIP64 workbooks are not supported");
  }
  if (entryCount < 1 || entryCount > MAX_ARCHIVE_ENTRIES) {
    fail("XLSX_ARCHIVE_ENTRY_LIMIT", "XLSX archive has an unsupported number of entries");
  }
  checkedSlice(buffer, centralOffset, centralSize, "central directory");
  if (centralOffset + centralSize > endOffset) {
    fail("XLSX_INVALID_CENTRAL_DIRECTORY", "XLSX central directory overlaps its end record");
  }

  const entries = new Map();
  let offset = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < entryCount; index += 1) {
    checkedSlice(buffer, offset, 46, "central directory record");
    if (buffer.readUInt32LE(offset) !== 0x02014B50) {
      fail("XLSX_INVALID_CENTRAL_DIRECTORY", "XLSX central directory record signature is invalid");
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const crc = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const diskStart = buffer.readUInt16LE(offset + 34);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const variableLength = nameLength + extraLength + commentLength;
    const nameBuffer = checkedSlice(buffer, offset + 46, nameLength, "entry name");
    const name = new TextDecoder("utf-8", { fatal: true }).decode(nameBuffer);
    checkedSlice(buffer, offset + 46, variableLength, "central directory entry");
    offset += 46 + variableLength;

    if (!name || name.includes("\\") || name.startsWith("/") ||
        name.split("/").some(part => part === ".." || part === ".")) {
      fail("XLSX_UNSAFE_ARCHIVE_PATH", "XLSX contains an unsafe archive entry path");
    }
    if (entries.has(name)) fail("XLSX_DUPLICATE_ARCHIVE_PATH", "XLSX contains duplicate archive entry paths");
    if ((flags & 0x0001) !== 0 || (flags & 0x0040) !== 0 || diskStart !== 0) {
      fail("XLSX_ENCRYPTED_OR_SPLIT_ENTRY", "Encrypted or split XLSX archive entries are not supported");
    }
    if (![0, 8].includes(method)) fail("XLSX_UNSUPPORTED_COMPRESSION", "XLSX entry uses unsupported ZIP compression");
    if (compressedSize === 0xFFFFFFFF || uncompressedSize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) {
      fail("XLSX_UNSUPPORTED_ZIP64_ENTRY", "ZIP64 XLSX entries are not supported");
    }
    if (uncompressedSize > MAX_ENTRY_BYTES) fail("XLSX_ENTRY_SIZE_LIMIT", "An XLSX entry exceeds the safe uncompressed size limit");
    if (uncompressedSize > 0 && (compressedSize === 0 ||
        uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO)) {
      fail("XLSX_COMPRESSION_RATIO_LIMIT", "An XLSX entry exceeds the safe compression-ratio limit");
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      fail("XLSX_TOTAL_EXPANSION_LIMIT", "XLSX total uncompressed size exceeds the safe archive limit");
    }
    entries.set(name, { name, flags, method, crc, compressedSize, uncompressedSize, localOffset });
  }
  if (offset !== centralOffset + centralSize) {
    fail("XLSX_INVALID_CENTRAL_DIRECTORY", "XLSX central directory size does not match its entries");
  }
  return entries;
}

function readZipEntry(buffer, entry) {
  checkedSlice(buffer, entry.localOffset, 30, "local file header");
  const offset = entry.localOffset;
  if (buffer.readUInt32LE(offset) !== 0x04034B50) {
    fail("XLSX_INVALID_LOCAL_HEADER", "XLSX local file header signature is invalid");
  }
  const flags = buffer.readUInt16LE(offset + 6);
  const method = buffer.readUInt16LE(offset + 8);
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  if (flags !== entry.flags || method !== entry.method) {
    fail("XLSX_LOCAL_CENTRAL_HEADER_MISMATCH", "XLSX local and central directory metadata disagree");
  }
  const localName = new TextDecoder("utf-8", { fatal: true })
    .decode(checkedSlice(buffer, offset + 30, nameLength, "local entry name"));
  if (localName !== entry.name) fail("XLSX_LOCAL_CENTRAL_NAME_MISMATCH", "XLSX local and central entry names disagree");
  const dataOffset = offset + 30 + nameLength + extraLength;
  const compressed = checkedSlice(buffer, dataOffset, entry.compressedSize, "compressed entry");
  let result;
  try {
    result = entry.method === 0
      ? Buffer.from(compressed)
      : inflateRawSync(compressed, { maxOutputLength: MAX_ENTRY_BYTES });
  } catch {
    fail("XLSX_DECOMPRESSION_FAILED", "XLSX contains an invalid or oversized compressed entry");
  }
  if (result.length !== entry.uncompressedSize || crc32(result) !== entry.crc) {
    fail("XLSX_ENTRY_INTEGRITY_FAILED", "XLSX entry size or CRC32 does not match its directory record");
  }
  return result;
}


export function inspectZipArchiveBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)) fail("ZIP_BUFFER_REQUIRED", "ZIP inspection requires a Buffer");
  const entries = parseZipDirectory(buffer);
  return [...entries.values()].map(entry => ({
    name: entry.name,
    compressionMethod: entry.method,
    compressedBytes: entry.compressedSize,
    uncompressedBytes: entry.uncompressedSize,
    compressionRatio: entry.compressedSize === 0
      ? (entry.uncompressedSize === 0 ? 1 : null)
      : Number((entry.uncompressedSize / entry.compressedSize).toFixed(2)),
    declaredCrc32: entry.crc.toString(16).padStart(8, "0")
  }));
}

export function extractZipArchiveEntryBuffer(buffer, entryName) {
  if (!Buffer.isBuffer(buffer)) fail("ZIP_BUFFER_REQUIRED", "ZIP extraction requires a Buffer");
  if (typeof entryName !== "string" || !entryName) fail("ZIP_ENTRY_NAME_REQUIRED", "An exact ZIP entry path is required");
  const entries = parseZipDirectory(buffer);
  const entry = entries.get(entryName);
  if (!entry) fail("ZIP_ENTRY_NOT_FOUND", "The requested ZIP entry does not exist in the package");
  return readZipEntry(buffer, entry);
}

function readRequiredXml(buffer, entries, name) {
  const entry = entries.get(name);
  if (!entry) fail("XLSX_REQUIRED_PART_MISSING", "XLSX workbook part is missing: " + name);
  const xml = readZipEntry(buffer, entry).toString("utf8");
  assertSafeXml(xml, name);
  return xml;
}

function resolveWorksheetPath(target) {
  const decoded = decodeXml(target);
  if (decoded.includes("\\") || decoded.includes(":")) {
    fail("XLSX_EXTERNAL_RELATIONSHIP_FORBIDDEN", "XLSX worksheet relationship target is invalid");
  }
  const candidate = decoded.startsWith("/")
    ? path.normalize(decoded.slice(1))
    : path.normalize(path.join("xl", decoded));
  if (!candidate.startsWith("xl/") || candidate.split("/").some(part => part === "..")) {
    fail("XLSX_UNSAFE_WORKSHEET_TARGET", "XLSX worksheet relationship escapes its workbook directory");
  }
  return candidate;
}

function xmlText(xml) {
  // Decode character references before checking the value. Checking only the
  // raw XML would allow entity-encoded markup such as &lt;script&gt; through.
  // Public evidence cell values are data, not embedded HTML/XML fragments.
  const decoded = decodeXml(xml);
  if (decoded.includes("<")) {
    fail("XLSX_INVALID_XML_TEXT", "XLSX text node contains a raw or entity-encoded markup delimiter");
  }
  return decoded;
}

function extractSharedStrings(buffer, entries) {
  const entry = entries.get("xl/sharedStrings.xml");
  if (!entry) return [];
  const xml = readZipEntry(buffer, entry).toString("utf8");
  assertSafeXml(xml, "xl/sharedStrings.xml");
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(match =>
    [...match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map(text => xmlText(text[1])).join("")
  );
}

function columnIndex(reference) {
  const match = /^([A-Z]{1,3})\d+$/i.exec(reference);
  if (!match) fail("XLSX_INVALID_CELL_REFERENCE", "XLSX worksheet contains an invalid cell reference");
  let value = 0;
  for (const letter of match[1].toUpperCase()) value = value * 26 + letter.charCodeAt(0) - 64;
  if (value < 1 || value > MAX_COLUMNS) fail("XLSX_COLUMN_LIMIT", "XLSX contains a column outside the supported range");
  return value - 1;
}

function worksheetRows(xml, sharedStrings, headerRow) {
  assertSafeXml(xml, "worksheet");
  if (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > 200) {
    fail("XLSX_HEADER_ROW_REQUIRED", "The XLSX headerRow must be an explicit integer between 1 and 200");
  }
  const sheetData = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml)?.[1];
  if (!sheetData) fail("XLSX_SHEET_DATA_MISSING", "Selected XLSX worksheet does not contain sheetData");
  return (function* generate() {
    let foundHeader = false;
    let previousRow = 0;
    let rowCount = 0;
    for (const match of sheetData.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const attributes = parseAttributes(match[1]);
      const rowNumber = Number(attributes.r);
      if (!Number.isInteger(rowNumber) || rowNumber <= previousRow || rowNumber > MAX_ROWS) {
        fail("XLSX_INVALID_ROW_REFERENCE", "XLSX worksheet row numbers must be increasing and within limits");
      }
      previousRow = rowNumber;
      if (rowNumber < headerRow) continue;
      if (rowNumber === headerRow) foundHeader = true;
      const cells = [];
      for (const cellMatch of match[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const cellAttributes = parseAttributes(cellMatch[1]);
        const reference = cellAttributes.r;
        if (!reference) fail("XLSX_CELL_REFERENCE_MISSING", "XLSX worksheet cell is missing its reference");
        const index = columnIndex(reference);
        const cellXml = cellMatch[2] ?? "";
        if (/<f\b/.test(cellXml)) {
          fail("XLSX_FORMULA_CELL_FORBIDDEN", "Formula cells are not accepted in public evidence source workbooks");
        }
        let value = "";
        if (cellAttributes.t === "inlineStr") {
          const inline = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(cellXml)?.[1] ?? "";
          value = [...inline.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
            .map(text => xmlText(text[1])).join("");
        } else {
          const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(cellXml)?.[1] ?? "";
          if (cellAttributes.t === "s" && raw !== "") {
            const sharedIndex = Number(raw);
            if (!Number.isInteger(sharedIndex) || sharedIndex < 0 || sharedIndex >= sharedStrings.length) {
              fail("XLSX_SHARED_STRING_INDEX_INVALID", "XLSX cell references a missing shared string");
            }
            value = sharedStrings[sharedIndex];
          } else {
            value = xmlText(raw);
          }
        }
        cells[index] = value;
      }
      const width = cells.length;
      if (width > MAX_COLUMNS) fail("XLSX_COLUMN_LIMIT", "XLSX worksheet exceeds the supported column count");
      const row = Array.from({ length: width }, (_, index) => cells[index] ?? "");
      if (row.some(value => String(value).trim() !== "")) {
        rowCount += 1;
        yield row;
      }
    }
    if (!foundHeader) fail("XLSX_HEADER_ROW_NOT_FOUND", "The configured XLSX header row does not exist or is empty");
    if (rowCount < 1) fail("XLSX_EMPTY_WORKSHEET", "Selected XLSX worksheet contains no rows at or after the header");
  })();
}

export function parseXlsxWorksheetBuffer(buffer, { sheetName, headerRow }) {
  if (!Buffer.isBuffer(buffer)) fail("XLSX_BUFFER_REQUIRED", "XLSX worksheet parsing requires a Buffer");
  const archiveHash = createHash("sha256").update(buffer).digest("hex");
  const entries = parseZipDirectory(buffer);
  const workbook = readRequiredXml(buffer, entries, "xl/workbook.xml");
  const relationships = readRequiredXml(buffer, entries, "xl/_rels/workbook.xml.rels");
  const relationTargets = new Map();
  for (const match of relationships.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)) {
    const attributes = parseAttributes(match[1]);
    if (!attributes.Id || !attributes.Target) continue;
    if (attributes.TargetMode === "External") {
      fail("XLSX_EXTERNAL_RELATIONSHIP_FORBIDDEN", "External workbook relationships are not accepted");
    }
    relationTargets.set(attributes.Id, attributes.Target);
  }
  const sheets = [...workbook.matchAll(/<sheet\b([^>]*)\/?\s*>/g)].map(match => {
    const attributes = parseAttributes(match[1]);
    return {
      name: attributes.name,
      relationshipId: attributes["r:id"],
      state: attributes.state ?? "visible"
    };
  }).filter(sheet => sheet.name && sheet.relationshipId && sheet.state === "visible");
  if (sheets.length === 0) fail("XLSX_WORKSHEET_MISSING", "XLSX workbook has no visible worksheets");
  let selected;
  if (sheetName) {
    selected = sheets.find(sheet => sheet.name === sheetName);
    if (!selected) fail("XLSX_SHEET_NAME_NOT_FOUND", "Configured XLSX sheetName is not a visible worksheet");
  } else {
    if (sheets.length !== 1) {
      fail("XLSX_SHEET_SELECTION_REQUIRED", "Workbook has multiple visible sheets; mapping.sheetName must select one exactly");
    }
    selected = sheets[0];
  }
  const target = relationTargets.get(selected.relationshipId);
  if (!target) fail("XLSX_WORKSHEET_RELATIONSHIP_MISSING", "Selected workbook sheet has no worksheet relationship");
  const worksheetPath = resolveWorksheetPath(target);
  const worksheet = readRequiredXml(buffer, entries, worksheetPath);
  const sharedStrings = extractSharedStrings(buffer, entries);
  return {
    records: worksheetRows(worksheet, sharedStrings, headerRow),
    sha256: archiveHash,
    inputBytes: buffer.length,
    sheetName: selected.name,
    headerRow
  };
}


export async function parseXlsxWorksheetRecords(inputPath, options) {
  return parseXlsxWorksheetBuffer(await readFile(inputPath), options);
}

export function inspectXlsxWorkbookBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)) fail("XLSX_BUFFER_REQUIRED", "XLSX workbook inspection requires a Buffer");
  const entries = parseZipDirectory(buffer);
  const workbook = readRequiredXml(buffer, entries, "xl/workbook.xml");
  const relationships = readRequiredXml(buffer, entries, "xl/_rels/workbook.xml.rels");
  const relationTargets = new Map();
  for (const match of relationships.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)) {
    const attributes = parseAttributes(match[1]);
    if (!attributes.Id || !attributes.Target) continue;
    if (attributes.TargetMode === "External") {
      fail("XLSX_EXTERNAL_RELATIONSHIP_FORBIDDEN", "External workbook relationships are not accepted");
    }
    relationTargets.set(attributes.Id, attributes.Target);
  }
  const sheets = [...workbook.matchAll(/<sheet\b([^>]*)\/?\s*>/g)].map(match => {
    const attributes = parseAttributes(match[1]);
    return {
      name: attributes.name,
      relationshipId: attributes["r:id"],
      state: attributes.state ?? "visible"
    };
  }).filter(sheet => sheet.name && sheet.relationshipId && sheet.state === "visible");
  if (!sheets.length) fail("XLSX_WORKSHEET_MISSING", "XLSX workbook has no visible worksheets");
  return sheets.map(sheet => {
    const target = relationTargets.get(sheet.relationshipId);
    if (!target) fail("XLSX_WORKSHEET_RELATIONSHIP_MISSING", "A visible workbook sheet has no worksheet relationship");
    const worksheetPath = resolveWorksheetPath(target);
    const worksheet = readRequiredXml(buffer, entries, worksheetPath);
    const dimension = /<dimension\b[^>]*\bref="([^"]+)"/.exec(worksheet)?.[1] ?? null;
    const rowCount = [...worksheet.matchAll(/<row\b/g)].length;
    return {
      name: sheet.name,
      worksheetPath,
      dimension,
      rowCount,
      headerRowSelectionRequired: true
    };
  });
}
