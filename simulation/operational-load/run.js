import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import os from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { createSyntheticHospitalNetworkService } from "../../src/synthetic-hospital/network-service.js";
import { assertBedPatientConservation } from "../../src/synthetic-hospital/invariants.js";
import { NETWORK_SCENARIOS } from "../../src/synthetic-hospital/network-catalog.js";

const PREFIX = "/api/synthetic-hospital/network";
const SEED = 20261223;

function positiveInteger(name, fallback, maximum) {
  const raw = process.env[name];
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(name + " must be an integer from 1 to " + maximum + ".");
  }
  return value;
}

const laneCount = positiveInteger("MEDFLOW_LOAD_LANES", 30, 120);
const durationSeconds = positiveInteger("MEDFLOW_LOAD_DURATION_SECONDS", 90, 900);
const intervalMs = positiveInteger("MEDFLOW_LOAD_INTERVAL_MS", 1000, 60000);
const requestTimeoutMs = positiveInteger("MEDFLOW_LOAD_REQUEST_TIMEOUT_MS", 10000, 120000);
const minimumCompletionRatio = 0.7;
const p95BudgetMs = 3000;
const p99BudgetMs = 10000;
const durationMs = durationSeconds * 1000;
const targetCyclesPerLane = Math.ceil(durationMs / intervalMs);
const targetFlowCycles = laneCount * targetCyclesPerLane;
const getRequestsPerFlow = 6;
const targetPostRuns = laneCount * Math.floor(targetCyclesPerLane / 30);
const targetGetRequests = targetFlowCycles * getRequestsPerFlow;
const targetOperationalRequests = targetGetRequests + targetPostRuns;

function percentile(values, proportion) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(proportion * sorted.length) - 1);
  return Number(sorted[index].toFixed(3));
}

function numericMs(value) {
  return Number.isFinite(value) ? Number((value / 1e6).toFixed(3)) : null;
}

function sleep(ms) {
  return new Promise(resolveSleep => setTimeout(resolveSleep, ms));
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 32768) {
      throw Object.assign(new Error("Payload too large"), { status: 413, code: "PAYLOAD_TOO_LARGE" });
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Invalid JSON"), { status: 400, code: "INVALID_JSON" });
  }
}

function writeJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body)
  });
  response.end(body);
}

const service = createSyntheticHospitalNetworkService({ seed: SEED });
const hospitals = service.getHospitals();
if (hospitals.length !== 3) throw new Error("Expected exactly three synthetic hospital profiles.");
const hospitalIds = hospitals.map(item => item.id);
const candidateScenarioIds = NETWORK_SCENARIOS
  .filter(item => item.id !== "baseline")
  .map(item => item.id);
if (candidateScenarioIds.length !== 5 || !candidateScenarioIds.includes("compound-saturation")) {
  throw new Error("The paired workload requires baseline plus five registered stress scenarios.");
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://127.0.0.1");
    const body = request.method === "POST" ? await readJsonBody(request) : undefined;
    const result = service.handle(request.method, url.pathname, body);
    if (!result) {
      writeJson(response, 404, { error: { code: "NOT_FOUND", message: "Unknown synthetic network route." } });
      return;
    }
    writeJson(response, result.status, result.body);
  } catch (error) {
    writeJson(response, error.status || 500, {
      error: { code: error.code || "INTERNAL_ERROR", message: error.message || "Internal error." }
    });
  }
});

await new Promise((resolveListen, rejectListen) => {
  server.once("error", rejectListen);
  server.listen(0, "127.0.0.1", resolveListen);
});
const address = server.address();
const baseUrl = "http://127.0.0.1:" + address.port;

const loadStats = {
  totalRequests: 0,
  getRequests: 0,
  postRequests: 0,
  responseBytes: 0,
  statusCounts: {},
  latenciesMs: [],
  failures: []
};
const compareStats = { latencyMs: null, responseBytes: 0, status: null, error: null };

