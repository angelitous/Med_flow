import { createHash, randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, link, mkdir, open, rename, rm, unlink } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable, Transform, Writable } from "node:stream";
import { createGunzip } from "node:zlib";

const HASH_PATTERN = /^[a-f0-9]{64}$/;
const noop = () => {};

function fail(code, message, cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.code = code;
  throw error;
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

const TRUSTED_DOWNLOAD_HOSTS = Object.freeze([
  "physionet.org",
  "dgis.salud.gob.mx",
  "ensanut.insp.mx",
  "cms.gov",
  "ohdsi.github.io",
  "synthetichealth.github.io",
  "github.com",
  "githubusercontent.com"
]);
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function validateDownloadUrl(value, { allowedHosts = TRUSTED_DOWNLOAD_HOSTS, allowLoopbackHttp = false } = {}) {
  let target;
  try { target = new URL(value); }
  catch { fail("INVALID_DOWNLOAD_URL", "Download URL must be an absolute HTTP(S) URL"); }
  const hostname = target.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (target.username || target.password || target.hash || !hostname) {
    fail("INVALID_DOWNLOAD_URL", "Download URL cannot contain credentials, fragments or an empty host");
  }
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0 ||
      !allowedHosts.every(host => typeof host === "string" && host.length > 0 && !host.includes("/") && !host.includes(":"))) {
    fail("INVALID_DOWNLOAD_CONFIGURATION", "allowedHosts must be a non-empty list of DNS hostnames");
  }
  const normalizedAllowlist = allowedHosts.map(host => host.toLowerCase().replace(/^\./, "").replace(/\.$/, ""));
  const hostAllowed = normalizedAllowlist.some(host => hostname === host || hostname.endsWith("." + host));
  if (!hostAllowed) fail("DOWNLOAD_HOST_NOT_ALLOWED", "Download host is not in the reviewed source allowlist");
  const loopbackHttp = allowLoopbackHttp && target.protocol === "http:" && LOOPBACK_HOSTS.has(hostname);
  if (target.protocol !== "https:" && !loopbackHttp) {
    fail("DOWNLOAD_PROTOCOL_FORBIDDEN", "External data-source downloads require HTTPS; HTTP is permitted only for explicit loopback tests");
  }
  if (target.protocol === "https:" && target.port && target.port !== "443") {
    fail("DOWNLOAD_PORT_FORBIDDEN", "External data-source downloads must use the standard HTTPS port");
  }
  return target;
}

