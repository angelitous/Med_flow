import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  executeFhirSandboxPull,
  computeSandboxRetryPlan
} from "../../src/integration/partner-sandbox/runtime.js";
import {
  validateSandboxConnector,
  assertTrustedFhirResourceId
} from "../../src/integration/partner-sandbox/connector-contract.js";

const profile = JSON.parse(await readFile(
  new URL("../../contracts/partners/synthetic-his/v1/partner-profile.json", import.meta.url), "utf8"
));
const connector = JSON.parse(await readFile(
  new URL("../../contracts/partners/sandbox-connector/v1/synthetic-fhir-connector.json", import.meta.url), "utf8"
));
const schema = JSON.parse(await readFile(
  new URL("../../contracts/partners/sandbox-connector/v1/connector.schema.json", import.meta.url), "utf8"
));
const resource = JSON.parse(await readFile(
  new URL("../../simulation/interop/fixtures/fhir-r4-encounter.json", import.meta.url), "utf8"
));
const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
addFormats(ajv);
const validateSchema = ajv.compile(schema);
const AGGREGATE_ID = "33333333-3333-4333-8333-333333333333";
const LOCATION_ID = "44444444-4444-4444-8444-444444444444";
const CLOCK = new Date("2026-12-22T09:00:00.000Z");

function verifiedResponse(body, init = {}) {
  const response = new Response(body, init);
  Object.defineProperty(response, "transportSecurity", {
    value: Object.freeze({
      scheme: "mtls",
      credentialRef: connector.auth.credentialRef,
      peerVerified: true,
      destinationPolicy: "institution-cidr-pinned",
      destinationAddressSetSha256: "c".repeat(64),
      networkPolicySha256: "d".repeat(64),
      destinationAddressSha256: "e".repeat(64),
      serverName: connector.auth.expectedServerName,
      tlsProtocol: "TLSv1.3",
      peerCertificateSha256: "a".repeat(64),
      clientCertificateSha256: "b".repeat(64)
    })
  });
  return response;
}

function ports({ cursor = null, save = true, shadowStored = true } = {}) {
  const calls = { requests: [], observations: [], cursorWrites: [] };
  const state = { cursor };
  return {
    calls,
    state,
    transport: {
      security: {
        scheme: "mtls",
        credentialRef: connector.auth.credentialRef,
        peerVerified: false,
        peerVerification: "per-response",
        destinationPolicy: "institution-cidr-pinned",
        serverName: connector.auth.expectedServerName
      },
      async request(url, init) {
        calls.requests.push({ url: String(url), init });
        return verifiedResponse(JSON.stringify(resource), {
          status: 200,
          headers: {
            "content-type": "application/fhir+json",
            etag: 'W/"opaque-v42-a"'
          }
        });
      }
    },
    cursorStore: {
      async read(connectorId, sourceReferenceDigest) {
        assert.equal(connectorId, connector.connectorId);
        assert.match(sourceReferenceDigest, /^[a-f0-9]{64}$/);
        return state.cursor;
      },
      async compareAndSwap(input) {
        calls.cursorWrites.push(input);
        if (!save) return { saved: false };
        state.cursor = input.nextCursor;
        return { saved: true, revision: input.nextCursor.revision };
      }
    },
    shadowSink: {
      async appendObservation(input) {
        calls.observations.push(input);
        return { stored: shadowStored, duplicate: false };
      }
    },
    resolveEncounter: async input => {
      assert.equal(input.partnerId, profile.partnerId);
      assert.equal(input.resourceId, resource.id);
      assert.equal(input.subjectReference, "Patient/pat-synth-0042");
      return { aggregateId: AGGREGATE_ID };
    },
    resolveLocation: async input => {
      assert.equal(input.partnerId, profile.partnerId);
      assert.equal(input.locationReference, "Location/ward-bed-12");
      return { locationId: LOCATION_ID };
    }
  };
}

test("sandbox connector JSON Schema and semantic profile checks pass", () => {
  assert.equal(validateSchema(connector), true, JSON.stringify(validateSchema.errors));
  assert.equal(validateSandboxConnector(connector, profile).endpointBaseUrl, "https://his.example.test/fhir/");
});

