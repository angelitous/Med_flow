import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";

const origin = (process.env.MEDFLOW_DEMO_ORIGIN || "http://127.0.0.1:4173").replace(/\/+$/, "");
const args = process.argv.slice(2);
const exercise = args.includes("--exercise");
const verifyArg = args.find((arg) => arg.startsWith("--verify-encounter="));
const verifyEncounterId = verifyArg ? verifyArg.slice("--verify-encounter=".length) : null;
const resultArg = args.find((arg) => arg.startsWith("--result-path="));
const resultPath = resultArg ? resolve(resultArg.slice("--result-path=".length)) : null;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, options = {}) {
  const { timeoutMs = 10000, ...fetchOptions } = options;
  const response = await fetch(origin + path, {
    ...fetchOptions,
    headers: {
      accept: "application/json",
      "x-demo-role": "director",
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("Expected JSON from " + path + ", received HTTP " + response.status);
    }
  }
  if (!response.ok) {
    throw new Error(path + ": " + (payload?.error?.message || ("HTTP " + response.status)));
  }
  return payload;
}

async function page(path) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(10000) });
  assert(response.ok, "Presentation page " + path + " returned HTTP " + response.status);
  const html = await response.text();
  assert(html.includes("MEDFLOW"), "Presentation page " + path + " does not contain the MEDFLOW shell");
}

async function smoke() {
  const health = await request("/healthz");
  assert(health?.status === "ok", "/healthz did not report status=ok");

  const apiHealth = await request("/api/health");
  const apiHealthData = apiHealth?.data || apiHealth;
  assert(apiHealthData?.status === "ok", "/api/health did not report status=ok");
  assert(apiHealthData?.syntheticOperationsPersistence === "dedicated-postgresql-schema",
    "The synthetic operations PostgreSQL persistence is not configured");

  const [overviewResponse, hospitalsResponse, workforceResponse] = await Promise.all([
    request("/api/synthetic-operations/overview"),
    request("/api/synthetic-operations/hospitals"),
    request("/api/synthetic-operations/workforce")
  ]);
  const overview = overviewResponse?.data;
  const hospitals = hospitalsResponse?.data;
  assert(overviewResponse?.environment === "SYNTHETIC_ONLY", "Synthetic operations did not identify its environment");
  assert(overview?.persistence === "postgresql-dedicated-synthetic-schema", "Synthetic operations is not PostgreSQL-backed");
  assert(overview?.clinicalCoreWriteback === false, "Synthetic operations must not write to the clinical Core");
  assert(overview?.reconciliation?.bedStatusDiscrepancies === 0, "Synthetic bed reconciliation is inconsistent");
  assert(Array.isArray(hospitals) && hospitals.length >= 3, "The synthetic hospital network must expose at least three modeled hospitals");
  assert(hospitals.every((hospital) => Array.isArray(hospital.services) && hospital.services.length > 0),
    "A modeled hospital has no service catalogue");
  assert(workforceResponse?.environment === "SYNTHETIC_ONLY" && workforceResponse?.data,
    "The synthetic Workforce projection is unavailable");

  await request("/api/demo/manifest");
  await request("/api/synthetic-hospital/overview");
  const scenarios = await request("/api/synthetic-hospital/scenarios");
  assert(scenarios?.data || Array.isArray(scenarios), "The campus scenario catalogue is unavailable");

  await Promise.all([
    page("/"),
    page("/synthetic-operations.html"),
    page("/synthetic-hospital.html")
  ]);

  return { hospitals: hospitals.length, inventoryBeds: overview.totals.inventoryBeds };
}