async function fetchWithValidatedRedirects(fetchImpl, initialUrl, options, urlPolicy) {
  let current = validateDownloadUrl(initialUrl, urlPolicy);
  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    const response = await fetchImpl(current.href, { ...options, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers?.get("location");
    await response.body?.cancel().catch(() => {});
    if (!location) fail("INVALID_DOWNLOAD_REDIRECT", "Redirect response did not include a Location header");
    if (redirectCount === 5) fail("TOO_MANY_DOWNLOAD_REDIRECTS", "Download exceeded the maximum of five validated redirects");
    current = validateDownloadUrl(new URL(location, current).href, urlPolicy);
  }
  fail("TOO_MANY_DOWNLOAD_REDIRECTS", "Download exceeded the maximum of five validated redirects");
}

async function openVerifiedRegularFile(path) {
  let handle;
  try {
    handle = await open(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0));
  } catch (error) {
    if (error.code === "ELOOP") fail("UNSAFE_ARTIFACT_PATH", "Symbolic links are not accepted for artifact verification", error);
    throw error;
  }
  try {
    const [opened, named] = await Promise.all([
      handle.stat({ bigint: true }),
      lstat(path, { bigint: true })
    ]);
    if (!opened.isFile() || !named.isFile() || named.isSymbolicLink() ||
        opened.nlink !== 1n || named.nlink !== 1n ||
        opened.dev !== named.dev || opened.ino !== named.ino) {
      fail("UNSAFE_ARTIFACT_PATH", "Artifact path must identify one regular file opened without following symbolic links");
    }
    if (opened.size === 0n) fail("EMPTY_OR_NONFILE_ARTIFACT", "Artifact is empty or is not a regular file");
    return { handle, metadata: opened };
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
}

async function assertFileUnchanged(handle, originalMetadata) {
  const current = await handle.stat({ bigint: true });
  if (!current.isFile() || current.dev !== originalMetadata.dev || current.ino !== originalMetadata.ino ||
      current.size !== originalMetadata.size || current.mtimeNs !== originalMetadata.mtimeNs ||
      current.ctimeNs !== originalMetadata.ctimeNs) {
    fail("FILE_CHANGED_DURING_VERIFICATION", "Artifact changed while its bytes were being verified");
  }
}

async function assertPathMatchesHandle(path, handle, originalMetadata) {
  const [opened, named] = await Promise.all([
    handle.stat({ bigint: true }),
    lstat(path, { bigint: true })
  ]);
  if (!opened.isFile() || !named.isFile() || named.isSymbolicLink() ||
      opened.nlink !== 1n || named.nlink !== 1n ||
      opened.dev !== originalMetadata.dev || opened.ino !== originalMetadata.ino ||
      named.dev !== originalMetadata.dev || named.ino !== originalMetadata.ino) {
    fail("UNSAFE_ARTIFACT_PATH", "Artifact path changed identity before publication");
  }
}

async function sha256OpenFile(handle, metadata) {
  const hash = createHash("sha256");
  const stream = handle.createReadStream({ autoClose: false, start: 0 });
  for await (const chunk of stream) hash.update(chunk);
  await assertFileUnchanged(handle, metadata);
  return hash.digest("hex");
}

export async function sha256File(path) {
  const opened = await openVerifiedRegularFile(path);
  try { return await sha256OpenFile(opened.handle, opened.metadata); }
  finally { await opened.handle.close(); }
}

function parseContentRange(value) {
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(value || "");
  if (!match) return null;
  return { start: Number(match[1]), end: Number(match[2]), total: match[3] === "*" ? null : Number(match[3]) };
}

async function persistResumeState(path, value) {
  const temporary = path + "." + randomUUID() + ".tmp";
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0);
  const handle = await open(temporary, flags, 0o600);
  try {
    await handle.writeFile(JSON.stringify(value) + "\n", { encoding: "utf8" });
    await handle.sync();
  } catch (error) {
    await handle.close().catch(() => {});
    await rm(temporary, { force: true });
    throw error;
  }
  await handle.close();
  try { await rename(temporary, path); }
  catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

async function writeResponseBody(response, partialPath, append, maxBytes, expectedPartialSha256 = null, { signal, onActivity = noop } = {}) {
  if (!response.body) fail("EMPTY_HTTP_BODY", "The download response did not contain a body");
  let handle;
  try {
    handle = await open(
      partialPath,
      fsConstants.O_RDWR | (append ? fsConstants.O_APPEND : 0) |
        (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
      0o600
    );
  } catch (error) {
    if (error.code !== "ENOENT") {
      if (error.code === "ELOOP") fail("UNSAFE_PARTIAL_PATH", "Symbolic links are not accepted for partial downloads", error);
      throw error;
    }
    handle = await open(
      partialPath,
      fsConstants.O_RDWR | fsConstants.O_CREAT | fsConstants.O_EXCL |
        (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
      0o600
    );
  }
  try {
    const [opened, named] = await Promise.all([
      handle.stat({ bigint: true }),
      lstat(partialPath, { bigint: true })
    ]);
    if (!opened.isFile() || !named.isFile() || named.isSymbolicLink() ||
        opened.nlink !== 1n || named.nlink !== 1n ||
        opened.dev !== named.dev || opened.ino !== named.ino) {
      fail("UNSAFE_PARTIAL_PATH", "Partial download must be a single regular file opened without following symbolic links");
    }
    if (append) {
      if (!expectedPartialSha256 || await sha256OpenFile(handle, opened) !== expectedPartialSha256) {
        fail("PARTIAL_FILE_CHANGED", "Saved partial file no longer matches its verified resume digest");
      }
    } else {
      await handle.truncate(0);
    }
    let total = append ? Number(opened.size) : 0;
    if (!Number.isSafeInteger(total) || total > maxBytes) {
      fail("DOWNLOAD_SIZE_LIMIT_EXCEEDED", "Saved partial download already exceeds the configured byte limit");
    }
    const limiter = new Transform({
      transform(chunk, encoding, callback) {
        onActivity();
        total += chunk.length;
        if (total > maxBytes) callback(Object.assign(new Error("Download exceeds configured byte limit"), { code: "DOWNLOAD_SIZE_LIMIT_EXCEEDED" }));
        else callback(null, chunk);
      }
    });
    // A FileHandle-backed WriteStream with autoClose:false can keep the
    // descriptor attached after pipeline() finishes. Write sequentially through
    // FileHandle.write() instead, so the descriptor remains usable for sync,
    // stable-inode verification, hashing and the explicit close below.
    const output = new Writable({
      write(chunk, _encoding, callback) {
        (async () => {
          let offset = 0;
          while (offset < chunk.length) {
            if (signal?.aborted) throw signal.reason || new Error("Download write was aborted");
            const result = await handle.write(chunk, offset, chunk.length - offset, null);
            if (result.bytesWritten <= 0) {
              const error = new Error("Partial artifact write made no progress");
              error.code = "PARTIAL_FILE_WRITE_STALLED";
              throw error;
            }
            offset += result.bytesWritten;
          }
        })().then(() => callback(), callback);
      }
    });
    await pipeline(
      Readable.fromWeb(response.body),
      limiter,
      output,
      { signal }
    );
    await handle.sync();
    const finalStats = await handle.stat({ bigint: true });
    if (!finalStats.isFile() || Number(finalStats.size) !== total) {
      fail("PARTIAL_FILE_CHANGED", "Partial download size changed before the write completed");
    }
    await assertPathMatchesHandle(partialPath, handle, finalStats);
    return { handle, metadata: finalStats, total };
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
}

async function readResumeState(statePath) {
  let opened;
  try {
    opened = await openVerifiedRegularFile(statePath);
    if (opened.metadata.size > 4096n) return null;
    const raw = await opened.handle.readFile({ encoding: "utf8" });
    await assertFileUnchanged(opened.handle, opened.metadata);
    const value = JSON.parse(raw);
    if (!value || !HASH_PATTERN.test(value.sourceKey || "") ||
        typeof value.partialBytes !== "number" || !Number.isSafeInteger(value.partialBytes) ||
        !HASH_PATTERN.test(value.partialSha256 || "")) return null;
    return value;
  } catch {
    return null;
  } finally {
    if (opened) await opened.handle.close().catch(() => {});
  }
}

function retryable(error) {
  if ([
    "EXPECTED_SHA256_MISMATCH", "ARCHIVE_INTEGRITY_FAILED", "DOWNLOAD_SIZE_LIMIT_EXCEEDED",
    "INVALID_DOWNLOAD_CONFIGURATION", "INVALID_DOWNLOAD_URL", "DOWNLOAD_HOST_NOT_ALLOWED",
    "DOWNLOAD_PROTOCOL_FORBIDDEN", "DOWNLOAD_PORT_FORBIDDEN", "INVALID_DOWNLOAD_REDIRECT",
    "TOO_MANY_DOWNLOAD_REDIRECTS", "UNSAFE_ARTIFACT_PATH", "UNSAFE_PARTIAL_PATH",
    "FILE_CHANGED_DURING_VERIFICATION", "PARTIAL_FILE_CHANGED", "DESTINATION_EXISTS"
  ].includes(error?.code) ||
      String(error?.code || "").startsWith("ZIP_") || error?.code === "MULTIDISK_ZIP_UNSUPPORTED") return false;
  if (error?.code && ["HTTP_400", "HTTP_401", "HTTP_403", "HTTP_404", "HTTP_410"].includes(error.code)) return false;
  return true;
}

/**
 * Downloads to a persistent .partial file. HTTP Range/If-Range is used only with
 * a strong ETag or Last-Modified validator. Final publication happens after
 * length, optional provider SHA-256 and supported archive integrity checks.
 *
 * A locally calculated SHA-256 proves subsequent byte integrity, not publisher
 * authenticity. Use expectedSha256 only with an independently published digest.
 */
export async function downloadResumableArtifact({
  url,
  destination,
  expectedSha256 = null,
  fetchImpl = globalThis.fetch,
  maxRetries = 4,
  baseDelayMs = 250,
  maxDelayMs = 4000,
  maxBytes = 120 * 1024 ** 3,
  idleTimeoutMs = 120_000,
  sleep = milliseconds => new Promise(resolveSleep => setTimeout(resolveSleep, milliseconds)),
  random = Math.random,
  onRetry = noop,
  force = false,
  allowedHosts = TRUSTED_DOWNLOAD_HOSTS,
  allowLoopbackHttp = false
} = {}) {
  if (typeof url !== "string" || typeof destination !== "string" || !destination.trim()) {
    fail("INVALID_DOWNLOAD_CONFIGURATION", "An approved HTTP(S) URL and destination path are required");
  }
  const normalizedUrl = validateDownloadUrl(url, { allowedHosts, allowLoopbackHttp });
  const requestUrl = normalizedUrl.href;
  const sourceKey = sha256(requestUrl);
  if (typeof fetchImpl !== "function" || !Number.isSafeInteger(maxRetries) || maxRetries < 0 || maxRetries > 12 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isFinite(baseDelayMs) || baseDelayMs < 0 ||
      !Number.isFinite(maxDelayMs) || maxDelayMs < baseDelayMs ||
      !Number.isSafeInteger(idleTimeoutMs) || idleTimeoutMs < 10 || idleTimeoutMs > 600_000) {
    fail("INVALID_DOWNLOAD_CONFIGURATION", "Download retry, idle timeout and size limits are invalid");
  }
  if (expectedSha256 !== null && (typeof expectedSha256 !== "string" || !HASH_PATTERN.test(expectedSha256))) {
    fail("INVALID_DOWNLOAD_CONFIGURATION", "expectedSha256 must be a lowercase 64-character SHA-256 digest");
  }

  const finalPath = resolve(destination);
  const partialPath = finalPath + ".partial";
  const statePath = partialPath + ".json";
  await mkdir(dirname(finalPath), { recursive: true });

  try {
    const existing = await openVerifiedRegularFile(finalPath);
    try {
      if (!force) {
        const digest = await sha256OpenFile(existing.handle, existing.metadata);
        if (expectedSha256 && digest !== expectedSha256) fail("DESTINATION_EXISTS", "Destination exists but does not match the expected SHA-256 digest");
        const archive = await verifyArchiveIntegrityHandle(existing.handle, finalPath, existing.metadata);
        return {
          status: "ALREADY_PRESENT", path: finalPath, sizeBytes: Number(existing.metadata.size), sha256: digest,
          verificationMode: expectedSha256 ? "PROVIDER_SHA256_MATCHED" : "LOCAL_SHA256_ONLY", archive
        };
      }
    } finally {
      await existing.handle.close();
    }
    // Keep the last known-good artifact until the replacement has been fully
    // downloaded, checksummed and archive-verified. --force is not destructive.
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  let resume = await readResumeState(statePath);
  if (resume && (resume.sourceKey !== sourceKey || !resume.validator || !["etag", "last-modified"].includes(resume.validatorType))) resume = null;
  if (resume) {
    try {
      const partial = await openVerifiedRegularFile(partialPath);
      try {
        if (Number(partial.metadata.size) !== resume.partialBytes || resume.partialBytes <= 0 ||
            await sha256OpenFile(partial.handle, partial.metadata) !== resume.partialSha256) resume = null;
      } finally {
        await partial.handle.close();
      }
    } catch { resume = null; }
  }
  if (!resume) {
    await rm(partialPath, { force: true });
    await rm(statePath, { force: true });
  }

  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let responseValidator = null;
    let responseValidatorType = null;
    const offset = resume?.partialBytes ?? 0;
    const headers = {};
    if (offset > 0) {
      headers.Range = "bytes=" + offset + "-";
      headers["If-Range"] = resume.validator;
    }
    const abortController = new AbortController();
    let idleTimer;
    const refreshIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        const timeoutError = new Error("Download response made no progress before the idle timeout");
        timeoutError.code = "DOWNLOAD_IDLE_TIMEOUT";
        abortController.abort(timeoutError);
      }, idleTimeoutMs);
    };
    refreshIdleTimer();
    try {
      const response = await fetchWithValidatedRedirects(
        fetchImpl,
        requestUrl,
        { method: "GET", headers, signal: abortController.signal },
        { allowedHosts, allowLoopbackHttp }
      );
      refreshIdleTimer();
      if (response.status === 416 && offset > 0) {
        await response.body?.cancel().catch(() => {});
        await rm(partialPath, { force: true });
        await rm(statePath, { force: true });
        resume = null;
        fail("HTTP_416_STALE_RESUME", "The server rejected the saved byte range; the partial was discarded and a clean restart is required");
      }
      if (response.status !== 200 && response.status !== 206) {
        const error = new Error("Download failed with HTTP " + response.status);
        error.code = "HTTP_" + response.status;
        fail(error.code, error.message);
      }
      const responseEtag = response.headers.get("etag");
      const responseLastModified = response.headers.get("last-modified");
      const strongEtag = responseEtag && !/^W\//i.test(responseEtag) ? responseEtag : null;
      const validator = strongEtag || responseLastModified;
      const validatorType = strongEtag ? "etag" : responseLastModified ? "last-modified" : null;
      responseValidator = validator;
      responseValidatorType = validatorType;
      let append = false;
      let expectedTotal = null;
      if (response.status === 206) {
        const range = parseContentRange(response.headers.get("content-range"));
        if (!range || range.start !== offset || offset === 0 || range.total === null || range.end !== range.total - 1) {
          fail("INVALID_CONTENT_RANGE", "The server returned an invalid or incomplete Content-Range");
        }
        if (resume && validator && validator !== resume.validator) fail("RESOURCE_VALIDATOR_CHANGED", "The remote resource changed while the download was being resumed");
        append = true;
        expectedTotal = range.total;
      } else {
        // A 200 response to Range means the server ignored If-Range or the object changed.
        expectedTotal = Number(response.headers.get("content-length")) || null;
      }

      const written = await writeResponseBody(
        response, partialPath, append, maxBytes, append ? resume?.partialSha256 : null,
        { signal: abortController.signal, onActivity: refreshIdleTimer }
      );
      clearTimeout(idleTimer);
      idleTimer = null;
      const byteCount = written.total;
      try {
        if (expectedTotal !== null && byteCount !== expectedTotal) fail("INCOMPLETE_DOWNLOAD", "Downloaded byte count does not match the server's declared object length");
        const digest = await sha256OpenFile(written.handle, written.metadata);
        if (expectedSha256 && digest !== expectedSha256) fail("EXPECTED_SHA256_MISMATCH", "Downloaded artifact does not match the independently supplied SHA-256 digest");
        const archive = await verifyArchiveIntegrityHandle(written.handle, partialPath, written.metadata);
        await written.handle.sync();
        await assertPathMatchesHandle(partialPath, written.handle, written.metadata);
        try {
          if (force) {
            // Same-directory rename atomically replaces the prior file on supported
            // filesystems; on failure the last known-good destination remains intact.
            await rename(partialPath, finalPath);
          } else {
            await link(partialPath, finalPath);
            await unlink(partialPath);
          }
        } catch (error) {
          if (error.code === "EEXIST") fail("DESTINATION_EXISTS", "Another process published the destination during download");
          throw error;
        }
        await assertPathMatchesHandle(finalPath, written.handle, written.metadata);
        await rm(statePath, { force: true });
        return {
          status: "DOWNLOADED_AND_VERIFIED", path: finalPath, sizeBytes: byteCount, sha256: digest,
          verificationMode: expectedSha256 ? "PROVIDER_SHA256_MATCHED" : "LOCAL_SHA256_ONLY",
          resumedFromBytes: append ? offset : 0, attempts: attempt + 1, archive
        };
      } finally {
        await written.handle.close();
      }

    } catch (caughtError) {
      clearTimeout(idleTimer);
      const error = abortController.signal.aborted &&
        abortController.signal.reason?.code === "DOWNLOAD_IDLE_TIMEOUT"
        ? abortController.signal.reason
        : caughtError;
      lastError = error;
      let partialBytes = 0;
      try {
        const partial = await openVerifiedRegularFile(partialPath);
        try { partialBytes = Number(partial.metadata.size); }
        finally { await partial.handle.close(); }
      } catch { /* no safe partial was written */ }
      const discardPartial = ["EXPECTED_SHA256_MISMATCH", "ARCHIVE_INTEGRITY_FAILED", "INVALID_CONTENT_RANGE", "RESOURCE_VALIDATOR_CHANGED", "HTTP_416_STALE_RESUME"].includes(error?.code) ||
        String(error?.code || "").startsWith("ZIP_") || error?.code === "MULTIDISK_ZIP_UNSUPPORTED";
      const retainedValidator = responseValidator && responseValidatorType
        ? { validator: responseValidator, validatorType: responseValidatorType }
        : resume ? { validator: resume.validator, validatorType: resume.validatorType } : null;
      if (!discardPartial && partialBytes > 0 && retainedValidator) {
        const partialSha256 = await sha256File(partialPath);
        await persistResumeState(statePath, { sourceKey, ...retainedValidator, partialBytes, partialSha256 });
        resume = { sourceKey, ...retainedValidator, partialBytes, partialSha256 };
      } else {
        await rm(partialPath, { force: true });
        await rm(statePath, { force: true });
        resume = null;
      }
      if (discardPartial && ["RESOURCE_VALIDATOR_CHANGED", "HTTP_416_STALE_RESUME"].includes(error?.code) && attempt < maxRetries) {
        const exponential = Math.min(maxDelayMs, baseDelayMs * (2 ** attempt));
        const delayMs = Math.min(maxDelayMs, Math.round(exponential * (0.75 + Math.max(0, Math.min(1, random())) * 0.5)));
        onRetry({ attempt: attempt + 1, nextAttempt: attempt + 2, delayMs, partialBytes: 0, code: error.code });
        await sleep(delayMs);
        continue;
      }
      if (!retryable(error) || attempt >= maxRetries) throw error;
      const exponential = Math.min(maxDelayMs, baseDelayMs * (2 ** attempt));
      const jitter = 0.75 + Math.max(0, Math.min(1, random())) * 0.5;
      const delayMs = Math.min(maxDelayMs, Math.round(exponential * jitter));
      onRetry({ attempt: attempt + 1, nextAttempt: attempt + 2, delayMs, partialBytes, code: error.code || "NETWORK_ERROR" });
      await sleep(delayMs);
    }
  }
  throw lastError || new Error("Download failed without a recorded error");
}

/** Verify GZIP or ZIP content using the already-open file descriptor. */
async function verifyArchiveIntegrityHandle(handle, path, metadata) {
  const artifactName = path.toLowerCase().endsWith(".partial") ? path.slice(0, -".partial".length) : path;
  const extension = extname(artifactName).toLowerCase();
  const sizeBytes = Number(metadata.size);
  if (!metadata.isFile() || sizeBytes <= 0 || !Number.isSafeInteger(sizeBytes)) {
    fail("EMPTY_OR_NONFILE_ARTIFACT", "Artifact is empty, too large to inspect safely, or is not a regular file");
  }
  try {
    if (artifactName.toLowerCase().endsWith(".gz")) {
      const stream = handle.createReadStream({ autoClose: false, start: 0 });
      await pipeline(stream, createGunzip(), new Writable({ write(_chunk, _encoding, callback) { callback(); } }));
      await assertFileUnchanged(handle, metadata);
      return { valid: true, format: "gzip", sizeBytes, checksum: "CRC_AND_STREAM_END_VERIFIED" };
    }
    if (extension === ".zip") {
      const tailLength = Math.min(sizeBytes, 22 + 65535);
      const tail = Buffer.alloc(tailLength);
      await handle.read(tail, 0, tailLength, sizeBytes - tailLength);
      let eocd = -1;
      for (let index = tail.length - 22; index >= 0; index -= 1) {
        if (tail.readUInt32LE(index) === 0x06054b50) {
          const commentLength = tail.readUInt16LE(index + 20);
          if (index + 22 + commentLength === tail.length) { eocd = index; break; }
        }
      }
      if (eocd < 0) fail("ZIP_CENTRAL_DIRECTORY_MISSING", "ZIP archive has no complete end-of-central-directory record");
      const diskNumber = tail.readUInt16LE(eocd + 4);
      const centralDisk = tail.readUInt16LE(eocd + 6);
      const entriesOnDisk = tail.readUInt16LE(eocd + 8);
      const entriesTotal = tail.readUInt16LE(eocd + 10);
      const centralSize = tail.readUInt32LE(eocd + 12);
      const centralOffset = tail.readUInt32LE(eocd + 16);
      if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entriesTotal) {
        fail("MULTIDISK_ZIP_UNSUPPORTED", "Multi-disk ZIP packages are not supported");
      }
      const absoluteEocd = sizeBytes - tailLength + eocd;
      if (centralOffset + centralSize > absoluteEocd) fail("ZIP_CENTRAL_DIRECTORY_BOUNDS", "ZIP central directory extends beyond the end record");
      if (entriesTotal > 0 && centralSize === 0) fail("ZIP_CENTRAL_DIRECTORY_EMPTY", "ZIP reports entries but has an empty central directory");
      await assertFileUnchanged(handle, metadata);
      return { valid: true, format: "zip", sizeBytes, entries: entriesTotal, checksum: "CENTRAL_DIRECTORY_STRUCTURE_VERIFIED_NOT_MEMBER_CRC" };
    }
    await assertFileUnchanged(handle, metadata);
    return { valid: true, format: "opaque", sizeBytes, checksum: "SIZE_AND_SHA256_ONLY" };
  } catch (error) {
    if (error.code && error.code !== "Z_DATA_ERROR" && error.code !== "Z_BUF_ERROR" && error.code !== "ERR_STREAM_PREMATURE_CLOSE") throw error;
    const wrapped = new Error("Archive integrity check failed: " + error.message, { cause: error });
    wrapped.code = "ARCHIVE_INTEGRITY_FAILED";
    throw wrapped;
  }
}