async function request(method, path, body, trackLoad = true) {
  const started = performance.now();
  if (trackLoad) {
    loadStats.totalRequests += 1;
    if (method === "GET") loadStats.getRequests += 1;
    if (method === "POST") loadStats.postRequests += 1;
  }
  try {
    const response = await fetch(baseUrl + path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(requestTimeoutMs)
    });
    const raw = await response.arrayBuffer();
    const elapsed = performance.now() - started;
    let payload;
    try {
      payload = JSON.parse(Buffer.from(raw).toString("utf8"));
    } catch {
      payload = null;
    }
    const ok = response.ok && payload && payload.environment === "SYNTHETIC_ONLY";
    if (trackLoad) {
      loadStats.latenciesMs.push(elapsed);
      loadStats.responseBytes += raw.byteLength;
      const statusKey = String(response.status);
      loadStats.statusCounts[statusKey] = (loadStats.statusCounts[statusKey] || 0) + 1;
      if (!ok) {
        loadStats.failures.push({
          method,
          path,
          status: response.status,
          code: payload && payload.error ? payload.error.code : "INVALID_RESPONSE_ENVELOPE"
        });
      }
    } else {
      compareStats.latencyMs = elapsed;
      compareStats.responseBytes = raw.byteLength;
      compareStats.status = response.status;
      if (!ok) compareStats.error = payload && payload.error ? payload.error : "INVALID_RESPONSE";
    }
    return { ok: Boolean(ok), status: response.status, payload };
  } catch (error) {
    const elapsed = performance.now() - started;
    if (trackLoad) {
      loadStats.latenciesMs.push(elapsed);
      loadStats.failures.push({ method, path, error: error.name + ": " + error.message });
    } else {
      compareStats.latencyMs = elapsed;
      compareStats.error = error.name + ": " + error.message;
    }
    return { ok: false, status: null, payload: null };
  }
}

let comparisonCorrect = false;
let comparisonSummary = null;
try {
  const comparison = await request("POST", PREFIX + "/compare", {
    baselineScenarioId: "baseline",
    scenarioIds: candidateScenarioIds,
    seed: SEED,
    replications: 30,
    horizonHours: 24
  }, false);
  const data = comparison.payload && comparison.payload.data;
  comparisonCorrect = comparison.ok &&
    comparison.status === 200 &&
    data &&
    data.method === "COMMON_RANDOM_NUMBERS" &&
    data.replications === 30 &&
    data.horizonHours === 24 &&
    data.hospitals.length === 3 &&
    data.hospitals.every(item =>
      item.candidates.length === 5 &&
      candidateScenarioIds.every(id => item.candidates.some(candidate => candidate.scenarioId === id))
    );
  comparisonSummary = data ? {
    method: data.method,
    seed: data.seed,
    replications: data.replications,
    horizonHours: data.horizonHours,
    scenarios: [data.baselineScenarioId, ...data.scenarioIds],
    hospitals: data.hospitals.map(item => ({
      hospitalId: item.hospitalId,
      baseline: item.baseline.metrics,
      candidates: item.candidates.map(candidate => ({
        scenarioId: candidate.scenarioId,
        metrics: candidate.metrics,
        pairedMeanDifferences: candidate.pairedMeanDifferences
      }))
    })),
    evidence: data.evidence
  } : null;
} catch (error) {
  compareStats.error = error.message;
}

const lanes = Array.from({ length: laneCount }, (_, index) => ({
  laneId: index + 1,
  hospitalId: hospitalIds[index % hospitalIds.length],
  startedCycles: 0,
  completedCycles: 0,
  failedCycles: 0,
  skippedCadenceSlots: 0,
  stressRuns: 0
}));
const laneCounts = Object.fromEntries(hospitalIds.map(id => [id, lanes.filter(lane => lane.hospitalId === id).length]));
const pathsForHospital = hospitalId => [
  PREFIX + "/hospitals/" + hospitalId + "/state",
  PREFIX + "/hospitals/" + hospitalId + "/beds",
  PREFIX + "/hospitals/" + hospitalId + "/patients",
  PREFIX + "/hospitals/" + hospitalId + "/staff",
  PREFIX + "/hospitals/" + hospitalId + "/events",
  PREFIX + "/overview"
];

