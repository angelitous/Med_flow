import test from "node:test";
import assert from "node:assert/strict";
import { probeFhirCapability } from "../../src/institutional-bootstrap/fhir-capability-probe.js";

const allowedOrigins = ["https://his.example.test"];
const statement = {
  resourceType: "CapabilityStatement",
  status: "active",
  fhirVersion: "4.0.1",
  software: { name: "Synthetic HIS Test Double" },
  rest: [{
    mode: "server",
    resource: [
      { type: "Patient", interaction: [{ code: "read" }, { code: "search-type" }] },
      { type: "Encounter", interaction: [{ code: "read" }] }
    ]
  }]
};

test("FHIR probe reads only the metadata CapabilityStatement and normalizes capabilities", async () => {
  let request;
  const result = await probeFhirCapability({
    baseUrl: "https://his.example.test/fhir",
    allowedOrigins,
    fetchImpl: async (url, init) => {
      request = { url: String(url), init };
      return new Response(JSON.stringify(statement), {
        status: 200,
        headers: { "content-type": "application/fhir+json" }
      });
    }
  });
  assert.equal(request.url, "https://his.example.test/fhir/metadata");
  assert.equal(request.init.method, "GET");
  assert.equal(request.init.redirect, "error");
  assert.equal("authorization" in request.init.headers, false);
  assert.deepEqual(result.resource_types, ["Encounter", "Patient"]);
  assert.deepEqual(result.resources.find(resource => resource.type === "Patient").interactions, ["read", "search-type"]);
  assert.equal(result.writes_attempted, false);
  assert.equal(result.patient_data_requested, false);
  assert.equal(result.authentication_used, false);
  assert.equal(result.fhir_version, "4.0.1");
});

test("FHIR probe rejects an origin not explicitly allowlisted before network access", async () => {
  let called = false;
  await assert.rejects(
    () => probeFhirCapability({
      baseUrl: "https://unapproved.example.test/fhir",
      allowedOrigins,
      fetchImpl: async () => { called = true; }
    }),
    /not allowlisted/
  );
  assert.equal(called, false);
});

test("FHIR probe rejects non-HTTPS external endpoints and URLs containing credentials", async () => {
  await assert.rejects(
    () => probeFhirCapability({
      baseUrl: "http://his.example.test/fhir",
      allowedOrigins: ["http://his.example.test"],
      fetchImpl: async () => new Response("{}")
    }),
    /requires HTTPS/
  );
  await assert.rejects(
    () => probeFhirCapability({
      baseUrl: "https://user:password@his.example.test/fhir",
      allowedOrigins,
      fetchImpl: async () => new Response("{}")
    }),
    /must not contain credentials/
  );
});

test("FHIR probe rejects non-CapabilityStatement and oversized responses", async () => {
  await assert.rejects(
    () => probeFhirCapability({
      baseUrl: "https://his.example.test/fhir",
      allowedOrigins,
      fetchImpl: async () => new Response(JSON.stringify({ resourceType: "Patient" }), {
        status: 200, headers: { "content-type": "application/fhir+json" }
      })
    }),
    /not a CapabilityStatement/
  );

  const oversized = JSON.stringify(statement) + " ".repeat(5000);
  await assert.rejects(
    () => probeFhirCapability({
      baseUrl: "https://his.example.test/fhir",
      allowedOrigins,
      maxResponseBytes: 1024,
      fetchImpl: async () => new Response(oversized, {
        status: 200, headers: { "content-type": "application/fhir+json" }
      })
    }),
    /exceeds the configured response limit/
  );

  let streamCancelled = false;
  const unboundedStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("x".repeat(2048)));
    },
    cancel() {
      streamCancelled = true;
    }
  });
  await assert.rejects(
    () => probeFhirCapability({
      baseUrl: "https://his.example.test/fhir",
      allowedOrigins,
      maxResponseBytes: 1024,
      fetchImpl: async () => new Response(unboundedStream, {
        status: 200, headers: { "content-type": "application/fhir+json" }
      })
    }),
    /exceeds the configured response limit/
  );
  assert.equal(streamCancelled, true, "oversized FHIR response stream must be cancelled immediately");
});

test("FHIR probe rejects non-success responses and never follows redirects", async () => {
  let redirectMode;
  await assert.rejects(
    () => probeFhirCapability({
      baseUrl: "https://his.example.test/fhir",
      allowedOrigins,
      fetchImpl: async (_url, init) => {
        redirectMode = init.redirect;
        return new Response("", { status: 302, headers: { location: "https://other.example.test/" } });
      }
    }),
    /did not return HTTP 200/
  );
  assert.equal(redirectMode, "error");
});