export async function verifyArchiveIntegrity(path) {
  const opened = await openVerifiedRegularFile(path);
  try { return await verifyArchiveIntegrityHandle(opened.handle, path, opened.metadata); }
  finally { await opened.handle.close(); }
}

export async function auditPackageFiles(root, files) {
  const byDigest = new Map();
  const inspected = [];
  const errors = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (!file || typeof file.relativePath !== "string" || file.relativePath.includes("..")) {
      errors.push({ fileIndex: index + 1, code: "UNSAFE_INVENTORY_PATH" });
      continue;
    }
    const path = resolve(root, file.relativePath);
    if (!path.startsWith(resolve(root) + (process.platform === "win32" ? "\\" : "/"))) {
      errors.push({ fileIndex: index + 1, code: "PATH_ESCAPE" });
      continue;
    }
    try {
      const opened = await openVerifiedRegularFile(path);
      try {
        if (Number(opened.metadata.size) !== file.sizeBytes) fail("PACKAGE_FILE_SIZE_MISMATCH", "File size changed after inventory");
        const digest = await sha256OpenFile(opened.handle, opened.metadata);
        if (digest !== file.sha256) fail("PACKAGE_FILE_SHA256_MISMATCH", "File content changed after inventory");
        const archive = await verifyArchiveIntegrityHandle(opened.handle, path, opened.metadata);
        inspected.push({ fileIndex: index + 1, sizeBytes: file.sizeBytes, sha256: digest, format: archive.format, integrity: archive.checksum });
        const group = byDigest.get(digest) || [];
        group.push(index + 1);
        byDigest.set(digest, group);
      } finally {
        await opened.handle.close();
      }
    } catch (error) {
      errors.push({ fileIndex: index + 1, code: error.code || "FILE_AUDIT_FAILED", message: error.message });
    }
  }
  const duplicateContentGroups = [...byDigest.entries()]
    .filter(([, indices]) => indices.length > 1)
    .map(([digest, fileIndices]) => ({ sha256: digest, fileIndices, classification: "EXACT_BYTE_DUPLICATE_REVIEW_REQUIRED_NOT_AUTOMATICALLY_DROPPED" }));
  return { valid: errors.length === 0 && inspected.length === files.length, filesInspected: inspected.length, errors, duplicateContentGroups, files: inspected };
}

