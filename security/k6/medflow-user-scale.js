import http from "k6/http";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";
import { canReadPiset, ROLE_DISTRIBUTION, ROLE_READ_PATHS, expectedRolePopulation, roleForVirtualUser } from "./user-population.js";
import { WORKSPACE_STATUS_BUCKETS, workspaceStatusBucket, workspaceStatusMetricName } from "./workspace-status.js";

const TARGET_VIRTUAL_USERS = 10000;
const base = __ENV.MEDFLOW_BASE_URL || "http://medflow-demo:4173";
const expectedPisetForbidden = http.expectedStatuses(403);
const roleSessionCounters = Object.fromEntries(
  ROLE_DISTRIBUTION.map(item => [item.role, new Counter("synthetic_role_iterations_" + item.role)])
);
const workspaceStatusCounters = Object.fromEntries(
  ROLE_DISTRIBUTION.flatMap(({role}) =>
    WORKSPACE_STATUS_BUCKETS.map(bucket => [
      role + ":" + bucket,
      new Counter(workspaceStatusMetricName(role,bucket))
    ])
  )
);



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
  const baseHeaders = { "x-demo-role": "admissions" };
  const hospitals = http.get(base + "/api/synthetic-operations/hospitals", {
    headers: baseHeaders,
    tags: { profile: "mixed-hospital-user-population-10000", operation: "setup-hospitals" }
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

  const census = http.get(base + "/api/synthetic-operations/overview", {
    headers: baseHeaders,
    tags: { profile: "mixed-hospital-user-population-10000", operation: "setup-active-census" }
  });
  const censusOk = check(census, {
    "active synthetic census and bed assignments reconcile": response => {
      if (response.status !== 200 || !response.body.includes("SYNTHETIC_ONLY")) return false;
      const data = response.json("data");
      return data?.totals?.activeEncounters === 447 &&
        data?.totals?.occupiedBeds === 447 &&
        data?.reconciliation?.activeBedAssignments === 447 &&
        data?.reconciliation?.bedStatusDiscrepancies === 0;
    }
  });
  if (!censusOk) throw new Error("The 10,000-session profile requires the reconciled 447-encounter synthetic census.");

  const censusReferences = new Set();
  let censusCursor = null;
  let censusPageCount = 0;
  let censusHasMore = true;
  while (censusHasMore) {
    const cursorQuery = censusCursor ? "&cursor=" + encodeURIComponent(censusCursor) : "";
    const censusPage = http.get(
      base + "/api/synthetic-operations/patients?limit=50" + cursorQuery,
      {
        headers: baseHeaders,
        tags: {
          profile: "mixed-hospital-user-population-10000",
          operation: "setup-census-page"
        }
      }
    );
    const censusPageOk = check(censusPage, {
      "active patient census page is valid and bounded": response => {
        if (response.status !== 200 || !response.body.includes("SYNTHETIC_ONLY")) return false;
        const items = response.json("data.items");
        const pagination = response.json("data.pagination");
        return Array.isArray(items) && items.length > 0 && items.length <= 50 &&
          pagination?.limit === 50 && typeof pagination.hasMore === "boolean";
      }
    });
    if (!censusPageOk) throw new Error("The active synthetic patient census returned an invalid keyset page.");

    const items = censusPage.json("data.items");
    for (const item of items) {
      if (typeof item.patient_reference !== "string" || !item.encounter_id ||
          censusReferences.has(item.patient_reference)) {
        throw new Error("The active synthetic patient census repeated or omitted a patient reference.");
      }
      censusReferences.add(item.patient_reference);
    }
    const pagination = censusPage.json("data.pagination");
    censusPageCount += 1;
    censusHasMore = pagination.hasMore;
    if (censusHasMore) {
      if (typeof pagination.nextCursor !== "string" || !pagination.nextCursor ||
          pagination.nextCursor === censusCursor) {
        throw new Error("The active synthetic patient census did not advance its continuation cursor.");
      }
      censusCursor = pagination.nextCursor;
    } else if (pagination.nextCursor !== null) {
      throw new Error("The final synthetic patient census page unexpectedly returned a continuation cursor.");
    }
    if (censusPageCount > 10) throw new Error("The active census exceeded the expected ten-page safety bound.");
  }
  if (censusReferences.size !== 447 || censusPageCount !== 9) {
    throw new Error("The complete synthetic patient census did not traverse exactly 447 unique encounters in nine pages.");
  }
  console.log("Verified complete synthetic active census pagination:", censusReferences.size, "unique encounters across", censusPageCount, "pages.");

  const beds = http.get(base + "/api/synthetic-operations/beds", {
    headers: baseHeaders,
    tags: { profile: "mixed-hospital-user-population-10000", operation: "setup-beds" }
  });
  const bedsOk = check(beds, {
    "synthetic bed registry is available": response =>
      response.status === 200 &&
      response.body.includes("SYNTHETIC_ONLY")
  });
  if (!bedsOk) {
    throw new Error("The 10,000-user profile requires the synthetic bed registry.");
  }

  const population = expectedRolePopulation(TARGET_VIRTUAL_USERS);
  console.log("Synthetic concurrent user target:", TARGET_VIRTUAL_USERS);
  console.log("Synthetic-only role workload assumptions (not real hospital staffing):", JSON.stringify(population));
  console.log("One k6 VU represents one distinct concurrent client session; x-demo-role is not OIDC authentication.");
  return { hospitalCount: registry.length, expectedRolePopulation: population };
}

export default function userSession() {
  // A fixed VU-to-role mapping produces a reproducible mixed population.
  // The role header exercises DEMO route behavior, not the institutional identity provider.
  const role = roleForVirtualUser(__VU);
  roleSessionCounters[role].add(1);

  const sessionHeaders = {
    "x-demo-role": role,
    "x-medflow-synthetic-vu": String(__VU)
  };

  const session = http.get(base + "/api/session", {
    headers: sessionHeaders,
    timeout: "10s",
    tags: { profile: "mixed-hospital-user-population-10000", role, operation: "resolve-demo-session" }
  });
  check(session, {
    ["DEMO session resolves the assigned synthetic role (" + role + ")"]: response =>
      response.status === 200 &&
      response.body.includes('"role":"' + role + '"')
  });

  const route = ROLE_READ_PATHS[role];
  const paginated = [
    "/api/synthetic-operations/patients",
    "/api/synthetic-operations/beds",
    "/api/synthetic-operations/tasks"
  ].includes(route);
  // Model the first visible worklist page rather than downloading an entire
  // hospital census/inventory/task queue for every concurrent client.
  const workspaceRoute = paginated ? route + "?limit=50" : route;
  const response = http.get(base + workspaceRoute, {
    headers: sessionHeaders,
    timeout: "10s",
    tags: { profile: "mixed-hospital-user-population-10000", role, operation: "read-role-workspace" }
  });
  workspaceStatusCounters[role + ":" + workspaceStatusBucket(response.status)].add(1);
  const expectedType = route === "/api/piset/overview" ? '"type":"piset-overview"' : "SYNTHETIC_ONLY";
  check(response, {
    ["role-specific read workspace remains available (" + role + ")"]: result => {
      if (result.status !== 200 || !result.body.includes(expectedType)) return false;
      if (!paginated) return true;
      const items = result.json("data.items");
      const pagination = result.json("data.pagination");
      return Array.isArray(items) &&
        items.length <= 50 &&
        pagination !== null &&
        pagination.limit === 50 &&
        typeof pagination.hasMore === "boolean";
    }
  });

  if (!canReadPiset(role)) {
    // A deliberate 403 is a successful security outcome, not an HTTP load failure.
    const denied = http.get(base + "/api/piset/overview", {
      headers: sessionHeaders,
      timeout: "10s",
      responseCallback: expectedPisetForbidden,
      tags: { profile: "mixed-hospital-user-population-10000", role, operation: "verify-piset-role-denial" }
    });
    check(denied, {
      ["PISET blocks roles without DEMO permission (" + role + ")"]: result => result.status === 403
    });
  }

  // Independent client sessions stay active with staggered 20-30 second think time.
  // All requests are read-only: no encounters, bed assignments, transfers or inventory writes.
  sleep(20 + (__VU % 11));
}
