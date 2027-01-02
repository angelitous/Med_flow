import { createHash } from "node:crypto";
import { constants as fsConstants, createReadStream } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";
import { parseCsvRecords } from "../../../src/data-sources/versioned-dataset.js";
import { getDataSourceDefinition } from "../../../src/data-sources/catalog.js";
import { getMunicipalPopulationEIC2025 } from "./queretaro-reference.js";

const STATE_CODE = "22";
const MONTHS = Object.freeze([1,2,3,4,5,6,7,8,9,10,11,12]);
const SMALL_CELL_THRESHOLD = 5;
const MAX_ZIP_DIRECTORY_BYTES = 64 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 10000;
const MAX_UNCOMPRESSED_BYTES = 8 * 1024 * 1024 * 1024;
const HASH_PATTERN = /^[a-f0-9]{64}$/i;
const MUNICIPALITIES = getMunicipalPopulationEIC2025();
const MUNICIPALITY_BY_CODE = new Map(MUNICIPALITIES.map(item => [item.code,item]));

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function requireObject(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("EGRESOS_CONFIG_OBJECT_REQUIRED", name + " must be an object");
  }
}

function requireText(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    fail("EGRESOS_CONFIG_FIELD_REQUIRED", name + " must be a non-empty string");
  }
  return value.trim();
}

function requireHash(value, name) {
  if (typeof value !== "string" || !HASH_PATTERN.test(value)) {
    fail("EGRESOS_CONFIG_HASH_INVALID", name + " must be a 64-character SHA-256 digest");
  }
  return value.toLowerCase();
}

function normalizeText(value) {
  return String(value ?? "").trim().normalize("NFC");
}

function normalizeKey(value) {
  return normalizeText(value).toLocaleUpperCase("en-US");
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
}

function hashText(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function hashFile(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function fileInfo(path, expectedHash, expectedBytes, label, maxBytes) {
  if (typeof path !== "string" || !path.trim()) fail("EGRESOS_FILE_REQUIRED", label + " path is required");
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink()) fail("EGRESOS_FILE_NOT_REGULAR", label + " must be a regular file, not a symlink");
  if (stat.size < 1 || stat.size > maxBytes) fail("EGRESOS_FILE_SIZE_INVALID", label + " is empty or exceeds the permitted size");
  const digest = await hashFile(path);
  if (expectedHash && digest !== requireHash(expectedHash, label + " SHA-256")) {
    fail("EGRESOS_FILE_CHECKSUM_MISMATCH", label + " SHA-256 differs from the intake contract");
  }
  if (expectedBytes !== undefined && expectedBytes !== null && stat.size !== expectedBytes) {
    fail("EGRESOS_FILE_BYTE_COUNT_MISMATCH", label + " byte count differs from the intake contract");
  }
  return { path, bytes: stat.size, sha256: digest };
}

async function readAt(handle, length, position, label) {
  if (!Number.isSafeInteger(length) || length < 0 || !Number.isSafeInteger(position) || position < 0) {
    fail("EGRESOS_ZIP_RANGE_INVALID", label + " range is invalid");
  }
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer,0,length,position);
  if (bytesRead !== length) fail("EGRESOS_ZIP_TRUNCATED", label + " is truncated");
  return buffer;
}


async function hashFileHandle(handle, byteCount) {
  const hash = createHash("sha256");
  const chunkSize = 1024 * 1024;
  for (let position = 0; position < byteCount; position += chunkSize) {
    const length = Math.min(chunkSize, byteCount - position);
    hash.update(await readAt(handle, length, position, "archive checksum"));
  }
  return hash.digest("hex");
}

function updateCrc(crc, buffer) {
  let value = crc >>> 0;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xFF] ^ (value >>> 8);
  return value >>> 0;
}

function decodeZipName(buffer, flags) {
  try {
    return (flags & 0x0800) !== 0
      ? new TextDecoder("utf-8",{fatal:true}).decode(buffer)
      : buffer.toString("latin1");
  } catch {
    fail("EGRESOS_ZIP_MEMBER_NAME_INVALID", "ZIP member filename is not valid text");
  }
}

function validateZipMemberName(name) {
  if (!name || name.startsWith("/") || name.includes("\\") || /^[A-Za-z]:/.test(name) ||
      name.split("/").some(part => part === ".." || part === ".")) {
    fail("EGRESOS_ZIP_MEMBER_PATH_UNSAFE", "ZIP member path contains an absolute or traversal segment");
  }
}

async function openArchiveReadHandle(archivePath) {
  const flags = fsConstants.O_RDONLY |
    (fsConstants.O_NOFOLLOW ?? 0) |
    (fsConstants.O_NONBLOCK ?? 0);
  let handle;
  try {
    handle = await open(archivePath, flags);
    const stat = await handle.stat();
    if (!stat.isFile()) {
      fail("EGRESOS_ARCHIVE_NOT_REGULAR", "Archive must be a regular file");
    }
    if (stat.size < 22) fail("EGRESOS_ZIP_INVALID", "Archive is too small to be a ZIP");
    return { handle, stat };
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    if (error?.code === "ELOOP") {
      fail("EGRESOS_ARCHIVE_NOT_REGULAR", "Archive must not be a symbolic link");
    }
    throw error;
  }
}