function assertIsoTimestamp(value, field) {
  if (typeof value !== "string" || !/(Z|[+-]\d{2}:\d{2})$/.test(value) || Number.isNaN(Date.parse(value))) {
    fail("INVALID_" + field.toUpperCase(), field + " must be an ISO-8601 timestamp with timezone");
  }
}

function normalizeSourceTime(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !Number.isFinite(value.value) || typeof value.unit !== "string" || !value.unit.trim() ||
      typeof value.originKey !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value.originKey) ||
      (typeof value.originId !== "string" && typeof value.originId !== "number") || String(value.originId).trim() === "") {
    fail("INVALID_" + field.toUpperCase(), field + " must preserve a finite value, unit and explicit source clock origin");
  }
  return { value: value.value, unit: value.unit, originKey: value.originKey, originId: String(value.originId) };
}

function compareEventToWatermark(event, watermark) {
  if (event.eventTime !== null) {
    if (typeof watermark !== "string") fail("WATERMARK_TIME_BASIS_MISMATCH", "UTC event timestamps require a UTC ISO watermark");
    assertIsoTimestamp(watermark, "watermark");
    return { isLate: Date.parse(event.eventTime) <= Date.parse(watermark), status: "UTC_WATERMARK_COMPARISON" };
  }
  if (!watermark || typeof watermark !== "object") fail("WATERMARK_TIME_BASIS_MISMATCH", "Source-relative offsets require a source-relative watermark");
  const normalized = normalizeSourceTime(watermark, "watermark");
  const source = event.sourceEventTime;
  if (normalized.unit !== source.unit || normalized.originKey !== source.originKey || normalized.originId !== source.originId) {
    return { isLate: false, status: "NOT_COMPARABLE_DIFFERENT_SOURCE_CLOCK_ORIGIN" };
  }
  return { isLate: source.value <= normalized.value, status: "SOURCE_CLOCK_WATERMARK_COMPARISON" };
}

