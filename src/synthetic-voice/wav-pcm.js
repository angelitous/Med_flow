const MAX_WAV_BYTES = 1_500_000;
const MAX_WAV_DURATION_MS = 45_000;
const REQUIRED_SAMPLE_RATE_HZ = 16_000;
const REQUIRED_CHANNELS = 1;
const REQUIRED_BITS_PER_SAMPLE = 16;

function wavError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function asBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  throw wavError(400, "INVALID_AUDIO_BYTES", "El audio debe recibirse como bytes.");
}

/**
 * Accepts only a deliberately narrow browser-capture format:
 * RIFF/WAVE, PCM signed 16-bit little-endian, 16 kHz, mono,
 * exactly one 16-byte fmt chunk followed by one data chunk.
 * No metadata/unknown chunks, compressed codecs or alternate layouts.
 */
export function parseSyntheticPcmWav(value, {
  maxBytes = MAX_WAV_BYTES,
  maxDurationMs = MAX_WAV_DURATION_MS
} = {}) {
  const bytes = asBuffer(value);
  if (!Number.isInteger(maxBytes) || maxBytes < 44 || maxBytes > MAX_WAV_BYTES) {
    throw new TypeError("maxBytes must be between 44 bytes and 1,500,000 bytes");
  }
  if (!Number.isInteger(maxDurationMs) || maxDurationMs < 100 || maxDurationMs > MAX_WAV_DURATION_MS) {
    throw new TypeError("maxDurationMs must be between 100 and 45,000 milliseconds");
  }
  if (bytes.length < 44) {
    throw wavError(400, "WAV_TRUNCATED", "El archivo WAV está incompleto.");
  }
  if (bytes.length > maxBytes) {
    throw wavError(413, "AUDIO_TOO_LARGE", "El audio excede el límite de 1.5 MB.");
  }
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") {
    throw wavError(415, "WAV_CONTAINER_UNSUPPORTED", "Solo se acepta contenedor RIFF/WAVE.");
  }

  const riffSize = bytes.readUInt32LE(4);
  if (riffSize !== bytes.length - 8) {
    throw wavError(400, "WAV_LENGTH_MISMATCH", "El tamaño RIFF no coincide con los bytes recibidos.");
  }
  if (bytes.toString("ascii", 12, 16) !== "fmt ") {
    throw wavError(415, "WAV_CHUNK_LAYOUT_UNSUPPORTED", "El primer bloque WAV debe ser fmt.");
  }
  const formatLength = bytes.readUInt32LE(16);
  if (formatLength !== 16) {
    throw wavError(415, "WAV_FORMAT_CHUNK_UNSUPPORTED", "Solo se acepta el bloque fmt PCM básico de 16 bytes.");
  }
  const audioFormat = bytes.readUInt16LE(20);
  const channels = bytes.readUInt16LE(22);
  const sampleRate = bytes.readUInt32LE(24);
  const byteRate = bytes.readUInt32LE(28);
  const blockAlign = bytes.readUInt16LE(32);
  const bitsPerSample = bytes.readUInt16LE(34);
  if (audioFormat !== 1 || channels !== REQUIRED_CHANNELS || sampleRate !== REQUIRED_SAMPLE_RATE_HZ ||
      bitsPerSample !== REQUIRED_BITS_PER_SAMPLE || blockAlign !== 2 || byteRate !== 32_000) {
    throw wavError(415, "WAV_PCM_PROFILE_UNSUPPORTED", "El audio debe ser PCM de 16 bits, 16 kHz y un canal.");
  }
  if (bytes.toString("ascii", 36, 40) !== "data") {
    throw wavError(415, "WAV_CHUNK_LAYOUT_UNSUPPORTED", "El bloque data debe seguir inmediatamente a fmt.");
  }
  const dataLength = bytes.readUInt32LE(40);
  if (dataLength < 2 || dataLength % 2 !== 0 || dataLength !== bytes.length - 44) {
    throw wavError(400, "WAV_DATA_LENGTH_INVALID", "El bloque de audio tiene una longitud inválida.");
  }
  const frameCount = dataLength / blockAlign;
  const durationMs = Math.round(frameCount * 1000 / sampleRate);
  if (durationMs < 100 || durationMs > maxDurationMs) {
    throw wavError(413, "AUDIO_DURATION_OUT_OF_RANGE", "La narración debe durar entre 0.1 y 45 segundos.");
  }

  return Object.freeze({
    container: "RIFF/WAVE",
    codec: "PCM_S16LE",
    mediaType: "audio/wav",
    byteSize: bytes.length,
    dataByteSize: dataLength,
    durationMs,
    frameCount,
    sampleRateHz: sampleRate,
    channelCount: channels,
    bitsPerSample
  });
}