async function inspectEgresosArchiveHandle(handle, stat) {
    const tailLength = Math.min(stat.size,65557);
    const tailStart = stat.size-tailLength;
    const tail = await readAt(handle,tailLength,tailStart,"ZIP end directory");
    let endOffset = -1;
    for (let index = tail.length-22; index >= 0; index -= 1) {
      if (tail.readUInt32LE(index) !== 0x06054B50) continue;
      const commentLength = tail.readUInt16LE(index+20);
      if (index+22+commentLength === tail.length) { endOffset = index; break; }
    }
    if (endOffset < 0) fail("EGRESOS_ZIP_END_DIRECTORY_MISSING","ZIP end-of-central-directory record was not found");
    const end = tail.subarray(endOffset);
    const disk = end.readUInt16LE(4);
    const directoryDisk = end.readUInt16LE(6);
    const entriesOnDisk = end.readUInt16LE(8);
    const totalEntries = end.readUInt16LE(10);
    const directorySize = end.readUInt32LE(12);
    const directoryOffset = end.readUInt32LE(16);
    const absoluteEndOffset = tailStart+endOffset;
    if (disk !== 0 || directoryDisk !== 0 || entriesOnDisk !== totalEntries) {
      fail("EGRESOS_ZIP_MULTIDISK_UNSUPPORTED","Multi-disk ZIP files are not supported");
    }
    if (totalEntries === 0xFFFF || directorySize === 0xFFFFFFFF || directoryOffset === 0xFFFFFFFF) {
      fail("EGRESOS_ZIP64_UNSUPPORTED","ZIP64 archives are not supported by this bounded importer");
    }
    if (totalEntries > MAX_ZIP_ENTRIES || directorySize > MAX_ZIP_DIRECTORY_BYTES ||
        directoryOffset+directorySize > absoluteEndOffset) {
      fail("EGRESOS_ZIP_DIRECTORY_INVALID","ZIP central directory exceeds configured bounds");
    }
    const directory = await readAt(handle,directorySize,directoryOffset,"ZIP central directory");
    const entries = [];
    let cursor = 0;
    while (cursor < directory.length) {
      if (cursor+46 > directory.length || directory.readUInt32LE(cursor) !== 0x02014B50) {
        fail("EGRESOS_ZIP_DIRECTORY_ENTRY_INVALID","ZIP central directory entry signature is invalid");
      }
      const versionMadeBy = directory.readUInt16LE(cursor+4);
      const flags = directory.readUInt16LE(cursor+8);
      const method = directory.readUInt16LE(cursor+10);
      const crc32 = directory.readUInt32LE(cursor+16);
      const compressedSize = directory.readUInt32LE(cursor+20);
      const uncompressedSize = directory.readUInt32LE(cursor+24);
      const nameLength = directory.readUInt16LE(cursor+28);
      const extraLength = directory.readUInt16LE(cursor+30);
      const commentLength = directory.readUInt16LE(cursor+32);
      const diskStart = directory.readUInt16LE(cursor+34);
      const externalAttributes = directory.readUInt32LE(cursor+38);
      const localHeaderOffset = directory.readUInt32LE(cursor+42);
      const entryEnd = cursor+46+nameLength+extraLength+commentLength;
      if (entryEnd > directory.length) fail("EGRESOS_ZIP_DIRECTORY_ENTRY_TRUNCATED","ZIP directory entry is truncated");
      if (diskStart !== 0 || compressedSize === 0xFFFFFFFF || uncompressedSize === 0xFFFFFFFF ||
          localHeaderOffset === 0xFFFFFFFF) {
        fail("EGRESOS_ZIP64_OR_SPLIT_ENTRY_UNSUPPORTED","ZIP64 or split entries are not supported");
      }
      const name = decodeZipName(directory.subarray(cursor+46,cursor+46+nameLength),flags);
      validateZipMemberName(name);
      const creatorPlatform = versionMadeBy >>> 8;
      const unixMode = externalAttributes >>> 16;
      if (creatorPlatform === 3 && (unixMode & 0xF000) === 0xA000) {
        fail("EGRESOS_ZIP_SYMLINK_UNSUPPORTED","Symbolic links inside ZIP archives are not accepted");
      }
      if ((flags & 0x0001) !== 0 || (flags & 0x0040) !== 0) {
        fail("EGRESOS_ZIP_ENCRYPTED_UNSUPPORTED","Encrypted ZIP entries are not accepted");
      }
      if (![0,8].includes(method)) fail("EGRESOS_ZIP_COMPRESSION_UNSUPPORTED","Only stored and DEFLATE entries are accepted");
      if (uncompressedSize > MAX_UNCOMPRESSED_BYTES) fail("EGRESOS_ZIP_MEMBER_TOO_LARGE","ZIP member exceeds the uncompressed size limit");
      entries.push({name,flags,method,crc32,compressedSize,uncompressedSize,localHeaderOffset,isDirectory:name.endsWith("/")});
      cursor = entryEnd;
    }
    if (cursor !== directory.length) fail("EGRESOS_ZIP_DIRECTORY_TRAILING_BYTES","ZIP central directory has unexpected trailing bytes");
    return {archiveBytes:stat.size,entries,centralDirectoryOffset:directoryOffset};
}

export async function inspectEgresosArchive({ archivePath }) {
  const { handle, stat } = await openArchiveReadHandle(archivePath);
  try {
    return await inspectEgresosArchiveHandle(handle, stat);
  } finally {
    await handle.close();
  }
}

