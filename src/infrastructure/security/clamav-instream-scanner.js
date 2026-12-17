import { createHash } from "node:crypto";
import { createConnection } from "node:net";
import { once } from "node:events";
import { isAbsolute } from "node:path";
import { MEDIA_ALLOWED_TYPES } from "../../capture-media/media-object-store-port.js";

const DEFAULT_MAX_SCAN_BYTES = 50 * 1024 * 1024;
const MAX_CHUNK_BYTES = 1024 * 1024;
const ENGINE_NAME = "clamav";
const KEY_PATTERN = /^[A-Za-z0-9._+-]{1,64}$/;

function scannerError(code, message, status = 503) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function validateResponseVersion(value) {
  const version = value.match(/^ClamAV\s+([A-Za-z0-9.+_-]{1,64})/i)?.[1];
  if (!version) throw scannerError("CLAMAV_INVALID_VERSION", "ClamAV VERSION response was invalid");
  return version;
}

function readNullTerminated(socket, maxResponseBytes = 4096) {
  return new Promise((resolve, reject) => {
    let received = Buffer.alloc(0);
    const cleanup = () => {
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("close", onClose);
    };
    const onData = chunk => {
      received = Buffer.concat([received, chunk]);
      if (received.length > maxResponseBytes) {
        cleanup();
        reject(scannerError("CLAMAV_RESPONSE_TOO_LARGE", "ClamAV response exceeded the configured limit"));
        socket.destroy();
        return;
      }
      const delimiter = received.indexOf(0);
      if (delimiter >= 0) {
        const response = received.subarray(0, delimiter).toString("utf8").trim();
        const trailing = received.subarray(delimiter + 1);
        cleanup();
        if (trailing.length > 0) socket.unshift(trailing);
        resolve(response);
      }
    };
    const onError = error => {
      cleanup();
      reject(scannerError("CLAMAV_CONNECTION_FAILED", "ClamAV connection failed: " + (error.code || "socket_error")));
    };
    const onClose = () => {
      cleanup();
      reject(scannerError("CLAMAV_CONNECTION_CLOSED", "ClamAV closed the connection before replying"));
    };
    socket.on("data", onData);
    socket.once("error", onError);
    socket.once("close", onClose);
  });
}

async function writeBuffer(socket, buffer) {
  if (socket.destroyed) throw scannerError("CLAMAV_CONNECTION_CLOSED", "ClamAV connection closed while sending content");
  if (socket.write(buffer)) return;
  await once(socket, "drain");
}

/**
 * ClamAV clamd INSTREAM adapter. It uses the daemon's documented null-terminated
 * command protocol and 4-byte big-endian chunk framing; it does not invoke a shell.
 *
 * Configure a Unix socket for same-host deployments where possible. TCP should
 * only be used on a trusted, isolated hospital network.
 */
export function createClamAvInstreamScanner({
  host = "127.0.0.1",
  port = 3310,
  socketPath,
  timeoutMs = 30000,
  maxScanBytes = DEFAULT_MAX_SCAN_BYTES,
  chunkBytes = MAX_CHUNK_BYTES
} = {}) {
  if (socketPath !== undefined && (typeof socketPath !== "string" || !isAbsolute(socketPath))) {
    throw new TypeError("ClamAV socketPath must be an absolute Unix socket path");
  }
  if (socketPath === undefined && (typeof host !== "string" || host.trim() === "")) {
    throw new TypeError("ClamAV host is required");
  }
  if (socketPath === undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
    throw new TypeError("ClamAV port must be between 1 and 65535");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 300000) {
    throw new TypeError("ClamAV timeoutMs must be between 100 and 300000");
  }
  if (!Number.isInteger(maxScanBytes) || maxScanBytes < 1 || maxScanBytes > DEFAULT_MAX_SCAN_BYTES) {
    throw new TypeError("ClamAV maxScanBytes must be between 1 byte and 50 MiB");
  }
  if (!Number.isInteger(chunkBytes) || chunkBytes < 1024 || chunkBytes > MAX_CHUNK_BYTES) {
    throw new TypeError("ClamAV chunkBytes must be between 1 KiB and 1 MiB");
  }

  async function scan({ bytes, sha256, byteSize, mediaType, objectId } = {}) {
    if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > maxScanBytes) {
      throw scannerError("CLAMAV_INVALID_SCAN_SIZE", "ClamAV received an empty or oversized media object", 413);
    }
    if (!MEDIA_ALLOWED_TYPES.includes(mediaType)) {
      throw scannerError("CLAMAV_UNSUPPORTED_MEDIA_TYPE", "ClamAV adapter received an unsupported media type", 415);
    }
    const actualSha = createHash("sha256").update(bytes).digest("hex");
    if (sha256 !== actualSha || byteSize !== bytes.length || typeof objectId !== "string" || !KEY_PATTERN.test(objectId)) {
      throw scannerError("CLAMAV_SCAN_INPUT_MISMATCH", "ClamAV scan metadata does not match the supplied bytes", 400);
    }

    const socket = socketPath
      ? createConnection({ path: socketPath })
      : createConnection({ host, port });
    socket.setTimeout(timeoutMs, () => socket.destroy(scannerError(
      "CLAMAV_TIMEOUT", "ClamAV did not respond before the configured timeout"
    )));

    try {
      await once(socket, "connect");
      await writeBuffer(socket, Buffer.from("zVERSION\0", "ascii"));
      const daemonVersion = validateResponseVersion(await readNullTerminated(socket));

      await writeBuffer(socket, Buffer.from("zINSTREAM\0", "ascii"));
      for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
        const chunk = bytes.subarray(offset, Math.min(offset + chunkBytes, bytes.length));
        const length = Buffer.alloc(4);
        length.writeUInt32BE(chunk.length, 0);
        await writeBuffer(socket, length);
        await writeBuffer(socket, chunk);
      }
      await writeBuffer(socket, Buffer.alloc(4));
      const response = await readNullTerminated(socket);

      if (/\bFOUND\b/i.test(response)) {
        return Object.freeze({
          verdict: "infected",
          engine: ENGINE_NAME,
          engineVersion: daemonVersion,
          scannedSha256: actualSha
        });
      }
      if (/\bOK\b/i.test(response) && !/\bERROR\b/i.test(response)) {
        return Object.freeze({
          verdict: "clean",
          engine: ENGINE_NAME,
          engineVersion: daemonVersion,
          scannedSha256: actualSha
        });
      }
      if (/\bERROR\b/i.test(response)) {
        return Object.freeze({
          verdict: "error",
          engine: ENGINE_NAME,
          engineVersion: daemonVersion
        });
      }
      throw scannerError("CLAMAV_INVALID_SCAN_RESPONSE", "ClamAV returned an unrecognized INSTREAM response");
    } finally {
      socket.destroy();
    }
  }

  return Object.freeze({
    engine: ENGINE_NAME,
    protocol: "clamd-instream",
    maxScanBytes,
    scan
  });
}