export function buildIngestionPlan({ batchId, sourceId, sourceVersion, sourceFileSha256, events, receivedAt = new Date().toISOString(), watermark = null, correctionOf = null, closeBatch = true }) {
  if (typeof batchId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/.test(batchId)) fail("INVALID_BATCH_ID", "batchId is invalid");
  if (typeof sourceId !== "string" || !/^[a-z0-9_-]{2,80}$/.test(sourceId)) fail("INVALID_SOURCE_ID", "sourceId is invalid");
  if (typeof sourceVersion !== "string" || !sourceVersion.trim()) fail("INVALID_SOURCE_VERSION", "sourceVersion is required");
  if (typeof sourceFileSha256 !== "string" || !HASH_PATTERN.test(sourceFileSha256)) fail("INVALID_SOURCE_FILE_SHA256", "A valid original-file SHA-256 is required");
  if (!Array.isArray(events) || events.length === 0) fail("EMPTY_INGESTION_BATCH", "At least one source event is required");
  assertIsoTimestamp(receivedAt, "receivedAt");
  if (correctionOf !== null && (typeof correctionOf !== "string" || correctionOf === batchId)) fail("INVALID_CORRECTION_PARENT", "A correction batch must reference a different original batch");

  const seen = new Map();
  const normalized = [];
  let duplicateRows = 0;
  for (const event of events) {
    if (!event || typeof event.sourceEventId !== "string" || !event.sourceEventId.trim()) fail("SOURCE_EVENT_ID_REQUIRED", "Every event requires its stable source primary key");
    if (event.payload === undefined) fail("EVENT_PAYLOAD_REQUIRED", "Every event requires a payload (which may be an empty object)");
    let eventTime = null;
    let sourceEventTime = null;
    let eventTimeBasis;
    if (typeof event.eventTime === "string") {
      assertIsoTimestamp(event.eventTime, "eventTime");
      eventTime = new Date(event.eventTime).toISOString();
      eventTimeBasis = "UTC_TIMESTAMP";
    } else if (event.sourceEventTime !== undefined) {
      sourceEventTime = normalizeSourceTime(event.sourceEventTime, "sourceEventTime");
      eventTimeBasis = "SOURCE_RELATIVE_OFFSET";
    } else {
      fail("INVALID_EVENT_TIME", "Every event requires an ISO timestamp or an explicit source-relative time with its clock origin");
    }
    const sourceEntity = typeof event.sourceEntity === "string" && event.sourceEntity.trim() ? event.sourceEntity : "default";
    if (!/^[A-Za-z][A-Za-z0-9_.:-]{0,100}$/.test(sourceEntity)) fail("INVALID_SOURCE_ENTITY", "sourceEntity must be a stable table/entity namespace");
    const eventKey = sha256(canonicalJson({ sourceId, sourceVersion, sourceEntity, sourceEventId: event.sourceEventId }));
    const normalizedEvent = {
      eventKey, sourceEntity, sourceEventId: event.sourceEventId,
      eventTime, sourceEventTime, eventTimeBasis,
      receivedAt: new Date(receivedAt).toISOString(),
      isLate: Boolean(correctionOf),
      watermarkComparison: watermark === null ? "NOT_EVALUATED" : null,
      payload: event.payload
    };
    if (watermark !== null) {
      const comparison = compareEventToWatermark(normalizedEvent, watermark);
      normalizedEvent.isLate = normalizedEvent.isLate || comparison.isLate;
      normalizedEvent.watermarkComparison = comparison.status;
    }
    const prior = seen.get(eventKey);
    if (prior) {
      const sameContent = canonicalJson({
        sourceEntity: prior.sourceEntity, sourceEventId: prior.sourceEventId, eventTime: prior.eventTime,
        sourceEventTime: prior.sourceEventTime, eventTimeBasis: prior.eventTimeBasis, payload: prior.payload
      }) === canonicalJson({
        sourceEntity: normalizedEvent.sourceEntity, sourceEventId: normalizedEvent.sourceEventId, eventTime: normalizedEvent.eventTime,
        sourceEventTime: normalizedEvent.sourceEventTime, eventTimeBasis: normalizedEvent.eventTimeBasis, payload: normalizedEvent.payload
      });
      if (!sameContent) fail("DUPLICATE_SOURCE_EVENT_CONFLICT", "The same source primary key appears with different immutable event content inside one batch");
      duplicateRows += 1;
      continue;
    }
    seen.set(eventKey, normalizedEvent);
    normalized.push(normalizedEvent);
  }
  if (normalized.length === 0) fail("EMPTY_INGESTION_BATCH", "Batch contains no unique source event identifiers");
  normalized.sort((left, right) => left.eventKey.localeCompare(right.eventKey));
  const contentSha256 = sha256(canonicalJson({
    batchId, sourceId, sourceVersion, sourceFileSha256, correctionOf, closeBatch,
    events: normalized.map(event => ({
      eventKey: event.eventKey, sourceEntity: event.sourceEntity, sourceEventId: event.sourceEventId,
      eventTime: event.eventTime, sourceEventTime: event.sourceEventTime, eventTimeBasis: event.eventTimeBasis,
      isLate: event.isLate, watermarkComparison: event.watermarkComparison, payload: event.payload
    }))
  }));
  const utcTimes = normalized.map(event => event.eventTime).filter(Boolean).sort();
  const sourceTimes = normalized.filter(event => event.sourceEventTime).map(event => event.sourceEventTime);
  return {
    batchId, sourceId, sourceVersion, sourceFileSha256, contentSha256, correctionOf,
    status: closeBatch ? "CLOSED" : "OPEN",
    receivedAt: new Date(receivedAt).toISOString(),
    maxEventTime: utcTimes.at(-1) ?? null,
    sourceTimeSummary: sourceTimes.length ? {
      basis: "SOURCE_RELATIVE_OFFSET",
      clocks: [...new Map(sourceTimes.map(item => [item.originKey + "\u0000" + item.originId + "\u0000" + item.unit, item])).values()]
    } : null,
    duplicateRows, events: normalized
  };
}

