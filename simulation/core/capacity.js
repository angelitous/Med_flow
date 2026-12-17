/** Seeded pseudo-random generator (Mulberry32) for reproducible experiments. */
export function createSeededRandom(seed) {
  if (!Number.isInteger(seed)) throw new TypeError("seed must be an integer");
  let state = seed >>> 0;
  return function random() {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const exponential = (random, rate) => -Math.log(1 - random()) / rate;
const percentile = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
};

/**
 * Finite-horizon M/M/c queue DES. Rates are synthetic jobs/minute, not hospital
 * arrival or staffing estimates. A bounded queue models admission control.
 */
export function simulateQueue({
  arrivalRatePerMinute,
  serviceRatePerWorkerPerMinute,
  workers,
  horizonMinutes,
  maxQueueDepth = 100,
  seed = 1
}) {
  for (const [key, value] of Object.entries({ arrivalRatePerMinute, serviceRatePerWorkerPerMinute, horizonMinutes })) {
    if (!Number.isFinite(value) || value <= 0) throw new TypeError(`${key} must be positive`);
  }
  if (!Number.isInteger(workers) || workers < 1) throw new TypeError("workers must be a positive integer");
  if (!Number.isInteger(maxQueueDepth) || maxQueueDepth < 0) throw new TypeError("maxQueueDepth must be a non-negative integer");

  const random = createSeededRandom(seed);
  const events = [];
  const queue = [];
  const waits = [];
  let busyWorkers = 0;
  let busyWorkerMinutes = 0;
  let arrivals = 0;
  let completed = 0;
  let rejected = 0;
  let maxQueue = 0;
  let sequence = 0;

  const schedule = (time, type, payload = {}) => {
    events.push({ time, type, sequence: sequence++, ...payload });
    events.sort((a, b) => a.time - b.time || a.sequence - b.sequence);
  };
  const startService = (arrivalTime, now) => {
    const wait = now - arrivalTime;
    waits.push(wait);
    const serviceTime = exponential(random, serviceRatePerWorkerPerMinute);
    busyWorkers += 1;
    busyWorkerMinutes += Math.min(serviceTime, Math.max(0, horizonMinutes - now));
    schedule(now + serviceTime, "departure", { serviceTime });
  };

  schedule(exponential(random, arrivalRatePerMinute), "arrival");
  while (events.length) {
    const event = events.shift();
    if (event.time > horizonMinutes) break;
    if (event.type === "arrival") {
      arrivals += 1;
      if (busyWorkers < workers) startService(event.time, event.time);
      else if (queue.length < maxQueueDepth) {
        queue.push({ arrivalTime: event.time });
        maxQueue = Math.max(maxQueue, queue.length);
      } else rejected += 1;
      schedule(event.time + exponential(random, arrivalRatePerMinute), "arrival");
    } else if (event.type === "departure") {
      completed += 1;
      busyWorkers -= 1;
      const next = queue.shift();
      if (next) startService(next.arrivalTime, event.time);
    }
  }

  // Pending requests are explicitly measured, not silently counted as served.
  const pending = queue.length + busyWorkers;
  return {
    seed, arrivals, completed, rejected, pending, maxQueue,
    waitP50Minutes: percentile(waits, 0.50),
    waitP95Minutes: percentile(waits, 0.95),
    waitP99Minutes: percentile(waits, 0.99),
    meanWaitMinutes: waits.length ? waits.reduce((sum, value) => sum + value, 0) / waits.length : 0,
    observedWorkerUtilization: Math.min(1, busyWorkerMinutes / (workers * horizonMinutes)),
    throughputPerHour: completed / horizonMinutes * 60,
    assumptions: { arrivalRatePerMinute, serviceRatePerWorkerPerMinute, workers, horizonMinutes, maxQueueDepth }
  };
}

export function runReplications(config, { replications = 30, seed = 1000 } = {}) {
  if (!Number.isInteger(replications) || replications < 2) throw new TypeError("at least two replications are required");
  const runs = Array.from({ length: replications }, (_, index) => simulateQueue({ ...config, seed: seed + index }));
  const keys = ["arrivals", "completed", "rejected", "pending", "maxQueue", "waitP50Minutes", "waitP95Minutes", "waitP99Minutes", "meanWaitMinutes", "observedWorkerUtilization", "throughputPerHour"];
  const metrics = {};
  for (const key of keys) {
    const values = runs.map(run => run[key]);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
    const standardDeviation = Math.sqrt(variance);
    const halfWidth95 = 1.96 * standardDeviation / Math.sqrt(values.length);
    metrics[key] = { mean, standardDeviation, ci95Lower: mean - halfWidth95, ci95Upper: mean + halfWidth95 };
  }
  return { replications: runs.length, seed, config: { ...config }, metrics, runs };
}
