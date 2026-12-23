import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID
} from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { mkdir, open, lstat, unlink, chmod, rename, link as linkFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { MEDIA_ALLOWED_TYPES, assertMediaObjectReceipt } from "../../capture-media/media-object-store-port.js";

const MAGIC = Buffer.from("MFCAP001", "ascii");
const PREFIX_BYTES = MAGIC.length + 4;
const MAX_HEADER_BYTES = 4096;
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;
const MAX_CONFIGURED_BYTES = 50 * 1024 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const PROVIDER = "filesystem.aes256gcm";
const STORAGE_VERSION = 1;

function storeError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertObjectId(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw storeError(400, "INVALID_MEDIA_OBJECT_ID", "Media object identifier must be a UUID");
  }
}

function assertKey(key, keyId) {
  if (typeof keyId !== "string" || !KEY_ID_PATTERN.test(keyId)) {
    throw storeError(503, "MEDIA_KEY_UNAVAILABLE", "Configured media key identifier is invalid");
  }
  if (!(Buffer.isBuffer(key) || key instanceof Uint8Array) || key.byteLength !== 32) {
    throw storeError(503, "MEDIA_KEY_UNAVAILABLE", "Media key provider must return a 256-bit key");
  }
  return Buffer.from(key);
}

function normalizeBytes(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  throw storeError(400, "INVALID_MEDIA_BYTES", "Media content must be supplied as bytes");
}

function detectMediaType(bytes) {
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) return "image/png";

  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9
  ) return "image/jpeg";

  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 5).toString("ascii") === "%PDF-" &&
    bytes.subarray(Math.max(0, bytes.length - 2048)).includes(Buffer.from("%%EOF", "ascii"))
  ) return "application/pdf";

  return null;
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
  return assertMediaObjectReceipt({
    object_id: header.object_id,
    storage_provider: PROVIDER,
    storage_version: STORAGE_VERSION,
    sha256: header.sha256,
    byte_size: header.byte_size,
    media_type: header.media_type,
    encryption_key_id: header.encryption_key_id
  });
}

async function ensurePrivateDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw storeError(500, "MEDIA_STORAGE_PATH_INVALID", "Media storage directory must be a real directory");
  }
  await chmod(path, 0o700);
}

function objectPath(root, objectId) {
  return join(root, objectId.slice(0, 2), objectId + ".mfc");
}

async function readEnvelope(path, maxBytes) {
  let handle;
  try {
    const noFollow = fsConstants.O_NOFOLLOW ?? 0;
    handle = await open(path, fsConstants.O_RDONLY | noFollow);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < PREFIX_BYTES || stat.size > maxBytes + MAX_HEADER_BYTES + PREFIX_BYTES) {
      throw storeError(500, "MEDIA_OBJECT_CORRUPT", "Stored media object has an invalid size or file type");
    }
    return await handle.readFile();
  } catch (error) {
    if (error.code === "ENOENT") {
      throw storeError(404, "MEDIA_OBJECT_NOT_FOUND", "Media object was not found");
    }
    throw error;
  } finally {
    await handle?.close().catch(() => {});
  }
}