const delayMonitor = monitorEventLoopDelay({ resolution: 20 });
delayMonitor.enable();
const memoryBefore = process.memoryUsage();
const cpuBefore = process.cpuUsage();
const loadStarted = performance.now();
const laneWorkers = lanes.map(async lane => {
  const lanePaths = pathsForHospital(lane.hospitalId);
  const stopAt = loadStarted + durationMs;
  let nextStartAt = loadStarted;
  while (nextStartAt < stopAt) {
    const waitMs = nextStartAt - performance.now();
    if (waitMs > 0) await sleep(waitMs);
    if (performance.now() >= stopAt) break;

    lane.startedCycles += 1;
    let complete = true;
    for (const path of lanePaths) {
      const result = await request("GET", path);
      if (!result.ok) complete = false;
    }
    if (complete) {
      lane.completedCycles += 1;
      if (lane.completedCycles % 30 === 0) {
        const stressRun = await request("POST", PREFIX + "/run", {
          scenarioId: "compound-saturation",
          seed: (SEED + lane.laneId * 1000 + lane.stressRuns) >>> 0,
          replications: 1,
          horizonHours: 24
        });
        lane.stressRuns += 1;
        if (!stressRun.ok) lane.failedCycles += 1;
      }
    } else {
      lane.failedCycles += 1;
    }

    nextStartAt += intervalMs;
    const finishedAt = performance.now();
    if (finishedAt > nextStartAt) {
      const missed = Math.floor((finishedAt - nextStartAt) / intervalMs) + 1;
      lane.skippedCadenceSlots += missed;
      nextStartAt += missed * intervalMs;
    }
  }
});
await Promise.all(laneWorkers);
const loadElapsedMs = performance.now() - loadStarted;
delayMonitor.disable();
const cpuUsed = process.cpuUsage(cpuBefore);
const memoryAfter = process.memoryUsage();

const conservation = [];
for (const hospitalId of hospitalIds) {
  const bedsResult = service.handle("GET", PREFIX + "/hospitals/" + hospitalId + "/beds");
  const patientsResult = service.handle("GET", PREFIX + "/hospitals/" + hospitalId + "/patients");
  const invariant = assertBedPatientConservation({
    beds: bedsResult.body.data,
    patients: patientsResult.body.data
  });
  conservation.push({ hospitalId, ...invariant });
}

await new Promise(resolveClose => server.close(resolveClose));

const completedFlowCycles = lanes.reduce((sum, lane) => sum + lane.completedCycles, 0);
const startedFlowCycles = lanes.reduce((sum, lane) => sum + lane.startedCycles, 0);
const failedFlowCycles = lanes.reduce((sum, lane) => sum + lane.failedCycles, 0);
const skippedCadenceSlots = lanes.reduce((sum, lane) => sum + lane.skippedCadenceSlots, 0);
const completedStressRuns = lanes.reduce((sum, lane) => sum + lane.stressRuns, 0);
const completionRatio = targetFlowCycles ? completedFlowCycles / targetFlowCycles : 0;
const p50 = percentile(loadStats.latenciesMs, 0.5);
const p95 = percentile(loadStats.latenciesMs, 0.95);
const p99 = percentile(loadStats.latenciesMs, 0.99);
const correctnessPassed =
  comparisonCorrect &&
  loadStats.failures.length === 0 &&
  failedFlowCycles === 0 &&
  conservation.length === 3 &&
  conservation.every(item => item.occupiedBeds === item.assignedPatients);
const performancePassed =
  completionRatio >= minimumCompletionRatio &&
  p95 !== null && p95 <= p95BudgetMs &&
  p99 !== null && p99 <= p99BudgetMs;
const laneCoveragePassed = lanes.every(lane => lane.completedCycles > 0) &&
  hospitalIds.every(id => laneCounts[id] > 0);
const acceptancePassed = correctnessPassed && performancePassed && laneCoveragePassed;

