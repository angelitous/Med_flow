import { sha256Canonical } from "../domain-events.js";
import { normalizeFhirR4Encounter, fhirWeakEtag } from "../partner-adapters/fhir-r4-encounter.js";
import { validateSandboxConnector, assertTrustedFhirResourceId } from "./connector-contract.js";

const RETRYABLE_HTTP = new Set([408, 425, 429, 500, 502, 503, 504]);
const FHIR_JSON_TYPES = ["application/fhir+json", "application/json"];

function runtimeError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function validateTransport(connector, transport) {
  const security = transport?.security;
  if (typeof transport?.request !== "function" || !security ||
      security.scheme !== connector.auth.scheme ||
      security.credentialRef !== connector.auth.credentialRef ||
      security.peerVerification !== "per-response" ||
      security.peerVerified !== false ||
      security.destinationPolicy !== "institution-cidr-pinned" ||
      security.serverName !== connector.auth.expectedServerName) {
    throw runtimeError(
      "The institution-managed transport must provide per-response TLS socket verification evidence",
      "TRANSPORT_TRUST_NOT_ESTABLISHED"
    );
  }
}

function responsePeerIsVerified(response, connector) {
  const evidence = response?.transportSecurity;
  return Boolean(evidence &&
    evidence.scheme === "mtls" &&
    evidence.credentialRef === connector.auth.credentialRef &&
    evidence.peerVerified === true &&
    evidence.destinationPolicy === "institution-cidr-pinned" &&
    evidence.serverName === connector.auth.expectedServerName &&
    ["TLSv1.2", "TLSv1.3"].includes(evidence.tlsProtocol) &&
    /^[a-f0-9]{64}$/.test(evidence.destinationAddressSetSha256 || "") &&
    /^[a-f0-9]{64}$/.test(evidence.networkPolicySha256 || "") &&
    /^[a-f0-9]{64}$/.test(evidence.destinationAddressSha256 || "") &&
    /^[a-f0-9]{64}$/.test(evidence.peerCertificateSha256 || "") &&
    /^[a-f0-9]{64}$/.test(evidence.clientCertificateSha256 || ""));
}

function parseEtag(value, versionId) {
  if (value == null || value === "") return fhirWeakEtag(versionId);
  const match = /^(?:W\/)?"([A-Za-z0-9.-]{1,64})"$/.exec(value);
  if (!match || match[1] !== versionId) {
    throw runtimeError("HTTP ETag does not match Encounter.meta.versionId", "FHIR_ETAG_VERSION_MISMATCH");
  }
  return fhirWeakEtag(match[1]);
}

function retryAfterMs(value, nowMs, maxDelayMs) {
  if (!value) return null;
  let delay;
  if (/^\d+$/.test(value.trim())) {
    delay = Number(value.trim()) * 1000;
  } else {
    const date = Date.parse(value);
    if (!Number.isFinite(date)) return null;
    delay = date - nowMs;
  }
  if (!Number.isFinite(delay)) return null;
  return Math.max(0, Math.min(maxDelayMs, delay));
}

function makeRetryResult(connector, attempt, now, reasonCode, retryAfterHeader = null) {
  const retryable = attempt < connector.retry.maxAttempts;
  const exponential = Math.min(
    connector.retry.maxDelayMs,
    connector.retry.baseDelayMs * (2 ** Math.min(attempt - 1, 16))
  );
  const headerDelay = retryAfterMs(retryAfterHeader, now.getTime(), connector.retry.maxDelayMs);
  const delayMs = Math.min(connector.retry.maxDelayMs, headerDelay == null ? exponential : Math.max(exponential, headerDelay));
  return Object.freeze({
    status: retryable ? "retry_scheduled" : "retry_exhausted",
    reasonCode,
    attempt,
    retryable,
    delayMs: retryable ? delayMs : null,
    nextAttemptAt: retryable ? new Date(now.getTime() + delayMs).toISOString() : null,
    networkWritesAttempted: false,
    domainMutationPerformed: false
  });
}