async function createAndCompleteJourney(hospitals) {
  const source = hospitals[0];
  const destination = hospitals.find((hospital) => hospital.id !== source.id);
  assert(destination, "At least two hospitals are required to demonstrate a transfer");
  const sourceService = source.services[0];
  const destinationService = destination.services[0];

  const createdResponse = await request("/api/synthetic-operations/journeys", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      hospitalId: source.id,
      serviceId: sourceService.id,
      triageAcuity: 3,
      ageYears: 42,
      sexAtRegistration: "F",
      observations: [
        { metricCode: "heart_rate", value: 82, unitCode: "bpm" },
        { metricCode: "oxygen_saturation", value: 97, unitCode: "%" }
      ],
      evolutionNote: "Synthetic E2E journey; no real patient data.",
      consultationSpecialty: "MEDICINA_INTERNA",
      idempotencyKey: "demo-e2e-create-" + randomUUID()
    })
  });
  const created = createdResponse?.data;
  assert(created?.encounter?.id && created?.patient?.reference, "Synthetic encounter creation failed");
  const encounterId = created.encounter.id;

  const initialDetail = await request("/api/synthetic-operations/journeys/" + encounterId);
  const initialEvents = new Set((initialDetail?.data?.events || []).map((event) => event.event_type));
  for (const required of [
    "patient.registered",
    "encounter.registered",
    "encounter.triaged",
    "encounter.service_assigned",
    "encounter.bed_assigned",
    "observation.recorded",
    "evolution.recorded",
    "consultation.requested",
    "review.simulated_deferred",
    "encounter.reviewed"
  ]) {
    assert(initialEvents.has(required), "Missing lifecycle event: " + required);
  }

  const transferResponse = await request("/api/synthetic-operations/journeys/" + encounterId + "/transfer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      destinationHospitalId: destination.id,
      destinationServiceId: destination.services[0].id,
      idempotencyKey: "demo-e2e-transfer-" + randomUUID()
    })
  });
  const transfer = transferResponse?.data;
  assert(transfer?.destinationHospitalId === destination.id && transfer?.destinationBed?.code,
    "Synthetic inter-hospital transfer failed");

  const dischargeResponse = await request("/api/synthetic-operations/journeys/" + encounterId + "/discharge", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      idempotencyKey: "demo-e2e-discharge-" + randomUUID(),
      dischargeSummary: "Synthetic E2E discharge; no clinical attestation."
    })
  });
  assert(dischargeResponse?.data?.status === "discharged", "Synthetic discharge failed");

  const finalDetail = await request("/api/synthetic-operations/journeys/" + encounterId);
  assert(finalDetail?.data?.encounter?.status === "discharged", "The final encounter state is not discharged");
  const finalEvents = new Set((finalDetail?.data?.events || []).map((event) => event.event_type));
  assert(finalEvents.has("encounter.transferred"), "Transfer event was not persisted");
  assert(finalEvents.has("encounter.discharged"), "Discharge event was not persisted");

  const [bedsResponse, overviewResponse, journeysResponse] = await Promise.all([
    request("/api/synthetic-operations/beds"),
    request("/api/synthetic-operations/overview"),
    request("/api/synthetic-operations/journeys")
  ]);
  const releasedBed = (bedsResponse?.data || []).find((bed) =>
    bed.bed_code === transfer.destinationBed.code && bed.hospital_id === destination.id
  );
  assert(releasedBed?.status === "available", "The destination bed was not released after discharge");
  assert(overviewResponse?.data?.reconciliation?.bedStatusDiscrepancies === 0,
    "Bed inventory reconciliation failed after the workflow");
  assert((journeysResponse?.data || []).some((journey) => journey.encounter_id === encounterId),
    "The discharged encounter is missing from the persisted journey list");

  return {
    encounterId,
    patientReference: created.patient.reference,
    sourceHospital: source.shortName,
    destinationHospital: destination.shortName,
    destinationBedCode: transfer.destinationBed.code,
    persistedEvents: finalDetail.data.events.length,
    finalStatus: finalDetail.data.encounter.status
  };
}

async function verifyPersistedEncounter(encounterId) {
  assert(/^[0-9a-f-]{36}$/i.test(encounterId), "Invalid encounter UUID supplied for persistence verification");
  const [detailResponse, journeysResponse, overviewResponse] = await Promise.all([
    request("/api/synthetic-operations/journeys/" + encounterId),
    request("/api/synthetic-operations/journeys"),
    request("/api/synthetic-operations/overview")
  ]);
  const detail = detailResponse?.data;
  assert(detail?.encounter?.status === "discharged", "Encounter did not survive application restart in discharged state");
  assert((detail.events || []).some((event) => event.event_type === "encounter.transferred"),
    "Persisted transfer event is missing after application restart");
  assert((detail.events || []).some((event) => event.event_type === "encounter.discharged"),
    "Persisted discharge event is missing after application restart");
  assert((journeysResponse?.data || []).some((journey) => journey.encounter_id === encounterId),
    "Persisted encounter is not present in the journey census after restart");
  assert(overviewResponse?.data?.reconciliation?.bedStatusDiscrepancies === 0,
    "Bed reconciliation failed after application restart");
  return { encounterId, finalStatus: detail.encounter.status, persistedEvents: detail.events.length };
}

async function main() {
  let healthy = false;
  let lastHealthError = "no response";
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const health = await request("/healthz", { timeoutMs: 1000 });
      if (health?.status === "ok") { healthy = true; break; }
      lastHealthError = "health endpoint returned an unexpected payload";
    } catch (error) {
      lastHealthError = error.message;
    }
    await delay(500);
  }
  assert(healthy, "MEDFLOW did not become healthy within 45 seconds. Last error: " + lastHealthError);
  const system = await smoke();
  let journey = null;
  let persistence = null;
  if (verifyEncounterId) {
    persistence = await verifyPersistedEncounter(verifyEncounterId);
  } else if (exercise) {
    const hospitalsResponse = await request("/api/synthetic-operations/hospitals");
    journey = await createAndCompleteJourney(hospitalsResponse.data);
  }
  const result = {
    status: "passed",
    environment: "SYNTHETIC_ONLY",
    checks: ["health", "presentation-pages", "synthetic-postgresql", "hospital-network", "workforce-projection", "campus-scenarios"],
    system,
    journey,
    persistence
  };
  if (resultPath) await writeFile(resultPath, JSON.stringify(result, null, 2) + "\n", { mode: 0o600 });
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

main().catch((error) => {
  process.stderr.write("MEDFLOW DEMO CHECK FAILED: " + error.message + "\n");
  process.exitCode = 1;
});
