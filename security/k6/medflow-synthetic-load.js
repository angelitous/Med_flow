import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    bounded_synthetic_burst: {
      executor: "ramping-vus",
      startVUs: 1,
      stages: [
        { duration: "10s", target: 10 },
        { duration: "15s", target: 20 },
        { duration: "10s", target: 20 },
        { duration: "10s", target: 0 }
      ],
      gracefulRampDown: "5s"
    }
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    http_req_duration: ["p(95)<1500", "p(99)<3000"]
  },
  noConnectionReuse: false
};

const base = __ENV.MEDFLOW_BASE_URL || "http://medflow-demo:4173";
const expectedNotFound = http.expectedStatuses(404);

export default function () {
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

  const synthetic = http.get(base + "/api/synthetic-hospital/overview", {
    tags: { probe: "synthetic-api" }
  });
  check(synthetic, {
    "synthetic API remains available and labelled": response =>
      response.status === 200 && response.body.includes("SYNTHETIC_ONLY")
  });

  sleep(0.1);
}