async function readBoundedBody(response, maxBytes, signal = null) {
  const contentLength = response.headers?.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maxBytes) {
    throw runtimeError("FHIR Encounter response exceeds the configured byte limit", "RESPONSE_TOO_LARGE");
  }
  if (signal?.aborted) {
    throw runtimeError("Partner worker shutdown interrupted the response body", "PARTNER_WORKER_SHUTDOWN");
  }
  if (!response.body?.getReader) {
    const body = await response.text();
    if (signal?.aborted) {
      throw runtimeError("Partner worker shutdown interrupted the response body", "PARTNER_WORKER_SHUTDOWN");
    }
    if (Buffer.byteLength(body, "utf8") > maxBytes) {
      throw runtimeError("FHIR Encounter response exceeds the configured byte limit", "RESPONSE_TOO_LARGE");
    }
    return body;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  const cancelOnAbort = () => {
    void reader.cancel(signal?.reason).catch(() => {});
  };
  if (signal) {
    if (signal.aborted) {
      await reader.cancel(signal.reason).catch(() => {});
      throw runtimeError("Partner worker shutdown interrupted the response body", "PARTNER_WORKER_SHUTDOWN");
    }
    signal.addEventListener("abort", cancelOnAbort, { once: true });
  }
  try {
    while (true) {
      if (signal?.aborted) {
        throw runtimeError("Partner worker shutdown interrupted the response body", "PARTNER_WORKER_SHUTDOWN");
      }
      const result = await reader.read();
      if (signal?.aborted) {
        throw runtimeError("Partner worker shutdown interrupted the response body", "PARTNER_WORKER_SHUTDOWN");
      }
      const { done, value } = result;
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw runtimeError("FHIR Encounter response exceeds the configured byte limit", "RESPONSE_TOO_LARGE");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    signal?.removeEventListener("abort", cancelOnAbort);
    reader.releaseLock();
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw runtimeError("FHIR Encounter response is not valid UTF-8", "INVALID_RESPONSE_ENCODING");
  }
}

function assertCursor(cursor) {
  if (cursor == null) return null;
  if (!Number.isSafeInteger(cursor.revision) || cursor.revision < 0 ||
      typeof cursor.etag !== "string" || !/^W\/"[A-Za-z0-9.-]{1,64}"$/.test(cursor.etag)) {
    throw runtimeError("Stored connector cursor is invalid", "INVALID_CURSOR_STATE");
  }
  return cursor;
}

function createShadowObservation(connector, cursorKey, resource, candidate, etag, now) {
  const version = resource.meta.versionId;
  const observationId = sha256Canonical({
    connectorId: connector.connectorId,
    sourceReferenceDigest: cursorKey,
    sourceVersionToken: version
  });
  return Object.freeze({
    schemaVersion: "1.0.0",
    observationId,
    idempotencyKey: observationId,
    connectorId: connector.connectorId,
    partnerId: connector.partnerId,
    tenantId: connector.tenantId,
    facilityId: connector.facilityId,
    mode: "shadow",
    protocol: "fhir-r4",
    resourceType: "Encounter",
    sourceReferenceDigest: cursorKey,
    sourceVersionToken: version,
    sourceLastUpdated: resource.meta.lastUpdated,
    etag,
    outcome: candidate.kind === "not_discharge" ? "not_discharge" : "discharge_candidate",
    reasonCode: candidate.kind === "not_discharge" ? candidate.reason : null,
    aggregateId: candidate.kind === "not_discharge" ? null : candidate.aggregateId,
    locationId: candidate.kind === "not_discharge" ? null : candidate.locationId,
    status: candidate.kind === "not_discharge" ? null : candidate.status,
    occurredAt: candidate.kind === "not_discharge" ? null : candidate.occurredAt,
    payloadDigest: sha256Canonical(resource),
    observedAt: now.toISOString(),
    classification: "clinical",
    externalIdentifierStored: false,
    narrativeStored: false,
    automaticWritePerformed: false,
    domainMutationPerformed: false
  });
}

/**
 * Pulls one pre-authorized FHIR R4 Encounter by resource id from the
 * institution-controlled partner registry. It never searches a patient,
 * writes to the partner, emits a domain command or updates a clinical record.
 *
 * Required ports:
 * - transport.request(url, init): mTLS-backed transport, honoring AbortSignal.
 * - cursorStore.read(connectorId, opaqueKey) and compareAndSwap(...).
 * - shadowSink.appendObservation({ observation, idempotencyKey }) -> { stored: true }.
 * - trusted encounter/location crosswalk resolvers.
 */
export async function executeFhirSandboxPull({
  connector: connectorRecord,
  profile,
  trustedResourceId,
  transport,
  cursorStore,
  shadowSink,
  resolveEncounter,
  resolveLocation,
  trustedSourceReferenceDigest = null,
  attempt = 1,
  now = new Date(),
  signal = null
}) {
  const connector = validateSandboxConnector(connectorRecord, profile);
  validateTransport(connector, transport);
  const resourceId = assertTrustedFhirResourceId(trustedResourceId);
  if (typeof cursorStore?.read !== "function" || typeof cursorStore?.compareAndSwap !== "function" ||
      typeof shadowSink?.appendObservation !== "function" ||
      typeof resolveEncounter !== "function" || typeof resolveLocation !== "function") {
    throw runtimeError("Trusted cursor, shadow sink and identity crosswalk ports are required", "MISSING_RUNTIME_PORT");
  }
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > connector.retry.maxAttempts) {
    throw runtimeError("attempt is outside the connector retry policy", "INVALID_ATTEMPT");
  }
  const clock = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(clock.getTime())) throw runtimeError("now must be a valid date", "INVALID_CLOCK");
  if (signal !== null && typeof signal?.addEventListener !== "function") {
    throw runtimeError("signal must be an AbortSignal", "INVALID_ABORT_SIGNAL");
  }
  const shutdownResult = () => Object.freeze({
    status: "retry_scheduled",
    reasonCode: "PARTNER_WORKER_SHUTDOWN",
    attempt,
    retryable: true,
    delayMs: 0,
    nextAttemptAt: clock.toISOString(),
    networkWritesAttempted: false,
    domainMutationPerformed: false
  });
  if (signal?.aborted) return shutdownResult();

  const computedSourceReferenceDigest = sha256Canonical({
    connectorId: connector.connectorId,
    partnerId: connector.partnerId,
    resourceType: "Encounter",
    resourceId
  });
  // Persistent target registries may supply a keyed digest without persisting
  // the partner's external resource identifier in the operational database.
  const sourceReferenceDigest = trustedSourceReferenceDigest ?? computedSourceReferenceDigest;
  if (typeof sourceReferenceDigest !== "string" || !/^[a-f0-9]{64}$/.test(sourceReferenceDigest)) {
    throw runtimeError("Trusted source-reference digest must be a SHA-256 or keyed 256-bit digest", "INVALID_SOURCE_REFERENCE_DIGEST");
  }
  const cursor = assertCursor(await cursorStore.read(connector.connectorId, sourceReferenceDigest));
  if (signal?.aborted) return shutdownResult();
  const requestUrl = new URL("Encounter/" + encodeURIComponent(resourceId), connector.endpointBaseUrl);
  const headers = { accept: "application/fhir+json" };
  if (cursor?.etag) headers["if-none-match"] = cursor.etag;

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(signal?.reason || runtimeError("Partner worker is shutting down", "PARTNER_WORKER_SHUTDOWN"));
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(new Error("Partner request timed out")), connector.timeoutMs);
  try {
    if (signal?.aborted) return shutdownResult();
    let response;
    try {
      response = await transport.request(requestUrl, {
        method: "GET",
        headers,
        redirect: "error",
        cache: "no-store",
        signal: controller.signal
      });
    } catch (error) {
      if (signal?.aborted) return shutdownResult();
      if (error?.code === "MTLS_PEER_VERIFICATION_FAILED" ||
          error?.code === "MTLS_EGRESS_POLICY_REJECTED") {
        return Object.freeze({
          status: "quarantined",
          reasonCode: error.code,
          networkWritesAttempted: false,
          domainMutationPerformed: false
        });
      }
      return makeRetryResult(
        connector,
        attempt,
        clock,
        controller.signal.aborted ? "PARTNER_TIMEOUT" :
          error?.code === "MTLS_DNS_RESOLUTION_FAILED" ? "PARTNER_DNS_RESOLUTION_ERROR" :
            "PARTNER_TRANSPORT_ERROR"
      );
    }

    if (!responsePeerIsVerified(response, connector)) {
      return Object.freeze({
        status: "quarantined",
        reasonCode: "TRANSPORT_PEER_VERIFICATION_FAILED",
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }

    if (response?.status === 304) {
      if (!cursor) {
        return Object.freeze({
          status: "quarantined",
          reasonCode: "NOT_MODIFIED_WITHOUT_BASELINE",
          networkWritesAttempted: false,
          domainMutationPerformed: false
        });
      }
      return Object.freeze({
        status: "not_modified",
        etag: cursor.etag,
        sourceReferenceDigest,
        cursorRevision: cursor.revision,
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }

    if (RETRYABLE_HTTP.has(response?.status)) {
      return makeRetryResult(
        connector,
        attempt,
        clock,
        "PARTNER_HTTP_" + response.status,
        response.headers?.get("retry-after") || null
      );
    }
    if (response?.status === 401 || response?.status === 403) {
      return Object.freeze({
        status: "authorization_blocked",
        reasonCode: "PARTNER_AUTHORIZATION_REJECTED",
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }
    if (response?.status === 404 || response?.status === 410) {
      return Object.freeze({
        status: "source_resource_unavailable",
        reasonCode: "PARTNER_RESOURCE_NOT_FOUND",
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }
    if (response?.status !== 200) {
      return Object.freeze({
        status: "quarantined",
        reasonCode: "UNEXPECTED_PARTNER_HTTP_STATUS",
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }

    const contentType = (response.headers?.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!FHIR_JSON_TYPES.includes(contentType)) {
      return Object.freeze({
        status: "quarantined",
        reasonCode: "UNSUPPORTED_FHIR_CONTENT_TYPE",
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }

    let resource;
    try {
      const body = await readBoundedBody(response, connector.maxResponseBytes, signal);
      resource = JSON.parse(body);
    } catch (error) {
      if (signal?.aborted) return shutdownResult();
      return Object.freeze({
        status: "quarantined",
        reasonCode: error.code || "INVALID_FHIR_RESPONSE",
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }
    if (resource?.resourceType !== "Encounter" || resource.id !== resourceId ||
        typeof resource.meta?.versionId !== "string") {
      return Object.freeze({
        status: "quarantined",
        reasonCode: "FHIR_RESOURCE_IDENTITY_MISMATCH",
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }

    let etag;
    let candidate;
    try {
      etag = parseEtag(response.headers?.get("etag"), resource.meta.versionId);
      candidate = await normalizeFhirR4Encounter(resource, {
        profile,
        resolveEncounter,
        resolveLocation
      });
    } catch (error) {
      return Object.freeze({
        status: "quarantined",
        reasonCode: error.code || "FHIR_PROFILE_OR_CROSSWALK_REJECTED",
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }

    if (signal?.aborted) return shutdownResult();
    const observation = createShadowObservation(connector, sourceReferenceDigest, resource, candidate, etag, clock);
    let shadowResult;
    try {
      shadowResult = await shadowSink.appendObservation({
        observation,
        idempotencyKey: observation.idempotencyKey
      });
    } catch (error) {
      if (error?.code === "SHADOW_OBSERVATION_CONFLICT") {
        return Object.freeze({
          status: "quarantined",
          reasonCode: "SHADOW_OBSERVATION_CONFLICT",
          idempotencyKey: observation.idempotencyKey,
          networkWritesAttempted: false,
          domainMutationPerformed: false
        });
      }
      return Object.freeze({
        status: "shadow_sink_unavailable",
        reasonCode: "SHADOW_EVIDENCE_STORE_UNAVAILABLE",
        idempotencyKey: observation.idempotencyKey,
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }
    if (shadowResult?.stored !== true) {
      return Object.freeze({
        status: "shadow_sink_unavailable",
        reasonCode: "SHADOW_EVIDENCE_NOT_CONFIRMED",
        idempotencyKey: observation.idempotencyKey,
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }

    const nextCursor = {
      revision: (cursor?.revision ?? 0) + 1,
      etag,
      sourceVersionToken: resource.meta.versionId,
      sourceLastUpdated: resource.meta.lastUpdated,
      observationId: observation.observationId,
      updatedAt: clock.toISOString()
    };
    const saved = await cursorStore.compareAndSwap({
      connectorId: connector.connectorId,
      sourceReferenceDigest,
      expectedRevision: cursor?.revision ?? 0,
      nextCursor
    });
    if (saved?.saved !== true) {
      return Object.freeze({
        status: "cursor_conflict",
        reasonCode: "CURSOR_COMPARE_AND_SWAP_CONFLICT",
        idempotencyKey: observation.idempotencyKey,
        shadowObservationPersisted: true,
        networkWritesAttempted: false,
        domainMutationPerformed: false
      });
    }

    return Object.freeze({
      status: candidate.kind === "not_discharge" ? "shadow_non_discharge_recorded" : "shadow_recorded",
      observationId: observation.observationId,
      sourceReferenceDigest,
      sourceVersionToken: resource.meta.versionId,
      cursorRevision: saved.revision ?? nextCursor.revision,
      outcome: observation.outcome,
      networkWritesAttempted: false,
      domainMutationPerformed: false
    });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

export function computeSandboxRetryPlan(connectorRecord, profile, {
  attempt,
  now = new Date(),
  retryAfter = null
}) {
  const connector = validateSandboxConnector(connectorRecord, profile);
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > connector.retry.maxAttempts) {
    throw runtimeError("attempt is outside the connector retry policy", "INVALID_ATTEMPT");
  }
  const clock = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(clock.getTime())) throw runtimeError("now must be a valid date", "INVALID_CLOCK");
  return makeRetryResult(connector, attempt, clock, "PARTNER_RETRY_POLICY", retryAfter);
}