export function buildProvenanceChain({ sourceId, sourceVersion, sourceFileSha256, sourceExecutedAt = new Date().toISOString(), transformations = [] }) {
  if (typeof sourceId !== "string" || !sourceId || typeof sourceVersion !== "string" || !sourceVersion || !HASH_PATTERN.test(sourceFileSha256 || "")) {
    fail("INVALID_PROVENANCE_SOURCE", "Provenance requires source identity, pinned version and original file SHA-256");
  }
  assertIsoTimestamp(sourceExecutedAt, "sourceExecutedAt");
  const chain = [];
  let parent = null;
  const append = input => {
    const nodeId = sha256(canonicalJson({
      sourceId, sourceVersion, nodeType: input.nodeType, contentSha256: input.contentSha256,
      parentNodeId: input.parentNodeId ?? null, transformName: input.transformName ?? null,
      transformVersion: input.transformVersion ?? null, executedAt: input.executedAt
    }));
    const body = {
      nodeId, sourceId, sourceVersion, nodeType: input.nodeType,
      contentSha256: input.contentSha256, parentNodeId: input.parentNodeId ?? null,
      transformName: input.transformName ?? null, transformVersion: input.transformVersion ?? null,
      rowCount: input.rowCount ?? null, executedAt: input.executedAt
    };
    assertIsoTimestamp(body.executedAt, "executedAt");
    const recordHash = sha256(canonicalJson({ ...body, parentRecordHash: parent?.recordHash ?? null }));
    const record = { ...body, parentRecordHash: parent?.recordHash ?? null, recordHash };
    chain.push(record);
    parent = record;
  };
  append({ nodeType: "SOURCE_FILE", contentSha256: sourceFileSha256, executedAt: sourceExecutedAt });
  for (const transformation of transformations) {
    if (!transformation || typeof transformation.name !== "string" || !transformation.name ||
        typeof transformation.version !== "string" || !transformation.version || !HASH_PATTERN.test(transformation.outputSha256 || "") ||
        !Number.isSafeInteger(transformation.rowCount) || transformation.rowCount < 0) {
      fail("INVALID_PROVENANCE_TRANSFORMATION", "Each transformation requires name, version, output SHA-256 and nonnegative row count");
    }
    append({
      nodeType: "TRANSFORMATION_OUTPUT", contentSha256: transformation.outputSha256,
      parentNodeId: parent.nodeId, transformName: transformation.name,
      transformVersion: transformation.version, rowCount: transformation.rowCount,
      executedAt: transformation.executedAt || new Date().toISOString()
    });
  }
  return chain;
}

export function verifyProvenanceChain(chain) {
  if (!Array.isArray(chain) || chain.length === 0) return { valid: false, errors: ["EMPTY_PROVENANCE_CHAIN"] };
  const errors = [];
  let previous = null;
  for (let index = 0; index < chain.length; index += 1) {
    const item = chain[index];
    if (!item || typeof item !== "object") {
      errors.push("INVALID_NODE_" + index);
      continue;
    }
    const expectedNodeId = sha256(canonicalJson({
      sourceId: item.sourceId, sourceVersion: item.sourceVersion, nodeType: item.nodeType,
      contentSha256: item.contentSha256, parentNodeId: item.parentNodeId ?? null,
      transformName: item.transformName ?? null, transformVersion: item.transformVersion ?? null,
      executedAt: item.executedAt
    }));
    const expectedRecordHash = sha256(canonicalJson({
      nodeId: item.nodeId, sourceId: item.sourceId, sourceVersion: item.sourceVersion,
      nodeType: item.nodeType, contentSha256: item.contentSha256,
      parentNodeId: item.parentNodeId ?? null, transformName: item.transformName ?? null,
      transformVersion: item.transformVersion ?? null, rowCount: item.rowCount ?? null,
      executedAt: item.executedAt, parentRecordHash: previous?.recordHash ?? null
    }));
    if (item.nodeId !== expectedNodeId) errors.push("NODE_ID_MISMATCH_" + index);
    if (item.parentNodeId !== (previous?.nodeId ?? null)) errors.push("PARENT_LINK_MISMATCH_" + index);
    if (item.parentRecordHash !== (previous?.recordHash ?? null)) errors.push("PARENT_HASH_MISMATCH_" + index);
    if (item.recordHash !== expectedRecordHash) errors.push("RECORD_HASH_MISMATCH_" + index);
    previous = item;
  }
  return { valid: errors.length === 0, errors, nodes: chain.length };
}

