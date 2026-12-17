import {
  createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID
} from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { chmod, link as linkFile, lstat, mkdir, open, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

const MAGIC = Buffer.from("MFCLN001", "ascii");
const PREFIX_BYTES = MAGIC.length + 4;
const MAX_HEADER_BYTES = 2048;
const DEFAULT_MAX_BYTES = 48 * 1024;
const MAX_CONFIGURED_BYTES = 64 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const FIXTURE_ID_PATTERN = /^MEDFLOW-SYNTHETIC-[A-Z0-9-]{3,80}$/;
const PROVIDER = "filesystem.aes256gcm.clinical";
const STORAGE_VERSION = 1;

function storeError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertUuid(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw storeError(400, "INVALID_CLINICAL_PAYLOAD_OBJECT_ID", "Clinical payload object ID must be a UUID");
  }
}

function validateSyntheticPayload(bytes) {
  let payload;
  try {
    payload = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw storeError(400, "INVALID_CLINICAL_PAYLOAD", "Clinical payload must be valid UTF-8 JSON");
  }
  if (
    !payload || typeof payload !== "object" || Array.isArray(payload) ||
    payload.synthetic_fixture !== true ||
    typeof payload.fixture_id !== "string" || !FIXTURE_ID_PATTERN.test(payload.fixture_id) ||
    !payload.document || typeof payload.document !== "object" || Array.isArray(payload.document) ||
    !Array.isArray(payload.document.sections) || payload.document.sections.length < 1 ||
    payload.document.sections.length > 32
  ) {
    throw storeError(400, "SYNTHETIC_CLINICAL_PAYLOAD_REQUIRED",
      "Only explicitly identified synthetic clinical fixtures are accepted by this development adapter");
  }
  const seen = new Set();
  for (const section of payload.document.sections) {
    if (
      !section || typeof section !== "object" || Array.isArray(section) ||
      typeof section.code !== "string" || !/^[a-z][a-z0-9_-]{1,40}$/.test(section.code) ||
      typeof section.text !== "string" || section.text.length < 1 || section.text.length > 4000 ||
      section.source_refs !== undefined && (!Array.isArray(section.source_refs) || section.source_refs.length > 20)
    ) {
      throw storeError(400, "INVALID_CLINICAL_DOCUMENT_SECTION", "Clinical document sections must be structured and bounded");
    }
    if (seen.has(section.code)) {
      throw storeError(400, "DUPLICATE_CLINICAL_DOCUMENT_SECTION", "Clinical document section codes must be unique");
    }
    seen.add(section.code);
  }
  return payload;
}

function assertKey(record) {
  if (
    !record || typeof record.keyId !== "string" || !KEY_ID_PATTERN.test(record.keyId) ||
    !(Buffer.isBuffer(record.key) || record.key instanceof Uint8Array) ||
    record.key.byteLength !== 32
  ) {
    throw storeError(503, "CLINICAL_PAYLOAD_KEY_UNAVAILABLE", "Institutional clinical payload key is invalid or unavailable");
  }
  return { keyId: record.keyId, key: Buffer.from(record.key) };
}

function aadFor(header) {
  return Buffer.from(JSON.stringify({
    format_version: header.format_version,
    object_id: header.object_id,
    encryption_key_id: header.encryption_key_id,
    nonce: header.nonce,
    sha256: header.sha256,
    byte_size: header.byte_size,
    media_type: header.media_type
  }), "utf8");
}

function metadataFor(header) {
  return Object.freeze({
    object_id: header.object_id,
    storage_provider: PROVIDER,
    storage_version: STORAGE_VERSION,
    sha256: header.sha256,
    byte_size: header.byte_size,
    media_type: "application/json",
    encryption_key_id: header.encryption_key_id
  });
}

async function ensurePrivateDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw storeError(500, "CLINICAL_PAYLOAD_PATH_INVALID", "Clinical payload storage path must be a real directory");
  }
  await chmod(path, 0o700);
}

function objectPath(root, objectId) {
  return join(root, objectId.slice(0, 2), objectId + ".mfcln");
}

export function assertClinicalDocumentPayloadStorePort(store) {
  if (!store || typeof store !== "object" ||
      typeof store.put !== "function" || typeof store.get !== "function" ||
      typeof store.delete !== "function" || store.syntheticOnly !== true) {
    throw new TypeError("A synthetic-only clinical document payload store implementing put/get/delete is required");
  }
  return store;
}

