import http from "k6/http";
import { check, sleep } from "k6";

const baseUrl = (__ENV.BASE_URL || "http://127.0.0.1:4173").replace(/\/+$/, "");
const profile = __ENV.PROFILE || "smoke";
const readOnlyEndpoints = [
  "/api/health",
  "/api/overview",
  "/api/patients",
  "/api/tasks",
  "/api/synthetic-hospital/overview",
  "/api/synthetic-hospital/state",
  "/api/synthetic-hospital/campus",
  "/api/synthetic-hospital/scenarios",
  "/api/synthetic-hospital/runs",
  "/api/synthetic-hospital/patients",
  "/api/synthetic-hospital/beds",
  "/api/synthetic-hospital/staff",
  "/api/synthetic-hospital/tasks",
  "/api/synthetic-hospital/events"
];

const profileOptions = {
  smoke: {
    executor: "constant-vus",
    vus: 2,
    duration: "15s"
  },
  load: {
    executor: "ramping-vus",
    startVUs: 2,
    stages: [
      { duration: "30s", target: 10 },
      { duration: "60s", target: 25 },
      { duration: "30s", target: 0 }
    ],
    gracefulRampDown: "10s"
  },
  stress: {
    executor: "ramping-vus",
    startVUs: 5,
    stages: [
      { duration: "30s", target: 25 },
      { duration: "45s", target: 50 },
      { duration: "45s", target: 75 },
      { duration: "30s", target: 0 }
    ],
    gracefulRampDown: "15s"
  },
  saturation: {
    executor: "ramping-vus",
    startVUs: 5,
    stages: [
      { duration: "30s", target: 50 },
      { duration: "30s", target: 100 },
      { duration: "30s", target: 150 },
      { duration: "30s", target: 200 },
      { duration: "30s", target: 0 }
    ],
    gracefulRampDown: "15s"
  },
  soak: {
    executor: "constant-vus",
    vus: 20,
    duration: "10m"
  }
};

if (!Object.hasOwn(profileOptions, profile)) {
  throw new Error("Unknown PROFILE. Use smoke, load, stress, saturation or soak.");
}

const isSaturation = profile === "saturation";
const isSoak = profile === "soak";

export const options = {
  scenarios: {
    synthetic_read_only_workload: {
      ...profileOptions[profile],
      exec: "readOnlyWorkload"
    }
  },
  thresholds: {
    http_req_failed: [isSaturation ? "rate<0.05" : "rate<0.02"],
    http_req_duration: isSaturation
      ? ["p(95)<5000", "p(99)<10000"]
      : isSoak
        ? ["p(95)<2500", "p(99)<5000"]
        : ["p(95)<2000", "p(99)<5000"],
    checks: ["rate>0.98"]
  },
  userAgent: "MEDFLOW-Synthetic-Load-Test/1.0"
};

export function readOnlyWorkload() {
  const requests = readOnlyEndpoints.map((endpoint) => ({
    method: "GET",
    url: baseUrl + endpoint,
    params: {
      timeout: "10s",
      tags: { endpoint }
    }
  }));

  const responses = http.batch(requests);
  responses.forEach((response, index) => {
    const endpoint = readOnlyEndpoints[index];
    const isJson = (response.headers["Content-Type"] || "").includes("application/json");
    check(response, {
      [endpoint + " returns 200"]: (item) => item.status === 200,
      [endpoint + " returns JSON"]: () => isJson,
      [endpoint + " has no server error"]: (item) => item.status < 500
    });
  });

  sleep(0.1);
}

export default function () {
  readOnlyWorkload();
}

export function handleSummary(data) {
  return {
    stdout: JSON.stringify({
      profile,
      baseUrl,
      generatedAt: new Date().toISOString(),
      metrics: data.metrics,
      root_group: data.root_group
    }, null, 2) + "\n"
  };
}