async function openZipCsvMember(archivePath, memberName, expectedSha256, expectedArchiveSha256, expectedArchiveBytes) {
  const name = requireText(memberName,"records.archiveMemberName");
  validateZipMemberName(name);
  const { handle, stat } = await openArchiveReadHandle(archivePath);
  let compressed;
  try {
    if (expectedArchiveBytes !== undefined && expectedArchiveBytes !== null &&
        stat.size !== expectedArchiveBytes) {
      fail("EGRESOS_FILE_BYTE_COUNT_MISMATCH", "DGIS Egresos ZIP byte count differs from the intake contract");
    }
    const archiveSha256 = await hashFileHandle(handle, stat.size);
    if (archiveSha256 !== requireHash(expectedArchiveSha256, "records.archiveSha256")) {
      fail("EGRESOS_ARCHIVE_CHECKSUM_MISMATCH", "DGIS Egresos ZIP SHA-256 differs from the intake contract");
    }
    const listing = await inspectEgresosArchiveHandle(handle, stat);
    const matches = listing.entries.filter(item => item.name === name && !item.isDirectory);
    if (matches.length !== 1) {
      fail(matches.length === 0 ? "EGRESOS_ZIP_MEMBER_NOT_FOUND" : "EGRESOS_ZIP_MEMBER_DUPLICATE",
        "The exact requested CSV/TXT member must occur once in the ZIP");
    }
    const entry = matches[0];
    if (!/\.(csv|txt)$/i.test(entry.name)) fail("EGRESOS_ZIP_MEMBER_NOT_CSV","Selected ZIP member is not CSV/TXT");
    const local = await readAt(handle,30,entry.localHeaderOffset,"ZIP local header");
    if (local.readUInt32LE(0) !== 0x04034B50) fail("EGRESOS_ZIP_LOCAL_HEADER_INVALID","ZIP local header signature is invalid");
    const localFlags = local.readUInt16LE(6);
    const localMethod = local.readUInt16LE(8);
    const localNameLength = local.readUInt16LE(26);
    const localExtraLength = local.readUInt16LE(28);
    if (localMethod !== entry.method || (localFlags & 0x0001) !== 0) {
      fail("EGRESOS_ZIP_LOCAL_CENTRAL_MISMATCH","ZIP local and central compression metadata disagree");
    }
    const localName = decodeZipName(
      await readAt(handle,localNameLength,entry.localHeaderOffset+30,"ZIP local member name"),
      localFlags
    );
    if (localName !== entry.name) fail("EGRESOS_ZIP_LOCAL_CENTRAL_MISMATCH","ZIP local and central member names disagree");
    const dataStart = entry.localHeaderOffset+30+localNameLength+localExtraLength;
    const dataEnd = dataStart+entry.compressedSize;
    if (dataEnd > listing.centralDirectoryOffset || dataEnd < dataStart) {
      fail("EGRESOS_ZIP_MEMBER_RANGE_INVALID","ZIP member overlaps the directory or exceeds its bounds");
    }
    compressed = entry.compressedSize === 0
      ? Readable.from([])
      : handle.createReadStream({start:dataStart,end:dataEnd-1,autoClose:false});
    const decoded = entry.method === 8 ? compressed.pipe(createInflateRaw()) : compressed;
    const digest = createHash("sha256");
    const result = {
      archiveMemberName:entry.name,
      compressionMethod:entry.method,
      compressedBytes:entry.compressedSize,
      uncompressedBytes:entry.uncompressedSize,
      crc32:entry.crc32.toString(16).padStart(8,"0"),
      sha256:null,
      archiveSha256:null
    };
    let handleClosed = false;
    const closeHandle = async () => {
      if (handleClosed) return;
      handleClosed = true;
      await handle.close().catch(() => {});
    };
    const readable = {
      async *[Symbol.asyncIterator]() {
        let fullyVerified = false;
        try {
          let byteCount = 0;
          let crc = 0xFFFFFFFF;
          for await (const chunk of decoded) {
            byteCount += chunk.length;
            if (byteCount > MAX_UNCOMPRESSED_BYTES || byteCount > entry.uncompressedSize) {
              fail("EGRESOS_ZIP_DECOMPRESSION_LIMIT","ZIP member expanded beyond its declared size or configured limit");
            }
            digest.update(chunk);
            crc = updateCrc(crc,chunk);
            yield chunk;
          }
          if (byteCount !== entry.uncompressedSize) {
            fail("EGRESOS_ZIP_UNCOMPRESSED_SIZE_MISMATCH","ZIP member byte count differs from central directory");
          }
          if (((crc ^ 0xFFFFFFFF) >>> 0) !== entry.crc32) fail("EGRESOS_ZIP_CRC_MISMATCH","ZIP member CRC-32 is invalid");
          result.sha256 = digest.digest("hex");
          if (result.sha256 !== requireHash(expectedSha256,"records.uncompressedCsvSha256")) {
            fail("EGRESOS_CSV_CHECKSUM_MISMATCH","Uncompressed CSV SHA-256 differs from the intake contract");
          }
          const finalStat = await handle.stat();
          if (finalStat.size !== stat.size) {
            fail("EGRESOS_ARCHIVE_CHANGED_DURING_READ","Annual ZIP size changed while its member was being parsed");
          }
          result.archiveSha256 = await hashFileHandle(handle, stat.size);
          if (result.archiveSha256 !== archiveSha256) {
            fail("EGRESOS_ARCHIVE_CHANGED_DURING_READ","Annual ZIP content changed while its member was being parsed");
          }
          fullyVerified = true;
        } finally {
          if (!fullyVerified) {
            decoded.destroy();
            if (decoded !== compressed) compressed.destroy();
          }
          await closeHandle();
        }
      }
    };
    return {entry,result,readable,close:closeHandle};
  } catch (error) {
    if (compressed) compressed.destroy();
    await handle.close().catch(() => {});
    throw error;
  }
}

function headerIndexes(header,label) {
  if (!Array.isArray(header) || header.length === 0) fail("EGRESOS_HEADER_EMPTY",label+" has no header");
  const normalized = header.map(value => normalizeKey(value));
  if (normalized.some(value=>!value) || new Set(normalized).size !== normalized.length) {
    fail("EGRESOS_HEADER_INVALID",label+" contains blank or duplicate headers");
  }
  const positions = new Map(normalized.map((value,index)=>[value,index]));
  return {
    width:header.length,
    resolve(column,name) {
      const key = normalizeKey(requireText(column,name));
      const index = positions.get(key);
      if (index === undefined) fail("EGRESOS_MAPPED_COLUMN_NOT_FOUND",name+" is absent from the exact source header");
      return index;
    }
  };
}

async function readCsvHeaderAndRows(readable,headerRow,label) {
  if (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > 100) {
    fail("EGRESOS_HEADER_ROW_INVALID",label+" headerRow must be an explicit one-based row from 1 to 100");
  }
  const iterator = parseCsvRecords(readable)[Symbol.asyncIterator]();
  let exhausted = false;
  try {
    for (let index=1; index<headerRow; index+=1) {
      const result = await iterator.next();
      if (result.done) {
        exhausted = true;
        fail("EGRESOS_HEADER_ROW_NOT_FOUND",label+" does not contain the declared header row");
      }
    }
    const header = await iterator.next();
    if (header.done) {
      exhausted = true;
      fail("EGRESOS_HEADER_ROW_NOT_FOUND",label+" does not contain the declared header row");
    }
    const indexes = headerIndexes(header.value,label);
    const rows = {
      async *[Symbol.asyncIterator]() {
        try {
          for (;;) {
            const result = await iterator.next();
            if (result.done) {
              exhausted = true;
              return;
            }
            yield result.value;
          }
        } finally {
          if (!exhausted) await iterator.return?.();
        }
      }
    };
    return {
      indexes,
      rows,
      close: async () => {
        if (!exhausted) await iterator.return?.();
      }
    };
  } catch (error) {
    if (!exhausted) await iterator.return?.();
    throw error;
  }
}

function createAliasMap(value,name) {
  requireObject(value,name);
  const entries = Object.entries(value);
  if (!entries.length) fail("EGRESOS_ALIAS_MAP_REQUIRED",name+" must contain exact source aliases");
  return new Map(entries.map(([key,canonical])=>[normalizeKey(key),requireText(canonical,name+" canonical code")]));
}