const report = {
  schemaVersion: "1.0.0",
  generatedAt: new Date().toISOString(),
  environment: {
    classification: "SYNTHETIC_ONLY",
    modelVersion: "0.1.0",
    nodeVersion: process.version,
    platform: process.platform,
    architecture: process.arch,
    logicalCpuCount: os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytesAtEnd: os.freemem()
  },
  pairedDiscreteEventComparison: {
    expectedHospitalScenarioReplications: 540,
    completed: comparisonCorrect,
    httpLatencyMs: compareStats.latencyMs,
    responseBytes: compareStats.responseBytes,
    status: compareStats.status,
    error: compareStats.error,
    results: comparisonSummary
  },
  sustainedApiLoad: {
    profile: "fixed-concurrency loopback HTTP workload",
    durationSeconds,
    laneCount,
    lanesPerHospital: laneCounts,
    targetCadenceMs: intervalMs,
    requestTimeoutMs,
    targetFlowCycles,
    startedFlowCycles,
    completedFlowCycles,
    failedFlowCycles,
    skippedCadenceSlots,
    completionRatio: Number(completionRatio.toFixed(4)),
    completionPct: Number((completionRatio * 100).toFixed(2)),
    targetGetRequests,
    actualGetRequests: loadStats.getRequests,
    targetPostRuns,
    actualPostRuns: loadStats.postRequests,
    targetOperationalRequests,
    actualOperationalRequests: loadStats.totalRequests,
    completedCompoundSaturationRuns: completedStressRuns,
    elapsedMs: Number(loadElapsedMs.toFixed(2)),
    throughputRequestsPerSecond: Number((loadStats.totalRequests / (loadElapsedMs / 1000)).toFixed(2)),
    flowCyclesPerSecond: Number((completedFlowCycles / (loadElapsedMs / 1000)).toFixed(2)),
    responseBytes: loadStats.responseBytes,
    statusCounts: loadStats.statusCounts,
    errors: loadStats.failures.slice(0, 50),
    totalErrorCount: loadStats.failures.length,
    latencyMs: { p50, p95, p99, max: percentile(loadStats.latenciesMs, 1) },
    eventLoopDelayMs: {
      mean: numericMs(delayMonitor.mean),
      p95: numericMs(delayMonitor.percentile(95)),
      p99: numericMs(delayMonitor.percentile(99)),
      max: numericMs(delayMonitor.max)
    },
    process: {
      cpuUserMs: Number((cpuUsed.user / 1000).toFixed(2)),
      cpuSystemMs: Number((cpuUsed.system / 1000).toFixed(2)),
      rssBytesBefore: memoryBefore.rss,
      rssBytesAfter: memoryAfter.rss,
      heapUsedBytesBefore: memoryBefore.heapUsed,
      heapUsedBytesAfter: memoryAfter.heapUsed
    }
  },
  postLoadConservation: conservation,
  acceptance: {
    correctnessPassed,
    laneCoveragePassed,
    performancePassed,
    passed: acceptancePassed,
    provisionalThresholds: {
      minimumFlowCompletionRatio: minimumCompletionRatio,
      p95LatencyMsMaximum: p95BudgetMs,
      p99LatencyMsMaximum: p99BudgetMs,
      unexpectedHttpFailuresAllowed: 0
    },
    interpretation: "Provisional CI engineering tripwires only. They are not production SLOs, clinical acceptance limits, or evidence of hospital calibration."
  },
  boundary: "All generated patients, staff, events and operational states are synthetic, volatile-memory and not calibrated. No PHI, clinical inference, external hospital integration or clinical Core write-back is used."
};

const outputDirectory = resolve("simulation/operational-load/output");
await mkdir(outputDirectory, { recursive: true });
const outputPath = resolve(outputDirectory, "report.json");
await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", "utf8");
process.stdout.write(JSON.stringify({
  outputPath,
  acceptance: report.acceptance,
  flowCycles: {
    target: targetFlowCycles,
    started: startedFlowCycles,
    completed: completedFlowCycles,
    completionPct: report.sustainedApiLoad.completionPct
  },
  http: {
    targetRequests: targetOperationalRequests,
    actualRequests: loadStats.totalRequests,
    gets: loadStats.getRequests,
    posts: loadStats.postRequests,
    p50: p50,
    p95: p95,
    p99: p99,
    errors: loadStats.failures.length
  },
  pairedComparison: {
    passed: comparisonCorrect,
    replications: 30,
    hospitalScenarioReplications: 540,
    latencyMs: compareStats.latencyMs
  },
  postLoadConservation: conservation
}, null, 2) + "\n");

if (!acceptancePassed) process.exitCode = 1;
