import http from "k6/http";
import { check, sleep } from "k6";

const TARGET_VIRTUAL_USERS = 10000;
const base = __ENV.MEDFLOW_BASE_URL || "http://medflow-demo:4173";
const headers = { "x-demo-role": "admissions" };

export const options = {
  scenarios: {
    hospital_user_population_10000: {
      executor: "ramping-vus",
      startVUs: 100,
      stages: [
        { duration: "30s", target: 500 },
        { duration: "30s", target: 1000 },
        { duration: "30s", target: 2500 },
        { duration: "30s", target: 5000 },
        { duration: "60s", target: TARGET_VIRTUAL_USERS },
        { duration: "45s", target: TARGET_VIRTUAL_USERS },
        { duration: "20s", target: 0 }
      ],
      gracefulRampDown: "20s"
    }
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    http_req_duration: ["p(95)<1500", "p(99)<3000"]
  },
  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
  noConnectionReuse: false
};

export function setup() {
  const hospitals = http.get(base + "/api/synthetic-operations/hospitals", {
    headers,
    tags: { profile: "user-population-10000", operation: "setup-hospitals" }
  });
  const hospitalsOk = check(hospitals, {
    "synthetic hospital registry is available": response =>
      response.status === 200 &&
      response.body.includes("SYNTHETIC_ONLY")
  });
  if (!hospitalsOk) {
    throw new Error("The 10,000-user profile requires the synthetic hospital registry.");
  }

  const registry = hospitals.json("data");
  if (!Array.isArray(registry) || registry.length !== 3) {
    throw new Error("Expected exactly three hospitals in the synthetic network.");
  }

  const beds = http.get(base + "/api/synthetic-operations/beds", {
    headers,
    tags: { profile: "user-population-10000", operation: "setup-beds" }
  });
  const bedsOk = check(beds, {
    "synthetic bed registry is available": response =>
      response.status === 200 &&
      response.body.includes("SYNTHETIC_ONLY")
  });
  if (!bedsOk) {
    throw new Error("The 10,000-user profile requires the synthetic bed registry.");
  }

  console.log("Synthetic user population target:", TARGET_VIRTUAL_USERS);
  console.log("Load identity: one independent k6 VU per synthetic client; demo role header is not OIDC authentication.");
  return { hospitalCount: registry.length };
}

export default function userSession() {
  // Each VU represents one independent, concurrent synthetic client session.
  // This header is a load-test correlation ID, not an authenticated MEDFLOW user identity.
  const sessionHeaders = {
    ...headers,
    "x-medflow-synthetic-vu": String(__VU)
  };

  const overview = http.get(base + "/api/synthetic-operations/overview", {
    headers: sessionHeaders,
    timeout: "10s",
    tags: { profile: "user-population-10000", operation: "read-census" }
  });
  check(overview, {
    "synthetic census remains readable": response =>
      response.status === 200 &&
      response.body.includes('"inventoryBeds":501')
  });

  // Most clients consult the hospital registry; a smaller share reads bed status.
  if (__VU % 5 !== 0) {
    const hospitals = http.get(base + "/api/synthetic-operations/hospitals", {
      headers: sessionHeaders,
      timeout: "10s",
      tags: { profile: "user-population-10000", operation: "read-hospitals" }
    });
    check(hospitals, {
      "synthetic hospital list remains readable": response =>
        response.status === 200 &&
        response.body.includes("SYNTHETIC_ONLY")
    });
  } else {
    const beds = http.get(base + "/api/synthetic-operations/beds", {
      headers: sessionHeaders,
      timeout: "10s",
      tags: { profile: "user-population-10000", operation: "read-beds" }
    });
    check(beds, {
      "synthetic bed inventory remains readable": response =>
        response.status === 200 &&
        response.body.includes("SYNTHETIC_ONLY")
    });
  }

  // A 20-30 second think time models active sessions without turning every user
  // into a continuous request generator. This profile is read-only and never
  // creates encounters, consumes beds, or mutates inventory.
  sleep(20 + (__VU % 11));
}