function validateInstitutionUniverse(universe,codes) {
  const allowed = new Set(["SSA_ONLY","OPD_IMSS_BIENESTAR_ONLY","SSA_AND_OPD_IMSS_BIENESTAR"]);
  if (!allowed.has(universe)) fail("EGRESOS_INSTITUTIONAL_UNIVERSE_INVALID","Choose an exact SSA, OPD IMSS-Bienestar or combined universe");
  if (!Array.isArray(codes) || !codes.length) fail("EGRESOS_INSTITUTION_CODES_REQUIRED","expectedInstitutionCodes must be non-empty");
  const normalized = codes.map(code=>requireText(code,"expectedInstitutionCodes[]")).sort();
  if (new Set(normalized).size!==normalized.length) fail("EGRESOS_INSTITUTION_CODES_DUPLICATE","Institution codes cannot be duplicated");
  const exact = {
    SSA_ONLY:["SSA"],
    OPD_IMSS_BIENESTAR_ONLY:["OPD_IMSS_BIENESTAR"],
    SSA_AND_OPD_IMSS_BIENESTAR:["OPD_IMSS_BIENESTAR","SSA"]
  }[universe];
  if (exact.length!==normalized.length || exact.some((value,index)=>value!==normalized[index])) {
    fail("EGRESOS_INSTITUTION_UNIVERSE_MISMATCH","Institution codes must exactly match the declared universe");
  }
  return normalized;
}

function normalizeMunicipality(entityValue,municipalityValue) {
  if (normalizeKey(entityValue).replace(/^0+/,"")!==STATE_CODE) return null;
  const raw = normalizeText(municipalityValue).replace(/\D/g,"");
  const code = /^22\d{3}$/.test(raw) ? raw : /^\d{1,3}$/.test(raw) ? "22"+raw.padStart(3,"0") : null;
  if (!code) fail("EGRESOS_MUNICIPALITY_KEY_INVALID","Querétaro municipality key must be a three-digit or five-digit INEGI code");
  const municipality = MUNICIPALITY_BY_CODE.get(code);
  if (!municipality) fail("EGRESOS_MUNICIPALITY_KEY_UNKNOWN","Municipality key is absent from the pinned Querétaro reference");
  return municipality;
}

function validateCluesMapping(mapping,expectedCodes) {
  requireObject(mapping,"CLUES mapping");
  for (const key of ["headerRow","entityCode","municipalityCode","facilityId","institution","institutionAliases","facilityPrefixAliases"]) {
    if (mapping[key]===undefined || mapping[key]===null) fail("EGRESOS_CLUES_MAPPING_REQUIRED","CLUES mapping requires "+key);
  }
  if (!Number.isInteger(mapping.headerRow) || mapping.headerRow<1 || mapping.headerRow>100) {
    fail("EGRESOS_CLUES_HEADER_ROW_INVALID","CLUES headerRow must be one-based and explicit");
  }
  const institutionAliases = createAliasMap(mapping.institutionAliases,"CLUES institutionAliases");
  const facilityPrefixAliases = createAliasMap(mapping.facilityPrefixAliases,"CLUES facilityPrefixAliases");
  for (const code of [...institutionAliases.values(),...facilityPrefixAliases.values()]) {
    if (!expectedCodes.includes(code)) fail("EGRESOS_CLUES_ALIAS_OUTSIDE_UNIVERSE","CLUES aliases must map only to expected institutions");
  }
  for (const prefix of facilityPrefixAliases.keys()) {
    if (!/^[A-Z0-9]{5}$/.test(prefix)) fail("EGRESOS_CLUES_PREFIX_INVALID","Institution aliases must use the first five CLUES characters");
  }
  return {
    headerRow:mapping.headerRow,
    entityCode:requireText(mapping.entityCode,"CLUES entityCode"),
    municipalityCode:requireText(mapping.municipalityCode,"CLUES municipalityCode"),
    facilityId:requireText(mapping.facilityId,"CLUES facilityId"),
    institution:requireText(mapping.institution,"CLUES institution"),
    institutionAliases,facilityPrefixAliases
  };
}

function parseDate(value,format,name) {
  const raw = normalizeText(value);
  let day,month,year;
  if (format==="DD/MM/YYYY") {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
    if (!match) fail("EGRESOS_DATE_FORMAT_INVALID",name+" does not match DD/MM/YYYY");
    day=Number(match[1]); month=Number(match[2]); year=Number(match[3]);
  } else if (format==="YYYY-MM-DD") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (!match) fail("EGRESOS_DATE_FORMAT_INVALID",name+" does not match YYYY-MM-DD");
    year=Number(match[1]); month=Number(match[2]); day=Number(match[3]);
  } else {
    fail("EGRESOS_DATE_FORMAT_UNSUPPORTED","Date format must be explicit");
  }
  const date = new Date(Date.UTC(year,month-1,day));
  if (date.getUTCFullYear()!==year || date.getUTCMonth()!==month-1 || date.getUTCDate()!==day) {
    fail("EGRESOS_DATE_INVALID",name+" is not a valid calendar date");
  }
  return {year,month,iso:date.toISOString().slice(0,10)};
}

function parseStayDays(value,name) {
  const raw = normalizeText(value);
  if (!/^\d+(?:\.\d{1,4})?$/.test(raw)) fail("EGRESOS_STAY_DAYS_INVALID",name+" must be a documented non-negative numeric value");
  const result = Number(raw);
  if (!Number.isFinite(result) || result>3650) fail("EGRESOS_STAY_DAYS_OUT_OF_RANGE",name+" exceeds the review boundary");
  return result;
}

function validateRecordMapping(mapping) {
  requireObject(mapping,"records mapping");
  for (const key of ["headerRow","facilityId","admissionDate","dischargeDate","stayDays","dateFormat","stayDaysSemantics"]) {
    if (mapping[key]===undefined || mapping[key]===null) fail("EGRESOS_RECORD_MAPPING_REQUIRED","Records mapping requires "+key);
  }
  if (!Number.isInteger(mapping.headerRow) || mapping.headerRow<1 || mapping.headerRow>100) {
    fail("EGRESOS_RECORD_HEADER_ROW_INVALID","Records headerRow must be explicit");
  }
  if (!["DD/MM/YYYY","YYYY-MM-DD"].includes(mapping.dateFormat)) fail("EGRESOS_DATE_FORMAT_UNSUPPORTED","Unsupported date format");
  if (mapping.stayDaysSemantics!=="SOURCE_REPORTED_STAY_DAYS") {
    fail("EGRESOS_STAY_DAYS_SEMANTICS_UNSUPPORTED","Only descriptor-backed source-reported stay-days are accepted");
  }
  return {
    headerRow:mapping.headerRow,
    facilityId:requireText(mapping.facilityId,"records facilityId"),
    admissionDate:requireText(mapping.admissionDate,"records admissionDate"),
    dischargeDate:requireText(mapping.dischargeDate,"records dischargeDate"),
    stayDays:requireText(mapping.stayDays,"records stayDays"),
    dateFormat:mapping.dateFormat
  };
}