test("sandbox connector rejects production, search, write, inline-secret and unapproved endpoints", () => {
  assert.throws(() => validateSandboxConnector({ ...connector, environment: "production" }, profile), /synthetic FHIR R4 profile/);
  assert.throws(() => validateSandboxConnector({
    ...connector,
    permissions: { ...connector.permissions, encounterSearch: true }
  }, profile), /only Encounter read/);
  assert.throws(() => validateSandboxConnector({
    ...connector,
    permissions: { ...connector.permissions, create: true }
  }, profile), /only Encounter read/);
  assert.throws(() => validateSandboxConnector({
    ...connector,
    auth: { ...connector.auth, clientSecret: "never-embed-this" }
  }, profile), /secret references/);
  assert.throws(() => validateSandboxConnector({
    ...connector,
    endpointBaseUrl: "https://unapproved.example.test/fhir"
  }, profile), /not allowlisted/);
  assert.throws(() => validateSandboxConnector({
    ...connector,
    endpointBaseUrl: "http://his.example.test/fhir"
  }, profile), /require HTTPS/);
  assert.throws(() => validateSandboxConnector({
    ...connector,
    endpointBaseUrl: "https://his.example.test/fhir/../admin"
  }, profile), /path traversal/);
  assert.throws(() => validateSandboxConnector({
    ...connector,
    endpointBaseUrl: "https://192.0.2.10/fhir",
    allowedOrigins: ["https://192.0.2.10"],
    auth: { ...connector.auth, expectedServerName: "192.0.2.10" }
  }, profile), /DNS hostname/);
  assert.throws(() => assertTrustedFhirResourceId(".."), /trusted, bounded/);
  assert.throws(() => assertTrustedFhirResourceId("../Patient/1"), /trusted, bounded/);
});

test("runtime fails closed when the institutional transport cannot attest mTLS peer identity", async () => {
  const p = ports();
  p.transport.security.peerVerification = "unverified";
  await assert.rejects(
    () => executeFhirSandboxPull({
      connector, profile, trustedResourceId: resource.id, ...p, now: CLOCK
    }),
    error => error.code === "TRANSPORT_TRUST_NOT_ESTABLISHED"
  );
  assert.equal(p.calls.requests.length, 0);
});

test("runtime performs one read-only FHIR GET and records only a redacted shadow observation", async () => {
  const p = ports();
  const trustedDigest = "a".repeat(64);
  const result = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id,
    trustedSourceReferenceDigest: trustedDigest, ...p, now: CLOCK
  });
  assert.equal(result.status, "shadow_recorded");
  assert.equal(result.outcome, "discharge_candidate");
  assert.equal(result.domainMutationPerformed, false);
  assert.equal(result.networkWritesAttempted, false);
  assert.equal(p.calls.requests.length, 1);
  assert.equal(p.calls.requests[0].url, "https://his.example.test/fhir/Encounter/enc-synth-0042");
  assert.equal(p.calls.requests[0].init.method, "GET");
  assert.equal(p.calls.requests[0].init.redirect, "error");
  assert.equal(p.calls.requests[0].init.headers.accept, "application/fhir+json");
  assert.equal("authorization" in p.calls.requests[0].init.headers, false);
  assert.equal(p.calls.observations.length, 1);
  assert.equal(p.calls.observations[0].observation.sourceReferenceDigest, trustedDigest);
  const stored = JSON.stringify(p.calls.observations[0]);
  for (const externalValue of ["enc-synth-0042", "pat-synth-0042", "Paciente", "Patient/"]) {
    assert.equal(stored.includes(externalValue), false);
  }
  assert.equal(p.calls.observations[0].observation.aggregateId, AGGREGATE_ID);
  assert.equal(p.calls.observations[0].observation.locationId, LOCATION_ID);
  assert.equal(p.calls.observations[0].observation.externalIdentifierStored, false);
  assert.equal(p.calls.observations[0].observation.narrativeStored, false);
  assert.equal(p.calls.observations[0].observation.automaticWritePerformed, false);
  assert.equal(p.calls.cursorWrites.length, 1);
  assert.equal(p.state.cursor.etag, 'W/"opaque-v42-a"');
  assert.equal(p.state.cursor.sourceVersionToken, "opaque-v42-a");
});

test("runtime sends If-None-Match and returns 304 without writing a duplicate observation", async () => {
  const p = ports({ cursor: {
    revision: 3,
    etag: 'W/"opaque-v42-a"',
    sourceVersionToken: "opaque-v42-a"
  } });
  p.transport.request = async (_url, init) => {
    p.calls.requests.push({ init });
    return verifiedResponse(null, { status: 304 });
  };
  const result = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...p, now: CLOCK
  });
  assert.equal(result.status, "not_modified");
  assert.equal(p.calls.requests[0].init.headers["if-none-match"], 'W/"opaque-v42-a"');
  assert.equal(p.calls.observations.length, 0);
  assert.equal(p.calls.cursorWrites.length, 0);
});

