import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID
} from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { chmod, link as linkFile, lstat, mkdir, open, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parseSyntheticPcmWav } from "./wav-pcm.js";

const MAGIC = Buffer.from("MFDVOICE", "ascii");
const PREFIX_BYTES = 12;
const MAX_HEADER_BYTES = 4096;
const MAX_BYTES = 1_500_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const STORAGE_VERSION = 1;

function storeError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertSessionId(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw storeError(400, "INVALID_VOICE_SESSION_ID", "La sesión de voz debe identificarse con un UUID.");
  }
}

function normalizeBytes(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  throw storeError(400, "INVALID_AUDIO_BYTES", "El audio debe recibirse como bytes.");
}

function aadFor(header) {
  return Buffer.from(JSON.stringify({
    format_version: header.format_version,
    session_id: header.session_id,
    object_id: header.object_id,
    encryption_key_id: header.encryption_key_id,
    nonce: header.nonce,
    sha256: header.sha256,
    byte_size: header.byte_size,
    media_type: header.media_type,
    codec: header.codec,
    sample_rate_hz: header.sample_rate_hz,
    channel_count: header.channel_count,
    bits_per_sample: header.bits_per_sample,
    duration_ms: header.duration_ms
  }), "utf8");
}

function objectPath(root, sessionId) {
  return join(root, sessionId.slice(0, 2), sessionId + ".mfd");
}

async function ensurePrivateDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw storeError(500, "VOICE_STORAGE_PATH_INVALID", "El directorio de audio debe ser un directorio real y privado.");
  }
  await chmod(path, 0o700);
}

async function readEnvelope(path) {
  let handle;
  try {
    const noFollow = fsConstants.O_NOFOLLOW ?? 0;
    handle = await open(path, fsConstants.O_RDONLY | noFollow);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.isSymbolicLink() ||
        stat.size < PREFIX_BYTES || stat.size > MAX_BYTES + MAX_HEADER_BYTES + PREFIX_BYTES) {
      throw storeError(500, "VOICE_OBJECT_CORRUPT", "El objeto de voz almacenado tiene un tamaño o tipo inválido.");
    }
    return await handle.readFile();
  } catch (error) {
    if (error.code === "ENOENT") {
      throw storeError(404, "VOICE_OBJECT_NOT_FOUND", "No se encontró el audio original de esta sesión.");
    }
    throw error;
  } finally {
    await handle?.close().catch(() => {});
  }
}