async function readCluesSnapshot({path,expectedSha256,sourceId,sourceVersion,mapping,expectedInstitutionCodes,year}) {
  const source = getDataSourceDefinition(sourceId);
  if (!source || sourceId!=="clues_annual_"+year) fail("EGRESOS_CLUES_SOURCE_UNREGISTERED","Same-year annual CLUES source is not registered");
  if (source.latestKnownPublicationRevision!==sourceVersion) fail("EGRESOS_CLUES_SOURCE_VERSION_MISMATCH","CLUES revision differs from the annual source registry");
  const info = await fileInfo(path,expectedSha256,null,"CLUES "+year,source.maxPackageBytes);
  const map = validateCluesMapping(mapping,expectedInstitutionCodes);
  const parsed = await readCsvHeaderAndRows(createReadStream(path),map.headerRow,"CLUES "+year);
  const entityIndex = parsed.indexes.resolve(map.entityCode,"CLUES entityCode");
  const municipalityIndex = parsed.indexes.resolve(map.municipalityCode,"CLUES municipalityCode");
  const facilityIndex = parsed.indexes.resolve(map.facilityId,"CLUES facilityId");
  const institutionIndex = parsed.indexes.resolve(map.institution,"CLUES institution");
  const facilities = new Map();
  const institutions = new Set();
  let sourceRows=0,excludedEntities=0,excludedOtherInstitutions=0;
  for await (const row of parsed.rows) {
    sourceRows+=1;
    if (row.length!==parsed.indexes.width) fail("EGRESOS_CLUES_ROW_WIDTH_MISMATCH","CLUES row width differs from its header");
    const entity = normalizeKey(row[entityIndex]).replace(/^0+/,"");
    if (entity!==STATE_CODE) { excludedEntities+=1; continue; }
    const clues = normalizeKey(row[facilityIndex]);
    if (!/^22[A-Z0-9]{9}$/.test(clues)) fail("EGRESOS_CLUES_KEY_INVALID","Querétaro CLUES must be 11 characters starting with 22");
    const prefixCode = map.facilityPrefixAliases.get(clues.slice(0,5));
    const institutionCode = map.institutionAliases.get(normalizeKey(row[institutionIndex]));
    if (!prefixCode && !institutionCode) { excludedOtherInstitutions+=1; continue; }
    if (!prefixCode || !institutionCode) fail("EGRESOS_CLUES_ALIAS_INCOMPLETE","CLUES prefix and institution label require both exact aliases");
    if (prefixCode!==institutionCode) fail("EGRESOS_CLUES_PREFIX_INSTITUTION_CONFLICT","CLUES prefix and institution label disagree");
    if (!expectedInstitutionCodes.includes(institutionCode)) { excludedOtherInstitutions+=1; continue; }
    const municipality = normalizeMunicipality(entity,row[municipalityIndex]);
    if (!municipality) fail("EGRESOS_CLUES_STATE_MISMATCH","Querétaro CLUES municipality does not resolve to state 22");
    if (facilities.has(clues)) fail("EGRESOS_CLUES_DUPLICATE_KEY","Annual CLUES has a duplicated facility key");
    facilities.set(clues,{municipalityCode:municipality.code,municipality:municipality.name,institutionCode});
    institutions.add(institutionCode);
  }
  if (!facilities.size) fail("EGRESOS_CLUES_SNAPSHOT_EMPTY","Annual CLUES contains no facilities in the declared universe");
  if (await hashFile(path)!==info.sha256) fail("EGRESOS_CLUES_CHANGED_DURING_READ","CLUES changed while it was being parsed");
  return {
    facilities,info,
    provenance:{
      sourceId,sourceVersion,sourceUrl:source.sourceUrl,sourceSha256:info.sha256,sourceBytes:info.bytes,
      sourceRows,mappedQueretaroFacilities:facilities.size,observedInstitutionCodes:[...institutions].sort(),
      excludedOtherEntityRows:excludedEntities,excludedOtherInstitutionRows:excludedOtherInstitutions
    }
  };
}