test("runtime quarantines 304 without a baseline, mismatched ETag and mismatched resource identity", async () => {
  const noBaseline = ports();
  noBaseline.transport.request = async () => verifiedResponse(null, { status: 304 });
  assert.equal((await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...noBaseline, now: CLOCK
  })).reasonCode, "NOT_MODIFIED_WITHOUT_BASELINE");

  const badEtag = ports();
  badEtag.transport.request = async () => verifiedResponse(JSON.stringify(resource), {
    status: 200,
    headers: { "content-type": "application/fhir+json", etag: 'W/"wrong-version"' }
  });
  assert.equal((await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...badEtag, now: CLOCK
  })).reasonCode, "FHIR_ETAG_VERSION_MISMATCH");
  assert.equal(badEtag.calls.cursorWrites.length, 0);

  const badIdentity = ports();
  badIdentity.transport.request = async () => verifiedResponse(JSON.stringify({
    ...resource, id: "another-encounter"
  }), { status: 200, headers: { "content-type": "application/fhir+json" } });
  assert.equal((await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...badIdentity, now: CLOCK
  })).reasonCode, "FHIR_RESOURCE_IDENTITY_MISMATCH");
});

test("runtime bounds response bytes and rejects non-FHIR content types", async () => {
  const oversized = ports();
  oversized.transport.request = async () => verifiedResponse(JSON.stringify(resource) + " ".repeat(5000), {
    status: 200,
    headers: { "content-type": "application/fhir+json" }
  });
  const smallConnector = { ...connector, maxResponseBytes: 1024 };
  const tooLarge = await executeFhirSandboxPull({
    connector: smallConnector, profile, trustedResourceId: resource.id, ...oversized, now: CLOCK
  });
  assert.equal(tooLarge.reasonCode, "RESPONSE_TOO_LARGE");
  assert.equal(oversized.calls.cursorWrites.length, 0);

  const wrongType = ports();
  wrongType.transport.request = async () => verifiedResponse(JSON.stringify(resource), {
    status: 200, headers: { "content-type": "text/html" }
  });
  const invalidType = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...wrongType, now: CLOCK
  });
  assert.equal(invalidType.reasonCode, "UNSUPPORTED_FHIR_CONTENT_TYPE");
});

test("transient partner failures receive bounded exponential retry plans; auth failures do not retry", async () => {
  const transient = ports();
  transient.transport.request = async () => verifiedResponse("", {
    status: 503,
    headers: { "retry-after": "5" }
  });
  const retry = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...transient, now: CLOCK
  });
  assert.equal(retry.status, "retry_scheduled");
  assert.equal(retry.reasonCode, "PARTNER_HTTP_503");
  assert.equal(retry.delayMs, 5000);
  assert.equal(retry.nextAttemptAt, "2026-12-22T09:00:05.000Z");

  const auth = ports();
  auth.transport.request = async () => verifiedResponse("", { status: 401 });
  const denied = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...auth, now: CLOCK
  });
  assert.equal(denied.status, "authorization_blocked");
  assert.equal(denied.reasonCode, "PARTNER_AUTHORIZATION_REJECTED");
});

test("shadow evidence must persist before the cursor can advance", async () => {
  const sinkFailure = ports({ shadowStored: false });
  const noPersist = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...sinkFailure, now: CLOCK
  });
  assert.equal(noPersist.status, "shadow_sink_unavailable");
  assert.equal(sinkFailure.calls.cursorWrites.length, 0);

  const cursorConflict = ports({ save: false });
  const conflict = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...cursorConflict, now: CLOCK
  });
  assert.equal(conflict.status, "cursor_conflict");
  assert.equal(conflict.shadowObservationPersisted, true);
  assert.equal(cursorConflict.calls.observations.length, 1);
  assert.equal(cursorConflict.calls.cursorWrites.length, 1);
});

test("runtime records non-discharge state without converting it into a discharge candidate", async () => {
  const p = ports();
  const unfinished = { ...resource, status: "in-progress" };
  p.transport.request = async () => verifiedResponse(JSON.stringify(unfinished), {
    status: 200,
    headers: { "content-type": "application/fhir+json", etag: 'W/"opaque-v42-a"' }
  });
  const result = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...p, now: CLOCK
  });
  assert.equal(result.status, "shadow_non_discharge_recorded");
  assert.equal(result.outcome, "not_discharge");
  assert.equal(p.calls.observations[0].observation.aggregateId, null);
  assert.equal(p.calls.cursorWrites.length, 1);
});

test("retry policy caps attempts and delay, including Retry-After headers", () => {
  const first = computeSandboxRetryPlan(connector, profile, {
    attempt: 1, now: CLOCK, retryAfter: "120"
  });
  assert.equal(first.delayMs, 60000);
  const exhausted = computeSandboxRetryPlan(connector, profile, {
    attempt: 5, now: CLOCK
  });
  assert.equal(exhausted.status, "retry_exhausted");
  assert.equal(exhausted.retryable, false);
  assert.throws(() => computeSandboxRetryPlan(connector, profile, {
    attempt: 6, now: CLOCK
  }), /outside the connector retry policy/);
});