function quoteIdentifier(value) {
  if (typeof value !== "string" || !/^(research_|mf_acq_)[a-z0-9_]{0,54}$/.test(value)) {
    fail("INVALID_DATABASE_SCHEMA", "Acquisition resilience writes are restricted to research_* or mf_acq_* staging schemas; clinical/public schemas are forbidden");
  }
  return '"' + value + '"';
}

const ALLOWED_INGESTION_TABLES = new Set(["ingest_batches", "provenance_nodes", "ingest_events"]);
function quoteIngestionTable(value) {
  if (!ALLOWED_INGESTION_TABLES.has(value)) {
    fail("INVALID_DATABASE_TABLE", "Only the explicit acquisition staging tables may be written");
  }
  return '"' + value + '"';
}

/**
 * Transactional idempotent ingest repository. The caller supplies a PostgreSQL
 * client; this function never chooses a database and rejects clinical schemas.
 */
export async function persistIngestionBatch(client, { schema, plan, provenanceChain = [], faultAt = null } = {}) {
  if (!client || typeof client.query !== "function" || !plan || !Array.isArray(plan.events)) {
    fail("INVALID_INGESTION_REPOSITORY", "A PostgreSQL client and validated ingestion plan are required");
  }
  const qSchema = quoteIdentifier(schema);
  const table = name => qSchema + "." + quoteIngestionTable(name);
  await client.query("BEGIN");
  try {
    // Serialize writers within a staging schema. This also makes concurrent
    // create/replay attempts deterministic across workers and DB connections.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1)::bigint)", ["medflow-acquisition:" + schema]);
    await client.query("CREATE SCHEMA IF NOT EXISTS " + qSchema);
    await client.query("CREATE TABLE IF NOT EXISTS " + table("ingest_batches") + " (" +
      "batch_id text PRIMARY KEY, source_id text NOT NULL, source_version text NOT NULL, " +
      "source_file_sha256 char(64) NOT NULL, content_sha256 char(64) NOT NULL, " +
      "correction_of text NULL REFERENCES " + table("ingest_batches") + "(batch_id), " +
      "status text NOT NULL CHECK (status IN ('OPEN','CLOSED')), " +
      "received_at timestamptz NOT NULL, max_event_time timestamptz NULL, max_source_event_time jsonb NULL, " +
      "event_count integer NOT NULL, closed_at timestamptz NULL)");
    await client.query("CREATE TABLE IF NOT EXISTS " + table("provenance_nodes") + " (" +
      "node_id char(64) PRIMARY KEY, source_id text NOT NULL, source_version text NOT NULL, " +
      "node_type text NOT NULL, content_sha256 char(64) NOT NULL, " +
      "parent_node_id char(64) NULL REFERENCES " + table("provenance_nodes") + "(node_id), " +
      "parent_record_hash char(64) NULL, record_hash char(64) NOT NULL UNIQUE, " +
      "transform_name text NULL, transform_version text NULL, row_count bigint NULL, executed_at timestamptz NOT NULL)");
    await client.query("CREATE TABLE IF NOT EXISTS " + table("ingest_events") + " (" +
      "event_key char(64) PRIMARY KEY, batch_id text NOT NULL REFERENCES " + table("ingest_batches") + "(batch_id), " +
      "source_entity text NOT NULL, source_event_id text NOT NULL, event_time timestamptz NULL, source_event_time jsonb NULL, " +
      "event_time_basis text NOT NULL CHECK (event_time_basis IN ('UTC_TIMESTAMP','SOURCE_RELATIVE_OFFSET')), " +
      "received_at timestamptz NOT NULL, is_late boolean NOT NULL, payload jsonb NOT NULL, " +
      "CHECK ((event_time_basis = 'UTC_TIMESTAMP' AND event_time IS NOT NULL AND source_event_time IS NULL) OR " +
      "(event_time_basis = 'SOURCE_RELATIVE_OFFSET' AND event_time IS NULL AND source_event_time IS NOT NULL)))");

    if (plan.correctionOf) {
      const parent = await client.query("SELECT status FROM " + table("ingest_batches") + " WHERE batch_id = $1 FOR SHARE", [plan.correctionOf]);
      if (parent.rowCount !== 1 || parent.rows[0].status !== "CLOSED") {
        fail("CORRECTION_PARENT_NOT_CLOSED", "Late-arrival correction must reference an existing immutable CLOSED batch");
      }
    }

    const existing = await client.query("SELECT content_sha256, status FROM " + table("ingest_batches") + " WHERE batch_id = $1 FOR UPDATE", [plan.batchId]);
    if (existing.rowCount === 1) {
      if (existing.rows[0].content_sha256.trim() !== plan.contentSha256) {
        fail("BATCH_ID_CONTENT_CONFLICT", "A batch ID already exists with different immutable content");
      }
      await client.query("COMMIT");
      return { status: "IDEMPOTENT_REPLAY", batchId: plan.batchId, statusValue: existing.rows[0].status, eventRowsInserted: 0, provenanceRowsInserted: 0 };
    }

    const batchInsert = await client.query(
      "INSERT INTO " + table("ingest_batches") +
      " (batch_id,source_id,source_version,source_file_sha256,content_sha256,correction_of,status,received_at,max_event_time,max_source_event_time,event_count,closed_at) " +
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12) ON CONFLICT (batch_id) DO NOTHING RETURNING batch_id",
      [plan.batchId, plan.sourceId, plan.sourceVersion, plan.sourceFileSha256, plan.contentSha256, plan.correctionOf,
        plan.status, plan.receivedAt, plan.maxEventTime, plan.sourceTimeSummary ? JSON.stringify(plan.sourceTimeSummary) : null,
        plan.events.length, plan.status === "CLOSED" ? plan.receivedAt : null]
    );
    if (batchInsert.rowCount === 0) {
      const concurrentReplay = await client.query(
        "SELECT content_sha256, status FROM " + table("ingest_batches") + " WHERE batch_id = $1",
        [plan.batchId]
      );
      if (concurrentReplay.rowCount !== 1 || concurrentReplay.rows[0].content_sha256.trim() !== plan.contentSha256) {
        fail("BATCH_ID_CONTENT_CONFLICT", "A concurrent writer created this batch ID with different immutable content");
      }
      await client.query("COMMIT");
      return { status: "IDEMPOTENT_REPLAY", batchId: plan.batchId, statusValue: concurrentReplay.rows[0].status, eventRowsInserted: 0, provenanceRowsInserted: 0 };
    }

    const verified = verifyProvenanceChain(provenanceChain);
    if (provenanceChain.length && !verified.valid) fail("INVALID_PROVENANCE_CHAIN", verified.errors.join(","));
    let provenanceRowsInserted = 0;
    for (const item of provenanceChain) {
      const inserted = await client.query(
        "INSERT INTO " + table("provenance_nodes") +
        " (node_id,source_id,source_version,node_type,content_sha256,parent_node_id,parent_record_hash,record_hash,transform_name,transform_version,row_count,executed_at) " +
        "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (node_id) DO NOTHING",
        [item.nodeId, item.sourceId, item.sourceVersion, item.nodeType, item.contentSha256, item.parentNodeId,
          item.parentRecordHash, item.recordHash, item.transformName, item.transformVersion, item.rowCount, item.executedAt]
      );
      provenanceRowsInserted += inserted.rowCount;
      if (inserted.rowCount === 0) {
        const prior = await client.query("SELECT record_hash FROM " + table("provenance_nodes") + " WHERE node_id = $1", [item.nodeId]);
        if (prior.rows[0]?.record_hash.trim() !== item.recordHash) {
          fail("PROVENANCE_NODE_CONFLICT", "An immutable provenance node ID has different record content");
        }
      }
    }

    let eventRowsInserted = 0;
    for (const event of plan.events) {
      const inserted = await client.query(
        "INSERT INTO " + table("ingest_events") +
        " (event_key,batch_id,source_entity,source_event_id,event_time,source_event_time,event_time_basis,received_at,is_late,payload) " +
        "VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10::jsonb) ON CONFLICT (event_key) DO NOTHING",
        [event.eventKey, plan.batchId, event.sourceEntity, event.sourceEventId, event.eventTime,
          event.sourceEventTime ? JSON.stringify(event.sourceEventTime) : null, event.eventTimeBasis,
          event.receivedAt, event.isLate, JSON.stringify(event.payload)]
      );
      eventRowsInserted += inserted.rowCount;
      if (inserted.rowCount === 0) {
        const prior = await client.query("SELECT source_entity,source_event_id,event_time,source_event_time,event_time_basis,payload FROM " +
          table("ingest_events") + " WHERE event_key = $1", [event.eventKey]);
        const row = prior.rows[0];
        const priorValue = row && {
          sourceEntity: row.source_entity, sourceEventId: row.source_event_id,
          eventTime: row.event_time ? new Date(row.event_time).toISOString() : null,
          sourceEventTime: row.source_event_time, eventTimeBasis: row.event_time_basis, payload: row.payload
        };
        const incomingValue = {
          sourceEntity: event.sourceEntity, sourceEventId: event.sourceEventId, eventTime: event.eventTime,
          sourceEventTime: event.sourceEventTime, eventTimeBasis: event.eventTimeBasis, payload: event.payload
        };
        if (!row || canonicalJson(priorValue) !== canonicalJson(incomingValue)) {
          fail("SOURCE_EVENT_CONTENT_CONFLICT", "A previously ingested source primary key has different immutable event content");
        }
      }
    }
    if (faultAt === "AFTER_EVENTS") fail("INJECTED_POSTGRES_FAILURE", "Injected failure after event inserts and before commit");
    await client.query("COMMIT");
    return { status: "COMMITTED", batchId: plan.batchId, eventRowsInserted, provenanceRowsInserted, duplicateRowsInInput: plan.duplicateRows };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}