function parseEnvelope(envelope, expectedObjectId) {
  try {
    if (!envelope.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("bad magic");
    const headerLength = envelope.readUInt32BE(MAGIC.length);
    if (headerLength < 2 || headerLength > MAX_HEADER_BYTES || PREFIX_BYTES + headerLength > envelope.length) {
      throw new Error("bad header length");
    }

    const header = JSON.parse(envelope.subarray(PREFIX_BYTES, PREFIX_BYTES + headerLength).toString("utf8"));
    const allowedKeys = [
      "format_version", "object_id", "encryption_key_id", "nonce",
      "tag", "sha256", "byte_size", "media_type"
    ];
    if (
      !header || typeof header !== "object" || Array.isArray(header) ||
      Object.keys(header).sort().join("|") !== [...allowedKeys].sort().join("|") ||
      header.format_version !== STORAGE_VERSION ||
      header.object_id !== expectedObjectId ||
      !UUID_PATTERN.test(header.object_id) ||
      !KEY_ID_PATTERN.test(header.encryption_key_id) ||
      !SHA256_PATTERN.test(header.sha256) ||
      !Number.isInteger(header.byte_size) || header.byte_size < 1 ||
      !MEDIA_ALLOWED_TYPES.includes(header.media_type)
    ) throw new Error("invalid metadata");

    const nonce = Buffer.from(header.nonce, "base64url");
    const tag = Buffer.from(header.tag, "base64url");
    if (nonce.length !== 12 || tag.length !== 16) throw new Error("invalid cryptographic parameters");

    return {
      header,
      nonce,
      tag,
      ciphertext: envelope.subarray(PREFIX_BYTES + headerLength)
    };
  } catch {
    throw storeError(500, "MEDIA_OBJECT_AUTHENTICATION_FAILED", "Stored media object failed integrity verification");
  }
}

async function loadDataKey(keyProvider, keyId) {
  let key;
  try {
    key = await keyProvider.getKey(keyId);
  } catch {
    throw storeError(503, "MEDIA_KEY_UNAVAILABLE", "The media decryption key is unavailable");
  }
  return assertKey(key, keyId);
}

/**
 * Create an encrypted, private filesystem media store.
 *
 * keyProvider contract:
 *   getActiveKey() -> Promise<{ keyId: string, key: Buffer(32) }>
 *   getKey(keyId) -> Promise<Buffer(32)>
 *
 * Keys are injected; this module does not persist, derive, log or rotate them.
 */
export function createEncryptedFilesystemMediaObjectStore({
  rootDirectory,
  keyProvider,
  maxBytes = DEFAULT_MAX_BYTES
} = {}) {
  if (typeof rootDirectory !== "string" || rootDirectory.trim() === "") {
    throw new TypeError("An institution-managed media root directory is required");
  }
  if (!keyProvider || typeof keyProvider.getActiveKey !== "function" || typeof keyProvider.getKey !== "function") {
    throw new TypeError("An institution-controlled media key provider is required");
  }
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_CONFIGURED_BYTES) {
    throw new TypeError(`maxBytes must be between 1 and ${MAX_CONFIGURED_BYTES}`);
  }

  const root = resolve(rootDirectory);
  if (!isAbsolute(root)) throw new TypeError("Media root directory must resolve to an absolute path");

  async function put({ bytes: suppliedBytes, mediaType, expectedSha256, objectId: requestedObjectId } = {}) {
    if (requestedObjectId !== undefined) assertObjectId(requestedObjectId);
    const bytes = normalizeBytes(suppliedBytes);
    if (bytes.length === 0) throw storeError(400, "EMPTY_MEDIA_OBJECT", "Media content cannot be empty");
    if (bytes.length > maxBytes) throw storeError(413, "MEDIA_OBJECT_TOO_LARGE", "Media object exceeds the configured size limit");

    if (!MEDIA_ALLOWED_TYPES.includes(mediaType)) {
      throw storeError(415, "UNSUPPORTED_MEDIA_TYPE", "Only PDF, JPEG and PNG media types are accepted");
    }
    const detectedType = detectMediaType(bytes);
    if (!detectedType || !MEDIA_ALLOWED_TYPES.includes(detectedType)) {
      throw storeError(415, "UNSUPPORTED_MEDIA_TYPE", "Only structurally identified PDF, JPEG and PNG files are accepted");
    }
    if (mediaType !== detectedType) {
      throw storeError(415, "MEDIA_TYPE_MISMATCH", "Declared media type does not match the file signature");
    }
    if (expectedSha256 !== undefined && (typeof expectedSha256 !== "string" || !SHA256_PATTERN.test(expectedSha256))) {
      throw storeError(400, "INVALID_EXPECTED_CHECKSUM", "expectedSha256 must be a lowercase SHA-256 digest");
    }

    let active;
    try {
      active = await keyProvider.getActiveKey();
    } catch {
      throw storeError(503, "MEDIA_KEY_UNAVAILABLE", "The active media encryption key is unavailable");
    }
    if (!active || typeof active !== "object") {
      throw storeError(503, "MEDIA_KEY_UNAVAILABLE", "The active media encryption key is unavailable");
    }
    const keyId = active.keyId;
    const key = assertKey(active.key, keyId);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (expectedSha256 && expectedSha256 !== sha256) {
      throw storeError(400, "MEDIA_CHECKSUM_MISMATCH", "Media content does not match the supplied SHA-256 digest");
    }

    const objectId = requestedObjectId ?? randomUUID();
    const nonce = randomBytes(12);
    const header = {
      format_version: STORAGE_VERSION,
      object_id: objectId,
      encryption_key_id: keyId,
      nonce: nonce.toString("base64url"),
      sha256,
      byte_size: bytes.length,
      media_type: detectedType
    };

    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(aadFor(header));
    const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
    const completeHeader = {
      ...header,
      tag: cipher.getAuthTag().toString("base64url")
    };
    const headerBytes = Buffer.from(JSON.stringify(completeHeader), "utf8");
    if (headerBytes.length > MAX_HEADER_BYTES) {
      throw storeError(500, "MEDIA_ENVELOPE_INVALID", "Media metadata envelope is too large");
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

      if (requestedObjectId) {
        // Hard-link publication is atomic and fails rather than overwriting a prior object.
        try {
          await linkFile(temporaryPath, path);
        } catch (error) {
          if (error.code !== "EEXIST") throw error;
          await unlink(temporaryPath).catch(() => {});
          const existing = await get(objectId);
          if (
            existing.metadata.sha256 !== sha256 ||
            existing.metadata.byte_size !== bytes.length ||
            existing.metadata.media_type !== detectedType
          ) {
            throw storeError(409, "MEDIA_OBJECT_ID_CONFLICT", "Media object identifier is already bound to different content");
          }
          return existing.metadata;
        }
        await unlink(temporaryPath);
      } else {
        // Same-directory rename publishes only a complete, fsynced encrypted envelope.
        await rename(temporaryPath, path);
      }

      // Directory fsync is supported by POSIX filesystems but not consistently
      // available on Windows. The file itself is fsynced before publication on
      // every platform; retain the additional directory durability barrier on
      // the Linux production target.
      if (process.platform !== "win32") {
        const directoryHandle = await open(dirname(path), fsConstants.O_RDONLY);
        try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
      }
    } catch (error) {
      await unlink(temporaryPath).catch(() => {});
      if (Number.isInteger(error.status)) throw error;
      throw storeError(500, "MEDIA_STORAGE_WRITE_FAILED", "Encrypted media object could not be stored");
    } finally {
      await handle?.close().catch(() => {});
    }

    return metadataFor(completeHeader);
  }

  async function get(objectId) {
    assertObjectId(objectId);
    const envelope = await readEnvelope(objectPath(root, objectId), maxBytes);
    const parsed = parseEnvelope(envelope, objectId);
    const { header, nonce, tag, ciphertext } = parsed;
    const key = await loadDataKey(keyProvider, header.encryption_key_id);

    let bytes;
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, nonce);
      decipher.setAAD(aadFor(header));
      decipher.setAuthTag(tag);
      bytes = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw storeError(500, "MEDIA_OBJECT_AUTHENTICATION_FAILED", "Stored media object failed integrity verification");
    }

    const digest = createHash("sha256").update(bytes).digest("hex");
    if (bytes.length !== header.byte_size || digest !== header.sha256 || detectMediaType(bytes) !== header.media_type) {
      throw storeError(500, "MEDIA_OBJECT_AUTHENTICATION_FAILED", "Stored media object failed integrity verification");
    }

    return Object.freeze({ metadata: metadataFor(header), bytes });
  }

  async function remove(objectId) {
    assertObjectId(objectId);
    const path = objectPath(root, objectId);
    let handle;
    try {
      const noFollow = fsConstants.O_NOFOLLOW ?? 0;
      handle = await open(path, fsConstants.O_RDONLY | noFollow);
      const stat = await handle.stat();
      if (!stat.isFile()) throw storeError(500, "MEDIA_STORAGE_PATH_INVALID", "Stored media object is not a regular file");
    } catch (error) {
      if (error.code === "ENOENT") {
        throw storeError(404, "MEDIA_OBJECT_NOT_FOUND", "Media object was not found");
      }
      throw error;
    } finally {
      await handle?.close().catch(() => {});
    }

    try {
      await unlink(path);
    } catch {
      throw storeError(500, "MEDIA_STORAGE_DELETE_FAILED", "Media object could not be removed");
    }
    // Unlink is logical deletion, not a forensic secure-erasure guarantee.
    return Object.freeze({ object_id: objectId, deleted: true });
  }

  return Object.freeze({
    provider: PROVIDER,
    storageVersion: STORAGE_VERSION,
    maxBytes,
    put,
    get,
    delete: remove
  });
}