/**
 * Synthetic-only development adapter for encrypted clinical document payloads.
 * Production requires an institution-approved encrypted payload/KMS driver.
 * Plaintext bytes are never written to disk or PostgreSQL.
 */
export function createEncryptedFilesystemClinicalDocumentPayloadStore({
  rootDirectory, keyProvider, maxBytes = DEFAULT_MAX_BYTES
} = {}) {
  if (typeof rootDirectory !== "string" || rootDirectory.trim() === "") {
    throw new TypeError("An institution-managed clinical payload root directory is required");
  }
  if (!keyProvider || typeof keyProvider.getActiveKey !== "function" ||
      typeof keyProvider.getKey !== "function") {
    throw new TypeError("An institution-controlled clinical payload key provider is required");
  }
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_CONFIGURED_BYTES) {
    throw new TypeError(`maxBytes must be between 1 and ${MAX_CONFIGURED_BYTES}`);
  }

  const root = resolve(rootDirectory);
  if (!isAbsolute(root)) throw new TypeError("Clinical payload root must be absolute");

  async function put({ objectId = randomUUID(), bytes } = {}) {
    assertUuid(objectId);
    if (!Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array)) {
      throw storeError(400, "INVALID_CLINICAL_PAYLOAD_BYTES", "Clinical payload must be supplied as bytes");
    }
    const plaintext = Buffer.from(bytes);
    if (plaintext.length < 2 || plaintext.length > maxBytes) {
      throw storeError(413, "CLINICAL_PAYLOAD_SIZE_INVALID", "Clinical payload is empty or exceeds the configured limit");
    }
    validateSyntheticPayload(plaintext);

    let active;
    try { active = assertKey(await keyProvider.getActiveKey()); }
    catch { throw storeError(503, "CLINICAL_PAYLOAD_KEY_UNAVAILABLE", "Active clinical payload key is unavailable"); }

    const sha256 = createHash("sha256").update(plaintext).digest("hex");
    const nonce = randomBytes(12);
    const header = {
      format_version: STORAGE_VERSION,
      object_id: objectId,
      encryption_key_id: active.keyId,
      nonce: nonce.toString("base64url"),
      sha256,
      byte_size: plaintext.length,
      media_type: "application/json"
    };
    const cipher = createCipheriv("aes-256-gcm", active.key, nonce);
    cipher.setAAD(aadFor(header));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const headerBytes = Buffer.from(JSON.stringify({
      ...header, tag: cipher.getAuthTag().toString("base64url")
    }), "utf8");
    if (headerBytes.length > MAX_HEADER_BYTES) {
      throw storeError(500, "CLINICAL_PAYLOAD_ENVELOPE_INVALID", "Clinical payload envelope header is too large");
    }
    const prefix = Buffer.alloc(PREFIX_BYTES);
    MAGIC.copy(prefix, 0);
    prefix.writeUInt32BE(headerBytes.length, MAGIC.length);
    const envelope = Buffer.concat([prefix, headerBytes, ciphertext]);

    const path = objectPath(root, objectId);
    const temporaryPath = path + "." + randomUUID() + ".tmp";
    await ensurePrivateDirectory(root);
    await ensurePrivateDirectory(dirname(path));
    let handle;
    try {
      const noFollow = fsConstants.O_NOFOLLOW ?? 0;
      handle = await open(
        temporaryPath,
        fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | noFollow,
        0o600
      );
      await handle.writeFile(envelope);
      await handle.sync();
      await handle.close();
      handle = null;
      try {
        await linkFile(temporaryPath, path);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const existing = await get(objectId);
        if (existing.metadata.sha256 !== sha256 || existing.metadata.byte_size !== plaintext.length) {
          throw storeError(409, "CLINICAL_PAYLOAD_OBJECT_CONFLICT", "Clinical payload object ID is already bound to different content");
        }
        await unlink(temporaryPath).catch(() => {});
        return existing.metadata;
      }
      await unlink(temporaryPath);
      const directoryHandle = await open(dirname(path), fsConstants.O_RDONLY);
      try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
    } catch (error) {
      await unlink(temporaryPath).catch(() => {});
      if (Number.isInteger(error.status)) throw error;
      throw storeError(500, "CLINICAL_PAYLOAD_STORAGE_WRITE_FAILED", "Encrypted clinical payload could not be stored");
    } finally {
      await handle?.close().catch(() => {});
    }

    return metadataFor(header);
  }

  async function get(objectId) {
    assertUuid(objectId);
    const path = objectPath(root, objectId);
    let handle;
    let envelope;
    try {
      const noFollow = fsConstants.O_NOFOLLOW ?? 0;
      handle = await open(path, fsConstants.O_RDONLY | noFollow);
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size < PREFIX_BYTES || stat.size > maxBytes + MAX_HEADER_BYTES + PREFIX_BYTES) {
        throw storeError(500, "CLINICAL_PAYLOAD_CORRUPT", "Stored clinical payload has invalid size or file type");
      }
      envelope = await handle.readFile();
    } catch (error) {
      if (error.code === "ENOENT") throw storeError(404, "CLINICAL_PAYLOAD_NOT_FOUND", "Clinical payload was not found");
      throw error;
    } finally {
      await handle?.close().catch(() => {});
    }

    let header, nonce, tag, ciphertext;
    try {
      if (!envelope.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("bad magic");
      const headerLength = envelope.readUInt32BE(MAGIC.length);
      if (headerLength < 2 || headerLength > MAX_HEADER_BYTES || PREFIX_BYTES + headerLength > envelope.length) {
        throw new Error("bad header length");
      }
      header = JSON.parse(envelope.subarray(PREFIX_BYTES, PREFIX_BYTES + headerLength).toString("utf8"));
      const keys = ["format_version", "object_id", "encryption_key_id", "nonce", "tag", "sha256", "byte_size", "media_type"];
      if (!header || typeof header !== "object" || Array.isArray(header) ||
          Object.keys(header).sort().join("|") !== [...keys].sort().join("|") ||
          header.format_version !== STORAGE_VERSION || header.object_id !== objectId ||
          !KEY_ID_PATTERN.test(header.encryption_key_id) || !SHA256_PATTERN.test(header.sha256) ||
          !Number.isInteger(header.byte_size) || header.byte_size < 2 || header.byte_size > maxBytes ||
          header.media_type !== "application/json") throw new Error("invalid header");
      nonce = Buffer.from(header.nonce, "base64url");
      tag = Buffer.from(header.tag, "base64url");
      if (nonce.length !== 12 || tag.length !== 16) throw new Error("bad crypto parameters");
      ciphertext = envelope.subarray(PREFIX_BYTES + headerLength);
    } catch {
      throw storeError(500, "CLINICAL_PAYLOAD_AUTHENTICATION_FAILED", "Stored clinical payload failed integrity verification");
    }

    let key;
    try { key = assertKey({ keyId: header.encryption_key_id, key: await keyProvider.getKey(header.encryption_key_id) }).key; }
    catch { throw storeError(503, "CLINICAL_PAYLOAD_KEY_UNAVAILABLE", "Historical clinical payload key is unavailable"); }

    let bytes;
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, nonce);
      decipher.setAAD(aadFor({
        format_version: header.format_version, object_id: header.object_id,
        encryption_key_id: header.encryption_key_id, nonce: header.nonce,
        sha256: header.sha256, byte_size: header.byte_size, media_type: header.media_type
      }));
      decipher.setAuthTag(tag);
      bytes = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw storeError(500, "CLINICAL_PAYLOAD_AUTHENTICATION_FAILED", "Stored clinical payload failed integrity verification");
    }

    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (bytes.length !== header.byte_size || sha256 !== header.sha256) {
      throw storeError(500, "CLINICAL_PAYLOAD_AUTHENTICATION_FAILED", "Stored clinical payload failed integrity verification");
    }
    validateSyntheticPayload(bytes);
    return Object.freeze({ metadata: metadataFor(header), bytes });
  }

  async function remove(objectId) {
    assertUuid(objectId);
    const path = objectPath(root, objectId);
    let handle;
    try {
      const noFollow = fsConstants.O_NOFOLLOW ?? 0;
      handle = await open(path, fsConstants.O_RDONLY | noFollow);
      if (!(await handle.stat()).isFile()) {
        throw storeError(500, "CLINICAL_PAYLOAD_PATH_INVALID", "Clinical payload object is not a regular file");
      }
    } catch (error) {
      if (error.code === "ENOENT") throw storeError(404, "CLINICAL_PAYLOAD_NOT_FOUND", "Clinical payload was not found");
      throw error;
    } finally { await handle?.close().catch(() => {}); }
    try { await unlink(path); }
    catch { throw storeError(500, "CLINICAL_PAYLOAD_STORAGE_DELETE_FAILED", "Clinical payload could not be removed"); }
    return Object.freeze({ object_id: objectId, deleted: true });
  }

  return Object.freeze({
    provider: PROVIDER, storageVersion: STORAGE_VERSION, syntheticOnly: true, maxBytes,
    put, get, delete: remove
  });
}