test("runtime releases an aborted worker request for immediate scheduler recovery without writing evidence", async () => {
  const p = ports();
  const controller = new AbortController();
  p.transport.request = async (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => {
      const error = new Error("synthetic request aborted by worker shutdown");
      error.code = "MTLS_REQUEST_ABORTED";
      reject(error);
    }, { once: true });
  });
  const pending = executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...p,
    now: CLOCK, signal: controller.signal
  });
  setTimeout(() => controller.abort(new Error("worker stopping")), 10);
  const result = await pending;
  assert.equal(result.status, "retry_scheduled");
  assert.equal(result.reasonCode, "PARTNER_WORKER_SHUTDOWN");
  assert.equal(result.delayMs, 0);
  assert.equal(p.calls.observations.length, 0);
  assert.equal(p.calls.cursorWrites.length, 0);
});

test("runtime cancels an in-progress FHIR response stream when the worker shuts down", async () => {
  const p = ports();
  const controller = new AbortController();
  let streamCancelled = false;
  let notifyReadPending;
  const readPending = new Promise(resolve => { notifyReadPending = resolve; });
  p.transport.request = async () => {
    const body = new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode("{"));
      },
      pull() {
        notifyReadPending();
        return new Promise(() => {});
      },
      cancel() {
        streamCancelled = true;
      }
    });
    return verifiedResponse(body, {
      status: 200,
      headers: { "content-type": "application/fhir+json" }
    });
  };
  const pending = executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...p,
    now: CLOCK, signal: controller.signal
  });
  await readPending;
  controller.abort(new Error("worker shutdown while reading FHIR response"));
  const result = await pending;
  assert.equal(result.status, "retry_scheduled");
  assert.equal(result.reasonCode, "PARTNER_WORKER_SHUTDOWN");
  assert.equal(result.delayMs, 0);
  assert.equal(streamCancelled, true);
  assert.equal(p.calls.observations.length, 0);
  assert.equal(p.calls.cursorWrites.length, 0);
});

test("runtime quarantines a response that lacks evidence from the actual TLS socket", async () => {
  const p = ports();
  p.transport.request = async () => new Response(JSON.stringify(resource), {
    status: 200,
    headers: { "content-type": "application/fhir+json", etag: 'W/"opaque-v42-a"' }
  });
  const result = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...p, now: CLOCK
  });
  assert.equal(result.status, "quarantined");
  assert.equal(result.reasonCode, "TRANSPORT_PEER_VERIFICATION_FAILED");
  assert.equal(p.calls.observations.length, 0);
  assert.equal(p.calls.cursorWrites.length, 0);
});


test("runtime quarantines institutional egress policy violations instead of retrying them", async () => {
  const p = ports();
  p.transport.request = async () => {
    const error = new Error("destination address denied");
    error.code = "MTLS_EGRESS_POLICY_REJECTED";
    throw error;
  };
  const result = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...p, now: CLOCK
  });
  assert.equal(result.status, "quarantined");
  assert.equal(result.reasonCode, "MTLS_EGRESS_POLICY_REJECTED");
  assert.equal(p.calls.observations.length, 0);
  assert.equal(p.calls.cursorWrites.length, 0);
});

test("runtime retries transient DNS resolution failures without accepting a response", async () => {
  const p = ports();
  p.transport.request = async () => {
    const error = new Error("DNS resolver temporarily unavailable");
    error.code = "MTLS_DNS_RESOLUTION_FAILED";
    throw error;
  };
  const result = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...p, now: CLOCK
  });
  assert.equal(result.status, "retry_scheduled");
  assert.equal(result.reasonCode, "PARTNER_DNS_RESOLUTION_ERROR");
  assert.equal(p.calls.observations.length, 0);
  assert.equal(p.calls.cursorWrites.length, 0);
});

test("runtime quarantines TLS certificate and hostname validation failures instead of retrying them", async () => {
  const p = ports();
  p.transport.request = async () => {
    const error = new Error("private certificate details must not escape");
    error.code = "MTLS_PEER_VERIFICATION_FAILED";
    throw error;
  };
  const result = await executeFhirSandboxPull({
    connector, profile, trustedResourceId: resource.id, ...p, now: CLOCK
  });
  assert.equal(result.status, "quarantined");
  assert.equal(result.reasonCode, "MTLS_PEER_VERIFICATION_FAILED");
  assert.equal(p.calls.observations.length, 0);
  assert.equal(p.calls.cursorWrites.length, 0);
});
