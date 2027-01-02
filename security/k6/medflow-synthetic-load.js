import http from "k6/http";
import { check, sleep } from "k6";
import { Trend } from "k6/metrics";

const journeyDuration = new Trend("synthetic_journey_duration", true);

export const options = {
  scenarios: {
    bounded_synthetic_burst: {
      executor: "ramping-vus",
      startVUs: 1,
      stages: [
        { duration: "10s", target: 10 },
        { duration: "15s", target: 20 },
        { duration: "20s", target: 40 },
        { duration: "30s", target: 50 },
        { duration: "20s", target: 50 },
        { duration: "15s", target: 0 }
      ],
      gracefulRampDown: "5s"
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
  const response = http.get(base + "/api/synthetic-operations/hospitals", {
    headers: { "x-demo-role": "admissions" },
    tags: { probe: "synthetic-operations-setup" }
  });
  const ok = check(response, {
    "persistent synthetic hospitals are available": result =>
      result.status === 200 && result.body.includes("SYNTHETIC_ONLY")
  });
  if (!ok) throw new Error("Persistent synthetic hospital registry is unavailable to the load test.");
  const payload = response.json("data");
  if (!Array.isArray(payload) || payload.length !== 3 || !payload[0]?.services?.length) {
    throw new Error("Expected three synthetic hospitals with a service model.");
  }
  return { hospitalId: payload[0].id, serviceId: payload[0].services[0].id };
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
  const createdOk = check(created, {
    "synthetic admission is transactionally persisted": response =>
      response.status === 201 && response.body.includes("SYNTHETIC_ONLY")
  });
  if (createdOk) {
    const encounterId = created.json("data.encounter.id");
    const detail = http.get(base + "/api/synthetic-operations/journeys/" + encounterId, {
      headers: { "x-demo-role": "admissions" },
      tags: { probe: "synthetic-encounter-read" }
    });
    check(detail, {
      "persisted encounter exposes event history": response =>
        response.status === 200 && response.body.includes("encounter.registered")
    });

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
