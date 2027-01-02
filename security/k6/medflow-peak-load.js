import runJourney, { setup } from "./medflow-synthetic-load.js";

export { setup };

export const options = {
  scenarios: {
    bounded_peak_50_vu_envelope: {
      executor: "ramping-vus",
      startVUs: 10,
      stages: [
        { duration: "10s", target: 20 },
        { duration: "20s", target: 35 },
        { duration: "25s", target: 50 },
        { duration: "30s", target: 50 },
        { duration: "15s", target: 0 }
      ],
      gracefulRampDown: "30s"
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

export default function peakLoadJourney(data) {
  runJourney(data);
}