function csvCell(value) {
  if (value===null || value===undefined) return "";
  const text=String(value);
  return /[",\r\n]/.test(text) ? '"'+text.replaceAll('"','""')+'"' : text;
}

function toCsv(headers,rows) {
  return [headers,...rows].map(row=>row.map(csvCell).join(",")).join("\n")+"\n";
}

async function importAnnual({year,recordsConfig,cluesConfig,descriptorSha256,catalogueSha256}) {
  const source=getDataSourceDefinition(recordsConfig.sourceId);
  if (!source || recordsConfig.sourceId!=="dgis_egresos_records_"+year) {
    fail("EGRESOS_SOURCE_UNREGISTERED","Exact DGIS annual records source is not registered");
  }
  if (source.latestKnownPublicationRevision!==recordsConfig.sourceVersion) {
    fail("EGRESOS_SOURCE_VERSION_MISMATCH","DGIS annual records revision differs from source registry");
  }
  const expectedCodes=validateInstitutionUniverse(recordsConfig.institutionalUniverse,recordsConfig.expectedInstitutionCodes);
  const archive=await fileInfo(recordsConfig.archivePath,recordsConfig.archiveSha256,recordsConfig.archiveBytes,
    "DGIS Egresos "+year+" ZIP",source.maxPackageBytes);
  const clues=await readCluesSnapshot({
    path:cluesConfig.path,expectedSha256:cluesConfig.sha256,sourceId:cluesConfig.sourceId,
    sourceVersion:cluesConfig.sourceVersion,mapping:cluesConfig.mapping,
    expectedInstitutionCodes:expectedCodes,year
  });
  const mapping=validateRecordMapping(recordsConfig.mapping);
  const member=await openZipCsvMember(recordsConfig.archivePath,recordsConfig.archiveMemberName,recordsConfig.uncompressedCsvSha256,archive.sha256,archive.bytes);
  const parsed=await readCsvHeaderAndRows(member.readable,mapping.headerRow,"DGIS Egresos "+year);
  let cluesIndex, admissionIndex, dischargeIndex, stayIndex;
  try {
    cluesIndex=parsed.indexes.resolve(mapping.facilityId,"records CLUES");
    admissionIndex=parsed.indexes.resolve(mapping.admissionDate,"records admission date");
    dischargeIndex=parsed.indexes.resolve(mapping.dischargeDate,"records discharge date");
    stayIndex=parsed.indexes.resolve(mapping.stayDays,"records source-reported stay days");
  } catch (error) {
    await parsed.close();
    throw error;
  }
  const aggregates=new Map();
  const months=new Set(),municipalities=new Set(),institutions=new Set();
  let sourceRows=0,includedRows=0,excludedOtherStateRows=0;
  for await (const row of parsed.rows) {
    sourceRows+=1;
    if (row.length!==parsed.indexes.width) fail("EGRESOS_RECORD_ROW_WIDTH_MISMATCH","Record row width differs from exact header");
    const cluesKey=normalizeKey(row[cluesIndex]);
    if (!/^[0-9A-Z]{11}$/.test(cluesKey)) fail("EGRESOS_RECORD_CLUES_INVALID","Discharge row contains invalid 11-character CLUES");
    if (!cluesKey.startsWith(STATE_CODE)) { excludedOtherStateRows+=1; continue; }
    const facility=clues.facilities.get(cluesKey);
    if (!facility) fail("EGRESOS_RECORD_CLUES_NOT_IN_YEAR_SNAPSHOT","Querétaro discharge CLUES is absent from same-year CLUES or outside declared universe");
    const admission=parseDate(row[admissionIndex],mapping.dateFormat,mapping.admissionDate);
    const discharge=parseDate(row[dischargeIndex],mapping.dateFormat,mapping.dischargeDate);
    if (admission.iso>discharge.iso) fail("EGRESOS_ADMISSION_AFTER_DISCHARGE","Admission occurs after discharge");
    if (discharge.year!==year) fail("EGRESOS_DISCHARGE_YEAR_MISMATCH","Discharge date differs from annual file year");
    const stayDays=parseStayDays(row[stayIndex],mapping.stayDays);
    const key=[facility.municipalityCode,facility.institutionCode,discharge.month].join("|");
    const aggregate=aggregates.get(key) ?? {
      municipalityCode:facility.municipalityCode,municipality:facility.municipality,
      institutionCode:facility.institutionCode,year,month:discharge.month,count:0,stayDaysTotal:0
    };
    aggregate.count+=1;
    aggregate.stayDaysTotal+=stayDays;
    aggregates.set(key,aggregate);
    months.add(discharge.month);municipalities.add(facility.municipalityCode);institutions.add(facility.institutionCode);
    includedRows+=1;
  }
  if (!sourceRows || !includedRows) fail("EGRESOS_NO_QUERETARO_RECORDS","Annual file contains no reconciled Querétaro discharge records");
  if (!member.result.sha256) fail("EGRESOS_ZIP_MEMBER_NOT_FULLY_CONSUMED","ZIP member was not fully consumed and integrity-verified");
  if (member.result.archiveSha256 !== archive.sha256) {
    fail("EGRESOS_ARCHIVE_CHANGED_DURING_READ","Annual ZIP was not fully revalidated on the opened file handle");
  }
  if (await hashFile(cluesConfig.path)!==clues.info.sha256) {
    fail("EGRESOS_CLUES_CHANGED_DURING_READ","Annual CLUES changed while records were being processed");
  }
  const rows=[...aggregates.values()].sort((a,b)=>
    a.municipalityCode.localeCompare(b.municipalityCode)||
    a.institutionCode.localeCompare(b.institutionCode)||a.month-b.month
  );
  const missingMonths=MONTHS.filter(month=>!months.has(month));
  const missingMunicipalities=MUNICIPALITIES.map(item=>item.code).filter(code=>!municipalities.has(code));
  const observedInstitutions=[...institutions].sort();
  const missingInstitutions=expectedCodes.filter(code=>!institutions.has(code));
  const suppressed=rows.filter(row=>row.count<=SMALL_CELL_THRESHOLD).length;
  const csv=toCsv(
    ["municipality_code","municipality","institution_code","year","month","discharge_count","source_reported_stay_days_total","mean_source_reported_stay_days","suppression_status"],
    rows.map(row=>{
      const hide=row.count<=SMALL_CELL_THRESHOLD;
      return [
        row.municipalityCode,row.municipality,row.institutionCode,row.year,row.month,
        hide?"":row.count,hide?"":row.stayDaysTotal.toFixed(4),
        hide?"":(row.stayDaysTotal/row.count).toFixed(4),
        hide?"SUPPRESSED_SMALL_CELL_LE_5":"NOT_SUPPRESSED"
      ];
    })
  );
  return {
    source:{
      id:source.id,name:source.name,sourceVersion:source.latestKnownPublicationRevision,
      referencePeriod:source.referencePeriod,publicationLabel:source.publicationLabel,
      dataValidationStatus:source.dataValidationStatus, institutionalUniverse:recordsConfig.institutionalUniverse
    },
    rows,csv,
    provenance:{
      archiveSha256:archive.sha256,archiveBytes:archive.bytes,
      archiveMemberName:member.entry.name,archiveMemberSha256:member.result.sha256,
      archiveMemberBytes:member.result.uncompressedBytes,archiveMemberCrc32:member.result.crc32,
      cluesSourceId:clues.provenance.sourceId,cluesSourceVersion:clues.provenance.sourceVersion,
      cluesSha256:clues.info.sha256,descriptorSha256,catalogueSha256
    },
    coverage:{
      year,expectedInstitutionCodes:expectedCodes,observedInstitutionCodes:observedInstitutions,
      missingInstitutionCodes:missingInstitutions,observedMonths:[...months].sort((a,b)=>a-b),
      missingMonths,observedMunicipalityCount:municipalities.size,
      observedMunicipalityCodes:[...municipalities].sort(),missingMunicipalityCodes:missingMunicipalities,
      mappedQueretaroFacilityCount:clues.provenance.mappedQueretaroFacilities
    },
    quality:{
      sourceRecordRows:sourceRows,includedQueretaroDischarges:includedRows,
      excludedOtherStateRows,suppressedMunicipalityMonthCells:suppressed,
      issues:[
        ...(missingMonths.length?["MONTHS_WITHOUT_OBSERVED_DISCHARGES_NOT_IMPUTED:"+missingMonths.join(",")]:[]),
        ...(missingInstitutions.length?["EXPECTED_INSTITUTIONS_NOT_OBSERVED:"+missingInstitutions.join(",")]:[]),
        ...(missingMunicipalities.length?["MUNICIPALITIES_WITHOUT_OBSERVED_DISCHARGES_NOT_IMPUTED:"+missingMunicipalities.join(",")]:[])
      ]
    }
  };
}

function summarizeErrors(pairs) {
  if (!pairs.length) return {observations:0,meanAbsoluteError:null,weightedAbsolutePercentageError:null,normalizedSignedBias:null,symmetricMeanAbsolutePercentageError:null};
  let absolute=0,signed=0,actualTotal=0,symmetric=0,symmetricN=0;
  for (const pair of pairs) {
    const error=pair.forecast-pair.actual;
    absolute+=Math.abs(error);signed+=error;actualTotal+=Math.abs(pair.actual);
    const denominator=Math.abs(pair.forecast)+Math.abs(pair.actual);
    if (denominator>0) {symmetric+=2*Math.abs(error)/denominator;symmetricN+=1;}
  }
  return {
    observations:pairs.length,
    meanAbsoluteError:absolute/pairs.length,
    weightedAbsolutePercentageError:actualTotal>0?absolute/actualTotal:null,
    normalizedSignedBias:actualTotal>0?signed/actualTotal:null,
    symmetricMeanAbsolutePercentageError:symmetricN?symmetric/symmetricN:null
  };
}

function buildTemporalBacktest(train,holdout) {
  const expected2024=train.coverage.expectedInstitutionCodes;
  const expected2025=holdout.coverage.expectedInstitutionCodes;
  const sameExpected= train.source.institutionalUniverse===holdout.source.institutionalUniverse &&
    expected2024.length===expected2025.length && expected2024.every((code,index)=>code===expected2025[index]);
  const sameObserved= train.coverage.observedInstitutionCodes.length===expected2024.length &&
    holdout.coverage.observedInstitutionCodes.length===expected2025.length &&
    expected2024.every((code,index)=>code===train.coverage.observedInstitutionCodes[index]) &&
    expected2025.every((code,index)=>code===holdout.coverage.observedInstitutionCodes[index]);
  const comparable=sameExpected&&sameObserved;
  const byKey=rows=>new Map(rows.map(row=>[[row.municipalityCode,row.institutionCode,row.month].join("|"),row]));
  const training=byKey(train.rows),target=byKey(holdout.rows);
  const scored=[];
  let noTraining=0,noHoldout=0,suppressed=0;
  if (comparable) {
    for (const [key,actual] of target) {
      const baseline=training.get(key);
      if (!baseline) {noTraining+=1;continue;}
      if (baseline.count<=SMALL_CELL_THRESHOLD||actual.count<=SMALL_CELL_THRESHOLD) {suppressed+=1;continue;}
      scored.push({
        municipalityCode:actual.municipalityCode,municipality:actual.municipality,
        institutionCode:actual.institutionCode,month:actual.month,
        forecast:baseline.count,actual:actual.count,
        forecastStayDays:baseline.stayDaysTotal/baseline.count,
        actualStayDays:actual.stayDaysTotal/actual.count
      });
    }
    for (const key of training.keys()) if (!target.has(key)) noHoldout+=1;
  }
  const denominator=MUNICIPALITIES.length*expected2025.length*MONTHS.length;
  const coverageRatio=denominator>0?scored.length/denominator:0;
  const countMetrics=summarizeErrors(scored.map(row=>({forecast:row.forecast,actual:row.actual})));
  const stayMetrics=scored.length
    ? {observations:scored.length,meanAbsoluteErrorDays:scored.reduce((sum,row)=>sum+Math.abs(row.forecastStayDays-row.actualStayDays),0)/scored.length}
    : {observations:0,meanAbsoluteErrorDays:null};
  const holdoutPreliminary=holdout.source.publicationLabel!=="DEFINITIVA" ||
    String(holdout.source.dataValidationStatus??"").includes("CAVEAT") ||
    String(holdout.source.dataValidationStatus??"").includes("PRELIMINARY");
  const insufficientCoverage=coverageRatio<0.5 || train.coverage.missingMonths.length>0 ||
    holdout.coverage.missingMonths.length>0 || train.coverage.missingInstitutionCodes.length>0 ||
    holdout.coverage.missingInstitutionCodes.length>0;
  const status=!comparable
    ?"INSTITUTIONAL_UNIVERSE_BREAK_NO_POOLED_BACKTEST"
    :holdoutPreliminary
      ?"PRELIMINARY_HOLDOUT_METRICS_ONLY"
      :insufficientCoverage
        ?"LOW_COMMON_COVERAGE_REVIEW_REQUIRED"
        :"HOLDOUT_METRICS_ONLY_NOT_CALIBRATION";
  const csv=toCsv(
    ["municipality_code","municipality","institution_code","month","forecast_2025_discharges","actual_2025_discharges","absolute_error_discharges","signed_error_discharges","forecast_mean_stay_days","actual_mean_stay_days","absolute_error_stay_days","calibration_status"],
    scored.map(row=>[
      row.municipalityCode,row.municipality,row.institutionCode,row.month,row.forecast,row.actual,
      Math.abs(row.forecast-row.actual),row.forecast-row.actual,
      row.forecastStayDays.toFixed(4),row.actualStayDays.toFixed(4),
      Math.abs(row.forecastStayDays-row.actualStayDays).toFixed(4),"NOT_CALIBRATION_ELIGIBLE"
    ])
  );
  return {
    schemaVersion:"medflow.egresos-seasonal-backtest.v1",
    status,method:"SEASONAL_NAIVE_PREVIOUS_YEAR_SAME_MONTH",
    trainingYear:2024,holdoutYear:2025,
    outcomes:{dischargeCount:countMetrics,meanSourceReportedStayDays:stayMetrics},
    coverage:{
      expectedMunicipalityInstitutionMonthCells:denominator,evaluatedCells:scored.length,
      commonCoverageRatio:coverageRatio,missingTrainingCells:noTraining,missingHoldoutCells:noHoldout,
      suppressedComparisons:suppressed,institutionSetsComparable:comparable,
      institutionalUniverse2024:train.source.institutionalUniverse,
      institutionalUniverse2025:holdout.source.institutionalUniverse,
      institutions2024:train.coverage.observedInstitutionCodes,
      institutions2025:holdout.coverage.observedInstitutionCodes,
      missingMonths2024:train.coverage.missingMonths,missingMonths2025:holdout.coverage.missingMonths,
      municipalities2024:train.coverage.observedMunicipalityCount,
      municipalities2025:holdout.coverage.observedMunicipalityCount
    },
    governance:{
      dataPlane:"RESEARCH_STAGING",dataCalibrationEligible:false,parameterUpdatesApplied:false,
      syntheticSimulatorUpdated:false,clinicalCoreWritebackAllowed:false,
      rawRecordRowsRetained:false,patientIdentifiersRetained:false,
      facilityIdentifiersRetained:false,diagnosesRetained:false,zeroesImputedForMissingCells:false
    },
    limitations:[
      "The benchmark predicts each 2025 municipality/institution/month cell from the same month in 2024; it is a seasonal-naive reference, not a fitted model.",
      "Only cells observed in both years with more than five discharges in both years are scored. Missing cells are not imputed as zero.",
      "Source-reported stay days describe discharge cohorts, not calendar-month bed occupancy or occupied bed-days.",
      "Discharge utilization is not unique patient need, unmet demand, catchment need or staffed capacity.",
      "Institution and facility changes across annual CLUES snapshots may create structural breaks.",
      "The 2025 Egresos cube displays a definitive label but also carries a preliminary validation caveat; holdout metrics remain preliminary until exact slice-level evidence resolves it.",
      "No metric changes simulator parameters, calibration tables or clinical Core."
    ],
    csv
  };
}

export async function runEgresosTemporalBacktest({config}) {
  requireObject(config,"config");
  if (config.schemaVersion!=="medflow.egresos-ingestion-contract.v1") {
    fail("EGRESOS_CONFIG_SCHEMA_UNSUPPORTED","Only medflow.egresos-ingestion-contract.v1 is supported");
  }
  const extractedAt=requireText(config.extractedAt,"extractedAt");
  if (Number.isNaN(Date.parse(extractedAt)) || !/^\d{4}-\d{2}-\d{2}T/.test(extractedAt) || !/(Z|[+-]\d{2}:\d{2})$/.test(extractedAt)) {
    fail("EGRESOS_EXTRACTION_TIMESTAMP_INVALID","extractedAt must be ISO-8601 with timezone");
  }
  const descriptor=await fileInfo(config.descriptorPath,config.descriptorSha256,null,"2023-2025 Egresos descriptor",64*1024*1024);
  const catalogue=await fileInfo(config.cataloguePath,config.catalogueSha256,null,"2023-2025 Egresos catalogue",256*1024*1024);
  const universeEvidence=await fileInfo(config.institutionalUniverseEvidencePath,config.institutionalUniverseEvidenceSha256,null,"Institutional universe evidence",64*1024*1024);
  const mappingSha256=hashText(canonicalJson({schemaVersion:config.schemaVersion,years:config.years}));
  const results={};
  for (const year of [2024,2025]) {
    const yearConfig=config.years?.[String(year)];
    requireObject(yearConfig,"config.years."+year);
    const recordsConfig={
      ...yearConfig.records,
      institutionalUniverse:requireText(yearConfig.institutionalUniverse,"years."+year+".institutionalUniverse")
    };
    recordsConfig.expectedInstitutionCodes=validateInstitutionUniverse(recordsConfig.institutionalUniverse,recordsConfig.expectedInstitutionCodes);
    results[year]=await importAnnual({
      year,recordsConfig,cluesConfig:yearConfig.clues,
      descriptorSha256:descriptor.sha256,catalogueSha256:catalogue.sha256
    });
  }
  const backtest=buildTemporalBacktest(results[2024],results[2025]);
  const outputs={
    "municipality-monthly-egresos-2024.csv":results[2024].csv,
    "municipality-monthly-egresos-2025.csv":results[2025].csv,
    "egresos-seasonal-backtest-2024-2025.csv":backtest.csv
  };
  const outputHashes=Object.entries(outputs).map(([fileName,content])=>({
    fileName,bytes:Buffer.byteLength(content),sha256:hashText(content)
  }));
  const governance=backtest.governance;
  const manifest={
    schemaVersion:"medflow.egresos-ingestion-manifest.v1",
    status:"RESEARCH_STAGING_AGGREGATES_AND_HOLDOUT_METRICS_CREATED",
    extractedAt,
    sourceYears:{
      2024:{...results[2024].source,provenance:results[2024].provenance,coverage:results[2024].coverage,quality:results[2024].quality},
      2025:{...results[2025].source,provenance:results[2025].provenance,coverage:results[2025].coverage,quality:results[2025].quality}
    },
    provenance:{
      descriptorSha256:descriptor.sha256,catalogueSha256:catalogue.sha256,
      institutionalUniverseEvidenceSha256:universeEvidence.sha256,mappingSha256
    },
    backtest:{
      schemaVersion:backtest.schemaVersion,status:backtest.status,method:backtest.method,
      trainingYear:backtest.trainingYear,holdoutYear:backtest.holdoutYear,
      outcomes:backtest.outcomes,coverage:backtest.coverage,governance,limitations:backtest.limitations
    },
    governance,outputs:outputHashes,
    limitations:[
      "Original annual record ZIPs, descriptor, catalogue, annual CLUES snapshots and universe evidence remain local inputs; they are not copied to Git or the outputs.",
      "Only exact mapped CLUES, admission date, discharge date and source-reported stay-days columns are read. Other record-level fields are ignored.",
      "CLUES keys are held in memory for the same-year join and discarded before municipal aggregation.",
      "The record archive may contain sensitive health data. Keep it in an access-controlled local research directory and follow the source owner's retention policy.",
      "No output is written to PostgreSQL, simulator calibration tables or clinical Core."
    ]
  };
  const qualityReport={
    status:backtest.status,
    years:{2024:results[2024].quality,2025:results[2025].quality},
    temporalBacktest:{status:backtest.status,method:backtest.method,coverage:backtest.coverage,outcomes:backtest.outcomes,calibrationEligible:false}
  };
  return {outputs,manifest,qualityReport,backtest:{
    schemaVersion:backtest.schemaVersion,status:backtest.status,method:backtest.method,
    trainingYear:backtest.trainingYear,holdoutYear:backtest.holdoutYear,
    outcomes:backtest.outcomes,coverage:backtest.coverage,governance:backtest.governance
  }};
}
