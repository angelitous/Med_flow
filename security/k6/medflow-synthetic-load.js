import http from "k6/http";
import { check, sleep } from "k6";
import { Trend } from "k6/metrics";

const journeyDuration = new Trend("synthetic_journey_duration", true);
const admissionDuration = new Trend("synthetic_admission_duration", true);
const encounterReadDuration = new Trend("synthetic_encounter_read_duration", true);
const dischargeDuration = new Trend("synthetic_discharge_duration", true);

export const options = {
  scenarios: {
    bounded_20_vu_10000_journey_run: {
      executor: "shared-iterations",
      vus: 20,
      iterations: 10000,
      maxDuration: "25m",
      gracefulStop: "30s"
    }
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    http_req_duration: ["p(95)<1500", "p(99)<3000"],
    synthetic_journey_duration: ["p(95)<1000"]
  },
  summaryTrendStats: ["avg","min","med","max","p(90)","p(95)","p(99)"],
  noConnectionReuse: false
};

const base = __ENV.MEDFLOW_BASE_URL || "http://medflow-demo:4173";
const expectedNotFound = http.expectedStatuses(404);

export function setup() {
  const headers = { "x-demo-role": "admissions" };
  const hospitalResponse = http.get(base + "/api/synthetic-operations/hospitals", {
    headers, tags: { probe: "synthetic-operations-setup" }
  });
  const hospitalOk = check(hospitalResponse, {
    "persistent synthetic hospitals are available": result =>
      result.status === 200 && result.body.includes("SYNTHETIC_ONLY")
  });
  if (!hospitalOk) throw new Error("Persistent synthetic hospital registry is unavailable to the load test.");
  const hospitals = hospitalResponse.json("data");
  if (!Array.isArray(hospitals) || hospitals.length !== 3) throw new Error("Expected the three-hospital synthetic network.");

  const bedResponse = http.get(base + "/api/synthetic-operations/beds", {
    headers, tags: { probe: "synthetic-operations-capacity-setup" }
  });
  const bedsOk = check(bedResponse, {
    "persistent synthetic bed inventory is available": result =>
      result.status === 200 && result.body.includes("SYNTHETIC_ONLY")
  });
  if (!bedsOk) throw new Error("Persistent synthetic bed inventory is unavailable to the load test.");
  const beds = bedResponse.json("data");
  if (!Array.isArray(beds) || beds.length === 0) throw new Error("The synthetic network has no bed inventory.");

  const hospitalById = new Map(hospitals.map(hospital => [hospital.id, hospital]));
  const availableByService = new Map();
  for (const bed of beds) {
    if (bed.status !== "available") continue;
    const key = bed.hospital_id + "::" + bed.service_id;
    const current = availableByService.get(key) || {
      hospitalId: bed.hospital_id, serviceId: bed.service_id,
      serviceCode: bed.service_code, availableBeds: 0
    };
    current.availableBeds += 1;
    availableByService.set(key, current);
  }
  const candidates = [...availableByService.values()]
    .filter(candidate => candidate.serviceCode !== "ICU")
    .filter(candidate => hospitalById.get(candidate.hospitalId)?.services
      .some(service => service.id === candidate.serviceId))
    .sort((left, right) => right.availableBeds - left.availableBeds
      || left.hospitalId.localeCompare(right.hospitalId)
      || left.serviceId.localeCompare(right.serviceId));
  const selected = candidates[0];
  if (!selected || selected.availableBeds < 50) {
    throw new Error("The 20-VU endurance profile requires a non-ICU synthetic service with at least 50 initially available beds.");
  }
  console.log("k6 selected synthetic service:", JSON.stringify({
    hospitalId: selected.hospitalId, serviceId: selected.serviceId,
    serviceCode: selected.serviceCode, availableBedsAtSetup: selected.availableBeds
  }));
  return selected;
}

export default function (data) {
  const health = http.get(base + "/healthz", { tags: { probe: "health" } });
  check(health, { "health stays available": response => response.status === 200 });

  const blockedCore = http.get(base + "/core/v1/patients", {
    headers: { "x-demo-role": "director" },
    responseCallback: expectedNotFound,
    tags: { probe: "institutional-boundary" }
  });
  check(blockedCore, {
    "institutional API remains blocked in demo": response => response.status === 404
  });

  const network = http.get(base + "/api/synthetic-hospital/overview", {
    tags: { probe: "synthetic-network-api" }
  });
  check(network, {
    "simulation API remains available and labelled": response =>
      response.status === 200 && response.body.includes("SYNTHETIC_ONLY")
  });

  const started = Date.now();
  const key = "k6-create-" + __VU + "-" + __ITER + "-" + started;
  const admissionStarted = Date.now();
  const created = http.post(
    base + "/api/synthetic-operations/journeys",
    JSON.stringify({
      hospitalId: data.hospitalId,
      serviceId: data.serviceId,
      triageAcuity: 3,
      ageYears: 42,
      sexAtRegistration: "UNSPECIFIED",
      idempotencyKey: key,
      observations: [{ metricCode: "heart_rate", value: 82, unitCode: "bpm" }],
      evolutionNote: "Escenario de carga sintético k6; no representa atención real."
    }),
    {
      headers: {
        "content-type": "application/json",
        "x-demo-role": "admissions",
        "x-idempotency-key": key
      },
      tags: { probe: "synthetic-admission-write" }
    }
  );
  admissionDuration.add(Date.now() - admissionStarted);
  const createdOk = check(created, {
    "synthetic admission is transactionally persisted": response =>
      response.status === 201 && response.body.includes("SYNTHETIC_ONLY")
  });
  if (createdOk) {
    const encounterId = created.json("data.encounter.id");
    const detailStarted = Date.now();
    const detail = http.get(base + "/api/synthetic-operations/journeys/" + encounterId, {
      headers: { "x-demo-role": "admissions" },
      tags: { probe: "synthetic-encounter-read" }
    });
    encounterReadDuration.add(Date.now() - detailStarted);
    check(detail, {
      "persisted encounter exposes event history": response =>
        response.status === 200 && response.body.includes("encounter.registered")
    });

    const dischargeStarted = Date.now();
    const discharged = http.post(
      base + "/api/synthetic-operations/journeys/" + encounterId + "/discharge",
      JSON.stringify({
        idempotencyKey: "k6-discharge-" + __VU + "-" + __ITER + "-" + Date.now(),
        dischargeSummary: "Egreso de carga sintética k6."
      }),
      {
        headers: { "content-type": "application/json", "x-demo-role": "admissions" },
        tags: { probe: "synthetic-discharge-write" }
      }
    );
    dischargeDuration.add(Date.now() - dischargeStarted);
    const dischargeOk = check(discharged, {
      "synthetic discharge releases the active bed": response =>
        response.status === 201 && response.body.includes('"status":"discharged"')
    });
    if (dischargeOk) journeyDuration.add(Date.now() - started);
  }

  const overview = http.get(base + "/api/synthetic-operations/overview", {
    headers: { "x-demo-role": "admissions" },
    tags: { probe: "synthetic-persisted-census" }
  });
  check(overview, {
    "persisted census remains reconciled": response =>
      response.status === 200 && response.body.includes('"inventoryBeds":501')
  });

  sleep(0.1);
}