const TRANSIENT_POSTGRES_CODES = new Set([
  "40001", // serialization_failure
  "40P01", // deadlock_detected
  "55P03", // lock_not_available
  "57P01", // admin_shutdown
  "57P02", // crash_shutdown
  "57P03"  // cannot_connect_now
]);
const TRANSIENT_CONNECTION_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE",
  "EHOSTUNREACH", "ENETUNREACH", "ECONNABORTED"
]);

export function isRetryablePostgresFailure(error) {
  const code = String(error?.code || "");
  return TRANSIENT_POSTGRES_CODES.has(code) ||
    TRANSIENT_CONNECTION_CODES.has(code) ||
    code.startsWith("08");
}

/**
 * Reconnect-safe transactional ingestion retry. The exact same immutable plan,
 * batch ID, source file digest and provenance chain are replayed on every try.
 * The caller supplies a pool/client factory; this function never selects a DB.
 */
export async function persistIngestionBatchWithRetry({
  clientFactory,
  schema,
  plan,
  provenanceChain = [],
  maxRetries = 4,
  baseDelayMs = 100,
  maxDelayMs = 4000,
  sleep = milliseconds => new Promise(resolveSleep => setTimeout(resolveSleep, milliseconds)),
  random = Math.random,
  onRetry = noop,
  faultAt = null
} = {}) {
  if (typeof clientFactory !== "function" ||
      !Number.isSafeInteger(maxRetries) || maxRetries < 0 || maxRetries > 12 ||
      !Number.isFinite(baseDelayMs) || baseDelayMs < 0 ||
      !Number.isFinite(maxDelayMs) || maxDelayMs < baseDelayMs ||
      typeof sleep !== "function" || typeof random !== "function" || typeof onRetry !== "function") {
    fail("INVALID_INGESTION_RETRY_CONFIGURATION", "Ingestion retry configuration or clientFactory is invalid");
  }
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let client = null;
    let attemptError = null;
    try {
      client = await clientFactory();
      const result = await persistIngestionBatch(client, { schema, plan, provenanceChain, faultAt });
      return { ...result, attempts: attempt + 1 };
    } catch (error) {
      attemptError = error;
      lastError = error;
    } finally {
      if (client && typeof client.release === "function") {
        if (attemptError && isRetryablePostgresFailure(attemptError)) client.release(attemptError);
        else client.release();
      }
    }
    if (!isRetryablePostgresFailure(lastError) || attempt >= maxRetries) throw lastError;
    const exponential = Math.min(maxDelayMs, baseDelayMs * (2 ** attempt));
    const jitter = 0.75 + Math.max(0, Math.min(1, random())) * 0.5;
    const delayMs = Math.min(maxDelayMs, Math.round(exponential * jitter));
    onRetry({ attempt: attempt + 1, nextAttempt: attempt + 2, delayMs, code: lastError.code || "DATABASE_CONNECTION_FAILURE" });
    await sleep(delayMs);
  }
  throw lastError || new Error("PostgreSQL ingestion failed without a recorded error");
}
