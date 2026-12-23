/**
 * Process-local circuit breaker keyed by an opaque tenant/facility scope key.
 * Durable retry state remains in PostgreSQL; this is a local pressure valve.
 */
export function createScopeCircuitBreaker({
  failureThreshold = 3,
  baseCooldownMs = 30000,
  maxCooldownMs = 300000,
  now = () => Date.now()
} = {}) {
  if (!Number.isInteger(failureThreshold) || failureThreshold < 1 || failureThreshold > 10 ||
      !Number.isInteger(baseCooldownMs) || baseCooldownMs < 1000 || baseCooldownMs > 300000 ||
      !Number.isInteger(maxCooldownMs) || maxCooldownMs < baseCooldownMs || maxCooldownMs > 900000 ||
      typeof now !== "function") {
    throw new TypeError("Invalid scope circuit-breaker configuration");
  }
  const entries = new Map();
  function get(key) {
    if (typeof key !== "string" || key.length < 3 || key.length > 256) {
      throw new TypeError("A bounded opaque scope key is required");
    }
    let entry = entries.get(key);
    if (!entry) {
      entry = { consecutiveFailures: 0, openUntil: 0, cooldownMs: baseCooldownMs, probeInFlight: false };
      entries.set(key, entry);
    }
    return entry;
  }
  function acquire(key) {
    const entry = get(key);
    const current = now();
    if (entry.openUntil > 0 && current < entry.openUntil) {
      return Object.freeze({ allowed: false, retryAt: entry.openUntil, state: "open" });
    }
    if (entry.openUntil > 0) {
      if (entry.probeInFlight) return Object.freeze({ allowed: false, retryAt: entry.openUntil, state: "half_open" });
      entry.probeInFlight = true;
      return Object.freeze({ allowed: true, probe: true, retryAt: null, state: "half_open" });
    }
    return Object.freeze({ allowed: true, probe: false, retryAt: null, state: "closed" });
  }
  function recordSuccess(key) {
    const entry = get(key);
    entry.consecutiveFailures = 0;
    entry.openUntil = 0;
    entry.cooldownMs = baseCooldownMs;
    entry.probeInFlight = false;
  }
  function recordFailure(key, { openImmediately = false } = {}) {
    const entry = get(key);
    entry.consecutiveFailures += 1;
    if (openImmediately || entry.probeInFlight || entry.consecutiveFailures >= failureThreshold) {
      entry.openUntil = now() + entry.cooldownMs;
      entry.cooldownMs = Math.min(maxCooldownMs, entry.cooldownMs * 2);
      entry.probeInFlight = false;
    }
    return Object.freeze({
      consecutiveFailures: entry.consecutiveFailures,
      openUntil: entry.openUntil || null,
      state: entry.openUntil > now() ? "open" : "closed"
    });
  }
  function abandon(key) {
    get(key).probeInFlight = false;
  }
  function snapshot() {
    let openScopes = 0;
    let halfOpenScopes = 0;
    for (const entry of entries.values()) {
      if (entry.openUntil > now()) openScopes += 1;
      else if (entry.openUntil > 0 && entry.probeInFlight) halfOpenScopes += 1;
    }
    return Object.freeze({ trackedScopes: entries.size, openScopes, halfOpenScopes });
  }
  return Object.freeze({ acquire, recordSuccess, recordFailure, abandon, snapshot });
}