function parseEnvelope(envelope, sessionId) {
  try {
    if (!envelope.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("bad magic");
    const headerLength = envelope.readUInt32BE(MAGIC.length);
    if (headerLength < 2 || headerLength > MAX_HEADER_BYTES || PREFIX_BYTES + headerLength > envelope.length) {
      throw new Error("bad header length");
    }
    const header = JSON.parse(envelope.subarray(PREFIX_BYTES, PREFIX_BYTES + headerLength).toString("utf8"));
    const expectedKeys = [
      "format_version", "session_id", "object_id", "encryption_key_id", "nonce",
      "tag", "sha256", "byte_size", "media_type", "codec", "sample_rate_hz",
      "channel_count", "bits_per_sample", "duration_ms"
    ];
    if (!header || typeof header !== "object" || Array.isArray(header) ||
        Object.keys(header).sort().join("|") !== [...expectedKeys].sort().join("|") ||
        header.format_version !== STORAGE_VERSION ||
        header.session_id !== sessionId || header.object_id !== sessionId ||
        !UUID_PATTERN.test(header.object_id) ||
        !KEY_ID_PATTERN.test(header.encryption_key_id) ||
        !SHA256_PATTERN.test(header.sha256) ||
        !Number.isInteger(header.byte_size) || header.byte_size < 44 || header.byte_size > MAX_BYTES ||
        header.media_type !== "audio/wav" || header.codec !== "PCM_S16LE" ||
        header.sample_rate_hz !== 16000 || header.channel_count !== 1 ||
        header.bits_per_sample !== 16 ||
        !Number.isInteger(header.duration_ms) || header.duration_ms < 100 || header.duration_ms > 45000) {
      throw new Error("invalid header");
    }
    const nonce = Buffer.from(header.nonce, "base64url");
    const tag = Buffer.from(header.tag, "base64url");
    if (nonce.length !== 12 || tag.length !== 16) throw new Error("invalid crypto params");
    return {
      header,
      nonce,
      tag,
      ciphertext: envelope.subarray(PREFIX_BYTES + headerLength)
    };
  } catch {
    throw storeError(500, "VOICE_OBJECT_AUTHENTICATION_FAILED", "El objeto de voz no superó la validación criptográfica.");
  }
}

function receiptFor(header) {
  return Object.freeze({
    objectId: header.object_id,
    sha256: header.sha256,
    byteSize: header.byte_size,
    mediaType: header.media_type,
    codec: header.codec,
    durationMs: header.duration_ms,
    sampleRateHz: header.sample_rate_hz,
    channelCount: header.channel_count,
    bitsPerSample: header.bits_per_sample,
    encryptionAlgorithm: "AES-256-GCM",
    encryptionKeyId: header.encryption_key_id,
    storageProvider: "filesystem.aes256gcm.demo-voice.v1"
  });
}

/**
 * Demo-only encrypted source store. It has no public path or URL, uses a
 * session-scoped object name, fails closed on missing keys, and returns bytes
 * only to the local synthetic-voice service.
 */
export function createSyntheticDemoVoiceObjectStore({
  rootDirectory = process.env.MEDFLOW_DEMO_AUDIO_STORAGE_DIR || "/var/lib/medflow-demo-media",
  keyProvider,
  maxBytes = MAX_BYTES
} = {}) {
  if (typeof rootDirectory !== "string" || !isAbsolute(rootDirectory)) {
    throw new TypeError("An absolute local demo audio storage directory is required");
  }
  if (!keyProvider || typeof keyProvider.getActiveKey !== "function" ||
      typeof keyProvider.getKey !== "function") {
    throw new TypeError("A demo-only audio key provider is required");
  }
  if (!Number.isInteger(maxBytes) || maxBytes < 44 || maxBytes > MAX_BYTES) {
    throw new TypeError("maxBytes must be between 44 and 1,500,000");
  }

  const root = resolve(rootDirectory);

  async function getKey(keyId) {
    let key;
    try {
      key = await keyProvider.getKey(keyId);
    } catch {
      throw storeError(503, "DEMO_AUDIO_KEY_UNAVAILABLE", "La clave local de audio no está disponible.");
    }
    if (!(Buffer.isBuffer(key) || key instanceof Uint8Array) || key.byteLength !== 32) {
      throw storeError(503, "DEMO_AUDIO_KEY_UNAVAILABLE", "La clave local debe tener 256 bits.");
    }
    return Buffer.from(key);
  }

  async function get(sessionId) {
    assertSessionId(sessionId);
    const envelope = await readEnvelope(objectPath(root, sessionId));
    const parsed = parseEnvelope(envelope, sessionId);
    const key = await getKey(parsed.header.encryption_key_id);
    let bytes;
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, parsed.nonce);
      decipher.setAAD(aadFor(parsed.header));
      decipher.setAuthTag(parsed.tag);
      bytes = Buffer.concat([decipher.update(parsed.ciphertext), decipher.final()]);
    } catch {
      throw storeError(500, "VOICE_OBJECT_AUTHENTICATION_FAILED", "El audio no superó la autenticación AES-256-GCM.");
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (sha256 !== parsed.header.sha256 || bytes.length !== parsed.header.byte_size) {
      throw storeError(500, "VOICE_OBJECT_INTEGRITY_MISMATCH", "El hash o tamaño del audio no coincide.");
    }
    const audio = parseSyntheticPcmWav(bytes, { maxBytes });
    if (audio.durationMs !== parsed.header.duration_ms ||
        audio.sampleRateHz !== parsed.header.sample_rate_hz ||
        audio.channelCount !== parsed.header.channel_count ||
        audio.bitsPerSample !== parsed.header.bits_per_sample) {
      throw storeError(500, "VOICE_OBJECT_METADATA_MISMATCH", "Los metadatos del audio no coinciden con sus bytes.");
    }
    return { bytes, receipt: receiptFor(parsed.header), audio };
  }

  async function put(sessionId, suppliedBytes) {
    assertSessionId(sessionId);
    const bytes = normalizeBytes(suppliedBytes);
    const audio = parseSyntheticPcmWav(bytes, { maxBytes });
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const existingPath = objectPath(root, sessionId);
    await ensurePrivateDirectory(root);
    await ensurePrivateDirectory(dirname(existingPath));

    try {
      const existing = await get(sessionId);
      if (existing.receipt.sha256 !== sha256 || existing.receipt.byteSize !== bytes.length) {
        throw storeError(409, "VOICE_SESSION_SOURCE_CONFLICT", "Esta sesión ya tiene un audio original diferente.");
      }
      return { ...existing, replayed: true };
    } catch (error) {
      if (error.status !== 404) throw error;
    }

    let active;
    try {
      active = await keyProvider.getActiveKey();
    } catch {
      throw storeError(503, "DEMO_AUDIO_KEY_UNAVAILABLE", "La clave local activa no está disponible.");
    }
    if (!active || typeof active !== "object" ||
        typeof active.keyId !== "string" || !KEY_ID_PATTERN.test(active.keyId) ||
        !(Buffer.isBuffer(active.key) || active.key instanceof Uint8Array) ||
        active.key.byteLength !== 32) {
      throw storeError(503, "DEMO_AUDIO_KEY_UNAVAILABLE", "La clave local activa no tiene un formato válido.");
    }
    const key = Buffer.from(active.key);
    const nonce = randomBytes(12);
    const header = {
      format_version: STORAGE_VERSION,
      session_id: sessionId,
      object_id: sessionId,
      encryption_key_id: active.keyId,
      nonce: nonce.toString("base64url"),
      sha256,
      byte_size: bytes.length,
      media_type: "audio/wav",
      codec: audio.codec,
      sample_rate_hz: audio.sampleRateHz,
      channel_count: audio.channelCount,
      bits_per_sample: audio.bitsPerSample,
      duration_ms: audio.durationMs
    };
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(aadFor(header));
    const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
    const completeHeader = { ...header, tag: cipher.getAuthTag().toString("base64url") };
    const headerBytes = Buffer.from(JSON.stringify(completeHeader), "utf8");
    if (headerBytes.length > MAX_HEADER_BYTES) {
      throw storeError(500, "VOICE_ENVELOPE_INVALID", "Los metadatos criptográficos exceden el límite.");
    }
    const prefix = Buffer.alloc(PREFIX_BYTES);
    MAGIC.copy(prefix, 0);
    prefix.writeUInt32BE(headerBytes.length, MAGIC.length);
    const encrypted = Buffer.concat([prefix, headerBytes, ciphertext]);
    const temporaryPath = existingPath + "." + randomUUID() + ".tmp";
    let handle;
    try {
      const noFollow = fsConstants.O_NOFOLLOW ?? 0;
      handle = await open(temporaryPath, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | noFollow, 0o600);
      await handle.writeFile(encrypted);
      await handle.sync();
      await handle.close();
      handle = null;
      try {
        await linkFile(temporaryPath, existingPath);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const current = await get(sessionId);
        if (current.receipt.sha256 !== sha256 || current.receipt.byteSize !== bytes.length) {
          throw storeError(409, "VOICE_SESSION_SOURCE_CONFLICT", "Esta sesión ya tiene un audio original diferente.");
        }
        await unlink(temporaryPath).catch(() => {});
        return { ...current, replayed: true };
      }
      await unlink(temporaryPath);
      await open(dirname(existingPath), fsConstants.O_RDONLY).then(async directory => {
        try { await directory.sync(); } finally { await directory.close(); }
      }).catch(() => {});
    } catch (error) {
      await handle?.close().catch(() => {});
      await unlink(temporaryPath).catch(() => {});
      throw error;
    }
    const stored = await get(sessionId);
    if (stored.receipt.sha256 !== sha256) {
      throw storeError(500, "VOICE_OBJECT_READBACK_MISMATCH", "El audio cifrado no coincide con el original después de escribirlo.");
    }
    return { ...stored, replayed: false };
  }

  async function remove(sessionId) {
    assertSessionId(sessionId);
    try {
      await unlink(objectPath(root, sessionId));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  return Object.freeze({ put, get, remove });
}
